import {
  extractBearerToken,
  type ServerAccountStore,
  type SessionClaims,
} from './accountStore.ts';

export const SESSION_COOKIE_NAME = 'sikendi_session';
const SESSION_COOKIE_MAX_AGE_SEC = 8 * 60 * 60; // 8 hours

export interface HttpLikeRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, unknown>;
  params?: Record<string, string | undefined>;
  ip?: string;
  secure?: boolean;
  socket?: { remoteAddress?: string };
}

export interface HttpLikeResponse {
  status: (code: number) => HttpLikeResponse;
  json: (payload: unknown) => unknown;
  setHeader: (name: string, value: string | string[]) => unknown;
}

export function setNoStoreSecurityHeaders(res: HttpLikeResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function getHeaderString(req: HttpLikeRequest, name: string): string {
  const headers = req.headers ?? {};
  const val = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(val)) return val[0] ?? '';
  return typeof val === 'string' ? val : '';
}

export function isHttpsRequest(req: HttpLikeRequest): boolean {
  const xfProto = getHeaderString(req, 'x-forwarded-proto');
  if (xfProto && xfProto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return Boolean(req.secure) || process.env.VERCEL === '1';
}

export function setSessionCookie(req: HttpLikeRequest, res: HttpLikeResponse, token: string): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SEC}`,
    ...(secure ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: HttpLikeRequest, res: HttpLikeResponse): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    ...(secure ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function parseCookieToken(cookieHeader?: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      try {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        return val || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function hasValidCsrfGuard(req: HttpLikeRequest): boolean {
  const xrw = getHeaderString(req, 'x-requested-with');
  if (xrw.toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  const origin = getHeaderString(req, 'origin');
  const rawHost = getHeaderString(req, 'x-forwarded-host') || getHeaderString(req, 'host');
  if (origin && rawHost.trim()) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = rawHost.split(',')[0].trim().toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

export function getClientIp(req: HttpLikeRequest): string {
  const xff = getHeaderString(req, 'x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  if (typeof req.ip === 'string' && req.ip) return req.ip;
  return req.socket?.remoteAddress || 'unknown';
}

export function getJsonBody(req: HttpLikeRequest): Record<string, unknown> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function getRouteParam(req: HttpLikeRequest, key: string): string {
  const fromParams = req.params?.[key];
  if (typeof fromParams === 'string' && fromParams.trim()) {
    return fromParams.trim().slice(0, 80);
  }
  const fromQuery = req.query?.[key];
  if (Array.isArray(fromQuery)) {
    return typeof fromQuery[0] === 'string' ? fromQuery[0].trim().slice(0, 80) : '';
  }
  return typeof fromQuery === 'string' ? fromQuery.trim().slice(0, 80) : '';
}

export async function requireAuthenticatedSession(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
  store: ServerAccountStore
): Promise<(SessionClaims & { rawToken: string }) | null> {
  const authHeader = req.headers?.authorization ?? req.headers?.Authorization;
  const bearerToken = extractBearerToken(authHeader);
  const cookieHeader = getHeaderString(req, 'cookie');
  const cookieToken = bearerToken ? null : parseCookieToken(cookieHeader);
  const token = bearerToken ?? cookieToken;
  const claims = await store.verifySessionTokenAsync(token);
  if (!claims || !token) {
    res.status(401).json({
      ok: false,
      errorCode: 'UNAUTHORIZED',
      error: 'Sesi autentikasi tidak valid atau telah berakhir. Silakan masuk kembali.',
    });
    return null;
  }

  const method = (req.method ?? 'GET').toUpperCase();
  const isMutating =
    method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
  if (!bearerToken && cookieToken && isMutating && !hasValidCsrfGuard(req)) {
    res.status(403).json({
      ok: false,
      errorCode: 'CSRF_GUARD_FAILED',
      error:
        'Permintaan ditolak oleh perlindungan keamanan sesi. Muat ulang halaman lalu coba kembali.',
    });
    return null;
  }

  const liveAccount = await store.getPublicAccountById(claims.sub, false);
  if (!liveAccount || !liveAccount.active) {
    res.status(401).json({
      ok: false,
      errorCode: 'ACCOUNT_INACTIVE',
      error: 'Akun Anda tidak aktif atau tidak ditemukan. Silakan masuk kembali.',
    });
    return null;
  }

  return {
    ...claims,
    role: liveAccount.role,
    email: liveAccount.email,
    rawToken: token,
  };
}

export async function requireAdminQrSession(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
  store: ServerAccountStore
): Promise<(SessionClaims & { rawToken: string }) | null> {
  const claims = await requireAuthenticatedSession(req, res, store);
  if (!claims) return null;
  if (claims.role !== 'admin_qr') {
    res.status(403).json({
      ok: false,
      errorCode: 'FORBIDDEN_ROLE',
      error: 'Hanya Admin Departemen QR yang berwenang mengelola akun pengguna.',
    });
    return null;
  }
  return claims;
}
