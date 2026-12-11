import { DEFAULT_NOTIFICATION_EMAIL } from '../config/bundledSyncConfig';
import type { RoleLeftNotificationItem } from './documentLogic';
import type { UserRole } from '../types/qr';

export type ClientEmailCategory =
  | 'expired'
  | 'near_expired'
  | 'perlu_review'
  | 'dokumen_masuk'
  | 'waiting_approval'
  | 'dikembalikan'
  | 'disetujui'
  | 'digest'
  | 'test';

export interface EmailNotificationPrefs {
  enabled: boolean;
  recipient: string;
}

export interface EmailDispatchItem {
  docNumber?: string;
  docTitle: string;
  unit?: string;
  categoryLabel?: string;
  statusLabel?: string;
  actorName?: string;
  detail?: string;
}

export interface EmailClientResponse {
  ok: boolean;
  transport?: 'smtp' | 'resend' | 'gas';
  recipient?: string;
  sentAt?: string;
  errorCode?: string;
  error?: string;
  skipped?: boolean;
}

export interface EmailTransportStatusClient {
  recipient: string;
  transport: 'smtp' | 'resend' | 'gas' | 'unconfigured';
  configured: boolean;
  label: string;
  detail: string;
}

const PREFS_KEY = 'mhkn_qr_email_notif_prefs_v1';
const DISPATCHED_KEY = 'mhkn_qr_email_dispatched_v1';
const MAX_TRACKED_DISPATCH_KEYS = 250;

export function getZimbraEmailPrefs(): EmailNotificationPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EmailNotificationPrefs>;
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        recipient:
          typeof parsed.recipient === 'string' && parsed.recipient.includes('@')
            ? parsed.recipient.trim()
            : DEFAULT_NOTIFICATION_EMAIL,
      };
    }
  } catch {
    // Fallback to defaults
  }
  return {
    enabled: true,
    recipient: DEFAULT_NOTIFICATION_EMAIL,
  };
}

export function saveZimbraEmailPrefs(next: Partial<EmailNotificationPrefs>): EmailNotificationPrefs {
  const current = getZimbraEmailPrefs();
  const merged: EmailNotificationPrefs = {
    enabled: typeof next.enabled === 'boolean' ? next.enabled : current.enabled,
    recipient:
      typeof next.recipient === 'string' && next.recipient.includes('@')
        ? next.recipient.trim()
        : current.recipient || DEFAULT_NOTIFICATION_EMAIL,
  };
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
  return merged;
}

function loadDispatchedMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(DISPATCHED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveDispatchedMap(map: Record<string, number>): void {
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_TRACKED_DISPATCH_KEYS);
    window.localStorage.setItem(DISPATCHED_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage errors
  }
}

export function hasDispatchedEmailKey(dedupeKey: string): boolean {
  if (!dedupeKey) return false;
  const map = loadDispatchedMap();
  return Boolean(map[dedupeKey]);
}

export function markDispatchedEmailKey(dedupeKey: string): void {
  if (!dedupeKey) return;
  const map = loadDispatchedMap();
  map[dedupeKey] = Date.now();
  saveDispatchedMap(map);
}

export function mapRoleNotificationToEmailCategory(
  item: RoleLeftNotificationItem
): ClientEmailCategory {
  if (item.eventType === 'expiry') {
    if (item.eventBadgeLabel === 'Expired' || item.isUrgentExpiry) return 'expired';
    if (item.eventBadgeLabel === 'Review Tahunan') return 'perlu_review';
    return 'near_expired';
  }
  if (item.eventType === 'dikembalikan') return 'dikembalikan';
  if (item.eventType === 'disetujui') return 'disetujui';
  if (item.eventType === 'perlu_acc') {
    return item.kind === 'review' && item.eventBadgeLabel?.toLowerCase().includes('review')
      ? 'perlu_review'
      : 'waiting_approval';
  }
  if (item.eventType === 'masuk') return 'dokumen_masuk';
  return 'digest';
}

export async function fetchZimbraEmailStatus(params: {
  actorRole: UserRole;
  webAppUrl?: string;
}): Promise<EmailTransportStatusClient | null> {
  try {
    const res = await fetch('/api/gas-sync', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        action: 'email_status',
        actorRole: params.actorRole,
        webAppUrl: params.webAppUrl,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      status?: EmailTransportStatusClient;
    } | null;
    if (res.ok && data?.ok && data.status) {
      return data.status;
    }
    return null;
  } catch {
    return null;
  }
}

export async function sendZimbraEmailNotification(params: {
  category: ClientEmailCategory;
  headline: string;
  summaryText: string;
  subject?: string;
  items?: EmailDispatchItem[];
  actorName: string;
  actorRole: UserRole;
  actorUnit: string;
  webAppUrl?: string;
  dedupeKey?: string;
  forceSend?: boolean;
}): Promise<EmailClientResponse> {
  const prefs = getZimbraEmailPrefs();
  if (!params.forceSend && !prefs.enabled) {
    return { ok: true, skipped: true, recipient: prefs.recipient };
  }
  if (!params.forceSend && params.dedupeKey && hasDispatchedEmailKey(params.dedupeKey)) {
    return { ok: true, skipped: true, recipient: prefs.recipient };
  }

  // Mark optimistically before await to prevent concurrent duplicate triggers in React StrictMode
  if (params.dedupeKey) {
    markDispatchedEmailKey(params.dedupeKey);
  }

  try {
    const portalUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://sikendi123.vercel.app';

    const res = await fetch('/api/gas-sync', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        action: 'send_email',
        actorName: params.actorName,
        actorRole: params.actorRole,
        actorUnit: params.actorUnit,
        webAppUrl: params.webAppUrl,
        email: {
          to: prefs.recipient || DEFAULT_NOTIFICATION_EMAIL,
          category: params.category,
          subject: params.subject,
          headline: params.headline,
          summaryText: params.summaryText,
          items: params.items,
          portalUrl,
        },
      }),
    });

    const data = (await res.json().catch(() => null)) as EmailClientResponse | null;
    if (res.ok && data?.ok) {
      return {
        ok: true,
        transport: data.transport,
        recipient: data.recipient || prefs.recipient,
        sentAt: data.sentAt,
      };
    }

    return {
      ok: false,
      recipient: prefs.recipient,
      errorCode: data?.errorCode || `HTTP_${res.status}`,
      error: data?.error || 'Gagal mengirim notifikasi email ke Zimbra.',
    };
  } catch (err) {
    return {
      ok: false,
      recipient: prefs.recipient,
      errorCode: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Koneksi ke server email gagal.',
    };
  }
}

export async function sendZimbraTestEmail(params: {
  actorName: string;
  actorRole: UserRole;
  actorUnit: string;
  webAppUrl?: string;
}): Promise<EmailClientResponse> {
  const prefs = getZimbraEmailPrefs();
  return sendZimbraEmailNotification({
    category: 'test',
    headline: 'Koneksi Notifikasi Email Zimbra SiKENDI Berhasil',
    summaryText: `Email uji ini mengonfirmasi bahwa notifikasi dokumen Expired, Mendekati Expired, Perlu Review QR, Dokumen Masuk, dan Waiting Approval (Kadep / Kadiv / Admin QR) dari SiKENDI MHKN telah terhubung ke ${prefs.recipient}.`,
    actorName: params.actorName,
    actorRole: params.actorRole,
    actorUnit: params.actorUnit,
    webAppUrl: params.webAppUrl,
    forceSend: true,
  });
}

export async function sendZimbraDigestEmail(params: {
  notifications: RoleLeftNotificationItem[];
  actorName: string;
  actorRole: UserRole;
  actorUnit: string;
  webAppUrl?: string;
  dedupeKey?: string;
  forceSend?: boolean;
}): Promise<EmailClientResponse> {
  const relevant = params.notifications.slice(0, 20);
  if (relevant.length === 0 && !params.forceSend) {
    return { ok: true, skipped: true };
  }

  const expiredCount = relevant.filter(
    (n) => n.eventType === 'expiry' && (n.eventBadgeLabel === 'Expired' || n.isUrgentExpiry)
  ).length;
  const nearExpiredCount = relevant.filter(
    (n) =>
      n.eventType === 'expiry' &&
      n.eventBadgeLabel !== 'Expired' &&
      !n.isUrgentExpiry &&
      n.eventBadgeLabel !== 'Review Tahunan'
  ).length;
  const reviewOrApprovalCount = relevant.filter(
    (n) => n.eventType === 'perlu_acc' || n.eventBadgeLabel === 'Review Tahunan'
  ).length;
  const incomingCount = relevant.filter((n) => n.eventType === 'masuk').length;

  const summaryParts: string[] = [];
  if (expiredCount > 0) summaryParts.push(`${expiredCount} Expired`);
  if (nearExpiredCount > 0) summaryParts.push(`${nearExpiredCount} Mendekati Expired`);
  if (incomingCount > 0) summaryParts.push(`${incomingCount} Dokumen Masuk`);
  if (reviewOrApprovalCount > 0) summaryParts.push(`${reviewOrApprovalCount} Waiting Approval / Perlu Review`);

  const headline =
    relevant.length > 0
      ? `${relevant.length} Notifikasi Dokumen Prioritas (${summaryParts.join(', ') || 'Aktif'})`
      : 'Ringkasan Notifikasi SiKENDI (Tidak Ada Antrean Aktif)';

  const summaryText =
    relevant.length > 0
      ? `Berikut ringkasan notifikasi dokumen SiKENDI MHKN untuk ${params.actorName} (${params.actorUnit}): ${summaryParts.join(' · ') || `${relevant.length} item aktif`}.`
      : `Saat ini tidak terdapat dokumen Expired, Perlu Review, Dokumen Masuk, atau Waiting Approval yang tertunda pada tampilan akun ${params.actorName}.`;

  return sendZimbraEmailNotification({
    category: 'digest',
    headline,
    summaryText,
    items: relevant.map((n) => ({
      docNumber: n.docNumber,
      docTitle: n.docTitle,
      unit: n.unit,
      statusLabel: n.eventBadgeLabel || n.statusLabel,
      actorName: n.actorName,
      detail: n.notificationText,
    })),
    actorName: params.actorName,
    actorRole: params.actorRole,
    actorUnit: params.actorUnit,
    webAppUrl: params.webAppUrl,
    dedupeKey: params.dedupeKey,
    forceSend: params.forceSend,
  });
}
