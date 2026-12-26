import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

let cachedApp: App | null = null;

export function isFirebaseConfigured(): boolean {
  if (process.env.STORAGE_BACKEND === 'local') return false;
  if (process.env.FIRESTORE_EMULATOR_HOST) return true;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) return true;
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
  );
}

export function getFirebaseApp(): App {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedApp = existing[0];
    return cachedApp;
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    let raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY.trim();
    if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
      raw = raw.slice(1, -1).trim();
    }
    const parsed = JSON.parse(raw) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (typeof parsed.private_key === 'string') {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    cachedApp = initializeApp({
      credential: cert(parsed as unknown as ServiceAccount),
    });
    return cachedApp;
  }

  if (
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  ) {
    const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
    cachedApp = initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey,
      }),
    });
    return cachedApp;
  }

  if (process.env.FIRESTORE_EMULATOR_HOST) {
    cachedApp = initializeApp({
      projectId: process.env.FIREBASE_PROJECT_ID || 'amdari-crm-dev',
    });
    return cachedApp;
  }

  throw new Error('Firebase Admin is not configured for Amdari CRM.');
}

export function getAdminFirestore(): Firestore {
  return getFirestore(getFirebaseApp());
}
