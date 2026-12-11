import nodemailer from 'nodemailer';
import {
  BUNDLED_SYNC_CONFIG,
  DEFAULT_NOTIFICATION_EMAIL,
} from '../config/bundledSyncConfig.ts';

export type EmailNotificationCategory =
  | 'expired'
  | 'near_expired'
  | 'perlu_review'
  | 'dokumen_masuk'
  | 'waiting_approval'
  | 'dikembalikan'
  | 'disetujui'
  | 'digest'
  | 'test';

export interface EmailNotificationItemSummary {
  docNumber?: string;
  docTitle: string;
  unit?: string;
  categoryLabel?: string;
  statusLabel?: string;
  actorName?: string;
  detail?: string;
  timestampWib?: string;
}

export interface DispatchEmailInput {
  to?: string;
  category: EmailNotificationCategory;
  subject?: string;
  headline: string;
  summaryText: string;
  actorName?: string;
  actorRole?: string;
  actorUnit?: string;
  items?: EmailNotificationItemSummary[];
  portalUrl?: string;
  gasWebAppUrl?: string;
  clientIp?: string;
}

export interface EmailTransportStatus {
  recipient: string;
  transport: 'smtp' | 'resend' | 'gas' | 'unconfigured';
  configured: boolean;
  smtpHost?: string;
  label: string;
  detail: string;
}

export interface DispatchEmailResult {
  ok: boolean;
  transport?: 'smtp' | 'resend' | 'gas';
  recipient: string;
  sentAt?: string;
  messageId?: string;
  errorCode?: string;
  error?: string;
}

const ALLOWED_GAS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

const EMAIL_RATE_WINDOW_MS = 60_000; // 1 minute
const EMAIL_RATE_MAX_PER_KEY = 25;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\r\n\0\s<>]/.test(trimmed)) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(trimmed);
}

export function sanitizeHeaderText(raw: string, maxLen = 180): string {
  return String(raw ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveNotificationRecipient(requestedTo?: string): string {
  const envTo = (process.env.NOTIFICATION_EMAIL_TO ?? '').trim();
  if (requestedTo && isValidEmailAddress(requestedTo)) {
    return requestedTo.trim().toLowerCase();
  }
  if (envTo && isValidEmailAddress(envTo)) {
    return envTo.toLowerCase();
  }
  return DEFAULT_NOTIFICATION_EMAIL;
}

export function checkEmailRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const key = clientKey || 'global';
  const entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + EMAIL_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= EMAIL_RATE_MAX_PER_KEY) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getSmtpConfig(): {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
} | null {
  const host = (process.env.SMTP_HOST ?? '').trim();
  const user = (process.env.SMTP_USER ?? '').trim();
  const pass = (process.env.SMTP_PASS ?? '').trim();
  if (!host || !user || !pass) return null;

  const portNum = Number.parseInt((process.env.SMTP_PORT ?? '587').trim(), 10);
  const port = Number.isFinite(portNum) && portNum > 0 ? portNum : 587;
  const secureEnv = (process.env.SMTP_SECURE ?? '').trim().toLowerCase();
  const secure = secureEnv === 'true' || port === 465;
  const from =
    (process.env.SMTP_FROM ?? '').trim() ||
    `Mayapada Hospital SiKENDI <${user}>`;

  return { host, port, secure, user, pass, from };
}

function resolveValidatedGasUrl(explicitUrl?: string): string | null {
  const candidate =
    (explicitUrl ?? '').trim() ||
    (process.env.GAS_WEB_APP_URL ?? '').trim() ||
    BUNDLED_SYNC_CONFIG.webAppUrl;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_GAS_HOSTS.has(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getEmailTransportStatus(explicitGasUrl?: string): EmailTransportStatus {
  const recipient = resolveNotificationRecipient();
  const smtp = getSmtpConfig();
  if (smtp) {
    return {
      recipient,
      transport: 'smtp',
      configured: true,
      smtpHost: smtp.host,
      label: `SMTP Zimbra Aktif (${smtp.host})`,
      detail: `Email notifikasi otomatis dikirim langsung ke ${recipient} melalui server SMTP ${smtp.host}:${smtp.port}.`,
    };
  }
  const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
  if (resendKey) {
    return {
      recipient,
      transport: 'resend',
      configured: true,
      label: 'Email Relay Aktif (Resend API)',
      detail: `Email notifikasi otomatis dikirim ke ${recipient} melalui Resend API.`,
    };
  }
  const gasUrl = resolveValidatedGasUrl(explicitGasUrl);
  if (gasUrl) {
    return {
      recipient,
      transport: 'gas',
      configured: true,
      label: 'Email Relay Aktif (Google Apps Script MailApp)',
      detail: `Notifikasi otomatis dikirim ke Zimbra ${recipient} melalui Google Apps Script MailApp (pastikan Code.gs terbaru sudah di-deploy ulang).`,
    };
  }
  return {
    recipient,
    transport: 'unconfigured',
    configured: false,
    label: 'Transport Email Belum Dikonfigurasi',
    detail:
      'Tambahkan SMTP_HOST/SMTP_USER/SMTP_PASS (Zimbra mail.mayapadahospital.com) di Environment Variables Vercel atau deploy ulang Code.gs terbaru.',
  };
}

const CATEGORY_META: Record<
  EmailNotificationCategory,
  { badge: string; accent: string; bg: string; defaultSubjectPrefix: string }
> = {
  expired: {
    badge: 'DOKUMEN EXPIRED',
    accent: '#B91C1C',
    bg: '#FDECEC',
    defaultSubjectPrefix: '[SiKENDI MHKN] Peringatan Dokumen Expired',
  },
  near_expired: {
    badge: 'MENDEKATI EXPIRED',
    accent: '#B45309',
    bg: '#FFF4DD',
    defaultSubjectPrefix: '[SiKENDI MHKN] Dokumen Mendekati Masa Kadaluarsa',
  },
  perlu_review: {
    badge: 'PERLU REVIEW QR',
    accent: '#005B94',
    bg: '#E8F1FB',
    defaultSubjectPrefix: '[SiKENDI MHKN] Dokumen Perlu Review QR',
  },
  dokumen_masuk: {
    badge: 'DOKUMEN MASUK',
    accent: '#0065A4',
    bg: '#E8F1FB',
    defaultSubjectPrefix: '[SiKENDI MHKN] Dokumen Baru Masuk',
  },
  waiting_approval: {
    badge: 'WAITING APPROVAL',
    accent: '#005B94',
    bg: '#E8F1FB',
    defaultSubjectPrefix: '[SiKENDI MHKN] Persetujuan Dokumen Diperlukan',
  },
  dikembalikan: {
    badge: 'DIKEMBALIKAN REVISI',
    accent: '#C2410C',
    bg: '#FFEFE3',
    defaultSubjectPrefix: '[SiKENDI MHKN] Dokumen Dikembalikan untuk Revisi',
  },
  disetujui: {
    badge: 'DISETUJUI / RILIS',
    accent: '#007A2E',
    bg: '#E6F6EE',
    defaultSubjectPrefix: '[SiKENDI MHKN] Dokumen Disetujui',
  },
  digest: {
    badge: 'RINGKASAN NOTIFIKASI',
    accent: '#0065A4',
    bg: '#E8F1FB',
    defaultSubjectPrefix: '[SiKENDI MHKN] Ringkasan Notifikasi Dokumen Prioritas',
  },
  test: {
    badge: 'UJI KONEKSI EMAIL',
    accent: '#00A63E',
    bg: '#E6F6EE',
    defaultSubjectPrefix: '[SiKENDI MHKN] Uji Koneksi Notifikasi Email Zimbra',
  },
};

function formatWibNowLabel(): string {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date()) + ' WIB'
    );
  } catch {
    return new Date().toISOString();
  }
}

export function buildNotificationEmailContent(input: DispatchEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const meta = CATEGORY_META[input.category] ?? CATEGORY_META.digest;
  const safeHeadline = sanitizeHeaderText(input.headline || meta.badge, 140);
  const subject = sanitizeHeaderText(
    input.subject || `${meta.defaultSubjectPrefix} — ${safeHeadline}`,
    180
  );
  const safeSummary = String(input.summaryText ?? '').trim().slice(0, 1200);
  const wibTime = formatWibNowLabel();
  const items = Array.isArray(input.items) ? input.items.slice(0, 20) : [];
  const portalUrl =
    typeof input.portalUrl === 'string' && /^https?:\/\//i.test(input.portalUrl.trim())
      ? input.portalUrl.trim()
      : 'https://sikendi123.vercel.app';

  const textLines: string[] = [
    'MAYAPADA HOSPITAL KUNINGAN (MHKN)',
    'SiKENDI — Sistem Kendali Dokumen Terintegrasi',
    '====================================================',
    `Kategori : ${meta.badge}`,
    `Judul    : ${safeHeadline}`,
    `Waktu    : ${wibTime}`,
    input.actorName ? `Pengirim : ${sanitizeHeaderText(input.actorName, 100)}` : '',
    '',
    safeSummary,
    '',
  ].filter((line) => line !== undefined);

  if (items.length > 0) {
    textLines.push('Daftar Dokumen Terkait:');
    items.forEach((item, idx) => {
      const parts = [
        `${idx + 1}. ${sanitizeHeaderText(item.docTitle, 160)}`,
        item.docNumber ? `(${sanitizeHeaderText(item.docNumber, 80)})` : '',
        item.unit ? `- Unit ${sanitizeHeaderText(item.unit, 60)}` : '',
        item.statusLabel ? `[${sanitizeHeaderText(item.statusLabel, 60)}]` : '',
      ].filter(Boolean);
      textLines.push(parts.join(' '));
      if (item.detail) {
        textLines.push(`   ${sanitizeHeaderText(item.detail, 240)}`);
      }
    });
    textLines.push('');
  }

  textLines.push(`Buka Portal SiKENDI: ${portalUrl}`);
  textLines.push('Email ini dikirim otomatis oleh SiKENDI Quality & Risk Department MHKN.');

  const itemRowsHtml =
    items.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:16px;border:1px solid #DCE6F1;border-radius:10px;overflow:hidden;">
          <thead>
            <tr style="background:#F4F8FD;">
              <th align="left" style="padding:10px 12px;font-size:11px;color:#004E82;border-bottom:1px solid #DCE6F1;">Dokumen &amp; Unit</th>
              <th align="left" style="padding:10px 12px;font-size:11px;color:#004E82;border-bottom:1px solid #DCE6F1;">Status / Keterangan</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (item, idx) => `
              <tr style="background:${idx % 2 === 0 ? '#FFFFFF' : '#F9FBFE'};">
                <td style="padding:10px 12px;font-size:12px;color:#12263F;border-bottom:1px solid #E9F0F7;vertical-align:top;">
                  <div style="font-weight:700;color:#12263F;">${escapeHtml(item.docTitle)}</div>
                  <div style="font-size:11px;color:#5B6B80;margin-top:2px;">
                    ${item.docNumber ? `<span style="font-family:monospace;">${escapeHtml(item.docNumber)}</span>` : ''}
                    ${item.unit ? ` · Unit ${escapeHtml(item.unit)}` : ''}
                    ${item.actorName ? ` · Oleh ${escapeHtml(item.actorName)}` : ''}
                  </div>
                </td>
                <td style="padding:10px 12px;font-size:12px;color:#334155;border-bottom:1px solid #E9F0F7;vertical-align:top;">
                  ${
                    item.statusLabel
                      ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:${meta.bg};color:${meta.accent};margin-bottom:4px;">${escapeHtml(item.statusLabel)}</span>`
                      : ''
                  }
                  ${item.detail ? `<div style="font-size:11.5px;color:#475569;">${escapeHtml(item.detail)}</div>` : ''}
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="id">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#F0F6FC;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#12263F;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE6F1;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="background:#0065A4;padding:18px 24px;color:#FFFFFF;">
        <div style="font-size:11px;letter-spacing:0.6px;text-transform:uppercase;color:#DCEEFB;font-weight:700;">Mayapada Hospital Kuningan (MHKN)</div>
        <div style="font-size:18px;font-weight:800;margin-top:4px;">SiKENDI — Notifikasi Kendali Dokumen</div>
      </td>
    </tr>
    <tr>
      <td style="padding:22px 24px;">
        <div style="margin-bottom:12px;">
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${meta.bg};color:${meta.accent};font-size:11px;font-weight:800;letter-spacing:0.4px;">${escapeHtml(meta.badge)}</span>
          <span style="font-size:11px;color:#5B6B80;margin-left:8px;">${escapeHtml(wibTime)}</span>
        </div>
        <h1 style="margin:0 0 8px 0;font-size:16px;line-height:1.4;color:#12263F;">${escapeHtml(safeHeadline)}</h1>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#334155;">${escapeHtml(safeSummary)}</p>
        ${itemRowsHtml}
        <div style="margin-top:20px;">
          <a href="${escapeHtml(portalUrl)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#0065A4;color:#FFFFFF;text-decoration:none;font-size:12px;font-weight:700;">Buka Portal SiKENDI MHKN →</a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#F4F8FD;border-top:1px solid #DCE6F1;font-size:11px;color:#5B6B80;">
        Notifikasi otomatis Departemen Quality &amp; Risk (QR) · Mayapada Hospital Kuningan · Experience Better Care
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject,
    text: textLines.join('\n'),
    html,
  };
}

export async function dispatchZimbraNotificationEmail(
  input: DispatchEmailInput,
  fetchImpl: typeof fetch = fetch
): Promise<DispatchEmailResult> {
  const recipient = resolveNotificationRecipient(input.to);
  if (!isValidEmailAddress(recipient)) {
    return {
      ok: false,
      recipient,
      errorCode: 'INVALID_RECIPIENT',
      error: 'Alamat email tujuan notifikasi tidak valid.',
    };
  }

  if (!checkEmailRateLimit(input.clientIp || 'global')) {
    return {
      ok: false,
      recipient,
      errorCode: 'RATE_LIMITED',
      error: 'Terlalu banyak pengiriman notifikasi email dalam 1 menit. Silakan coba sesaat lagi.',
    };
  }

  const content = buildNotificationEmailContent(input);

  // 1. Primary: Direct Zimbra SMTP via nodemailer (e.g., mail.mayapadahospital.com)
  const smtp = getSmtpConfig();
  if (smtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
        connectionTimeout: 12_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });

      const info = await transporter.sendMail({
        from: smtp.from,
        to: recipient,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });

      return {
        ok: true,
        transport: 'smtp',
        recipient,
        sentAt: new Date().toISOString(),
        messageId: info.messageId,
      };
    } catch (err) {
      const smtpErr = err instanceof Error ? err.message : 'Gagal mengirim via SMTP Zimbra.';
      // Continue to fallback transports if available, otherwise return descriptive error
      const hasFallback = Boolean(
        (process.env.RESEND_API_KEY ?? '').trim() || resolveValidatedGasUrl(input.gasWebAppUrl)
      );
      if (!hasFallback) {
        return {
          ok: false,
          recipient,
          errorCode: 'SMTP_SEND_ERROR',
          error: `SMTP Zimbra (${smtp.host}) gagal: ${smtpErr}`,
        };
      }
    }
  }

  // 2. Secondary: Resend HTTP API
  const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
  if (resendKey) {
    try {
      const fromAddr =
        (process.env.EMAIL_FROM ?? '').trim() ||
        'SiKENDI MHKN <onboarding@resend.dev>';
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [recipient],
          subject: content.subject,
          text: content.text,
          html: content.html,
        }),
      });
      const data = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
      if (res.ok) {
        return {
          ok: true,
          transport: 'resend',
          recipient,
          sentAt: new Date().toISOString(),
          messageId: data?.id,
        };
      }
    } catch {
      // Fall through to GAS relay if configured
    }
  }

  // 3. Tertiary: Google Apps Script MailApp relay (zero SMTP password required on Vercel)
  const gasUrl = resolveValidatedGasUrl(input.gasWebAppUrl);
  if (gasUrl) {
    try {
      const serverSecret = (process.env.GAS_SYNC_SECRET ?? '').trim();
      const response = await fetchImpl(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          action: 'send_email',
          actorName: sanitizeHeaderText(input.actorName || 'SiKENDI Notifier', 100),
          actorRole: sanitizeHeaderText(input.actorRole || 'admin_qr', 40),
          actorUnit: sanitizeHeaderText(input.actorUnit || 'QR', 60),
          secret: serverSecret || undefined,
          email: {
            to: recipient,
            subject: content.subject,
            textBody: content.text,
            htmlBody: content.html,
          },
        }),
      });

      const raw = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (response.ok && parsed?.ok === true) {
        return {
          ok: true,
          transport: 'gas',
          recipient,
          sentAt: typeof parsed.sentAt === 'string' ? parsed.sentAt : new Date().toISOString(),
        };
      }

      const upstreamError =
        typeof parsed?.error === 'string'
          ? parsed.error
          : `Google Apps Script HTTP ${response.status}`;

      if (/aksi tidak dikenal/i.test(upstreamError) || /unknown action/i.test(upstreamError)) {
        return {
          ok: false,
          recipient,
          errorCode: 'GAS_OUTDATED_CODE',
          error:
            'Google Apps Script Web App belum memiliki handler send_email. Salin Code.gs terbaru lalu Deploy New Version di Apps Script, atau atur SMTP_HOST/SMTP_USER/SMTP_PASS Zimbra di Vercel.',
        };
      }

      return {
        ok: false,
        recipient,
        errorCode: 'GAS_EMAIL_ERROR',
        error: upstreamError,
      };
    } catch (err) {
      return {
        ok: false,
        recipient,
        errorCode: 'GAS_NETWORK_ERROR',
        error: err instanceof Error ? err.message : 'Gagal menghubungi relay email Google Apps Script.',
      };
    }
  }

  return {
    ok: false,
    recipient,
    errorCode: 'EMAIL_NOT_CONFIGURED',
    error:
      'Transport email Zimbra belum dikonfigurasi. Atur SMTP_HOST/SMTP_USER/SMTP_PASS (mail.mayapadahospital.com) di Vercel atau hubungkan Google Apps Script Code.gs terbaru.',
  };
}
