// background-sync.js - Synchronisation en arrière-plan

class BackgroundSyncManager {
  constructor() {
    this.pendingTasks = [];
    this.isSyncing = false;
    this.init();
  }
  
  init() {
    // Écouter les événements de connexion
    window.addEventListener('online', () => this.processPendingTasks());
    
    // Vérifier périodiquement
    setInterval(() => this.checkForPendingTasks(), 60000); // Toutes les minutes
    
    // Charger les tâches en attente
    this.loadPendingTasks();
  }
  
  async loadPendingTasks() {
    try {
      const tasks = localStorage.getItem('background_sync_tasks');
      if (tasks) {
        this.pendingTasks = JSON.parse(tasks);
        console.log(`📦 ${this.pendingTasks.length} tâche(s) en attente de synchronisation`);
      }
    } catch (error) {
      console.error('Erreur chargement tâches:', error);
    }
  }
  
  savePendingTasks() {
    try {
      localStorage.setItem('background_sync_tasks', JSON.stringify(this.pendingTasks));
    } catch (error) {
      console.error('Erreur sauvegarde tâches:', error);
    }
  }
  
  addTask(type, data) {
    const task = {
      id: Date.now() + Math.random().toString(36).substr(2, 9),
      type,
      data,
      timestamp: Date.now(),
      retries: 0
    };
    
    this.pendingTasks.push(task);
    this.savePendingTasks();
    
    console.log(`➕ Tâche ajoutée: ${type}`);
    
    // Essayer de traiter immédiatement si en ligne
    if (navigator.onLine) {
      this.processPendingTasks();
    }
  }
  
  async processPendingTasks() {
    if (this.isSyncing || this.pendingTasks.length === 0 || !navigator.onLine) {
      return;
    }
    
    this.isSyncing = true;
    
    try {
      console.log(`🔄 Début synchronisation de ${this.pendingTasks.length} tâche(s)`);
      
      const failedTasks = [];
      
      for (const task of this.pendingTasks) {
        try {
          await this.executeTask(task);
          console.log(`✅ Tâche ${task.type} exécutée`);
        } catch (error) {
          console.error(`❌ Erreur tâche ${task.type}:`, error);
          task.retries++;
          
          // Garder la tâche si moins de 3 essais
          if (task.retries < 3) {
            failedTasks.push(task);
          }
        }
        
        // Petit délai entre les tâches
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      
      // Mettre à jour la liste
      this.pendingTasks = failedTasks;
      this.savePendingTasks();
      
      console.log(`✅ Synchronisation terminée. ${failedTasks.length} échec(s)`);
      
    } catch (error) {
      console.error('Erreur synchronisation:', error);
    } finally {
      this.isSyncing = false;
    }
  }
  
  async executeTask(task) {
    switch (task.type) {
      case 'NOTIFICATION_READ':
        // Marquer une notification comme lue
        return this.markNotificationAsRead(task.data);
        
      case 'DATA_SYNC':
        // Synchroniser des données
        return this.syncData(task.data);
        
      case 'NOTIFICATION_SEND':
        // Envoyer une notification
        return this.sendNotification(task.data);
        
      default:
        throw new Error(`Type de tâche inconnu: ${task.type}`);
    }
  }
  
  async markNotificationAsRead(data) {
    // Implémentez la logique pour marquer comme lue
    console.log('Marquer notification comme lue:', data);
  }
  
  async syncData(data) {
    // Implémentez la synchronisation des données
    console.log('Synchronisation données:', data);
  }
  
  async sendNotification(data) {
    // Implémentez l'envoi de notification
    console.log('Envoi notification:', data);
  }
  
  async checkForPendingTasks() {
    if (this.pendingTasks.length > 0 && navigator.onLine) {
      await this.processPendingTasks();
    }
  }
}

// Initialiser le gestionnaire
const backgroundSync = new BackgroundSyncManager();

// Exporter pour utilisation
window.backgroundSync = backgroundSync;