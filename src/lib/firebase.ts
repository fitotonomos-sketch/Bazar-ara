import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  signOut as firebaseSignOut,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_ENABLED } from './firebaseFlag';

export { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_ENABLED };
export {
  isValidVendorUsername,
  normalizeVendorUsername,
} from './vendorHandle';

const app = FIREBASE_ENABLED ? initializeApp(firebaseConfig) : null;

function createResilientFirestore(): Firestore | null {
  if (!app) return null;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

// When Firebase is disabled these stay null and must never be used (all callers are guarded).
export const db = createResilientFirestore() as unknown as Firestore;
export const auth = (FIREBASE_ENABLED && app ? getAuth(app) : null) as unknown as Auth;
export const googleProvider = (FIREBASE_ENABLED
  ? createGoogleProvider()
  : null) as unknown as GoogleAuthProvider;

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as { code?: string; message?: string };
  const code = String(errObj?.code || '').toLowerCase();
  const message = String(errObj?.message || error || '').toLowerCase();
  return (
    code === 'unavailable' ||
    message.includes('the client is offline') ||
    message.includes('could not reach cloud firestore backend') ||
    message.includes('failed to get document because the client is offline')
  );
}

export async function ensureFirestoreNetwork(): Promise<void> {
  if (!FIREBASE_ENABLED) return;
  try {
    await enableNetwork(db);
  } catch {
    // non-blocking
  }
}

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

export async function testConnection(retry = true): Promise<boolean> {
  if (!FIREBASE_ENABLED) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      if (retry) {
        await ensureFirestoreNetwork();
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        return testConnection(false);
      }
      console.warn(
        'Firestore backend is temporarily unreachable from this browser network. Cached data will remain available until connection resumes.'
      );
      return false;
    }
    // permission-denied means we connected to Firestore successfully
    return true;
  }
}

/**
 * Creates a real Firebase Auth Email/Password user for a vendor store admin
 * using a secondary named Firebase app so the Super Admin session is never signed out.
 * Passwords are sent directly to Firebase Auth and are never stored in Firestore.
 */
export async function createVendorAuthUser(
  email: string,
  password: string
): Promise<{ ok: boolean; uid?: string; reason?: string }> {
  if (!FIREBASE_ENABLED) {
    return { ok: false, reason: 'اتصال فایربیس غیرفعال است و ساخت حساب کاربری در دسترس نیست.' };
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password || password.length < 8) {
    return { ok: false, reason: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' };
  }
  const secondaryName = 'vendor-creator-app';
  const secondaryApp =
    getApps().find((a) => a.name === secondaryName) ||
    initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    const uid = cred.user.uid;
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // non-blocking verification send
    }
    await firebaseSignOut(secondaryAuth);
    return {
      ok: true,
      uid,
      reason:
        'حساب کاربری با رمز عبور ساخته شد و لینک تایید ایمیل نیز ارسال گردید (برای ورود با جیمیل تاییدشده نیز بلافاصله فعال است).',
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    try {
      await firebaseSignOut(secondaryAuth);
    } catch {
      // ignore
    }
    if (code === 'auth/email-already-in-use') {
      return {
        ok: true,
        reason: 'این ایمیل قبلاً در Firebase Auth ثبت شده است؛ می‌توانید از دکمه ارسال لینک تغییر رمز استفاده کنید.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        reason:
          'لیست مجاز جیمیل/نام کاربری ذخیره شد. برای فعال‌سازی ورود با رمز عبور، یک‌بار گزینه Email/Password را در کنسول Firebase (بخش Authentication > Sign-in method) فعال کنید.',
      };
    }
    if (code === 'auth/weak-password') {
      return { ok: false, reason: 'رمز عبور انتخاب‌شده ضعیف است. حداقل ۸ کاراکتر ترکیبی وارد کنید.' };
    }
    return {
      ok: false,
      reason: 'ساخت حساب رمز عبور انجام نشد، اما جیمیل و نام کاربری در فهرست مجاز ثبت شدند.',
    };
  }
}

