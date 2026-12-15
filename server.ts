import 'dotenv/config';
import express from 'express';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  INCOMPLETE_REVIEW_ERROR_MESSAGE,
  validateDocumentForReview,
  validateRevisionHistorySubmissionPolicy,
  type DocumentReviewCandidate,
} from './src/utils/submissionValidation.ts';
import type { DocumentCategory, UserRole } from './src/types/qr.ts';
import {
  ServerAccountStore,
  type LegacyImportCandidate,
} from './src/server/accountStore.ts';
import {
  clearSessionCookie,
  getClientIp,
  requireAdminQrSession,
  requireAuthenticatedSession,
  setNoStoreSecurityHeaders,
  setSessionCookie,
} from './src/server/httpAuth.ts';
import { BUNDLED_SYNC_CONFIG } from './src/config/bundledSyncConfig.ts';
import {
  dispatchZimbraNotificationEmail,
  getEmailTransportStatus,
  type EmailNotificationCategory,
  type EmailNotificationItemSummary,
} from './src/server/emailNotifier.ts';

const VALID_ROLES = new Set<UserRole>(['admin_qr', 'kanit', 'kadep', 'kadiv', 'direktur']);
const VALID_CATEGORIES = new Set<DocumentCategory>([
  'Kebijakan',
  'Pedoman',
  'Panduan',
  'SPO',
  'SK',
  'Program Kerja',
  'Laporan Evaluasi',
]);
const SUBMITTABLE_STAGES = new Set(['draft', 'kadep_review', 'kadiv_review']);

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedSofficePath: string | null | undefined;
async function findSofficeBinary(): Promise<string | null> {
  if (cachedSofficePath !== undefined) return cachedSofficePath;
  for (const candidate of ['soffice', 'libreoffice', '/usr/bin/soffice', '/usr/bin/libreoffice']) {
    try {
      await execFileAsync(candidate, ['--version'], { timeout: 3000 });
      cachedSofficePath = candidate;
      return candidate;
    } catch {
      // try next
    }
  }
  cachedSofficePath = null;
  return null;
}

const isDevelopment = process.env.NODE_ENV === 'development';
const hasBuiltDist = fs.existsSync(path.resolve(__dirname, 'dist', 'index.html'));
const isProduction = process.env.NODE_ENV === 'production' || (!isDevelopment && hasBuiltDist);

function resolvePort(): number {
  const portIdx = process.argv.indexOf('--port');
  if (portIdx !== -1 && process.argv[portIdx + 1]) {
    const cliPort = Number(process.argv[portIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) {
      return cliPort;
    }
  }
  if (!isProduction) {
    const envPort = Number(process.env.PORT);
    if (Number.isFinite(envPort) && envPort > 0 && envPort !== 8080) {
      return envPort;
    }
    return 3000;
  }
  return Number(process.env.PORT || 3000);
}

function resolveHost(): string {
  const hostIdx = process.argv.indexOf('--host');
  if (hostIdx !== -1 && process.argv[hostIdx + 1]) {
    return process.argv[hostIdx + 1];
  }
  return '0.0.0.0';
}

const PORT = resolvePort();
const HOST = resolveHost();

const ALLOWED_GAS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

function validateAppsScriptUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'URL Google Apps Script wajib menggunakan protokol HTTPS.' };
    }
    if (!ALLOWED_GAS_HOSTS.has(parsed.hostname)) {
      return {
        ok: false,
        error:
          'Host URL tidak diizinkan. Hanya URL resmi Google Apps Script (https://script.google.com/macros/s/.../exec) yang diterima.',
      };
    }
    return { ok: true, url: parsed };
  } catch {
    return { ok: false, error: 'Format URL Google Apps Script tidak valid.' };
  }
}

interface CompactDoc {
  id: string;
  docNumber: string;
  title: string;
  category: string;
  unit: string;
  description: string;
  tags?: string[];
  status?: string;
  spoSummary?: string;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '18mb' }));

  const accountStore = new ServerAccountStore({
    accountsFilePath: path.join(path.resolve(__dirname, 'data'), 'sikendi-accounts.json'),
    isReadOnlyRuntime: process.env.VERCEL === '1',
    getGasWebAppUrl: () => readPersistedSyncConfig().webAppUrl,
    getGasSyncSecret: () => (process.env.GAS_SYNC_SECRET ?? '').trim(),
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/server-time', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const now = new Date();
    res.json({
      ok: true,
      utcIso: now.toISOString(),
      epochMs: now.getTime(),
      timeZone: 'Asia/Jakarta',
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const result = await accountStore.authenticate({
      email: req.body?.email,
      password: req.body?.password,
      selectedRole: req.body?.selectedRole,
      clientKey: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    setSessionCookie(req, res, result.token);
    return res.status(200).json({
      ok: true,
      user: result.user,
      token: result.token,
      storage: result.storage,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    setNoStoreSecurityHeaders(res);
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAuthenticatedSession(req, res, accountStore);
    if (!claims) return;
    const user = await accountStore.getPublicAccountById(claims.sub, false);
    if (!user) {
      return res.status(401).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        error: 'Akun tidak ditemukan.',
      });
    }
    return res.json({
      ok: true,
      user,
      token: claims.rawToken,
      storage: accountStore.getStorageStatus(),
    });
  });

  app.get('/api/accounts', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const accounts = await accountStore.listPublicAccounts(true);
    return res.json({
      ok: true,
      accounts,
      storage: accountStore.getStorageStatus(),
    });
  });

  app.post('/api/accounts', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const result = await accountStore.createAccount({
      name: req.body?.name,
      email: req.body?.email,
      password: req.body?.password,
      role: req.body?.role,
      positionLevel: req.body?.positionLevel,
      title: req.body?.title,
      unit: req.body?.unit,
      managedUnits: req.body?.managedUnits,
      createdAt: req.body?.createdAt,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    return res.status(201).json({
      ok: true,
      user: result.user,
      accounts: result.accounts,
      storage: result.storage,
    });
  });

  app.patch('/api/accounts/:id', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim().slice(0, 80) : '';
    const result = await accountStore.updateAccount(targetId, claims.sub, {
      name: req.body?.name,
      email: req.body?.email,
      role: req.body?.role,
      positionLevel: req.body?.positionLevel,
      title: req.body?.title,
      unit: req.body?.unit,
      managedUnits: req.body?.managedUnits,
      active: req.body?.active,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    return res.json({
      ok: true,
      user: result.user,
      accounts: result.accounts,
      storage: result.storage,
    });
  });

  app.post('/api/accounts/:id/reset-password', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim().slice(0, 80) : '';
    const result = await accountStore.resetPassword(targetId, req.body?.newPassword);
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    return res.json({ ok: true, user: result.user, storage: result.storage });
  });

  app.delete('/api/accounts/:id', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const targetId = typeof req.params.id === 'string' ? req.params.id.trim().slice(0, 80) : '';
    const result = await accountStore.deleteAccount(targetId, claims.sub);
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    return res.json({ ok: true, accounts: result.accounts, storage: result.storage });
  });

  app.post('/api/accounts/import-local', async (req, res) => {
    setNoStoreSecurityHeaders(res);
    const claims = await requireAdminQrSession(req, res, accountStore);
    if (!claims) return;
    const rawList = Array.isArray(req.body?.accounts)
      ? (req.body.accounts as LegacyImportCandidate[])
      : [];
    const result = await accountStore.importLegacyAccounts(rawList);
    if (!result.ok) {
      return res.status(result.status).json({
        ok: false,
        errorCode: result.errorCode,
        error: result.error,
      });
    }
    return res.json({
      ok: true,
      importedCount: result.importedCount,
      accounts: result.accounts,
      storage: result.storage,
    });
  });

  app.post('/api/documents/validate-submission', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const actor = req.body?.actor;
    const rawDoc = req.body?.document;
    const isNewSubmission = Boolean(req.body?.isNewSubmission);

    if (!actor || typeof actor !== 'object') {
      return res.status(401).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'Sesi pengguna tidak valid. Silakan masuk kembali sebelum mengajukan review.',
        missingFields: [],
      });
    }

    const actorRole = typeof actor.role === 'string' ? (actor.role.trim() as UserRole) : null;
    const actorActive = actor.active !== false;
    const actorUnit = typeof actor.unit === 'string' ? actor.unit.trim() : '';
    const actorManagedUnits = Array.isArray(actor.managedUnits)
      ? actor.managedUnits.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    if (!actorActive || !actorRole || !VALID_ROLES.has(actorRole)) {
      return res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_ACTOR',
        message: 'Akun pengguna tidak aktif atau tidak memiliki kewenangan mengajukan review dokumen.',
        missingFields: [],
      });
    }

    if (actorRole === 'direktur') {
      return res.status(403).json({
        ok: false,
        errorCode: 'DIREKTUR_READONLY',
        message: 'Akun Direktur hanya memiliki akses lihat dan unduh',
        missingFields: [],
      });
    }

    if (!rawDoc || typeof rawDoc !== 'object') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        message: 'Data dokumen tidak valid.',
        missingFields: [],
      });
    }

    const category =
      typeof rawDoc.category === 'string' ? (rawDoc.category.trim() as DocumentCategory) : null;
    if (!category || !VALID_CATEGORIES.has(category)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_CATEGORY',
        message: 'Jenis dokumen tidak valid.',
        missingFields: [],
      });
    }

    const docUnit = typeof rawDoc.unit === 'string' ? rawDoc.unit.trim() : '';
    if (docUnit && actorRole !== 'admin_qr') {
      const allowedUnits =
        actorRole === 'kadep' || actorRole === 'kadiv'
          ? new Set([actorUnit, ...actorManagedUnits].filter(Boolean).map((u) => u.toLowerCase()))
          : new Set([actorUnit].filter(Boolean).map((u) => u.toLowerCase()));
      if (!allowedUnits.has(docUnit.toLowerCase())) {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_UNIT',
          message: `Akun Anda tidak memiliki kewenangan mengajukan dokumen milik Unit ${docUnit}.`,
          missingFields: [],
        });
      }
    }

    const stage = typeof rawDoc.stage === 'string' ? rawDoc.stage.trim() : 'draft';
    if (!isNewSubmission && !SUBMITTABLE_STAGES.has(stage)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_STAGE',
        message: 'Status dokumen saat ini tidak dapat diajukan kembali ke tahap review.',
        missingFields: [],
      });
    }

    const candidate: DocumentReviewCandidate = {
      id: typeof rawDoc.id === 'string' ? rawDoc.id : undefined,
      category,
      title: typeof rawDoc.title === 'string' ? rawDoc.title : '',
      unit: docUnit,
      docNumber: typeof rawDoc.docNumber === 'string' ? rawDoc.docNumber : '',
      stage,
      picInputName: typeof rawDoc.picInputName === 'string' ? rawDoc.picInputName : '',
      createdBy: typeof rawDoc.createdBy === 'string' ? rawDoc.createdBy : '',
      programPicName: typeof rawDoc.programPicName === 'string' ? rawDoc.programPicName : '',
      documentDate: typeof rawDoc.documentDate === 'string' ? rawDoc.documentDate : '',
      effectiveDate: typeof rawDoc.effectiveDate === 'string' ? rawDoc.effectiveDate : '',
      wordFileName: typeof rawDoc.wordFileName === 'string' ? rawDoc.wordFileName : '',
      pdfFileName: typeof rawDoc.pdfFileName === 'string' ? rawDoc.pdfFileName : '',
      tags: Array.isArray(rawDoc.tags) ? rawDoc.tags : undefined,
      kebijakanData:
        rawDoc.kebijakanData && typeof rawDoc.kebijakanData === 'object'
          ? rawDoc.kebijakanData
          : undefined,
      spoData: rawDoc.spoData && typeof rawDoc.spoData === 'object' ? rawDoc.spoData : undefined,
    };

    const incomingRevRows =
      candidate.spoData?.revisionHistory ?? candidate.kebijakanData?.revisionHistory;
    const existingRevRows = Array.isArray(req.body?.existingRevisionHistory)
      ? (req.body.existingRevisionHistory as Array<{ id?: string; docNumber?: string }>)
      : undefined;
    const revPolicy = validateRevisionHistorySubmissionPolicy({
      actorRole,
      isNewSubmission,
      incomingRows: incomingRevRows,
      existingRows: existingRevRows,
    });
    if (!revPolicy.ok) {
      return res.status(403).json({
        ok: false,
        errorCode: revPolicy.errorCode,
        message: revPolicy.message,
        missingFields: [],
      });
    }

    const validation = validateDocumentForReview(candidate);
    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INCOMPLETE_REQUIRED_FIELDS',
        message: validation.message || INCOMPLETE_REVIEW_ERROR_MESSAGE,
        missingFields: validation.missingFields,
      });
    }

    return res.status(200).json({
      ok: true,
      validatedAt: new Date().toISOString(),
    });
  });

  app.post('/api/convert/word-to-pdf', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
    const lower = fileName.toLowerCase();

    if (!fileName || (!lower.endsWith('.docx') && !lower.endsWith('.doc'))) {
      return res.status(400).json({
        ok: false,
        fallbackAllowed: false,
        error: 'Format file tidak valid. Hanya file Microsoft Word (.docx atau .doc) yang dapat dikonversi.',
      });
    }

    if (!fileBase64) {
      return res.status(400).json({
        ok: false,
        fallbackAllowed: false,
        error: 'Data file Word kosong.',
      });
    }

    const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const rawBuffer = Buffer.from(cleanB64, 'base64');
    if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > 10 * 1024 * 1024) {
      return res.status(400).json({
        ok: false,
        fallbackAllowed: false,
        error: 'Ukuran file Word tidak valid atau melebihi batas maksimal 10 MB.',
      });
    }

    const soffice = await findSofficeBinary();
    if (!soffice) {
      return res.status(200).json({
        ok: false,
        engine: 'unavailable',
        fallbackAllowed: true,
        reason: 'Konverter LibreOffice server belum terpasang pada lingkungan hosting ini.',
      });
    }

    const jobId = crypto.randomUUID();
    const tmpDir = path.join(os.tmpdir(), `mhkn-w2p-${jobId}`);
    const profileDir = path.join(os.tmpdir(), `mhkn-lo-${jobId}`);
    const ext = lower.endsWith('.doc') ? '.doc' : '.docx';
    const inputPath = path.join(tmpDir, `input${ext}`);
    const outputPath = path.join(tmpDir, 'input.pdf');

    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      fs.mkdirSync(profileDir, { recursive: true });
      fs.writeFileSync(inputPath, rawBuffer);

      await execFileAsync(
        soffice,
        [
          '--headless',
          '--nologo',
          '--nodefault',
          '--nofirststartwizard',
          `-env:UserInstallation=file://${profileDir}`,
          '--convert-to',
          'pdf:writer_pdf_Export',
          '--outdir',
          tmpDir,
          inputPath,
        ],
        { timeout: 30_000 }
      );

      if (!fs.existsSync(outputPath)) {
        return res.status(502).json({
          ok: false,
          engine: 'libreoffice',
          fallbackAllowed: false,
          error: 'Konverter server tidak menghasilkan file PDF. Silakan coba lagi.',
        });
      }

      const pdfBytes = fs.readFileSync(outputPath);
      const parsedPdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const pageCount = parsedPdf.getPageCount();
      if (pageCount <= 0) {
        return res.status(502).json({
          ok: false,
          engine: 'libreoffice',
          fallbackAllowed: false,
          error: 'Hasil konversi PDF tidak memiliki halaman.',
        });
      }

      return res.json({
        ok: true,
        engine: 'libreoffice',
        pdfBase64: pdfBytes.toString('base64'),
        pageCount,
        fidelity: 'native',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Konversi Word ke PDF di server gagal.';
      return res.status(502).json({
        ok: false,
        engine: 'libreoffice',
        fallbackAllowed: false,
        error: msg,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  });

  const FORBIDDEN_PII_KEYS = new Set([
    'password',
    'passwordHash',
    'passwordSalt',
    'no_rm',
    'nomor_rm',
    'nik',
    'ktp',
    'nama_pasien',
    'patientName',
    'patientId',
    'diagnosa',
    'diagnosis',
    'rekam_medis',
  ]);

  const scrubSensitiveFields = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map((item) => scrubSensitiveFields(item));
    if (value && typeof value === 'object') {
      const clean: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_PII_KEYS.has(key)) continue;
        clean[key] = scrubSensitiveFields(val);
      }
      return clean;
    }
    return value;
  };

  interface PersistedSyncConfig {
    webAppUrl: string;
    spreadsheetId: string;
    spreadsheetName: string;
    driveFolderId: string;
    driveFolderName: string;
    autoSyncOnChange: boolean;
    lastSyncedAt?: string;
    lastSyncStatus: 'idle' | 'success' | 'error';
    lastSyncMessage?: string;
    lastSpreadsheetUrl?: string;
    lastDriveFolderUrl?: string;
    updatedAt?: string;
    updatedBy?: string;
  }

  const SYNC_CONFIG_DIR = path.resolve(__dirname, 'data');
  const SYNC_CONFIG_FILE = path.join(SYNC_CONFIG_DIR, 'sikendi-sync-config.json');

  const DEFAULT_SERVER_SYNC_CONFIG: PersistedSyncConfig = {
    webAppUrl: (process.env.GAS_WEB_APP_URL ?? '').trim() || BUNDLED_SYNC_CONFIG.webAppUrl,
    spreadsheetId: (process.env.GAS_SPREADSHEET_ID ?? '').trim() || BUNDLED_SYNC_CONFIG.spreadsheetId,
    spreadsheetName: BUNDLED_SYNC_CONFIG.spreadsheetName,
    driveFolderId: (process.env.GAS_DRIVE_FOLDER_ID ?? '').trim() || BUNDLED_SYNC_CONFIG.driveFolderId,
    driveFolderName: BUNDLED_SYNC_CONFIG.driveFolderName,
    autoSyncOnChange: BUNDLED_SYNC_CONFIG.autoSyncOnChange,
    lastSyncStatus: 'idle',
  };

  const readPersistedSyncConfig = (): PersistedSyncConfig => {
    try {
      if (fs.existsSync(SYNC_CONFIG_FILE)) {
        const raw = fs.readFileSync(SYNC_CONFIG_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedSyncConfig>;
        return {
          ...DEFAULT_SERVER_SYNC_CONFIG,
          ...parsed,
          webAppUrl:
            typeof parsed.webAppUrl === 'string'
              ? parsed.webAppUrl.trim()
              : DEFAULT_SERVER_SYNC_CONFIG.webAppUrl,
          spreadsheetId:
            typeof parsed.spreadsheetId === 'string'
              ? parsed.spreadsheetId.trim()
              : DEFAULT_SERVER_SYNC_CONFIG.spreadsheetId,
          spreadsheetName:
            typeof parsed.spreadsheetName === 'string' && parsed.spreadsheetName.trim()
              ? parsed.spreadsheetName.trim()
              : DEFAULT_SERVER_SYNC_CONFIG.spreadsheetName,
          driveFolderId:
            typeof parsed.driveFolderId === 'string'
              ? parsed.driveFolderId.trim()
              : DEFAULT_SERVER_SYNC_CONFIG.driveFolderId,
          driveFolderName:
            typeof parsed.driveFolderName === 'string' && parsed.driveFolderName.trim()
              ? parsed.driveFolderName.trim()
              : DEFAULT_SERVER_SYNC_CONFIG.driveFolderName,
          autoSyncOnChange: Boolean(parsed.autoSyncOnChange),
          lastSyncStatus:
            parsed.lastSyncStatus === 'success' || parsed.lastSyncStatus === 'error'
              ? parsed.lastSyncStatus
              : 'idle',
        };
      }
    } catch {
      // Fallback to defaults if config file is missing or unreadable
    }
    return { ...DEFAULT_SERVER_SYNC_CONFIG };
  };

  const writePersistedSyncConfig = (next: PersistedSyncConfig): PersistedSyncConfig => {
    fs.mkdirSync(SYNC_CONFIG_DIR, { recursive: true });
    fs.writeFileSync(SYNC_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
    return next;
  };

  app.get('/api/sync-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const config = readPersistedSyncConfig();
    return res.json({ ok: true, config });
  });

  app.post('/api/sync-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const actorRole = typeof req.body?.actorRole === 'string' ? req.body.actorRole.trim() : '';
    if (actorRole !== 'admin_qr') {
      return res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_ROLE',
        error: 'Akses ditolak. Hanya Admin QR yang dapat menyimpan konfigurasi sinkronisasi database.',
      });
    }

    const rawUrl = typeof req.body?.webAppUrl === 'string' ? req.body.webAppUrl.trim() : '';
    if (rawUrl) {
      const validated = validateAppsScriptUrl(rawUrl);
      if (!validated.ok) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_URL',
          error: validated.error,
        });
      }
    }

    const current = readPersistedSyncConfig();
    const cleanId = (val: unknown, max = 120): string =>
      typeof val === 'string' ? val.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, max) : '';

    const nextConfig: PersistedSyncConfig = {
      ...current,
      webAppUrl: rawUrl,
      spreadsheetId:
        typeof req.body?.spreadsheetId === 'string'
          ? cleanId(req.body.spreadsheetId)
          : current.spreadsheetId,
      spreadsheetName:
        typeof req.body?.spreadsheetName === 'string' && req.body.spreadsheetName.trim()
          ? req.body.spreadsheetName.trim().slice(0, 120)
          : current.spreadsheetName,
      driveFolderId:
        typeof req.body?.driveFolderId === 'string'
          ? cleanId(req.body.driveFolderId)
          : current.driveFolderId,
      driveFolderName:
        typeof req.body?.driveFolderName === 'string' && req.body.driveFolderName.trim()
          ? req.body.driveFolderName.trim().slice(0, 120)
          : current.driveFolderName,
      autoSyncOnChange:
        typeof req.body?.autoSyncOnChange === 'boolean'
          ? req.body.autoSyncOnChange
          : current.autoSyncOnChange,
      updatedAt: new Date().toISOString(),
      updatedBy:
        typeof req.body?.actorName === 'string' && req.body.actorName.trim()
          ? req.body.actorName.trim().slice(0, 120)
          : 'Admin QR',
    };

    try {
      const saved = writePersistedSyncConfig(nextConfig);
      return res.json({ ok: true, config: saved });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi ke server.';
      return res.status(500).json({
        ok: false,
        errorCode: 'CONFIG_WRITE_ERROR',
        error: msg,
      });
    }
  });

  const VALID_EMAIL_CATEGORIES = new Set<EmailNotificationCategory>([
    'expired',
    'near_expired',
    'perlu_review',
    'dokumen_masuk',
    'waiting_approval',
    'dikembalikan',
    'disetujui',
    'digest',
    'test',
  ]);

  app.get('/api/notifications/email/status', (_req, res) => {
    setNoStoreSecurityHeaders(res);
    const persisted = readPersistedSyncConfig();
    return res.json({
      ok: true,
      status: getEmailTransportStatus(persisted.webAppUrl),
    });
  });

  app.post('/api/gas-sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const actorRole = typeof req.body?.actorRole === 'string' ? req.body.actorRole.trim() : '';
    const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
    const persisted = readPersistedSyncConfig();
    const requestedUrl =
      typeof req.body?.webAppUrl === 'string' && req.body.webAppUrl.trim()
        ? req.body.webAppUrl.trim()
        : persisted.webAppUrl || (process.env.GAS_WEB_APP_URL ?? '').trim() || BUNDLED_SYNC_CONFIG.webAppUrl;

    if (action === 'email_status') {
      if (!VALID_ROLES.has(actorRole as UserRole)) {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_ROLE',
          error: 'Akses ditolak. Peran pengguna tidak valid.',
        });
      }
      return res.status(200).json({
        ok: true,
        status: getEmailTransportStatus(requestedUrl),
      });
    }

    if (action === 'send_email') {
      if (!VALID_ROLES.has(actorRole as UserRole)) {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_ROLE',
          error: 'Akses pengiriman notifikasi email ditolak. Peran pengguna tidak valid.',
        });
      }
      const emailBody =
        req.body?.email && typeof req.body.email === 'object'
          ? (req.body.email as Record<string, unknown>)
          : {};
      const rawCategory =
        typeof emailBody.category === 'string' ? emailBody.category.trim() : 'digest';
      const category: EmailNotificationCategory = VALID_EMAIL_CATEGORIES.has(
        rawCategory as EmailNotificationCategory
      )
        ? (rawCategory as EmailNotificationCategory)
        : 'digest';
      const items: EmailNotificationItemSummary[] = Array.isArray(emailBody.items)
        ? emailBody.items
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .slice(0, 20)
            .map((item) => ({
              docNumber: typeof item.docNumber === 'string' ? item.docNumber : undefined,
              docTitle: typeof item.docTitle === 'string' ? item.docTitle : 'Dokumen Regulasi MHKN',
              unit: typeof item.unit === 'string' ? item.unit : undefined,
              categoryLabel: typeof item.categoryLabel === 'string' ? item.categoryLabel : undefined,
              statusLabel: typeof item.statusLabel === 'string' ? item.statusLabel : undefined,
              actorName: typeof item.actorName === 'string' ? item.actorName : undefined,
              detail: typeof item.detail === 'string' ? item.detail : undefined,
            }))
        : [];

      const result = await dispatchZimbraNotificationEmail({
        to: typeof emailBody.to === 'string' ? emailBody.to : undefined,
        category,
        subject: typeof emailBody.subject === 'string' ? emailBody.subject : undefined,
        headline:
          typeof emailBody.headline === 'string' && emailBody.headline.trim()
            ? emailBody.headline
            : 'Notifikasi Dokumen SiKENDI MHKN',
        summaryText:
          typeof emailBody.summaryText === 'string' && emailBody.summaryText.trim()
            ? emailBody.summaryText
            : 'Terdapat pembaruan status dokumen pada SiKENDI Mayapada Hospital Kuningan.',
        actorName: typeof req.body?.actorName === 'string' ? req.body.actorName.slice(0, 120) : undefined,
        actorRole,
        actorUnit: typeof req.body?.actorUnit === 'string' ? req.body.actorUnit.slice(0, 60) : undefined,
        items,
        portalUrl: typeof emailBody.portalUrl === 'string' ? emailBody.portalUrl : undefined,
        gasWebAppUrl: requestedUrl,
        clientIp: getClientIp(req),
      });

      return res
        .status(result.ok ? 200 : result.errorCode === 'RATE_LIMITED' ? 429 : 502)
        .json(result);
    }

    if (actorRole !== 'admin_qr') {
      return res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_ROLE',
        error: 'Akses ditolak. Sinkronisasi database Google Sheets hanya diizinkan untuk peran Admin QR.',
      });
    }

    if (action !== 'test' && action !== 'push' && action !== 'pull') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ACTION',
        error: 'Parameter aksi sinkronisasi tidak valid.',
      });
    }

    if (!requestedUrl) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MISSING_URL',
        error: 'Web App URL Google Apps Script belum diisi atau disimpan.',
      });
    }

    const validated = validateAppsScriptUrl(requestedUrl);
    if (!validated.ok) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_URL',
        error: validated.error,
      });
    }

    const spreadsheetId =
      typeof req.body?.spreadsheetId === 'string' && req.body.spreadsheetId.trim()
        ? req.body.spreadsheetId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120)
        : persisted.spreadsheetId;
    const driveFolderId =
      typeof req.body?.driveFolderId === 'string' && req.body.driveFolderId.trim()
        ? req.body.driveFolderId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120)
        : persisted.driveFolderId;
    const spreadsheetName =
      typeof req.body?.spreadsheetName === 'string' && req.body.spreadsheetName.trim()
        ? req.body.spreadsheetName.trim().slice(0, 120)
        : persisted.spreadsheetName;
    const driveFolderName =
      typeof req.body?.driveFolderName === 'string' && req.body.driveFolderName.trim()
        ? req.body.driveFolderName.trim().slice(0, 120)
        : persisted.driveFolderName;

    try {
      const serverSecret = (process.env.GAS_SYNC_SECRET ?? '').trim();
      const bodyPayload = {
        action,
        actorName: typeof req.body?.actorName === 'string' ? req.body.actorName.slice(0, 120) : 'Admin QR',
        actorRole: 'admin_qr',
        actorUnit: typeof req.body?.actorUnit === 'string' ? req.body.actorUnit.slice(0, 60) : 'QR',
        secret: serverSecret || undefined,
        spreadsheetId: spreadsheetId || undefined,
        spreadsheetName,
        driveFolderId: driveFolderId || undefined,
        driveFolderName,
        data: action === 'push' ? scrubSensitiveFields(req.body?.data ?? {}) : undefined,
      };

      const upstream = await fetch(validated.url.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        redirect: 'follow',
      });

      const text = await upstream.text();
      try {
        const parsed = JSON.parse(text);
        const nowIso = new Date().toISOString();
        try {
          writePersistedSyncConfig({
            ...persisted,
            webAppUrl: requestedUrl,
            spreadsheetId,
            spreadsheetName:
              typeof parsed.spreadsheetName === 'string' && parsed.spreadsheetName.trim()
                ? parsed.spreadsheetName.trim()
                : spreadsheetName,
            driveFolderId,
            driveFolderName:
              typeof parsed.driveFolderName === 'string' && parsed.driveFolderName.trim()
                ? parsed.driveFolderName.trim()
                : driveFolderName,
            lastSyncedAt: nowIso,
            lastSyncStatus: upstream.ok && parsed.ok ? 'success' : 'error',
            lastSyncMessage:
              typeof parsed.message === 'string'
                ? parsed.message
                : typeof parsed.error === 'string'
                ? parsed.error
                : undefined,
            lastSpreadsheetUrl:
              typeof parsed.spreadsheetUrl === 'string' && parsed.spreadsheetUrl.trim()
                ? parsed.spreadsheetUrl.trim()
                : persisted.lastSpreadsheetUrl,
            lastDriveFolderUrl:
              typeof parsed.driveFolderUrl === 'string' && parsed.driveFolderUrl.trim()
                ? parsed.driveFolderUrl.trim()
                : persisted.lastDriveFolderUrl,
          });
        } catch {
          // Non-fatal if metadata write fails
        }
        return res.status(upstream.ok ? 200 : 502).json(parsed);
      } catch {
        return res.status(502).json({
          ok: false,
          errorCode: 'UPSTREAM_NON_JSON',
          error:
            'Respon Google Apps Script bukan JSON valid. Pastikan Web App sudah di-deploy dengan akses "Anyone" dan kode Code.gs terbaru.',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.';
      return res.status(502).json({
        ok: false,
        errorCode: 'UPSTREAM_NETWORK_ERROR',
        error: msg,
      });
    }
  });

  app.post('/api/smart-search', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 400) : '';
    const documents = Array.isArray(req.body?.documents)
      ? (req.body.documents as CompactDoc[])
      : [];

    if (!query) {
      return res.status(400).json({ error: 'Kata kunci insiden wajib diisi.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
      return res.status(200).json({
        mode: 'fallback',
        reason: 'GEMINI_API_KEY belum dikonfigurasi di server.',
      });
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const docCatalog = documents.slice(0, 60).map((d) => ({
        id: d.id,
        docNumber: d.docNumber,
        title: d.title,
        category: d.category,
        unit: d.unit,
        description: d.description,
        tags: d.tags ?? [],
        spoSummary: typeof d.spoSummary === 'string' ? d.spoSummary.slice(0, 600) : undefined,
      }));
      const validIds = new Set(docCatalog.map((d) => d.id));

      const prompt = [
        `Skenario / Insiden Lapangan Rumah Sakit: "${query}"`,
        '',
        'Daftar Dokumen Resmi Rumah Sakit yang tersedia (JSON):',
        JSON.stringify(docCatalog),
        '',
        'Tugas:',
        '1. Pilih maksimal 5 dokumen (SPO, Kebijakan, Panduan, Pedoman, SK, Program Kerja, atau Laporan Evaluasi) yang paling relevan untuk menangani insiden tersebut.',
        '2. Urutkan dari yang paling prioritas.',
        '3. Berikan ringkasan tindakan cepat darurat/lapangan dalam 3-5 langkah konkret berbahasa Indonesia profesional rumah sakit.',
        '4. Untuk setiap dokumen terpilih, jelaskan alasan relevansinya secara singkat (1 kalimat).',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Anda adalah konsultan Quality & Risk (QR) dan keselamatan pasien rumah sakit Indonesia. Jawab selalu dalam Bahasa Indonesia yang ringkas, akurat, dan terstruktur JSON sesuai skema. Hanya pilih ID dokumen yang benar-benar ada di katalog.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              incidentSummary: {
                type: Type.STRING,
                description: 'Ringkasan singkat klasifikasi insiden dan fokus keselamatan.',
              },
              quickActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 sampai 5 langkah tindakan cepat yang harus segera dilakukan petugas.',
              },
              matches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    documentId: { type: Type.STRING },
                    relevanceScore: { type: Type.INTEGER },
                    reason: { type: Type.STRING },
                  },
                  required: ['documentId', 'relevanceScore', 'reason'],
                },
              },
            },
            required: ['incidentSummary', 'quickActions', 'matches'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      const filteredMatches = Array.isArray(parsed.matches)
        ? parsed.matches.filter(
            (m: { documentId?: string }) =>
              typeof m?.documentId === 'string' && validIds.has(m.documentId)
          )
        : [];

      if (filteredMatches.length === 0) {
        return res.status(200).json({
          mode: 'fallback',
          reason: 'Menggunakan pencocokan semantik lokal untuk melengkapi hasil katalog.',
        });
      }

      return res.json({
        mode: 'gemini',
        incidentSummary: parsed.incidentSummary ?? '',
        quickActions: Array.isArray(parsed.quickActions) ? parsed.quickActions : [],
        matches: filteredMatches,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungi layanan Gemini.';
      return res.status(200).json({
        mode: 'fallback',
        reason: message,
      });
    }
  });

  let viteServer: { close: () => Promise<void> } | null = null;

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`QR Portal MHKN server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      if (viteServer) {
        viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

createServer().catch((err) => {
  console.error('Failed to start QR Portal MHKN server:', err);
  process.exit(1);
});
