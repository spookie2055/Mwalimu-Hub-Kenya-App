import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreInstance(firebaseApp: FirebaseApp, databaseId: string): Firestore {
  // Prevent transient WebChannel transport errors in proxied/mobile browsers
  try {
    setLogLevel('error');
  } catch {
    // Ignore if unsupported
  }
  try {
    return initializeFirestore(
      firebaseApp,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      databaseId
    );
  } catch {
    return getFirestore(firebaseApp, databaseId);
  }
}

export const db: Firestore = createFirestoreInstance(app, firebaseConfig.firestoreDatabaseId);
export const auth: Auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type FirestoreConnectionState = 'checking' | 'connected' | 'offline' | 'error';

let bootCheckPromise: Promise<FirestoreConnectionState> | null = null;

async function probeFirestoreRest(): Promise<FirestoreConnectionState> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 5000) : null;
  try {
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
      `/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}` +
      `/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    // 200 (found), 404 (not created), or 403 (rules denied) all prove the Firestore backend is reachable.
    if (res.status === 200 || res.status === 404 || res.status === 403) {
      return 'connected';
    }
    return res.status >= 500 ? 'offline' : 'error';
  } catch {
    return 'offline';
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function testConnection(
  force = false,
  useSdkRead = false
): Promise<FirestoreConnectionState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }
  if (bootCheckPromise && !force && !useSdkRead) return bootCheckPromise;
  const promise = (async (): Promise<FirestoreConnectionState> => {
    if (!useSdkRead) {
      return probeFirestoreRest();
    }
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return 'connected';
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('the client is offline')) {
        return 'offline';
      }
      // Permission-denied or not-found confirms server reachability
      if (/offline|unavailable|network|failed to fetch|deadline/i.test(msg)) {
        return 'offline';
      }
      return 'connected';
    }
  })();
  if (!useSdkRead) bootCheckPromise = promise;
  return promise;
}

export async function signInWithGooglePopup(): Promise<UserCredential> {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebaseAuth(): Promise<void> {
  return signOut(auth);
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /quota exceeded/i.test(msg);
}

export function buildFirestoreConsoleUpgradeUrl(): string {
  return `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;
}
