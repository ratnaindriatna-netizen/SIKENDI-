import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  HospitalDocument,
  HospitalUnit,
  UnitMasterEntry,
  UserAccount,
  UserPositionLevel,
  UserRole,
} from './types/qr';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAPPED_ADMIN_EMAIL = 'ratna.indriatna@gmail.com';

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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'rec'): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const str = typeof val === 'string' ? val.trim() : fallback;
  return str.slice(0, maxLen);
}

function clampStringList(list: unknown, maxItems: number, maxItemLen = 80): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, maxItemLen))
    )
  ).slice(0, maxItems);
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export async function signInWithFirebaseGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth);
  }
}

function mapDocToUserAccount(id: string, data: Record<string, unknown>): UserAccount {
  const role = (typeof data.role === 'string' ? data.role : 'kanit') as UserRole;
  const positionLevel = (
    typeof data.positionLevel === 'string'
      ? data.positionLevel
      : role === 'kadep'
      ? 'kadept'
      : role
  ) as UserPositionLevel;
  return {
    id,
    name: clampString(data.name, 120, 'Pengguna SIKENDI'),
    email: clampString(data.email, 160, '').toLowerCase(),
    password: '',
    role,
    positionLevel,
    title: clampString(data.title, 120, 'Staf MHKN'),
    unit: clampString(data.unit, 80, 'QR') as HospitalUnit,
    managedUnits: Array.isArray(data.managedUnits)
      ? clampStringList(data.managedUnits, 40)
      : undefined,
    active: data.active !== false,
    createdAt: clampString(data.createdDate, 32, new Date().toISOString().slice(0, 10)),
  };
}

export interface FirebasePortalIdentityResult {
  ok: boolean;
  user?: UserAccount;
  isAdmin?: boolean;
  errorCode?: string;
  error?: string;
}

/**
 * Resolves a verified Firebase Google user against Firestore `/admins` and `/portal_accounts`,
 * and binds their `/staff_directory/{uid}` record so role-scoped Firestore queries succeed.
 */
export async function resolveFirebasePortalIdentity(
  fbUser: FirebaseUser
): Promise<FirebasePortalIdentityResult> {
  const email = (fbUser.email ?? '').trim().toLowerCase();
  if (!email || !fbUser.emailVerified) {
    return {
      ok: false,
      errorCode: 'EMAIL_NOT_VERIFIED',
      error: 'Email Google Anda belum terverifikasi. Gunakan akun Google resmi yang terverifikasi.',
    };
  }

  let isAdminUser = isBootstrappedAdminEmail(email);
  if (!isAdminUser) {
    const adminPath = `admins/${fbUser.uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
      isAdminUser = adminSnap.exists();
    } catch {
      isAdminUser = false;
    }
  }

  // Look up matching account in portal_accounts scoped strictly by verified email
  const accountsPath = 'portal_accounts';
  let matchedAccount: UserAccount | null = null;
  try {
    const q = query(collection(db, accountsPath), where('email', '==', email), limit(5));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const firstDoc = snap.docs[0];
      matchedAccount = mapDocToUserAccount(firstDoc.id, firstDoc.data());
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, accountsPath);
  }

  if (matchedAccount) {
    if (!matchedAccount.active) {
      return {
        ok: false,
        errorCode: 'ACCOUNT_INACTIVE',
        error: 'Akun Anda sedang dinonaktifkan oleh Admin QR.',
      };
    }

    // Bind /staff_directory/{uid} verified against portal_accounts/{accountId}
    const staffPath = `staff_directory/${fbUser.uid}`;
    try {
      const staffRef = doc(db, 'staff_directory', fbUser.uid);
      const existingStaff = await getDoc(staffRef);
      if (existingStaff.exists()) {
        await updateDoc(staffRef, {
          accountId: matchedAccount.id,
          role: matchedAccount.role,
          unit: matchedAccount.unit,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(staffRef, {
          uid: fbUser.uid,
          accountId: matchedAccount.id,
          role: matchedAccount.role,
          unit: matchedAccount.unit,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, staffPath);
    }

    return {
      ok: true,
      user: matchedAccount,
      isAdmin: isAdminUser || matchedAccount.role === 'admin_qr',
    };
  }

  // Bootstrapped Admin QR auto-provisions their own official Admin QR record in Firestore
  if (isAdminUser) {
    const accountId = sanitizeFirestoreId(`usr_admin_${fbUser.uid.slice(0, 12)}`);
    const displayName = clampString(fbUser.displayName, 120, 'Admin QR MHKN');
    const createdDate = new Date().toISOString().slice(0, 10);
    const adminAccount: UserAccount = {
      id: accountId,
      name: displayName,
      email,
      password: '',
      role: 'admin_qr',
      positionLevel: 'admin_qr',
      title: 'Admin Departemen Quality & Risk',
      unit: 'QR',
      active: true,
      createdAt: createdDate,
    };

    try {
      await setDoc(doc(db, 'portal_accounts', accountId), {
        id: accountId,
        name: adminAccount.name,
        email: adminAccount.email,
        role: adminAccount.role,
        positionLevel: adminAccount.positionLevel,
        title: adminAccount.title,
        unit: adminAccount.unit,
        active: true,
        createdByUid: fbUser.uid,
        createdDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `portal_accounts/${accountId}`);
    }

    try {
      const staffRef = doc(db, 'staff_directory', fbUser.uid);
      const existingStaff = await getDoc(staffRef);
      if (existingStaff.exists()) {
        await updateDoc(staffRef, {
          accountId,
          role: 'admin_qr',
          unit: 'QR',
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(staffRef, {
          uid: fbUser.uid,
          accountId,
          role: 'admin_qr',
          unit: 'QR',
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staff_directory/${fbUser.uid}`);
    }

    return {
      ok: true,
      user: adminAccount,
      isAdmin: true,
    };
  }

  return {
    ok: false,
    errorCode: 'EMAIL_NOT_FOUND',
    error: `Email Google (${email}) belum terdaftar di Daftar Akun SIKENDI. Minta Admin QR menambahkan email tersebut terlebih dahulu.`,
  };
}

export async function listFirestoreAccounts(): Promise<UserAccount[]> {
  if (!auth.currentUser) return [];
  const path = 'portal_accounts';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs.map((d) => mapDocToUserAccount(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFirestoreAccount(account: UserAccount): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const accountId = sanitizeFirestoreId(account.id, 'usr');
  const docPath = `portal_accounts/${accountId}`;
  const ref = doc(db, 'portal_accounts', accountId);
  const managedUnits =
    account.role === 'kadep' || account.role === 'kadiv'
      ? clampStringList(
          account.managedUnits && account.managedUnits.length > 0
            ? account.managedUnits
            : [account.unit],
          40
        )
      : undefined;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const patch: Record<string, unknown> = {
        name: clampString(account.name, 120, 'Pengguna'),
        email: clampString(account.email, 160, '').toLowerCase(),
        role: account.role,
        positionLevel: account.positionLevel,
        title: clampString(account.title, 120, 'Staf MHKN'),
        unit: clampString(account.unit, 80, 'QR'),
        active: Boolean(account.active),
        updatedAt: serverTimestamp(),
      };
      if (managedUnits) {
        patch.managedUnits = managedUnits;
      }
      await updateDoc(ref, patch);
    } else {
      const payload: Record<string, unknown> = {
        id: accountId,
        name: clampString(account.name, 120, 'Pengguna'),
        email: clampString(account.email, 160, '').toLowerCase(),
        role: account.role,
        positionLevel: account.positionLevel,
        title: clampString(account.title, 120, 'Staf MHKN'),
        unit: clampString(account.unit, 80, 'QR'),
        active: Boolean(account.active),
        createdByUid: uid,
        createdDate: clampString(account.createdAt, 32, new Date().toISOString().slice(0, 10)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (managedUnits) {
        payload.managedUnits = managedUnits;
      }
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteFirestoreAccount(accountId: string): Promise<void> {
  if (!auth.currentUser) return;
  const safeId = sanitizeFirestoreId(accountId, 'usr');
  const docPath = `portal_accounts/${safeId}`;
  try {
    await deleteDoc(doc(db, 'portal_accounts', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function listFirestoreUnits(isAdminUser: boolean): Promise<UnitMasterEntry[]> {
  if (!auth.currentUser) return [];
  const path = 'portal_units';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: clampString(data.name, 80, d.id),
        code: clampString(data.code, 24, 'UNIT'),
        division: typeof data.division === 'string' && data.division ? data.division : undefined,
        active: data.active !== false,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFirestoreUnit(unit: UnitMasterEntry): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeFirestoreId(unit.id, 'unit');
  const docPath = `portal_units/${safeId}`;
  const ref = doc(db, 'portal_units', safeId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const patch: Record<string, unknown> = {
        name: clampString(unit.name, 80, safeId),
        code: clampString(unit.code, 24, 'UNIT'),
        active: Boolean(unit.active),
        updatedAt: serverTimestamp(),
      };
      if (unit.division) {
        patch.division = clampString(unit.division, 120);
      }
      await updateDoc(ref, patch);
    } else {
      const payload: Record<string, unknown> = {
        id: safeId,
        name: clampString(unit.name, 80, safeId),
        code: clampString(unit.code, 24, 'UNIT'),
        active: Boolean(unit.active),
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (unit.division) {
        payload.division = clampString(unit.division, 120);
      }
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function listFirestoreDocuments(
  isAdminUser: boolean
): Promise<Partial<HospitalDocument>[]> {
  if (!auth.currentUser) return [];
  const path = 'portal_documents';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('visibility', '==', 'hospital_staff'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        docNumber: clampString(data.docNumber, 120, 'DRAFT'),
        sequenceNumber: typeof data.sequenceNumber === 'number' ? data.sequenceNumber : 0,
        title: clampString(data.title, 240, 'Dokumen'),
        category: data.category as HospitalDocument['category'],
        unit: clampString(data.unit, 80, 'QR') as HospitalUnit,
        version: clampString(data.version, 32, 'v1.0'),
        inputType: (data.inputType || 'upload') as HospitalDocument['inputType'],
        description: clampString(data.description, 2000, ''),
        tags: clampStringList(data.tags, 25),
        stage: data.stage as HospitalDocument['stage'],
        workflowSubStatus:
          typeof data.workflowSubStatus === 'string'
            ? (data.workflowSubStatus as HospitalDocument['workflowSubStatus'])
            : undefined,
        createdBy: clampString(data.createdBy, 120, 'Staf MHKN'),
        effectiveDate: clampString(data.effectiveDate, 32, ''),
        expiryDate: clampString(data.expiryDate, 32, ''),
        createdAt: clampString(data.createdAtDate, 32, ''),
        lastReviewedAt: clampString(data.lastReviewedAt, 32, ''),
        distributed: Boolean(data.distributed),
        socialized: Boolean(data.socialized),
        wordFileName: typeof data.wordFileName === 'string' ? data.wordFileName : undefined,
        pdfFileName: typeof data.pdfFileName === 'string' ? data.pdfFileName : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFirestoreDocumentMetadata(
  docItem: HospitalDocument,
  isAdminUser: boolean
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeFirestoreId(docItem.id, 'doc');
  const docPath = `portal_documents/${safeId}`;
  const ref = doc(db, 'portal_documents', safeId);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const patch: Record<string, unknown> = {
        title: clampString(docItem.title, 240, 'Dokumen'),
        description: clampString(docItem.description, 2000, ''),
        tags: clampStringList(docItem.tags, 25),
        version: clampString(docItem.version, 32, 'v1.0'),
        stage: docItem.stage,
        effectiveDate: clampString(docItem.effectiveDate, 32, ''),
        expiryDate: clampString(docItem.expiryDate, 32, ''),
        updatedAt: serverTimestamp(),
      };
      if (docItem.workflowSubStatus) {
        patch.workflowSubStatus = clampString(docItem.workflowSubStatus, 80);
      }
      if (docItem.wordFileName) {
        patch.wordFileName = clampString(docItem.wordFileName, 240);
      }
      if (docItem.pdfFileName) {
        patch.pdfFileName = clampString(docItem.pdfFileName, 240);
      }
      if (isAdminUser) {
        patch.docNumber = clampString(docItem.docNumber, 120, 'DRAFT');
        patch.sequenceNumber = Math.max(0, Math.min(999999, Number(docItem.sequenceNumber || 0)));
        patch.category = docItem.category;
        patch.unit = clampString(docItem.unit, 80, 'QR');
        patch.inputType = docItem.inputType || 'upload';
        patch.visibility = 'hospital_staff';
        patch.lastReviewedAt = clampString(docItem.lastReviewedAt, 32, '');
        patch.distributed = Boolean(docItem.distributed);
        patch.socialized = Boolean(docItem.socialized);
      }
      await updateDoc(ref, patch);
    } else {
      const payload: Record<string, unknown> = {
        id: safeId,
        docNumber: clampString(docItem.docNumber, 120, 'DRAFT'),
        sequenceNumber: Math.max(0, Math.min(999999, Number(docItem.sequenceNumber || 0))),
        title: clampString(docItem.title, 240, 'Dokumen'),
        category: docItem.category,
        unit: clampString(docItem.unit, 80, 'QR'),
        version: clampString(docItem.version, 32, 'v1.0'),
        inputType: docItem.inputType || 'upload',
        description: clampString(docItem.description, 2000, ''),
        tags: clampStringList(docItem.tags, 25),
        stage: docItem.stage,
        visibility: 'hospital_staff',
        createdBy: clampString(docItem.createdBy, 120, 'Staf MHKN'),
        ownerUid: uid,
        effectiveDate: clampString(docItem.effectiveDate, 32, ''),
        expiryDate: clampString(docItem.expiryDate, 32, ''),
        createdAtDate: clampString(docItem.createdAt, 32, new Date().toISOString().slice(0, 10)),
        lastReviewedAt: clampString(docItem.lastReviewedAt, 32, ''),
        distributed: Boolean(docItem.distributed),
        socialized: Boolean(docItem.socialized),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (docItem.workflowSubStatus) {
        payload.workflowSubStatus = clampString(docItem.workflowSubStatus, 80);
      }
      if (docItem.wordFileName) {
        payload.wordFileName = clampString(docItem.wordFileName, 240);
      }
      if (docItem.pdfFileName) {
        payload.pdfFileName = clampString(docItem.pdfFileName, 240);
      }
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
