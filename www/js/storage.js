// Nom de la base de données locale IndexedDB pour Juwayote
const DB_NAME = "juwayote_db";
// Version du schéma IndexedDB (à incrémenter si la structure des stores change)
const DB_VERSION = 1;

// Noms des magasins d'objets (object stores) dans IndexedDB
const STORES = {
  SETTINGS: "app_settings",   // Configuration initiale, profil, taux de change et état d'onboarding
  ENTITIES: "entities",       // Personnes physiques ou entités qui prennent ou dépensent l'argent
  MOTIFS: "motifs",           // Motifs de dépenses enregistrés
  EXPENSES: "expenses"        // Historique complet des sorties d'argent (CDF et USD)
};

// Valeurs par défaut de configuration au tout premier lancement
const DEFAULT_SETTINGS = {
  id: "main_config",
  registerName: "Juwayote Register",
  ownerName: "",
  onboardingCompleted: false,
  exchangeRateCdfPerUsd: null, // Taux optionnel : combien de CDF pour 1 USD
  updatedAt: new Date().toISOString()
};

// Instance partagée de la connexion IndexedDB
let dbInstance = null;

/**
 * Ouvre et initialise la base de données locale IndexedDB.
 * Permet un stockage large (jusqu'à 1 Go ou plus selon l'espace disponible sur l'appareil).
 */
function openDatabase() {
  return new Promise((resolve, reject) => {
    // Réutilise la connexion ouverte si elle existe déjà
    if (dbInstance) {
      resolve(dbInstance);
      return;
    }

    // Vérifie que IndexedDB est disponible dans l'environnement
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is not supported on this device."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    // Création ou mise à jour de la structure lors du premier lancement ou d'une nouvelle version
    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      // Store de configuration de l'application (nom du registre, onboarding, taux, etc.)
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: "id" });
      }

      // Store des personnes physiques ou entités
      if (!db.objectStoreNames.contains(STORES.ENTITIES)) {
        const entityStore = db.createObjectStore(STORES.ENTITIES, { keyPath: "id" });
        entityStore.createIndex("by_name", "name", { unique: false });
      }

      // Store des motifs de dépenses
      if (!db.objectStoreNames.contains(STORES.MOTIFS)) {
        const motifStore = db.createObjectStore(STORES.MOTIFS, { keyPath: "id" });
        motifStore.createIndex("by_label", "label", { unique: false });
      }

      // Store des dépenses (sorties d'argent)
      if (!db.objectStoreNames.contains(STORES.EXPENSES)) {
        const expenseStore = db.createObjectStore(STORES.EXPENSES, { keyPath: "id" });
        expenseStore.createIndex("by_date", "date", { unique: false });
        expenseStore.createIndex("by_entity", "entityId", { unique: false });
        expenseStore.createIndex("by_currency", "currency", { unique: false });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = event.target.result;
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      reject(event.target.error || new Error("Failed to open IndexedDB."));
    };
  });
}

/**
 * Demande au navigateur / WebView de marquer le stockage comme persistant
 * afin de réduire le risque de suppression automatique des données locales.
 */
async function requestPersistentStorage() {
  if (navigator.storage && typeof navigator.storage.persist === "function") {
    try {
      const isPersisted = await navigator.storage.persist();
      return isPersisted;
    } catch (error) {
      console.warn("Persistent storage request failed:", error);
      return false;
    }
  }
  return false;
}

/**
 * Récupère une estimation de l'espace local utilisé et disponible (en octets).
 */
async function getStorageQuotaInfo() {
  if (navigator.storage && typeof navigator.storage.estimate === "function") {
    try {
      const estimate = await navigator.storage.estimate();
      return {
        usageBytes: estimate.usage || 0,
        quotaBytes: estimate.quota || 0
      };
    } catch (error) {
      console.warn("Storage quota estimate failed:", error);
    }
  }
  return { usageBytes: 0, quotaBytes: 0 };
}

/**
 * Formate un nombre d'octets en unité lisible (Mo / Go).
 */
function formatBytes(bytes) {
  if (!bytes || bytes <= 0) {
    return "0 MB";
  }
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 1024) {
    return `${(megabytes / 1024).toFixed(2)} GB`;
  }
  return `${megabytes.toFixed(2)} MB`;
}

/**
 * Génère un identifiant unique simple et fiable pour les enregistrements locaux.
 */
function generateId(prefix = "item") {
  const randomPart = Math.random().toString(36).substring(2, 8);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

/**
 * Nettoie et standardise un libellé texte pour éviter les doublons évidents.
 */
function normalizeLabel(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

/**
 * Récupère la configuration de l'application depuis IndexedDB.
 * Crée la configuration par défaut si aucune n'existe encore.
 */
async function getSettings() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SETTINGS, "readonly");
    const store = tx.objectStore(STORES.SETTINGS);
    const request = store.get(DEFAULT_SETTINGS.id);

    request.onsuccess = async () => {
      if (request.result) {
        resolve({ ...DEFAULT_SETTINGS, ...request.result });
      } else {
        const initialSettings = { ...DEFAULT_SETTINGS };
        await saveSettings(initialSettings);
        resolve(initialSettings);
      }
    };

    request.onerror = () => reject(request.error);
  });
}

/**
 * Enregistre ou met à jour la configuration de l'application dans IndexedDB.
 */
async function saveSettings(partialSettings) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SETTINGS, "readwrite");
    const store = tx.objectStore(STORES.SETTINGS);

    const getReq = store.get(DEFAULT_SETTINGS.id);
    getReq.onsuccess = () => {
      const current = getReq.result || { ...DEFAULT_SETTINGS };
      const updated = {
        ...current,
        ...partialSettings,
        id: DEFAULT_SETTINGS.id,
        updatedAt: new Date().toISOString()
      };
      const putReq = store.put(updated);
      putReq.onsuccess = () => resolve(updated);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

/**
 * Récupère tous les enregistrements d'un store IndexedDB.
 */
async function getAllFromStore(storeName) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Récupère la liste des entités / personnes physiques triées par nom.
 */
async function getEntities() {
  const entities = await getAllFromStore(STORES.ENTITIES);
  return entities.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
}

/**
 * Ajoute une nouvelle entité / personne physique dans IndexedDB.
 */
async function addEntity(name) {
  const cleanName = normalizeLabel(name);
  if (!cleanName) {
    throw new Error("Entity name is required.");
  }

  const existing = await getEntities();
  const duplicate = existing.find(
    (item) => item.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    return duplicate;
  }

  const newEntity = {
    id: generateId("entity"),
    name: cleanName,
    createdAt: new Date().toISOString()
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.ENTITIES, "readwrite");
    const store = tx.objectStore(STORES.ENTITIES);
    const request = store.add(newEntity);
    request.onsuccess = () => resolve(newEntity);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Supprime une entité par son identifiant.
 */
async function deleteEntity(entityId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.ENTITIES, "readwrite");
    const request = tx.objectStore(STORES.ENTITIES).delete(entityId);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Récupère la liste des motifs triés par libellé.
 */
async function getMotifs() {
  const motifs = await getAllFromStore(STORES.MOTIFS);
  return motifs.sort((a, b) => a.label.localeCompare(b.label, "fr", { sensitivity: "base" }));
}

/**
 * Ajoute un motif dans IndexedDB s'il n'existe pas déjà.
 */
async function addMotif(label) {
  const cleanLabel = normalizeLabel(label);
  if (!cleanLabel) {
    throw new Error("Motif label is required.");
  }

  const existing = await getMotifs();
  const duplicate = existing.find(
    (item) => item.label.toLowerCase() === cleanLabel.toLowerCase()
  );
  if (duplicate) {
    return duplicate;
  }

  const newMotif = {
    id: generateId("motif"),
    label: cleanLabel,
    createdAt: new Date().toISOString()
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MOTIFS, "readwrite");
    const request = tx.objectStore(STORES.MOTIFS).add(newMotif);
    request.onsuccess = () => resolve(newMotif);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Supprime un motif par son identifiant.
 */
async function deleteMotif(motifId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MOTIFS, "readwrite");
    const request = tx.objectStore(STORES.MOTIFS).delete(motifId);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Enregistre la configuration initiale complète lors de l'onboarding
 * (nom du registre, titulaire, entités initiales et motifs initiaux) dans IndexedDB.
 */
async function completeInitialOnboarding({ registerName, ownerName, entityNames, motifLabels }) {
  const cleanRegister = normalizeLabel(registerName) || "Juwayote Register";
  const cleanOwner = normalizeLabel(ownerName);

  // Ajoute les entités initiales
  for (const rawName of entityNames || []) {
    const parts = String(rawName).split(",");
    for (const part of parts) {
      if (normalizeLabel(part)) {
        await addEntity(part);
      }
    }
  }

  // Ajoute les motifs initiaux
  for (const rawLabel of motifLabels || []) {
    const parts = String(rawLabel).split(",");
    for (const part of parts) {
      if (normalizeLabel(part)) {
        await addMotif(part);
      }
    }
  }

  // Marque l'onboarding comme terminé dans le store de configuration
  return saveSettings({
    registerName: cleanRegister,
    ownerName: cleanOwner,
    onboardingCompleted: true
  });
}

/**
 * Enregistre une nouvelle dépense (sortie d'argent) dans IndexedDB.
 * Si un motif personnalisé est saisi et que saveCustomAsMotif est vrai, l'ajoute aussi aux motifs.
 */
async function addExpense({
  amount,
  currency,
  entityId,
  entityName,
  motifId,
  motifLabel,
  customMotif,
  saveCustomAsMotif,
  date,
  note
}) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error("Amount must be a positive number.");
  }

  const normalizedCurrency = currency === "USD" ? "USD" : "CDF";
  const cleanCustomMotif = normalizeLabel(customMotif);
  let finalMotifLabel = normalizeLabel(motifLabel);
  let finalMotifId = motifId || "";

  // Gestion d'un motif personnalisé saisi à la volée
  if (cleanCustomMotif) {
    finalMotifLabel = cleanCustomMotif;
    finalMotifId = "custom";
    if (saveCustomAsMotif) {
      const savedMotif = await addMotif(cleanCustomMotif);
      finalMotifId = savedMotif.id;
      finalMotifLabel = savedMotif.label;
    }
  }

  if (!finalMotifLabel) {
    throw new Error("A motif or custom motif is required.");
  }

  const cleanEntityName = normalizeLabel(entityName);
  if (!cleanEntityName) {
    throw new Error("An entity or person is required.");
  }

  const expenseRecord = {
    id: generateId("exp"),
    amount: numericAmount,
    currency: normalizedCurrency,
    entityId: entityId || "",
    entityName: cleanEntityName,
    motifId: finalMotifId,
    motifLabel: finalMotifLabel,
    note: normalizeLabel(note),
    date: date || new Date().toISOString().slice(0, 10), // Format YYYY-MM-DD
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.EXPENSES, "readwrite");
    const request = tx.objectStore(STORES.EXPENSES).add(expenseRecord);
    request.onsuccess = () => resolve(expenseRecord);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Récupère toutes les dépenses triées de la plus récente à la plus ancienne.
 */
async function getAllExpenses() {
  const expenses = await getAllFromStore(STORES.EXPENSES);
  return expenses.sort((a, b) => {
    if (a.date !== b.date) {
      return b.date.localeCompare(a.date);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/**
 * Supprime une dépense par son identifiant.
 */
async function deleteExpense(expenseId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.EXPENSES, "readwrite");
    const request = tx.objectStore(STORES.EXPENSES).delete(expenseId);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Filtre les dépenses selon un mode de période :
 * - "month" : filtre sur le mois "YYYY-MM"
 * - "custom" : filtre entre startDate et endDate ("YYYY-MM-DD")
 * - "all" : retourne toutes les dépenses
 */
function filterExpensesByPeriod(expenses, periodConfig) {
  const mode = (periodConfig && periodConfig.mode) || "month";

  if (mode === "all") {
    return [...expenses];
  }

  if (mode === "custom") {
    const start = periodConfig.startDate || "";
    const end = periodConfig.endDate || "";
    return expenses.filter((item) => {
      if (start && item.date < start) return false;
      if (end && item.date > end) return false;
      return true;
    });
  }

  // Mode mensuel par défaut ("YYYY-MM")
  const targetMonth = (periodConfig && periodConfig.month) || new Date().toISOString().slice(0, 7);
  return expenses.filter((item) => String(item.date || "").startsWith(targetMonth));
}

/**
 * Calcule les totaux globaux, les totaux par entité et les classements
 * (par entité et par motif) pour une liste de dépenses filtrée.
 */
function buildReportSummary(expenses, exchangeRateCdfPerUsd = null) {
  let totalCdf = 0;
  let totalUsd = 0;

  const entityMap = new Map();
  const motifMap = new Map();

  for (const item of expenses) {
    const amount = Number(item.amount) || 0;
    const isUsd = item.currency === "USD";

    if (isUsd) {
      totalUsd += amount;
    } else {
      totalCdf += amount;
    }

    // Agrégation par entité / personne physique
    const entityKey = (item.entityName || "Unknown").toLowerCase();
    if (!entityMap.has(entityKey)) {
      entityMap.set(entityKey, {
        name: item.entityName || "Unknown",
        cdf: 0,
        usd: 0,
        count: 0,
        estimatedCdf: 0
      });
    }
    const entityEntry = entityMap.get(entityKey);
    if (isUsd) {
      entityEntry.usd += amount;
    } else {
      entityEntry.cdf += amount;
    }
    entityEntry.count += 1;

    // Agrégation par motif
    const motifKey = (item.motifLabel || "Other").toLowerCase();
    if (!motifMap.has(motifKey)) {
      motifMap.set(motifKey, {
        label: item.motifLabel || "Other",
        cdf: 0,
        usd: 0,
        count: 0,
        estimatedCdf: 0
      });
    }
    const motifEntry = motifMap.get(motifKey);
    if (isUsd) {
      motifEntry.usd += amount;
    } else {
      motifEntry.cdf += amount;
    }
    motifEntry.count += 1;
  }

  const rate = Number(exchangeRateCdfPerUsd) > 0 ? Number(exchangeRateCdfPerUsd) : null;

  // Calcule une valeur combinée en CDF si un taux de change est renseigné, sinon priorité CDF puis USD
  const computeScore = (entry) => {
    if (rate) {
      return entry.cdf + entry.usd * rate;
    }
    return entry.cdf > 0 ? entry.cdf : entry.usd * 2800;
  };

  const entityRanking = Array.from(entityMap.values())
    .map((entry) => ({
      ...entry,
      estimatedCdf: rate ? entry.cdf + entry.usd * rate : null,
      score: computeScore(entry)
    }))
    .sort((a, b) => b.score - a.score);

  const motifRanking = Array.from(motifMap.values())
    .map((entry) => ({
      ...entry,
      estimatedCdf: rate ? entry.cdf + entry.usd * rate : null,
      score: computeScore(entry)
    }))
    .sort((a, b) => b.score - a.score);

  const combinedEstimatedCdf = rate ? totalCdf + totalUsd * rate : null;

  return {
    totalCdf,
    totalUsd,
    combinedEstimatedCdf,
    transactionCount: expenses.length,
    entityRanking,
    motifRanking
  };
}

/**
 * Exporte l'intégralité de la base IndexedDB (configuration, entités, motifs, dépenses)
 * sous forme d'objet JSON prêt à être téléchargé en fichier local.
 */
async function exportFullBackupData() {
  const [settings, entities, motifs, expenses] = await Promise.all([
    getSettings(),
    getEntities(),
    getMotifs(),
    getAllExpenses()
  ]);

  return {
    app: "Juwayote",
    version: DB_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    entities,
    motifs,
    expenses
  };
}

/**
 * Importe une sauvegarde JSON complète dans IndexedDB (remplace ou fusionne proprement).
 */
async function importFullBackupData(backupData, mode = "merge") {
  if (!backupData || typeof backupData !== "object") {
    throw new Error("Invalid backup data format.");
  }

  const db = await openDatabase();

  if (mode === "replace") {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(
        [STORES.ENTITIES, STORES.MOTIFS, STORES.EXPENSES],
        "readwrite"
      );
      tx.objectStore(STORES.ENTITIES).clear();
      tx.objectStore(STORES.MOTIFS).clear();
      tx.objectStore(STORES.EXPENSES).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  if (backupData.settings) {
    await saveSettings({
      ...backupData.settings,
      onboardingCompleted: true
    });
  }

  for (const entity of backupData.entities || []) {
    if (entity && entity.name) {
      await addEntity(entity.name);
    }
  }

  for (const motif of backupData.motifs || []) {
    if (motif && motif.label) {
      await addMotif(motif.label);
    }
  }

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.EXPENSES, "readwrite");
    const store = tx.objectStore(STORES.EXPENSES);
    for (const expense of backupData.expenses || []) {
      if (expense && expense.id) {
        store.put({
          ...expense,
          amount: Number(expense.amount) || 0,
          currency: expense.currency === "USD" ? "USD" : "CDF"
        });
      }
    }
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });

  return true;
}