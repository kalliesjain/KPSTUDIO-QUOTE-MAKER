import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { 
  initializeFirestore, 
  getFirestore, 
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  setLogLevel,
  Firestore 
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

// Silence non-error internal Firestore SDK notifications (such as WebStorage heartbeats)
setLogLevel('error');

// Initialize Firebase App instance
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Authentication
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Firestore safely with persistent cache or fallback to memory cache
const dbId = firebaseConfig.firestoreDatabaseId || '(default)';

function initFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    }, dbId);
  } catch (err) {
    try {
      return initializeFirestore(app, {
        localCache: memoryLocalCache()
      }, dbId);
    } catch (_) {
      return getFirestore(app, dbId);
    }
  }
}

export const db = initFirestoreInstance();

// Initialize Firebase Storage
const bucketUrl = firebaseConfig.storageBucket 
  ? (firebaseConfig.storageBucket.startsWith('gs://') ? firebaseConfig.storageBucket : `gs://${firebaseConfig.storageBucket}`)
  : `gs://${firebaseConfig.projectId}.appspot.com`;

export const storage = getStorage(app, bucketUrl);
// Set retry timeout limits so network or permission failures fail fast (<8s) instead of stalling for minutes
storage.maxUploadRetryTime = 8000;
storage.maxOperationRetryTime = 8000;

export default app;
