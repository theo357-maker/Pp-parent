// sw.js - Service Worker unifié complet pour PWA + Notifications + Badges
const APP_VERSION = '3.0.0';
const CACHE_NAME = `colombe-cache-v${APP_VERSION}`;

// Configuration Firebase
importScripts('https://www.gstatic.com/firebasejs/9.22.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.22.1/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyBn7VIddclO7KtrXb5sibCr9SjVLjOy-qI",
  authDomain: "theo1d.firebasestorage.app",
  projectId: "theo1d",
  storageBucket: "theo1d.firebasestorage.app",
  messagingSenderId: "269629842962",
  appId: "1:269629842962:web:a80a12b04448fe1e595acb",
  measurementId: "G-TNSG1XFMDZ"
};

// Variables globales
let messaging = null;
let badgeCount = 0;
let lastNetworkCheck = 0;
let parentData = null;

// === INITIALISATION FIREBASE ===
try {
  firebase.initializeApp(firebaseConfig);
  if (firebase.messaging.isSupported()) {
    messaging = firebase.messaging();
    console.log('[SW] ✅ Firebase Messaging initialisé');
    
    // Clé VAPID pour notifications push
    messaging.onBackgroundMessage(async (payload) => {
      console.log('[SW] 📨 Notification push reçue en arrière-plan');
      await handleBackgroundMessage(payload);
    });
  } else {
    console.warn('[SW] ⚠️ Firebase Messaging non supporté');
  }
} catch (error) {
  console.error('[SW] ❌ Erreur initialisation Firebase:', error);
}

// === INSTALLATION ===
self.addEventListener('install', (event) => {
  console.log(`[SW] ✅ Service Worker installé - Version ${APP_VERSION}`);
  
  event.waitUntil(
    Promise.all([
      // Prendre contrôle immédiatement
      self.skipWaiting(),
      
      // Ouvrir le cache
      caches.open(CACHE_NAME).then(cache => {
        return cache.addAll([
          '/',
          'index.html',
          'manifest.json',
          'icon-72x72.png',
          'icon-192x192.png',
          'icon-512x512.png'
        ]);
      })
    ])
  );
});

// === ACTIVATION ===
self.addEventListener('activate', (event) => {
  console.log('[SW] 🚀 Service Worker activé');
  
  event.waitUntil(
    Promise.all([
      // Prendre contrôle de tous les clients
      self.clients.claim(),
      
      // Nettoyer anciens caches
      cleanupOldCaches(),
      
      // Initialiser les données
      initializeData(),
      
      // Configurer les badges
      setupBadgeSystem()
    ])
  );
});

// === NETTOYAGE DES ANCIENS CACHES ===
async function cleanupOldCaches() {
  try {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames.map(cacheName => {
        if (cacheName !== CACHE_NAME) {
          console.log(`[SW] 🗑️ Suppression ancien cache: ${cacheName}`);
          return caches.delete(cacheName);
        }
      })
    );
  } catch (error) {
    console.error('[SW] ❌ Erreur nettoyage caches:', error);
  }
}

// === INITIALISATION DES DONNÉES ===
async function initializeData() {
  try {
    // Charger les données parent
    parentData = await getParentData();
    
    // Calculer le badge initial
    badgeCount = await calculateBadgeCount();
    
    // Mettre à jour le badge
    await updateBadge();
    
    console.log(`[SW] 📊 Données initialisées - Badge: ${badgeCount}`);
  } catch (error) {
    console.error('[SW] ❌ Erreur initialisation données:', error);
  }
}

// === GESTION DES MESSAGES PUSH ===
async function handleBackgroundMessage(payload) {
  console.log('[SW] 📨 Traitement notification:', payload);
  
  try {
    // 1. Vérifier la connexion internet
    const hasInternet = await checkInternetConnection();
    
    if (!hasInternet) {
      console.log('[SW] 📶 Pas de connexion - Notification mise en attente');
      await storePendingNotification(payload);
      return;
    }
    
    // 2. Vérifier si c'est une nouvelle donnée
    const isNewData = await isNewNotification(payload);
    
    if (!isNewData) {
      console.log('[SW] ⏭️ Notification ignorée (doublon)');
      return;
    }
    
    // 3. Vérifier si concerne un enfant du parent
    const shouldDisplay = await shouldDisplayNotification(payload);
    
    if (!shouldDisplay) {
      console.log('[SW] 👤 Notification ignorée (pas concerné)');
      return;
    }
    
    // 4. Afficher la notification
    await showNotification(payload);
    
    // 5. Mettre à jour le badge
    badgeCount++;
    await updateBadge();
    
    // 6. Sauvegarder la notification
    await saveNotification(payload);
    
    console.log('[SW] ✅ Notification traitée avec succès');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur traitement notification:', error);
  }
}

// === VÉRIFICATION CONNEXION INTERNET ===
async function checkInternetConnection() {
  try {
    const now = Date.now();
    
    // Cache de 30 secondes
    if (now - lastNetworkCheck < 30000) {
      return true;
    }
    
    // Tester la connexion
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch('https://www.gstatic.com/generate_204', {
      method: 'HEAD',
      mode: 'no-cors',
      signal: controller.signal
    }).catch(() => null);
    
    clearTimeout(timeoutId);
    
    lastNetworkCheck = now;
    return response !== null;
    
  } catch (error) {
    console.log('[SW] 📶 Vérification connexion échouée');
    return false;
  }
}

// === STOCKAGE NOTIFICATIONS EN ATTENTE ===
async function storePendingNotification(payload) {
  try {
    const db = await openDB();
    const transaction = db.transaction(['pending_notifications'], 'readwrite');
    const store = transaction.objectStore('pending_notifications');
    
    const pendingNotification = {
      id: Date.now(),
      payload: payload,
      timestamp: Date.now(),
      attempts: 0
    };
    
    await store.add(pendingNotification);
    console.log('[SW] 💾 Notification stockée en attente');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur stockage notification:', error);
  }
}

// === VÉRIFICATION NOUVELLE NOTIFICATION ===
async function isNewNotification(payload) {
  try {
    const data = payload.data || {};
    
    // Ignorer les notifications sans données importantes
    if (!data.type && !data.childId && !data.gradeId && !data.incidentId && !data.homeworkId) {
      return false;
    }
    
    // Générer une clé unique
    const notificationKey = generateNotificationKey(data);
    
    // Vérifier dans la base de données
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readonly');
    const store = transaction.objectStore('processed_notifications');
    const request = store.get(notificationKey);
    
    return new Promise((resolve) => {
      request.onsuccess = () => {
        const exists = !!request.result;
        resolve(!exists);
      };
      request.onerror = () => resolve(true); // En cas d'erreur, traiter comme nouvelle
    });
    
  } catch (error) {
    console.error('[SW] ❌ Erreur vérification nouveauté:', error);
    return true;
  }
}

// === VÉRIFICATION SI DOIT AFFICHER ===
async function shouldDisplayNotification(payload) {
  try {
    const data = payload.data || {};
    const childId = data.childId;
    
    // Si pas d'enfant spécifié, afficher à tous
    if (!childId) return true;
    
    // Charger les données parent
    if (!parentData) {
      parentData = await getParentData();
    }
    
    // Vérifier si l'enfant appartient au parent
    if (parentData && parentData.children) {
      const childExists = parentData.children.some(child => 
        child.matricule === childId
      );
      return childExists;
    }
    
    return false;
    
  } catch (error) {
    console.error('[SW] ❌ Erreur vérification enfant:', error);
    return false;
  }
}

// === AFFICHAGE NOTIFICATION ===
async function showNotification(payload) {
  try {
    const notificationTitle = payload.notification?.title || 'CS La Colombe';
    const notificationBody = payload.notification?.body || 'Nouvelle notification';
    const data = payload.data || {};
    
    const notificationOptions = {
      body: notificationBody,
      icon: '/icon-192x192.png',
      badge: '/icon-72x72.png',
      data: data,
      tag: generateNotificationKey(data),
      requireInteraction: true,
      vibrate: [200, 100, 200],
      timestamp: Date.now(),
      actions: [
        {
          action: 'open',
          title: 'Ouvrir',
          icon: '/icon-72x72.png'
        },
        {
          action: 'dismiss',
          title: 'Ignorer',
          icon: '/icon-72x72.png'
        }
      ]
    };
    
    // Afficher la notification
    await self.registration.showNotification(notificationTitle, notificationOptions);
    console.log('[SW] 🔔 Notification affichée');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur affichage notification:', error);
    throw error;
  }
}

// === GÉNÉRATION CLÉ NOTIFICATION ===
function generateNotificationKey(data) {
  const parts = [
    data.type || 'general',
    data.childId || 'all',
    data.gradeId || data.incidentId || data.homeworkId || Date.now().toString()
  ];
  return parts.join('_');
}

// === SAUVEGARDE NOTIFICATION ===
async function saveNotification(payload) {
  try {
    const data = payload.data || {};
    const key = generateNotificationKey(data);
    
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readwrite');
    const store = transaction.objectStore('processed_notifications');
    
    const notificationRecord = {
      id: key,
      data: data,
      title: payload.notification?.title,
      body: payload.notification?.body,
      timestamp: Date.now(),
      read: false,
      displayed: true
    };
    
    await store.put(notificationRecord);
    console.log('[SW] 💾 Notification sauvegardée');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur sauvegarde notification:', error);
  }
}

// === SYSTÈME DE BADGES ===
async function setupBadgeSystem() {
  // Initialiser le badge
  await updateBadge();
  
  // Vérifier périodiquement
  setInterval(async () => {
    await checkAndUpdateBadge();
  }, 60000); // Toutes les minutes
}

// === MISE À JOUR DU BADGE ===
async function updateBadge() {
  try {
    console.log(`[SW] 🔄 Mise à jour badge: ${badgeCount}`);
    
    // Méthode 1: API Badge standard (Chrome/Edge)
    if ('setAppBadge' in self.registration) {
      if (badgeCount > 0) {
        await self.registration.setAppBadge(badgeCount);
      } else {
        await self.registration.clearAppBadge();
      }
      console.log(`[SW] ✅ Badge mis à jour via API: ${badgeCount}`);
      return;
    }
    
    // Méthode 2: Pour les navigateurs sans support
    console.log('[SW] ⚠️ API Badge non supportée');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur mise à jour badge:', error);
  }
}

// === CALCUL DU NOMBRE DE BADGES ===
async function calculateBadgeCount() {
  try {
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readonly');
    const store = transaction.objectStore('processed_notifications');
    const request = store.getAll();
    
    return new Promise((resolve) => {
      request.onsuccess = () => {
        const notifications = request.result || [];
        const unreadCount = notifications.filter(n => !n.read).length;
        resolve(unreadCount);
      };
      request.onerror = () => resolve(0);
    });
    
  } catch (error) {
    console.error('[SW] ❌ Erreur calcul badges:', error);
    return 0;
  }
}

// === VÉRIFICATION ET MISE À JOUR BADGE ===
async function checkAndUpdateBadge() {
  try {
    const newCount = await calculateBadgeCount();
    
    if (newCount !== badgeCount) {
      badgeCount = newCount;
      await updateBadge();
      console.log(`[SW] 🔄 Badge corrigé: ${badgeCount}`);
    }
    
  } catch (error) {
    console.error('[SW] ❌ Erreur vérification badge:', error);
  }
}

// === GESTION DES CLIQUES SUR NOTIFICATIONS ===
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] 👆 Notification cliquée');
  
  // Fermer la notification
  event.notification.close();
  
  const notificationData = event.notification.data || {};
  
  // Gérer les actions
  switch (event.action) {
    case 'dismiss':
      // Marquer comme lue
      markNotificationAsRead(event.notification.tag);
      break;
      
    case 'open':
    default:
      // Ouvrir l'application
      openApplication(notificationData);
      
      // Marquer comme lue
      markNotificationAsRead(event.notification.tag);
      break;
  }
  
  event.waitUntil(
    Promise.resolve()
  );
});

// === MARQUER NOTIFICATION COMME LUE ===
async function markNotificationAsRead(tag) {
  try {
    // Réduire le compteur de badges
    if (badgeCount > 0) {
      badgeCount--;
      await updateBadge();
    }
    
    // Marquer comme lue dans la base
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readwrite');
    const store = transaction.objectStore('processed_notifications');
    
    // Extraire l'ID du tag
    const notificationId = tag.split('_')[2] || tag;
    
    // Chercher la notification
    const request = store.get(notificationId);
    
    request.onsuccess = () => {
      const notification = request.result;
      if (notification) {
        notification.read = true;
        notification.readAt = Date.now();
        store.put(notification);
        console.log('[SW] ✅ Notification marquée comme lue');
      }
    };
    
  } catch (error) {
    console.error('[SW] ❌ Erreur marquage notification:', error);
  }
}

// === OUVRIR L'APPLICATION ===
function openApplication(data) {
  event.waitUntil(
    self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    }).then((clientList) => {
      // URL cible
      const targetUrl = data.page ? `/index.html#${data.page}` : '/${data.page}` : '/index.html';
index.html';
      
           
      // Chercher un client existant
 // Chercher un client existant
      for (const      for (const client of clientList) client of clientList) {
        if {
        if (client.url.includes(self (client.url.includes(self.location..location.origin)) {
          //origin)) {
          // Envoyer Envoyer les données les données
          client.postMessage({
            type: 'NAV
          client.postMessage({
            type: 'NAVIGATE_TO_PAGE',
            page: data.page || 'dashboard',
            data: data
          });
          return client.focus();
        }
      }
      
      // Ouvrir une nouvelle fenêtre
      return self.clients.openWindow(targetUrl);
    })
  );
}

// === GESTION DES MESSAGES DE L'APPLICATION ===
self.addEventListener('message', (event) => {
  console.log('[SW] 📩 Message reçu:', event.data);
  
  const { type, data } = event.data || {};
  
  switch (type) {
    case 'SET_PARENT_DATA':
      saveParentData(data);
      break;
      
    case 'GET_BADGE_COUNT':
      sendBadgeCount(event);
      break;
      
    case 'UPDATE_BADGE':
      updateBadgeFromMessage();
      break;
      
    case 'CLEAR_ALL_NOTIFICATIONS':
      clearAllNotifications();
      breakIGATE_TO_PAGE',
            page: data.page || 'dashboard',
            data: data
          });
          return client.focus();
        }
      }
      
      // Ouvrir une nouvelle fenêtre
      return self.clients.openWindow(targetUrl);
    })
  );
}

// === GESTION DES MESSAGES DE L'APPLICATION ===
self.addEventListener('message', (event) => {
  console.log('[SW] 📩 Message reçu:', event.data);
  
  const { type, data } = event.data || {};
  
  switch (type) {
    case 'SET_PARENT_DATA':
      saveParentData(data);
      break;
      
    case 'GET_BADGE_COUNT':
      sendBadgeCount(event);
      break;
      
    case 'UPDATE_BADGE':
      updateBadgeFromMessage();
      break;
      
    case 'CLEAR_ALL_NOTIFICATIONS':
      clearAllNotifications();
      break;
      
   ;
      
    case case 'MARK_AS_READ':
      mark 'MARK_AS_READ':
      markSpecificSpecificNotificationAsRead(data);
      break;
      
    case 'TEST_NOTIFICATION':
      sendTestNotification();
      break;
      
    case 'SYNC_PENDING':
      processPendingNotifications();
      break;
  }
});

// === SAUVEGARDE DONNÉES PARENT ===
async function saveParentNotificationAsRead(data);
      break;
      
    case 'TEST_NOTIFICATION':
      sendTestNotification();
      break;
      
    case 'SYNC_PENDING':
      processPendingNotifications();
      break;
  }
});

// === SAUVEGARDE DONNÉES PARENT ===
async function saveParentDataData(data) {
  try {
    const(data) {
  try {
    const db = await openDB();
    const db = await openDB();
    transaction = db.transaction(['parent_data'], 'readwrite');
    const store = transaction.objectStore('parent_data');
    
    const parentRecord = {
      id: 'current',
      ...data,
      updatedAt: Date.now()
    };
    
    await store.put(parentRecord);
    parentData = parentRecord;
    
    console.log('[SW] 💾 Données parent sauvegardées');
    
  } catch (error) {
    console.error('[SW] ❌ Erre const transaction = db.transaction(['parent_data'], 'readwrite');
    const store = transaction.objectStore('parent_data');
    
    const parentRecord = {
      id: 'current',
      ...data,
      updatedAt: Date.now()
    };
    
    await store.put(parentRecord);
    parentData = parentRecord;
    
    console.log('[SW] 💾 Données parent sauvegardées');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur sauvegarde données parent:', error);
  }
}

// === RÉCUPÉRATION DONNÉES PARENT ===
asyncur sauvegarde données parent:', error);
  }
}

// === RÉCUPÉRATION DONNÉES PARENT ===
 function getParentData() {
  try {
async function getParentData() {
  try {
    const    const db = await openDB();
    const transaction = db.transaction(['parent_data'], 'readonly');
    const store = transaction.objectStore('parent_data');
    const request = store.get('current');
    
    return new Promise((resolve) => {
      request.onsuccess = () => {
        resolve(request.result || null);
      };
      request.onerror = db = await openDB();
    const transaction = db.transaction(['parent_data'], 'readonly');
    const store = transaction.objectStore('parent_data');
    const request = store.get('current');
    
    return new Promise((resolve) => {
      request.onsuccess = () => {
        resolve(request.result || null);
      };
      request.onerror () => resolve(null);
    = () => resolve(null);
    });
    
  } catch });
    
  } catch ( (error) {
    consoleerror) {
    console.error('[.error('[SW] ❌ ErSW] ❌ Erreurreur récupération données parent:', récupération données parent:', error);
    return null;
  }
}

// error);
    return null;
  }
}

// === ENVOYER === ENVOYER COMPTEUR COMPTEUR DE BADGES DE BADGES === ===
function sendBadgeCount(event
function sendBadgeCount(event) {
  event.ports[0].postMessage({
    type: 'BADGE_COUNT',
    count: badgeCount
  });
}

// === METTRE À JOUR BADGE DEPUIS MESSAGE ===
async function updateBadge) {
  event.ports[0].postMessage({
    type: 'BADGE_COUNT',
    count: badgeCount
  });
}

// === METTRE À JOUR BADGE DEPUIS MESSAGE ===
async function updateFromMessage() {
  const newCountBadgeFromMessage() {
  const = await calculateBadgeCount();
  newCount = await calculateBadgeCount();
  if (newCount !== if (newCount !== badge badgeCount) {
    badgeCountCount) {
    badgeCount = new = newCount;
    await updateBadge();
  }
}

//Count;
    await updateBadge();
  }
}

// === SUPP === SUPPRIMER TOUTESRIMER TOUTES LES NOTIFIC LES NOTIFICATIONS ===
async functionATIONS ===
async function clearAllNotifications clearAllNotifications() {
  try {
    // Réinitialiser le badge
    badgeCount = 0;
() {
  try {
    // Réinitialiser le badge
    badgeCount = 0;
    await update    await updateBadge();
    
Badge();
    
    // Supprimer toutes    // Supprimer toutes les notifications affichées les notifications affichées
    const notifications
    const notifications = await self = await self.registration.get.registration.getNotifications();
Notifications();
    notifications    notifications.forEach(notification => notification.close());
    
    // Vider la base de données
    const db = await openDB();
    
    // Supprimer notifications traitées
    const transaction1 = db.transaction(['processed_notifications'], 'readwrite');
    const store1 = transaction1.objectStore('processed_notifications');
    await store1.clear();
    
    // Supprimer notifications en attente
    const transaction2 = db.transaction(['pending_notifications'], 'readwrite');
    const store2 = transaction2.objectStore('pending_notifications');
    await store2.clear();
    
    console.log('[SW] 🗑️ Toutes les notifications supprimées');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur suppression notifications:', error);
  }
}

// === MARQUER NOTIFICATION SPÉCIFIQUE.forEach(notification => notification.close());
    
    // Vider la base de données
    const db = await openDB();
    
    // Supprimer notifications traitées
    const transaction1 = db.transaction(['processed_notifications'], 'readwrite');
    const store1 = transaction1.objectStore('processed_notifications');
    await store1.clear();
    
    // Supprimer notifications en attente
    const transaction2 = db.transaction(['pending_notifications'], 'readwrite');
    const store2 = transaction2.objectStore('pending_notifications');
    await store2.clear();
    
    console.log('[SW] 🗑️ Toutes les notifications supprimées');
    
  } catch (error) {
    console.error('[SW] ❌ Erreur suppression notifications:', error);
  }
}

// === MARQUER NOTIFICATION SPÉCIFIQUE COMME LUE ===
 COMME LUE ===
async function markSpecificNotificationAsRead(dataasync function markSpecificNotificationAsRead(data) {
  try {
) {
  try {
    const { notificationId } =    const { notificationId } = data;
    
    if (! data;
    
    if (!notificationId) return;
    
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readwrite');
    const store = transaction.objectStore('processed_notifications');
    
    const request = store.get(notificationId);
    
    request.onsuccess =notificationId) return;
    
    const db = await openDB();
    const transaction = db.transaction(['processed_notifications'], 'readwrite');
    const store = transaction.objectStore('processed_notifications');
    
    const request = store.get(notificationId);
    
    request () => {
      const notification = request.onsuccess = () => {
.result;
      if (notification && !      const notification = request.result;
      if (notification && !notification.readnotification.read) {
        notification) {
        notification.read = true;
.read = true;
        notification.readAt = Date        notification.readAt = Date.now();
       .now();
        store.put(notification);
        
        // Mettre à jour le badge
        if (badgeCount > 0) {
          badgeCount--;
          updateBadge();
        }
      }
    };
    
  } catch (error) {
    console.error('[SW] ❌ Erreur marquage notification spécifique store.put(notification);
        
        // Mettre à jour le badge
        if (badgeCount > 0) {
          badgeCount--;
          updateBadge();
        }
      }
    };
    
  } catch (error) {
    console.error('[SW] ❌ Erreur marquage notification spécifique:', error);
:', error);
  }
}

//  }
}

// === ENVO === ENVOYER NOTIFICATION DEYER NOTIFICATION DE TEST ===
async function sendTestNotification() {
  try {
    const testPayload = {
      notification: {
        title: '✅ Test Badge PWA',
        body: 'Ceci est un test des TEST ===
async function sendTestNotification() {
  try {
    const testPayload = {
      notification: {
        title: '✅ Test Badge P notifications et badges'
      },
     WA',
        body: 'Ceci est un test des notifications et badges'
      },
 data: {
        type: 'test',
        page: 'dashboard',
        test      data: {
        type: 'test',
        page: 'dashboard',
        test: true,
        timestamp: Date.now()
      }
    };
: true,
        timestamp: Date.now()
      }
    };
    
       
    await showNotification(testPayload);
 await showNotification(testPayload);
    
       
    // Incrémenter // Incrémenter le badge
 le badge
    badgeCount++;
    await updateBadge();
    
  } catch (error    badgeCount++;
    await updateBadge();
    
  } catch (error)) {
    console.error('[SW] ❌ Erreur notification test:', error);
 {
    console.error('[SW] ❌ Erreur notification test:', error);
  }
  }
}

// === TRA}

// === TRAITER NOTIFICITER NOTIFICATIONS EN ATTENTEATIONS EN ATTENTE ===
async ===
async function processPendingNotifications function processPendingNotifications() {
() {
  try {
    const has  try {
    const hasInternet = await checkInternet = await checkInternetConnection();
InternetConnection();
    
       
    if if (! (!hasInternethasInternet) {
      console.log('[) {
      console.log('[SW] 📶 Pas de connexionSW] 📶 Pas de connexion pour notifications en attente');
 pour notifications en attente');
      return;
    }
    
      return;
    }
    
    const db = await openDB    const db = await openDB();
    const transaction = db.transaction(['pending_notifications'], 'readwrite');
    const store = transaction.objectStore('pending_notifications');
    const request = store.getAll();
    
    request.onsuccess = async () => {
      const pending = request.result || [];
      
      console.log(`[SW] 🔄 Traitement de ${pending.length} notification(s) en attente`);
      
      for (const item of pending) {
        try {
          await handleBackgroundMessage(item.payload);
          
          // Supprimer de la liste d'attente
         ();
    const transaction = db.transaction(['pending_notifications'], 'readwrite');
    const store = transaction.objectStore('pending_notifications');
    const request = store.getAll();
    
    request.onsuccess = async () => {
      const pending = request.result || [];
      
      console.log(`[SW] 🔄 Traitement de ${pending.length} notification(s) en attente`);
      
      for (const item of pending) {
        try {
          await handleBackgroundMessage(item.payload);
          
          // Supprimer de la liste d'attente await store.delete(item.id);

          await store.delete(item.id          
        } catch (error) {
);
          
        } catch (error          console.error(`) {
          console.error(`[SW] ❌ Erreur traitement notification en attente:`, error);
          
          // Incrémenter les tentatives
          item.attempts++;
          
          // Si trop d'échecs, supprimer
          if (item.attempts >= 3) {
            await store.delete(item.id);
          } else {
            await store.put(item);
          }
        }
      }
    };
    
  } catch (error) {
    console.error('[SW] ❌ Erreur traitement notifications en attente:', error);
  }
}

// === OUVERTURE BASE DE DONNÉES ===
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('PwaNotificationsDB', 3);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      
      // Données parent
      if (!db.objectStoreNames.contains('parent_data')) {
        const parent[SW] ❌ Erreur traitement notification en attente:`, error);
          
          // Incrémenter les tentatives
          item.attempts++;
          
          // Si trop d'échecs, supprimer
          if (item.attempts >= 3) {
            await store.delete(item.id);
          } else {
            await store.put(item);
          }
        }
      }
    };
    
  } catch (error) {
    console.error('[SW] ❌ Erreur traitement notifications en attente:', error);
  }
}

// === OUVERTURE BASE DE DONNÉES ===
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('PwaNotificationsDB', 3);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      
      // Données parent
      if (!db.objectStoreNames.contains('parent_data')) {
        const parentStoreStore = db.create = db.createObjectStore('parent_data',ObjectStore('parent_data', { keyPath: 'id { keyPath: 'id' });
        parentStore.createIndex' });
        parentStore.createIndex('updatedAt',('updatedAt', 'updatedAt', 'updatedAt', { unique: false { unique: false });
      }
 });
      }
      
      //      
      // Notifications traité Notifications traitées
     es
      if (!db.objectStore if (!db.objectStoreNames.contains('Names.contains('processed_notifications')) {
processed_notifications')) {
        const        const processedStore = db.create processedStore = db.createObjectStore('ObjectStore('processed_notifications',processed_notifications', { keyPath: { keyPath: 'id' });
 'id' });
        processed        processedStore.createIndex('timestampStore.createIndex('timestamp', 'timestamp',', 'timestamp', { unique { unique: false });
       : false });
        processedStore.createIndex('read processedStore.createIndex('read', 'read', 'read', { unique:', { unique: false });
        false });
        processedStore.create processedStore.createIndex('typeIndex('type', 'data.type', 'data.type', { unique:', { unique: false });
      }
      
 false });
      }
      
      // Not      // Notifications en attenteifications en attente
      if
      if (!db.objectStoreNames (!db.objectStoreNames.contains('.contains('pending_notifications')) {
       pending_notifications')) {
        const pendingStore const pendingStore = db.createObject = db.createObjectStore('pending_notStore('pending_notifications', { keyifications', { keyPath: 'Path: 'id', autoIncrement:id', autoIncrement: true });
 true });
        pending        pendingStore.createIndex('timestamp', 'timestamp', { uniqueStore.createIndex('timestamp', 'timestamp', { unique: false });
: false });
      }
      }
    };
    
       };
    
    request.onsuccess request.onsuccess = (event) = (event) => resolve(event.target => resolve(event.target.result);
.result);
    request.onerror = (    request.onerror = (event)event) => reject(event.target => reject(event.target.error);
  });
.error);
  });
}

// === G}

// === GESTION DES REQUESTION DES REQUÊTES HTTP ===ÊTES HTTP ===
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  
  // Ignorer  
  // Ignorer les requêtes les requêtes non-GET
  if (event.request.method !== ' non-GET
  if (event.request.method !==GET 'GET') return;
  
  //') return;
  
  // Ignorer les requêtes Firebase
  Ignorer les requêtes Firebase
  if (url.hostname.includes('fire if (url.hostname.includesbase') || url.h('firebase') || url.hostname.includes('googleapis')) {
ostname.includes('googleapis')) {
    return    return;
 ;
  }
  
 }
  
  // Stratégie: Cache First  // Stratégie: Cache First avec avec fall fallback réseau
  event.respondback réseau
  event.respondWith(
    cWith(
    caches.match(event.request)
      .then(caches.match(event.request)
      .then(cachedResponse => {
achedResponse => {
        if        if ( (cachedResponse) {
          returncachedResponse) {
          return cachedResponse;
        }
        
        return fetch cachedResponse;
        }
        
        return fetch(event.request)
(event.request)
          .then(response => {
            //          .then(response => {
            // Ne Ne pas mettre en cache les requ pas mettre en cache les requêtesêtes d'API
            d'API
            if (! if (!url.pathname.includes('/apiurl.pathname.includes('/api/'))/')) {
              const responseTo {
              const responseToCache = response.clone();
             Cache = response.clone();
              caches caches.open(CACHE_NAME)
.open(CACHE_NAME)
                .then                .then(cache => {
                  cache(cache => {
                  cache.put(event.request, responseToCache);
.put(event.request, responseToCache);
                });
            }
            return response;
                });
            }
            return response          })
          .catch(() => {
;
          })
          .catch(()            // Fallback pour => {
            // Fallback pour les pages
            if les pages
            (event.request.destination === 'document') if (event.request.destination === {
              return caches.match('/ 'document') {
              return caches.match('index.html');
            }
            return new Response('Hors ligne', {
              status: 503,
              headers: { 'Content-Type': 'text/plain' }
            });
          });
index.html');
            }
            return new Response('Hors ligne', {
              status: 503,
              headers: { 'Content-Type': 'text/plain' }
            });
          });
      })
  );
});

// === SYNCHRONISATION PÉRIOD      })
  );
});

// === SYNCHRONISATION PÉRIODIQUE ===
setInterval(async () => {
  tryIQUE ===
setInterval(async () => {
  try {
    // Vérifier la connexion {
    // Vérifier la connexion
    const hasInternet = await
    const hasInternet = await check checkInternetConnection();
    
    if (InternetConnection();
    
    if (hasInternet) {
      // TrahasInternet) {
      // Traiter les notifications en attente
iter les notifications en attente
           await processPendingNotifications();
      
      // await processPendingNotifications();
      
      // Vérifier et mettre à jour le badge
      await checkAndUpdateBad Vérifier et mettre à jour le badge
      await checkAndUpdateBadge();
    }
 ge();
    }
  } catch (error) {
    console } catch (error) {
    console.error('[SW] ❌ Er.error('[SW] ❌ Erreur synchronisationreur synchronisation:', error);
  }
}, 300000); //:', error);
  }
}, 300000); // Toutes les 5 minutes

// === GESTION DES É Toutes les 5 minutes

// === GVÉNEMENTS DE SYNCHESTRO EN ARRIÈREION DES ÉVÉNEMENTS DE SYNCHRO EN ARRIÈRE-PLAN ===
self.addEventListener-PLAN ===
self.addEventListener('sync('sync', (event)', (event) => {
  console.log('[ => {
  console.log('[SW]SW] 🔄 Événement 🔄 Événement de de synchronisation:', event.tag);
 synchronisation:', event.tag);
  
   
  if (event.tag === ' if (event.tag === 'sync-notsync-notifications') {
ifications') {
    event.waitUntil(processPendingNotifications());
  }
});

// === GESTION DES    event.waitUntil(processPendingNotifications());
  }
});

// === G ÉVÉNEMENTS PUSH SIMESTION DES ÉVÉNEMENTS PUSHPLES ===
self.addEventListener('push SIMPLES ===
self.addEventListener('', (event) => {
push', (event) => {
  console.log('[SW] 📨  console.log('[SW] 📨 Événement push Événement push simple simple reçu');
  
  // Pour les notifications non-Firebase
  if (!event.data) return;
 reçu');
  
  // Pour les notifications non-Firebase
  if (!event.data) return;
  
  try  
  try {
    const payload = event.data {
    const payload = event.data.json.json();
    event.waitUntil(();
    event.waitUntil(handleBackgroundhandleBackgroundMessage(payload));
Message(payload));
   } catch ( } catch (error) {
    console.error('[SW] ❌ Ererror) {
    console.error('[SW] ❌ Erreurreur traitement push simple:', error);
 traitement push simple:', error);
  }
  }
});

// === LOG DE});

// === LOG DE D DÉMARRAGEÉMARRAGE ===
console.log('[SW] ✅ Service Worker ===
console.log('[SW] ✅ Service complet chargé avec succès');
 Worker complet chargé avec succès```

## **Fichier `badge');