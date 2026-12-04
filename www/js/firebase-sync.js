// Configuration Firebase à renseigner lorsque tu auras créé ton projet gratuit sur Firebase.
// Tant que "apiKey" ou "projectId" est vide, le mode Cloud reste inactif sans bloquer l'app.
const FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// État interne du module Cloud
let firebaseReady = false;
let firebaseAuthInstance = null;
let firestoreDbInstance = null;
let currentCloudUser = null;

/**
 * Vérifie si l'utilisateur a déjà renseigné des clés Firebase valides.
 */
function isFirebaseConfigured() {
  return Boolean(
    FIREBASE_CONFIG &&
    FIREBASE_CONFIG.apiKey &&
    FIREBASE_CONFIG.apiKey.trim() !== "" &&
    FIREBASE_CONFIG.projectId &&
    FIREBASE_CONFIG.projectId.trim() !== ""
  );
}

/**
 * Charge dynamiquement les scripts SDK Firebase (Compat) uniquement si nécessaire
 * et s'il y a une connexion internet disponible.
 */
function loadFirebaseScriptsIfNeeded() {
  return new Promise((resolve, reject) => {
    if (window.firebase && window.firebase.apps) {
      resolve(window.firebase);
      return;
    }

    if (!navigator.onLine) {
      reject(new Error("No internet connection available for cloud sync."));
      return;
    }

    const sdkVersion = "10.12.2";
    const scripts = [
      `https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-app-compat.js`,
      `https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-auth-compat.js`,
      `https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-firestore-compat.js`
    ];

    let index = 0;

    const loadNext = () => {
      if (index >= scripts.length) {
        resolve(window.firebase);
        return;
      }

      const script = document.createElement("script");
      script.src = scripts[index];
      script.async = true;
      script.onload = () => {
        index += 1;
        loadNext();
      };
      script.onerror = () => {
        reject(new Error("Unable to load Firebase SDK scripts."));
      };
      document.head.appendChild(script);
    };

    loadNext();
  });
}

/**
 * Initialise Firebase Auth et Firestore si la configuration est présente.
 */
async function initCloudSync(onAuthChangedCallback = null) {
  if (!isFirebaseConfigured()) {
    firebaseReady = false;
    return { configured: false, user: null };
  }

  try {
    const fb = await loadFirebaseScriptsIfNeeded();
    if (!fb.apps.length) {
      fb.initializeApp(FIREBASE_CONFIG);
    }

    firebaseAuthInstance = fb.auth();
    firestoreDbInstance = fb.firestore();
    firebaseReady = true;

    firebaseAuthInstance.onAuthStateChanged((user) => {
      currentCloudUser = user || null;
      if (typeof onAuthChangedCallback === "function") {
        onAuthChangedCallback(currentCloudUser);
      }
    });

    return { configured: true, user: firebaseAuthInstance.currentUser };
  } catch (error) {
    console.warn("Cloud init skipped or failed:", error.message);
    return { configured: isFirebaseConfigured(), user: null, error: error.message };
  }
}

/**
 * Connecte ou crée un compte utilisateur par e-mail et mot de passe sur Firebase.
 */
async function signInOrRegisterWithEmail(email, password) {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured yet in www/js/firebase-sync.js.");
  }

  await initCloudSync();
  if (!firebaseReady || !firebaseAuthInstance) {
    throw new Error("Firebase authentication is unavailable.");
  }

  const cleanEmail = String(email || "").trim();
  const cleanPassword = String(password || "");

  if (!cleanEmail || cleanPassword.length < 6) {
    throw new Error("Enter a valid email and a password of at least 6 characters.");
  }

  try {
    const credential = await firebaseAuthInstance.signInWithEmailAndPassword(
      cleanEmail,
      cleanPassword
    );
    currentCloudUser = credential.user;
    return currentCloudUser;
  } catch (signInError) {
    // Si le compte n'existe pas encore, tente de le créer automatiquement
    if (signInError.code === "auth/user-not-found" || signInError.code === "auth/invalid-credential") {
      try {
        const created = await firebaseAuthInstance.createUserWithEmailAndPassword(
          cleanEmail,
          cleanPassword
        );
        currentCloudUser = created.user;
        return currentCloudUser;
      } catch (createError) {
        throw createError;
      }
    }
    throw signInError;
  }
}

/**
 * Déconnecte l'utilisateur de sa session Cloud.
 */
async function signOutCloud() {
  if (firebaseAuthInstance && currentCloudUser) {
    await firebaseAuthInstance.signOut();
    currentCloudUser = null;
  }
}

/**
 * Sauvegarde l'ensemble du registre local (IndexedDB) dans Firestore sous l'UID de l'utilisateur.
 */
async function backupRegisterToCloud() {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase configuration is not set yet.");
  }

  await initCloudSync();
  if (!currentCloudUser || !firestoreDbInstance) {
    throw new Error("Please sign in to your cloud account first.");
  }

  const payload = await exportFullBackupData();
  const docRef = firestoreDbInstance
    .collection("juwayote_registers")
    .doc(currentCloudUser.uid);

  await docRef.set({
    userEmail: currentCloudUser.email || "",
    cloudUpdatedAt: new Date().toISOString(),
    backupData: payload
  });

  return {
    savedAt: new Date().toISOString(),
    expensesCount: payload.expenses.length
  };
}

/**
 * Récupère la sauvegarde Cloud associée au compte connecté et la restaure
 * dans la base IndexedDB locale (pratique pour récupérer son registre sur un autre appareil).
 */
async function restoreRegisterFromCloud(importMode = "replace") {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase configuration is not set yet.");
  }

  await initCloudSync();
  if (!currentCloudUser || !firestoreDbInstance) {
    throw new Error("Please sign in to your cloud account first.");
  }

  const docRef = firestoreDbInstance
    .collection("juwayote_registers")
    .doc(currentCloudUser.uid);

  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    throw new Error("No cloud backup found for this account.");
  }

  const docData = snapshot.data();
  if (!docData || !docData.backupData) {
    throw new Error("Cloud backup payload is empty.");
  }

  await importFullBackupData(docData.backupData, importMode);
  return {
    restoredAt: new Date().toISOString(),
    cloudUpdatedAt: docData.cloudUpdatedAt || null
  };
}