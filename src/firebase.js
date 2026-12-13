import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, initializeAuth, setPersistence } from 'firebase/auth';
import {
  collection,
  doc,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyDRu5KQUmW9r8FR6_fDwrfJzWjSMzfCdcc',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'bodega-2-6e45e.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'bodega-2-6e45e',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'bodega-2-6e45e.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '870032057145',
  appId: env.VITE_FIREBASE_APP_ID || '1:870032057145:web:333d0c211f9c8c0dcbbee8'
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.authDomain &&
  firebaseConfig.projectId &&
  firebaseConfig.appId
);

const isNewApp = getApps().length === 0;

export const app = isFirebaseConfigured
  ? (isNewApp ? initializeApp(firebaseConfig) : getApp())
  : null;

const createAuth = (firebaseApp) => {
  if (!firebaseApp) return null;
  if (!isNewApp) return getAuth(firebaseApp);
  try {
    return initializeAuth(firebaseApp, {
      persistence: inMemoryPersistence
    });
  } catch {
    return getAuth(firebaseApp);
  }
};

export const auth = createAuth(app);

export const ensureMemoryAuthPersistence = async () => {
  if (!auth) return;
  try {
    await setPersistence(auth, inMemoryPersistence);
  } catch {
    // Persistence is already bound to memory
  }
};

const createFirestore = (firebaseApp) => {
  if (!firebaseApp) return null;
  if (!isNewApp) return getFirestore(firebaseApp);
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    });
  } catch {
    return getFirestore(firebaseApp);
  }
};

export const db = createFirestore(app);

export const getColRef = (colName) => collection(db, colName);
export const getDocRef = (colName, docId) => doc(db, colName, docId);
