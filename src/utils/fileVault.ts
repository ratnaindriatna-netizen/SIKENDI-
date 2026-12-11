/**
 * Persistent IndexedDB File Vault for QR Portal – Mayapada Hospital Kuningan (MHKN)
 * Stores uploaded Word/PDF files, pre-CC & post-CC binaries, and the official CC reference image
 * across page reloads without hitting localStorage ~5MB quota limits.
 * Falls back cleanly to an in-memory Map in non-browser / Node test environments.
 */

const DB_NAME = 'mhkn_qr_file_vault_v1';
const DB_VERSION = 1;
const STORE_FILES = 'files';

export interface VaultBinaryRecord {
  key: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
  updatedAt: string;
}

const memoryFallback = new Map<string, VaultBinaryRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Gagal membuka IndexedDB File Vault.'));
  });
}

export async function putVaultFile(record: VaultBinaryRecord): Promise<void> {
  memoryFallback.set(record.key, record);
  if (!hasIndexedDb()) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Keep in-memory copy if IndexedDB is restricted in iframe private mode
  }
}

export async function getVaultFile(key: string): Promise<VaultBinaryRecord | null> {
  if (memoryFallback.has(key)) {
    return memoryFallback.get(key) ?? null;
  }
  if (!hasIndexedDb()) return null;
  try {
    const db = await openVaultDb();
    const result = await new Promise<VaultBinaryRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).get(key);
      req.onsuccess = () => resolve((req.result as VaultBinaryRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (result) {
      memoryFallback.set(key, result);
    }
    return result;
  } catch {
    return null;
  }
}

export async function deleteVaultFile(key: string): Promise<void> {
  memoryFallback.delete(key);
  if (!hasIndexedDb()) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export const OFFICIAL_CC_ASSET_KEY = 'official_cc_stamp_reference';
export const OFFICIAL_UC_ASSET_KEY = 'official_uc_stamp_reference';

export function buildDocFileVaultKey(
  docId: string,
  slot:
    | 'draft_word'
    | 'draft_pdf'
    | 'signed_pdf'
    | 'final_word'
    | 'pre_cc_word'
    | 'pre_cc_pdf'
    | 'post_cc_word'
    | 'post_cc_pdf'
): string {
  return `doc_${docId}_${slot}`;
}

export function buildRevisionVaultKey(docId: string, revId: string, kind: 'word' | 'pdf'): string {
  return `doc_${docId}_rev_${revId}_${kind}`;
}

export function buildUmandNotulenVaultKey(umandId: string): string {
  return `uman_${umandId}_notulen_pdf`;
}

export function buildUmandEvidenceVaultKey(
  umandId: string,
  category: string,
  fileId: string
): string {
  return `uman_${umandId}_${category}_${fileId}`;
}

export function buildUmandPaketVaultKey(umandId: string): string {
  return `uman_${umandId}_paket_pdf`;
}

export function buildPokjaFileVaultKey(pokjaCode: string, fileId: string): string {
  return `pokja_${pokjaCode}_${fileId}`;
}

export async function saveOfficialCcAsset(record: Omit<VaultBinaryRecord, 'key'>): Promise<void> {
  await putVaultFile({
    ...record,
    key: OFFICIAL_CC_ASSET_KEY,
  });
}

export async function loadOfficialCcAssetFromVault(): Promise<VaultBinaryRecord | null> {
  return getVaultFile(OFFICIAL_CC_ASSET_KEY);
}

export async function clearOfficialCcAssetFromVault(): Promise<void> {
  await deleteVaultFile(OFFICIAL_CC_ASSET_KEY);
}

export async function saveOfficialUcAsset(record: Omit<VaultBinaryRecord, 'key'>): Promise<void> {
  await putVaultFile({
    ...record,
    key: OFFICIAL_UC_ASSET_KEY,
  });
}

export async function loadOfficialUcAssetFromVault(): Promise<VaultBinaryRecord | null> {
  return getVaultFile(OFFICIAL_UC_ASSET_KEY);
}

export async function clearOfficialUcAssetFromVault(): Promise<void> {
  await deleteVaultFile(OFFICIAL_UC_ASSET_KEY);
}
