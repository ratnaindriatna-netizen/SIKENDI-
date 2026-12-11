/**
 * Vercel Serverless API Route: /api/gas-sync
 * Server-side secure bridge between QR Portal MHKN (Vercel), Google Apps Script Web App,
 * and Zimbra Email Notifications (reuses this single serverless endpoint to stay <= 12 Vercel functions).
 *
 * Security controls:
 * - Never exposes GAS_SYNC_SECRET or SMTP credentials to client code.
 * - Strict HTTPS allowlist restricted to official Google Apps Script hosts.
 * - Server-side role enforcement (Admin QR only for sync; valid MHKN staff roles for email alerts).
 * - Sanitizes outgoing payloads to strip any accidental patient PII fields or passwords.
 * - No wildcard CORS headers.
 */

import { BUNDLED_SYNC_CONFIG } from '../src/config/bundledSyncConfig.ts';
import {
  dispatchZimbraNotificationEmail,
  getEmailTransportStatus,
  type EmailNotificationCategory,
  type EmailNotificationItemSummary,
} from '../src/server/emailNotifier.ts';

interface VercelReq {
  method?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const ALLOWED_GAS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

const VALID_STAFF_ROLES = new Set(['admin_qr', 'kanit', 'kadep', 'kadiv', 'direktur']);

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

function validateAppsScriptUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; error: string } {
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

function scrubSensitiveFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => scrubSensitiveFields(item));
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PII_KEYS.has(key)) continue;
      clean[key] = scrubSensitiveFields(val);
    }
    return clean;
  }
  return value;
}

function extractClientIp(req: VercelReq): string {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff[0]) {
    return String(xff[0]).split(',')[0].trim();
  }
  return 'vercel-client';
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      error: 'Metode HTTP tidak diizinkan. Gunakan POST.',
    });
    return;
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const actorRole = typeof body.actorRole === 'string' ? body.actorRole.trim() : '';
  const action = typeof body.action === 'string' ? body.action.trim() : '';

  const requestedUrl =
    typeof body.webAppUrl === 'string' && body.webAppUrl.trim()
      ? body.webAppUrl.trim()
      : (process.env.GAS_WEB_APP_URL ?? '').trim() || BUNDLED_SYNC_CONFIG.webAppUrl;

  // Zimbra email notification actions (allowed for all valid authenticated MHKN roles)
  if (action === 'email_status') {
    if (!VALID_STAFF_ROLES.has(actorRole)) {
      res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_ROLE',
        error: 'Akses ditolak. Peran pengguna tidak valid.',
      });
      return;
    }
    res.status(200).json({
      ok: true,
      status: getEmailTransportStatus(requestedUrl),
    });
    return;
  }

  if (action === 'send_email') {
    if (!VALID_STAFF_ROLES.has(actorRole)) {
      res.status(403).json({
        ok: false,
        errorCode: 'FORBIDDEN_ROLE',
        error: 'Akses pengiriman notifikasi email ditolak. Peran pengguna tidak valid.',
      });
      return;
    }

    const emailBody =
      body.email && typeof body.email === 'object'
        ? (body.email as Record<string, unknown>)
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
      actorName: typeof body.actorName === 'string' ? body.actorName.slice(0, 120) : undefined,
      actorRole,
      actorUnit: typeof body.actorUnit === 'string' ? body.actorUnit.slice(0, 60) : undefined,
      items,
      portalUrl: typeof emailBody.portalUrl === 'string' ? emailBody.portalUrl : undefined,
      gasWebAppUrl: requestedUrl,
      clientIp: extractClientIp(req),
    });

    res.status(result.ok ? 200 : result.errorCode === 'RATE_LIMITED' ? 429 : 502).json(result);
    return;
  }

  // Google Sheets / Drive database sync actions (strictly Admin QR only)
  if (actorRole !== 'admin_qr') {
    res.status(403).json({
      ok: false,
      errorCode: 'FORBIDDEN_ROLE',
      error: 'Akses ditolak. Sinkronisasi database Google Sheets hanya diizinkan untuk peran Admin QR.',
    });
    return;
  }

  if (action !== 'test' && action !== 'push' && action !== 'pull') {
    res.status(400).json({
      ok: false,
      errorCode: 'INVALID_ACTION',
      error: 'Parameter aksi sinkronisasi tidak valid (gunakan test, push, atau pull).',
    });
    return;
  }

  if (!requestedUrl) {
    res.status(400).json({
      ok: false,
      errorCode: 'MISSING_URL',
      error: 'Web App URL Google Apps Script belum dikonfigurasi (isi pada UI atau Environment Variable GAS_WEB_APP_URL di Vercel).',
    });
    return;
  }

  const validated = validateAppsScriptUrl(requestedUrl);
  if (!validated.ok) {
    res.status(400).json({
      ok: false,
      errorCode: 'INVALID_URL',
      error: validated.error,
    });
    return;
  }

  try {
    const serverSecret = (process.env.GAS_SYNC_SECRET ?? '').trim();
    const bodyPayload = {
      action,
      actorName: typeof body.actorName === 'string' ? body.actorName.slice(0, 120) : 'Admin QR',
      actorRole: 'admin_qr',
      actorUnit: typeof body.actorUnit === 'string' ? body.actorUnit.slice(0, 60) : 'QR',
      secret: serverSecret || undefined,
      data: action === 'push' ? scrubSensitiveFields(body.data ?? {}) : undefined,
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
      res.status(upstream.ok ? 200 : 502).json(parsed);
    } catch {
      res.status(502).json({
        ok: false,
        errorCode: 'UPSTREAM_NON_JSON',
        error:
          'Respon Google Apps Script bukan JSON valid. Pastikan Web App sudah di-deploy dengan akses "Anyone" dan kode Code.gs terbaru.',
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.';
    res.status(502).json({
      ok: false,
      errorCode: 'UPSTREAM_NETWORK_ERROR',
      error: msg,
    });
  }
}
