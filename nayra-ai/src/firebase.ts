import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { formatGoogleAuthErrorMessage, getGoogleAuthErrorCode } from './googleAuthErrors';

export { getGoogleAuthErrorCode } from './googleAuthErrors';

export function getGoogleAuthErrorMessage(error: unknown): string {
  const pageHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const suppliedHost = error && typeof error === 'object' && 'authHost' in error
    ? (error as { authHost?: unknown }).authHost
    : null;
  const authHost = typeof suppliedHost === 'string' && /^[a-z0-9.-]{1,253}$/i.test(suppliedHost)
    ? suppliedHost
    : pageHost;
  return formatGoogleAuthErrorMessage(error, authHost);
}

export const FIREBASE_PROJECT_ID = 'imagined-vertex-m9brs';
export const SUPER_ADMIN_FIRESTORE_DATABASE_ID =
  'ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303';

const configuredDatabaseId =
  firebaseConfig.firestoreDatabaseId === SUPER_ADMIN_FIRESTORE_DATABASE_ID
    ? firebaseConfig.firestoreDatabaseId
    : SUPER_ADMIN_FIRESTORE_DATABASE_ID;

const app = initializeApp(firebaseConfig);
// CRITICAL: Never fall back to "(default)" Firestore; always bind the named Super Admin DB.
export const db = getFirestore(app, configuredDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function createGoogleAuthError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationTypeValue;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'users', '__healthcheck__'));
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('client is offline')) {
      console.warn('Firebase Firestore unreachable or offline; in-app engine remains active.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export interface BrowserRelayTokens {
  user: User | null;
  idToken: string | null;
  accessToken: string | null;
}

export async function signInWithGoogleForBrowserRelay(): Promise<BrowserRelayTokens> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    return {
      user: cred.user,
      idToken: oauthCred?.idToken || null,
      accessToken: oauthCred?.accessToken || null,
    };
  } catch (err) {
    const code = getGoogleAuthErrorCode(err);
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return { user: null, idToken: null, accessToken: null };
    }
    throw err;
  }
}

export async function completeGoogleRedirectTokens(): Promise<BrowserRelayTokens | null> {
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  const oauthCred = GoogleAuthProvider.credentialFromResult(result);
  return {
    user: result.user,
    idToken: oauthCred?.idToken || null,
    accessToken: oauthCred?.accessToken || null,
  };
}

export async function completeGoogleRedirectSignIn(): Promise<User | null> {
  const res = await completeGoogleRedirectTokens();
  return res?.user || null;
}

export async function signInWithBrowserCallbackUrl(callbackUrl: string): Promise<User | null> {
  const raw = String(callbackUrl || '').trim();
  if (!raw) return null;
  const hashIdx = raw.indexOf('#');
  const queryIdx = raw.indexOf('?');
  const fragmentStr = hashIdx >= 0 ? raw.slice(hashIdx + 1) : '';
  const queryStr = queryIdx >= 0 ? raw.slice(queryIdx + 1, hashIdx >= 0 ? hashIdx : undefined) : '';
  const params = new URLSearchParams(fragmentStr || queryStr);
  const errCode = params.get('error');
  if (errCode) {
    const code = errCode.startsWith('auth/') ? errCode : `auth/${errCode.replace(/^auth\//, '')}`;
    const error = createGoogleAuthError(code, 'Browser Google sign-in returned an error.');
    const authHost = params.get('auth_host');
    if (authHost) Object.assign(error, { authHost });
    throw error;
  }
  const idToken = params.get('id_token');
  const accessToken = params.get('access_token');
  if (!idToken && !accessToken) {
    throw createGoogleAuthError(
      'auth/missing-google-credential',
      'Missing Google credential tokens from browser redirect.',
    );
  }
  const credential = GoogleAuthProvider.credential(idToken || null, accessToken || null);
  const result = await signInWithCredential(auth, credential);
  return result.user;
}

export async function logOut(): Promise<void> {
  await signOut(auth);
}

export async function getFreshIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export { onAuthStateChanged, type User };
