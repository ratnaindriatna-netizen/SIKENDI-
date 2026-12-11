/**
 * Statically bundled Google Apps Script & Notification defaults for SIKENDI MHKN.
 *
 * Keeping these non-secret defaults in a TypeScript module guarantees Vercel
 * Serverless Functions (NFT bundler) always include the fallback Web App URL
 * even when dynamic `fs.readFileSync('data/sikendi-sync-config.json')` is not
 * traced into serverless lambdas.
 *
 * Resolution priority on server:
 *   1. Explicit request/env override (`process.env.GAS_WEB_APP_URL`)
 *   2. Runtime writable `data/sikendi-sync-config.json` (Node/Express host)
 *   3. `BUNDLED_SYNC_CONFIG.webAppUrl` (always bundled on Vercel)
 */

export interface BundledSyncDefaults {
  webAppUrl: string;
  spreadsheetId: string;
  spreadsheetName: string;
  driveFolderId: string;
  driveFolderName: string;
  autoSyncOnChange: boolean;
  lastSyncStatus: 'idle' | 'success' | 'error';
}

export const DEFAULT_NOTIFICATION_EMAIL = 'dewi.waruwu@mayapadahospital.com';

export const BUNDLED_SYNC_CONFIG: Readonly<BundledSyncDefaults> = Object.freeze({
  webAppUrl:
    'https://script.google.com/macros/s/AKfycbysmXLiNlGJXjH1J9bbRE-J-2y1AtCuU4odbpo1ugzn32-Vb2PktxqYWoQgHm48f9vf6g/exec',
  spreadsheetId: '',
  spreadsheetName: 'DB_SIKENDI_Mayapada_Hospital_Kuningan',
  driveFolderId: '',
  driveFolderName: 'Arsip_Dokumen_SIKENDI_MHKN',
  autoSyncOnChange: false,
  lastSyncStatus: 'idle',
});

export function resolveBundledGasUrlFallback(): string {
  const fromEnv = (process.env.GAS_WEB_APP_URL ?? '').trim();
  if (fromEnv) return fromEnv;
  return BUNDLED_SYNC_CONFIG.webAppUrl;
}
