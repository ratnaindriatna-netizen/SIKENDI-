import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { HospitalUnit, UserAccount, UserPositionLevel, UserRole } from '../types/qr.ts';
import { createSeedUsers } from '../data/seedData.ts';
import { normalizeUserRole, getRoleDisplayLabel } from '../utils/documentLogic.ts';
import { verifyUserPassword as verifyLegacyClientPassword } from '../utils/authCrypto.ts';
import { BUNDLED_SYNC_CONFIG } from '../config/bundledSyncConfig.ts';

const VALID_ROLES = new Set<UserRole>(['admin_qr', 'kanit', 'kadep', 'kadiv', 'direktur']);
const VALID_POSITIONS = new Set<UserPositionLevel>([
  'admin_qr',
  'kanit',
  'kadept',
  'kadiv',
  'direktur',
  'staff',
]);

const ALLOWED_GAS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

const SCRYPT_PREFIX = 'scrypt_v1$';
const SESSION_TOKEN_PREFIX = 'si1';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const LOGIN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const LOGIN_MAX_FAILURES = 20;
const REMOTE_CACHE_TTL_MS = 5_000; // 5s warm cache; mutations and failed logins always bypass cache
const KV_ACCOUNTS_KEY = 'sikendi:accounts:v1';

export type AccountStorageMode = 'kv' | 'gas' | 'local' | 'unconfigured';

export interface AccountStorageStatus {
  mode: AccountStorageMode;
  cloudSynced: boolean;
  label: string;
  detail?: string;
}

export interface StoredAccountRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  positionLevel: UserPositionLevel;
  title: string;
  unit: HospitalUnit;
  managedUnits?: HospitalUnit[];
  active: boolean;
  createdAt: string;
  updatedAt?: string;
  /** Primary server-side scrypt hash (`scrypt_v1$<hex>`). */
  scryptHash?: string;
  scryptSalt?: string;
  /** Optional migrated legacy client hash (`mhkn_s1$...`) upgraded to scrypt on first login. */
  legacyPasswordHash?: string;
  legacyPasswordSalt?: string;
}

export type PublicUserAccount = Omit<
  UserAccount,
  'password' | 'passwordHash' | 'passwordSalt'
> & {
  password: '';
};

export interface SessionClaims {
  sub: string;
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface LegacyImportCandidate {
  id?: string;
  name: string;
  email: string;
  role: UserRole;
  positionLevel: UserPositionLevel;
  title: string;
  unit: HospitalUnit;
  managedUnits?: HospitalUnit[];
  active: boolean;
  createdAt?: string;
  passwordHash: string;
  passwordSalt: string;
}

export interface ServerAccountStoreOptions {
  accountsFilePath?: string;
  isReadOnlyRuntime?: boolean;
  getGasWebAppUrl?: () => string;
  getGasSyncSecret?: () => string;
  kvConfig?: { url: string; token: string } | null;
  fetchImpl?: typeof fetch;
}

const fallbackEphemeralSecret: Buffer = crypto.randomBytes(32);

function deriveEnvSessionSecret(): Buffer | null {
  const explicit = (process.env.SIKENDI_SESSION_SECRET ?? '').trim();
  if (explicit.length >= 16) {
    return crypto.createHash('sha256').update(explicit).digest();
  }
  const privateEnvParts = [
    (process.env.KV_REST_API_TOKEN ?? '').trim(),
    (process.env.UPSTASH_REDIS_REST_TOKEN ?? '').trim(),
    (process.env.GAS_SYNC_SECRET ?? '').trim(),
  ].filter(Boolean);
  if (privateEnvParts.length > 0) {
    return crypto
      .createHmac('sha256', 'sikendi-mhkn-session-key-v1')
      .update(privateEnvParts.join('|'))
      .digest();
  }
  return null;
}

function getDefaultSessionSecretBuffer(): Buffer {
  return deriveEnvSessionSecret() ?? fallbackEphemeralSecret;
}

export function validateGasCloudUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_GAS_HOSTS.has(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function validateKvRestUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function readKvConfigFromEnv(): { url: string; token: string } | null {
  const url =
    (process.env.KV_REST_API_URL ?? '').trim() ||
    (process.env.UPSTASH_REDIS_REST_URL ?? '').trim();
  const token =
    (process.env.KV_REST_API_TOKEN ?? '').trim() ||
    (process.env.UPSTASH_REDIS_REST_TOKEN ?? '').trim();
  if (!url || !token) return null;
  const validatedUrl = validateKvRestUrl(url);
  if (!validatedUrl) return null;
  return { url: validatedUrl, token };
}

export function hashPasswordScrypt(
  plainPassword: string,
  salt?: string
): { scryptHash: string; scryptSalt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, actualSalt, 64);
  return {
    scryptHash: `${SCRYPT_PREFIX}${derived.toString('hex')}`,
    scryptSalt: actualSalt,
  };
}

export function verifyScryptPassword(
  plainPassword: string,
  scryptHash: string,
  scryptSalt: string
): boolean {
  if (!scryptHash.startsWith(SCRYPT_PREFIX) || !scryptSalt) return false;
  const expectedHex = scryptHash.slice(SCRYPT_PREFIX.length);
  if (!/^[0-9a-f]{128}$/i.test(expectedHex)) return false;
  const derived = crypto.scryptSync(plainPassword, scryptSalt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function toPublicAccount(record: StoredAccountRecord): PublicUserAccount {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    password: '',
    role: record.role,
    positionLevel: record.positionLevel,
    title: record.title,
    unit: record.unit,
    managedUnits: record.managedUnits ? [...record.managedUnits] : undefined,
    active: record.active,
    createdAt: record.createdAt,
  };
}

export function signSessionToken(
  record: Pick<StoredAccountRecord, 'id' | 'email' | 'role'>,
  secretBuffer: Buffer = getDefaultSessionSecretBuffer()
): string {
  const now = Date.now();
  const claims: SessionClaims = {
    sub: record.id,
    email: record.email,
    role: record.role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', secretBuffer)
    .update(`${SESSION_TOKEN_PREFIX}.${payloadB64}`)
    .digest('base64url');
  return `${SESSION_TOKEN_PREFIX}.${payloadB64}.${sigB64}`;
}

export function verifySessionToken(
  rawToken: string | undefined | null,
  secretBuffer: Buffer = getDefaultSessionSecretBuffer()
): SessionClaims | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const parts = rawToken.trim().split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_TOKEN_PREFIX) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', secretBuffer)
    .update(`${SESSION_TOKEN_PREFIX}.${payloadB64}`)
    .digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<SessionClaims>;
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.role !== 'string' ||
      !VALID_ROLES.has(parsed.role as UserRole) ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed as SessionClaims;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader?: string | string[]): string | null {
  if (!authHeader) return null;
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof raw !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match ? match[1].trim() : null;
}

function sanitizeString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function sanitizeManagedUnits(raw: unknown, role: UserRole, fallbackUnit: HospitalUnit): HospitalUnit[] | undefined {
  const list = Array.isArray(raw)
    ? Array.from(
        new Set(
          raw
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 80))
        )
      )
    : [];
  if (role === 'kadep' || role === 'kadiv') {
    return list.length > 0 ? list : [fallbackUnit];
  }
  if (role === 'admin_qr' || role === 'direktur') {
    return undefined;
  }
  return list.length > 0 ? list : undefined;
}

function buildSeededStoreRecords(): StoredAccountRecord[] {
  return createSeedUsers().map((u) => {
    const role = normalizeUserRole(u.role, u.positionLevel);
    const { scryptHash, scryptSalt } = hashPasswordScrypt(u.password);
    return {
      id: u.id,
      name: u.name,
      email: u.email.trim().toLowerCase(),
      role,
      positionLevel: u.positionLevel,
      title: u.title,
      unit: u.unit,
      managedUnits: sanitizeManagedUnits(u.managedUnits, role, u.unit),
      active: u.active,
      createdAt: u.createdAt,
      scryptHash,
      scryptSalt,
    };
  });
}

function isValidStoredAccountRecord(raw: unknown): raw is StoredAccountRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.trim().length > 0 &&
    typeof r.email === 'string' &&
    r.email.includes('@') &&
    typeof r.name === 'string' &&
    typeof r.role === 'string' &&
    VALID_ROLES.has(r.role as UserRole) &&
    typeof r.active === 'boolean'
  );
}

function normalizeLoadedAccounts(raw: unknown): StoredAccountRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidStoredAccountRecord).map((r) => ({
    ...r,
    email: r.email.trim().toLowerCase(),
  }));
}

export class CloudStoragePersistenceError extends Error {
  public readonly status: number;
  public readonly errorCode: string;

  constructor(message: string, errorCode = 'CLOUD_STORAGE_ERROR', status = 503) {
    super(message);
    this.name = 'CloudStoragePersistenceError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

export class ServerAccountStore {
  private readonly filePath: string | null;
  private readonly isReadOnlyRuntime: boolean;
  private readonly getGasWebAppUrlFn: () => string;
  private readonly getGasSyncSecretFn: () => string;
  private readonly explicitKvConfig: { url: string; token: string } | null | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly failureTracker = new Map<string, number[]>();

  private cachedAccounts: StoredAccountRecord[] | null = null;
  private cacheTimestamp = 0;
  private remoteSessionSecret: Buffer | null = null;
  private lastStorageStatus: AccountStorageStatus | null = null;

  constructor(filePathOrOptions?: string | ServerAccountStoreOptions) {
    if (typeof filePathOrOptions === 'string') {
      this.filePath = path.resolve(filePathOrOptions);
      this.isReadOnlyRuntime = process.env.VERCEL === '1';
      this.getGasWebAppUrlFn = () => (process.env.GAS_WEB_APP_URL ?? '').trim();
      this.getGasSyncSecretFn = () => (process.env.GAS_SYNC_SECRET ?? '').trim();
      this.explicitKvConfig = undefined;
      this.fetchImpl = globalThis.fetch.bind(globalThis);
    } else {
      const opts = filePathOrOptions ?? {};
      this.filePath = opts.accountsFilePath ? path.resolve(opts.accountsFilePath) : null;
      this.isReadOnlyRuntime =
        typeof opts.isReadOnlyRuntime === 'boolean'
          ? opts.isReadOnlyRuntime
          : process.env.VERCEL === '1';
      this.getGasWebAppUrlFn =
        opts.getGasWebAppUrl ?? (() => (process.env.GAS_WEB_APP_URL ?? '').trim());
      this.getGasSyncSecretFn =
        opts.getGasSyncSecret ?? (() => (process.env.GAS_SYNC_SECRET ?? '').trim());
      this.explicitKvConfig = opts.kvConfig;
      this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
    }
  }

  private resolveKvConfig(): { url: string; token: string } | null {
    if (this.explicitKvConfig !== undefined) {
      if (!this.explicitKvConfig) return null;
      const validUrl = validateKvRestUrl(this.explicitKvConfig.url);
      if (!validUrl || !this.explicitKvConfig.token.trim()) return null;
      return { url: validUrl, token: this.explicitKvConfig.token.trim() };
    }
    return readKvConfigFromEnv();
  }

  private resolveGasUrl(): string | null {
    return validateGasCloudUrl(this.getGasWebAppUrlFn() || '');
  }

  private getActiveBackendKind(): AccountStorageMode {
    if (this.resolveKvConfig()) return 'kv';
    if (this.resolveGasUrl()) return 'gas';
    if (!this.isReadOnlyRuntime && this.filePath) return 'local';
    return 'unconfigured';
  }

  public getStorageStatus(): AccountStorageStatus {
    if (this.lastStorageStatus) return this.lastStorageStatus;
    const kind = this.getActiveBackendKind();
    if (kind === 'kv') {
      return {
        mode: 'kv',
        cloudSynced: true,
        label: 'Sinkronisasi Cloud Aktif (Redis / Vercel KV)',
        detail: 'Semua akun tersimpan terpusat di cloud dan langsung aktif di seluruh PC & Vercel.',
      };
    }
    if (kind === 'gas') {
      return {
        mode: 'gas',
        cloudSynced: true,
        label: 'Sinkronisasi Cloud Aktif (Google Apps Script)',
        detail: 'Semua akun tersimpan aman di Script Properties Google Apps Script dan sinkron antar PC.',
      };
    }
    if (kind === 'local') {
      return {
        mode: 'local',
        cloudSynced: false,
        label: 'Penyimpanan Server Lokal',
        detail: 'Akun tersimpan di server lokal. Untuk sinkronisasi lintas PC di Vercel, hubungkan Google Apps Script atau Vercel KV.',
      };
    }
    return {
      mode: 'unconfigured',
      cloudSynced: false,
      label: 'Penyimpanan Cloud Vercel Belum Terhubung',
      detail:
        'Atur Environment Variable GAS_WEB_APP_URL (dengan Code.gs terbaru) atau KV_REST_API_URL + KV_REST_API_TOKEN di Vercel lalu Redeploy.',
    };
  }

  private async kvCommand(command: string[]): Promise<unknown> {
    const kv = this.resolveKvConfig();
    if (!kv) {
      throw new CloudStoragePersistenceError('Konfigurasi Redis / Vercel KV tidak tersedia.');
    }
    const response = await this.fetchImpl(kv.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    if (!response.ok) {
      throw new CloudStoragePersistenceError(
        `Penyimpanan Redis / Vercel KV mengembalikan status HTTP ${response.status}.`
      );
    }
    const parsed = (await response.json()) as { result?: unknown; error?: string };
    if (parsed.error) {
      throw new CloudStoragePersistenceError(`Redis / Vercel KV gagal: ${parsed.error}`);
    }
    return parsed.result;
  }

  private async loadFromKv(): Promise<StoredAccountRecord[] | null> {
    const result = await this.kvCommand(['GET', KV_ACCOUNTS_KEY]);
    if (typeof result !== 'string' || !result.trim()) return null;
    try {
      const parsed = JSON.parse(result) as { accounts?: unknown } | unknown[];
      const list = Array.isArray(parsed)
        ? normalizeLoadedAccounts(parsed)
        : normalizeLoadedAccounts(parsed?.accounts);
      return list.length > 0 ? list : null;
    } catch {
      return null;
    }
  }

  private async saveToKv(accounts: StoredAccountRecord[]): Promise<void> {
    const payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), accounts });
    await this.kvCommand(['SET', KV_ACCOUNTS_KEY, payload]);
    this.lastStorageStatus = {
      mode: 'kv',
      cloudSynced: true,
      label: 'Sinkronisasi Cloud Aktif (Redis / Vercel KV)',
      detail: 'Semua akun tersimpan terpusat di cloud dan langsung aktif di seluruh PC & Vercel.',
    };
  }

  private async callGasAuthAction(
    action: 'auth_load' | 'auth_save',
    accounts?: StoredAccountRecord[]
  ): Promise<{
    ok: boolean;
    accounts?: StoredAccountRecord[];
    sessionSecret?: string;
    error?: string;
    unsupportedAction?: boolean;
  }> {
    const gasUrl = this.resolveGasUrl();
    if (!gasUrl) {
      return { ok: false, error: 'URL Google Apps Script belum diatur atau tidak valid.' };
    }
    const secret = this.getGasSyncSecretFn();
    const response = await this.fetchImpl(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
        action,
        actorRole: 'admin_qr',
        secret: secret || undefined,
        accounts: action === 'auth_save' ? accounts : undefined,
      }),
    });
    const text = await response.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error:
          'Respon Google Apps Script bukan JSON valid. Pastikan Web App di-deploy ulang dengan akses "Anyone".',
      };
    }

    if (typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.trim().length >= 16) {
      this.remoteSessionSecret = crypto
        .createHash('sha256')
        .update(parsed.sessionSecret.trim())
        .digest();
    }

    if (!response.ok || parsed.ok !== true) {
      const errMsg = typeof parsed.error === 'string' ? parsed.error : `GAS HTTP ${response.status}`;
      const unsupportedAction =
        /aksi tidak dikenal/i.test(errMsg) || /unknown action/i.test(errMsg);
      return { ok: false, error: errMsg, unsupportedAction };
    }

    return {
      ok: true,
      accounts: Array.isArray(parsed.accounts) ? normalizeLoadedAccounts(parsed.accounts) : undefined,
      sessionSecret: typeof parsed.sessionSecret === 'string' ? parsed.sessionSecret : undefined,
    };
  }

  private readLocalAccounts(): StoredAccountRecord[] | null {
    if (!this.filePath) return null;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as { accounts?: unknown };
        const list = normalizeLoadedAccounts(parsed?.accounts);
        if (list.length > 0) return list;
      }
    } catch {
      // Ignore corrupt/missing file
    }
    return null;
  }

  private writeLocalAccounts(accounts: StoredAccountRecord[]): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ version: 1, accounts }, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, this.filePath);
  }

  private async ensureInitialized(forceRefresh = false): Promise<StoredAccountRecord[]> {
    const now = Date.now();
    if (!forceRefresh && this.cachedAccounts && now - this.cacheTimestamp < REMOTE_CACHE_TTL_MS) {
      return this.cachedAccounts.map((acc) => ({ ...acc }));
    }

    const backend = this.getActiveBackendKind();

    if (backend === 'kv') {
      try {
        const existing = await this.loadFromKv();
        if (existing && existing.length > 0) {
          this.cachedAccounts = existing;
          this.cacheTimestamp = now;
          this.lastStorageStatus = {
            mode: 'kv',
            cloudSynced: true,
            label: 'Sinkronisasi Cloud Aktif (Redis / Vercel KV)',
            detail: 'Semua akun tersimpan terpusat di cloud dan langsung aktif di seluruh PC & Vercel.',
          };
          return existing.map((acc) => ({ ...acc }));
        }
        // Only bootstrap seed data ONCE when KV genuinely has zero accounts
        const bootstrap = this.readLocalAccounts() ?? buildSeededStoreRecords();
        await this.saveToKv(bootstrap);
        this.cachedAccounts = bootstrap;
        this.cacheTimestamp = now;
        return bootstrap.map((acc) => ({ ...acc }));
      } catch (err) {
        // Never overwrite existing cached or local accounts with seed data on transient KV outage
        if (this.cachedAccounts && this.cachedAccounts.length > 0) {
          return this.cachedAccounts.map((acc) => ({ ...acc }));
        }
        const localBackup = this.readLocalAccounts();
        if (localBackup && localBackup.length > 0) {
          this.cachedAccounts = localBackup;
          this.cacheTimestamp = now;
          return localBackup.map((acc) => ({ ...acc }));
        }
        throw err;
      }
    }

    if (backend === 'gas') {
      try {
        const loaded = await this.callGasAuthAction('auth_load');
        if (loaded.ok) {
          this.lastStorageStatus = {
            mode: 'gas',
            cloudSynced: true,
            label: 'Sinkronisasi Cloud Aktif (Google Apps Script)',
            detail: 'Semua akun tersimpan aman di Google Apps Script dan langsung sinkron antar PC.',
          };
          if (loaded.accounts && loaded.accounts.length > 0) {
            this.cachedAccounts = loaded.accounts;
            this.cacheTimestamp = now;
            // Best-effort mirror to local disk on writable Express runtime
            if (!this.isReadOnlyRuntime && this.filePath) {
              try {
                this.writeLocalAccounts(loaded.accounts);
              } catch {
                // Non-fatal
              }
            }
            return loaded.accounts.map((acc) => ({ ...acc }));
          }
          // First-time bootstrap ONLY when GAS vault genuinely has zero accounts
          const bootstrap =
            (this.cachedAccounts && this.cachedAccounts.length > 0 ? this.cachedAccounts : null) ??
            this.readLocalAccounts() ??
            buildSeededStoreRecords();
          const saved = await this.callGasAuthAction('auth_save', bootstrap);
          if (saved.ok) {
            this.cachedAccounts = bootstrap;
            this.cacheTimestamp = now;
            if (!this.isReadOnlyRuntime && this.filePath) {
              try {
                this.writeLocalAccounts(bootstrap);
              } catch {
                // Non-fatal
              }
            }
            return bootstrap.map((acc) => ({ ...acc }));
          }
        } else if (loaded.unsupportedAction) {
          this.lastStorageStatus = {
            mode: this.isReadOnlyRuntime ? 'unconfigured' : 'local',
            cloudSynced: false,
            label: 'Code.gs Apps Script Perlu Diperbarui',
            detail:
              'Salin kode Code.gs terbaru dari menu Sinkronisasi Database ke Google Apps Script lalu lakukan Deploy versi baru agar sinkronisasi akun antar PC aktif.',
          };
        } else {
          this.lastStorageStatus = {
            mode: this.isReadOnlyRuntime ? 'unconfigured' : 'local',
            cloudSynced: false,
            label: 'Gagal Terhubung ke Google Apps Script',
            detail: loaded.error,
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.';
        this.lastStorageStatus = {
          mode: this.isReadOnlyRuntime ? 'unconfigured' : 'local',
          cloudSynced: false,
          label: 'Gagal Terhubung ke Google Apps Script',
          detail: msg,
        };
      }

      // On transient GAS failure, preserve already-loaded accounts in memory rather than resetting to seed
      if (this.cachedAccounts && this.cachedAccounts.length > 0) {
        return this.cachedAccounts.map((acc) => ({ ...acc }));
      }
    }

    // Local writable fallback (Express / dev) — never overwrite non-empty local accounts with seed
    if (!this.isReadOnlyRuntime && this.filePath) {
      const localExisting = this.readLocalAccounts();
      if (localExisting && localExisting.length > 0) {
        this.cachedAccounts = localExisting;
        this.cacheTimestamp = now;
        if (!this.lastStorageStatus) {
          this.lastStorageStatus = {
            mode: 'local',
            cloudSynced: false,
            label: 'Penyimpanan Server Lokal',
            detail: 'Akun tersimpan di server lokal.',
          };
        }
        return localExisting.map((acc) => ({ ...acc }));
      }
      // Seed ONLY when no accounts file exists yet (zero accounts)
      const seeded = buildSeededStoreRecords();
      this.writeLocalAccounts(seeded);
      this.cachedAccounts = seeded;
      this.cacheTimestamp = now;
      return seeded.map((acc) => ({ ...acc }));
    }

    // Read-only Vercel without active cloud storage: preserve cached accounts if present, else seed once
    if (this.cachedAccounts && this.cachedAccounts.length > 0) {
      return this.cachedAccounts.map((acc) => ({ ...acc }));
    }
    const seeded = buildSeededStoreRecords();
    this.cachedAccounts = seeded;
    this.cacheTimestamp = now;
    if (!this.lastStorageStatus) {
      this.lastStorageStatus = {
        mode: 'unconfigured',
        cloudSynced: false,
        label: 'Penyimpanan Cloud Vercel Belum Terhubung',
        detail:
          'Atur Environment Variable GAS_WEB_APP_URL (dengan Code.gs terbaru) atau KV_REST_API_URL + KV_REST_API_TOKEN di Vercel lalu Redeploy.',
      };
    }
    return seeded.map((acc) => ({ ...acc }));
  }

  private async persistAccounts(accounts: StoredAccountRecord[]): Promise<void> {
    const backend = this.getActiveBackendKind();

    if (backend === 'kv') {
      await this.saveToKv(accounts);
      this.cachedAccounts = accounts.map((acc) => ({ ...acc }));
      this.cacheTimestamp = Date.now();
      return;
    }

    if (backend === 'gas') {
      const saved = await this.callGasAuthAction('auth_save', accounts);
      if (saved.ok) {
        this.cachedAccounts = accounts.map((acc) => ({ ...acc }));
        this.cacheTimestamp = Date.now();
        this.lastStorageStatus = {
          mode: 'gas',
          cloudSynced: true,
          label: 'Sinkronisasi Cloud Aktif (Google Apps Script)',
          detail: 'Semua akun tersimpan aman di Google Apps Script dan langsung sinkron antar PC.',
        };
        if (!this.isReadOnlyRuntime && this.filePath) {
          try {
            this.writeLocalAccounts(accounts);
          } catch {
            // Non-fatal mirror write
          }
        }
        return;
      }

      if (saved.unsupportedAction) {
        this.lastStorageStatus = {
          mode: this.isReadOnlyRuntime ? 'unconfigured' : 'local',
          cloudSynced: false,
          label: 'Code.gs Apps Script Perlu Diperbarui',
          detail:
            'Salin kode Code.gs terbaru dari menu Sinkronisasi Database ke Google Apps Script lalu Deploy versi baru agar akun tersinkronisasi antar PC.',
        };
        if (!this.isReadOnlyRuntime && this.filePath) {
          this.writeLocalAccounts(accounts);
          this.cachedAccounts = accounts.map((acc) => ({ ...acc }));
          this.cacheTimestamp = Date.now();
          return;
        }
        throw new CloudStoragePersistenceError(
          'Google Apps Script Anda belum menggunakan kode Code.gs terbaru (aksi auth_save belum aktif). Silakan salin Code.gs terbaru dari menu Sinkronisasi Database, tempel ke Google Apps Script, lalu klik Deploy -> New deployment (atau hubungkan Upstash Redis / Vercel KV di Vercel).',
          'GAS_SCRIPT_OUTDATED',
          503
        );
      }

      if (!this.isReadOnlyRuntime && this.filePath) {
        this.writeLocalAccounts(accounts);
        this.cachedAccounts = accounts.map((acc) => ({ ...acc }));
        this.cacheTimestamp = Date.now();
        return;
      }

      throw new CloudStoragePersistenceError(
        `Gagal menyimpan akun ke Google Apps Script: ${saved.error || 'Koneksi bermasalah.'}`,
        'GAS_SAVE_FAILED',
        502
      );
    }

    if (!this.isReadOnlyRuntime && this.filePath) {
      this.writeLocalAccounts(accounts);
      this.cachedAccounts = accounts.map((acc) => ({ ...acc }));
      this.cacheTimestamp = Date.now();
      return;
    }

    throw new CloudStoragePersistenceError(
      'Penyimpanan cloud akun belum terhubung di Vercel. Tambahkan Environment Variable GAS_WEB_APP_URL (dengan Code.gs terbaru) atau hubungkan Upstash Redis / Vercel KV (KV_REST_API_URL & KV_REST_API_TOKEN) di dashboard Vercel lalu Redeploy agar akun baru tersinkronisasi di semua PC.',
      'CLOUD_STORAGE_REQUIRED',
      503
    );
  }

  public async getSessionSecretBuffer(): Promise<Buffer> {
    const fromEnv = deriveEnvSessionSecret();
    if (fromEnv) return fromEnv;
    if (this.remoteSessionSecret) return this.remoteSessionSecret;
    if (this.getActiveBackendKind() === 'gas') {
      try {
        await this.callGasAuthAction('auth_load');
        if (this.remoteSessionSecret) return this.remoteSessionSecret;
      } catch {
        // Fallback below
      }
    }
    return fallbackEphemeralSecret;
  }

  public async signSessionTokenAsync(
    record: Pick<StoredAccountRecord, 'id' | 'email' | 'role'>
  ): Promise<string> {
    const secret = await this.getSessionSecretBuffer();
    return signSessionToken(record, secret);
  }

  public async verifySessionTokenAsync(rawToken: string | undefined | null): Promise<SessionClaims | null> {
    const secret = await this.getSessionSecretBuffer();
    return verifySessionToken(rawToken, secret);
  }

  private isRateLimited(throttleKey: string): boolean {
    const now = Date.now();
    const recent = (this.failureTracker.get(throttleKey) ?? []).filter(
      (ts) => now - ts < LOGIN_WINDOW_MS
    );
    this.failureTracker.set(throttleKey, recent);
    return recent.length >= LOGIN_MAX_FAILURES;
  }

  private recordFailure(throttleKey: string): void {
    const now = Date.now();
    const recent = (this.failureTracker.get(throttleKey) ?? []).filter(
      (ts) => now - ts < LOGIN_WINDOW_MS
    );
    recent.push(now);
    this.failureTracker.set(throttleKey, recent);
  }

  private clearFailures(throttleKey: string): void {
    this.failureTracker.delete(throttleKey);
  }

  public async listPublicAccounts(forceRefresh = true): Promise<PublicUserAccount[]> {
    const accounts = await this.ensureInitialized(forceRefresh);
    return accounts.map(toPublicAccount);
  }

  public async getPublicAccountById(
    userId: string,
    forceRefresh = false
  ): Promise<PublicUserAccount | null> {
    let accounts = await this.ensureInitialized(forceRefresh);
    let found = accounts.find((acc) => acc.id === userId);
    if (!found && !forceRefresh) {
      accounts = await this.ensureInitialized(true);
      found = accounts.find((acc) => acc.id === userId);
    }
    return found ? toPublicAccount(found) : null;
  }

  public async authenticate(params: {
    email: unknown;
    password: unknown;
    selectedRole: unknown;
    clientKey?: string;
  }): Promise<
    | { ok: true; user: PublicUserAccount; token: string; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode: string; error: string }
  > {
    const normalizedEmail = sanitizeString(params.email, 160).toLowerCase();
    const rawPassword = typeof params.password === 'string' ? params.password : '';
    const trimmedPassword = rawPassword.trim();
    const selectedRole = sanitizeString(params.selectedRole, 32) as UserRole;

    if (!normalizedEmail || !normalizedEmail.includes('@') || !trimmedPassword) {
      return {
        ok: false,
        status: 400,
        errorCode: 'INVALID_CREDENTIALS_INPUT',
        error: 'Mohon masukkan email karyawan dan kata sandi resmi Anda.',
      };
    }

    if (!VALID_ROLES.has(selectedRole)) {
      return {
        ok: false,
        status: 400,
        errorCode: 'INVALID_ROLE',
        error: 'Peran login yang dipilih tidak valid.',
      };
    }

    const throttleKey = `${params.clientKey || 'local'}::${normalizedEmail}`;
    if (this.isRateLimited(throttleKey)) {
      return {
        ok: false,
        status: 429,
        errorCode: 'TOO_MANY_ATTEMPTS',
        error: 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa menit sebelum mencoba lagi.',
      };
    }

    // Always try a fresh load if not found or if password fails against warm cache
    const tryFindAndVerify = async (forceRefresh: boolean) => {
      const accounts = await this.ensureInitialized(forceRefresh);
      const index = accounts.findIndex((acc) => acc.email.toLowerCase() === normalizedEmail);
      if (index === -1) {
        return { kind: 'not_found' as const, accounts };
      }
      const account = accounts[index];
      if (!account.active) {
        return { kind: 'inactive' as const, accounts, account };
      }

      let passwordMatches = false;
      let matchedPlain = rawPassword;
      let upgradedLegacy = false;

      if (account.scryptHash && account.scryptSalt) {
        passwordMatches = verifyScryptPassword(rawPassword, account.scryptHash, account.scryptSalt);
        if (!passwordMatches && trimmedPassword !== rawPassword) {
          passwordMatches = verifyScryptPassword(trimmedPassword, account.scryptHash, account.scryptSalt);
          matchedPlain = trimmedPassword;
        }
      } else if (account.legacyPasswordHash && account.legacyPasswordSalt) {
        const legacyCandidate = {
          passwordHash: account.legacyPasswordHash,
          passwordSalt: account.legacyPasswordSalt,
        };
        passwordMatches = verifyLegacyClientPassword(rawPassword, legacyCandidate);
        if (!passwordMatches && trimmedPassword !== rawPassword) {
          passwordMatches = verifyLegacyClientPassword(trimmedPassword, legacyCandidate);
          matchedPlain = trimmedPassword;
        }
        if (passwordMatches) {
          upgradedLegacy = true;
        }
      }

      if (!passwordMatches) {
        return { kind: 'wrong_password' as const, accounts, account };
      }

      if (account.role !== selectedRole) {
        return { kind: 'role_mismatch' as const, accounts, account };
      }

      if (upgradedLegacy) {
        const upgraded = hashPasswordScrypt(matchedPlain);
        accounts[index] = {
          ...account,
          scryptHash: upgraded.scryptHash,
          scryptSalt: upgraded.scryptSalt,
          legacyPasswordHash: undefined,
          legacyPasswordSalt: undefined,
          updatedAt: new Date().toISOString(),
        };
        try {
          await this.persistAccounts(accounts);
        } catch {
          // Non-fatal: login still succeeds even if opportunistic upgrade write fails
        }
      }

      return { kind: 'ok' as const, account };
    };

    const usedWarmCache = Boolean(
      this.cachedAccounts && Date.now() - this.cacheTimestamp < REMOTE_CACHE_TTL_MS
    );
    let check = await tryFindAndVerify(false);
    if (check.kind !== 'ok' && usedWarmCache) {
      check = await tryFindAndVerify(true);
    }

    if (check.kind === 'not_found') {
      this.recordFailure(throttleKey);
      return {
        ok: false,
        status: 401,
        errorCode: 'EMAIL_NOT_FOUND',
        error: 'Akun email tidak terdaftar. Hubungi Admin QR untuk pembuatan akun resmi.',
      };
    }

    if (check.kind === 'inactive') {
      return {
        ok: false,
        status: 403,
        errorCode: 'ACCOUNT_INACTIVE',
        error: 'Akun Anda sedang dinonaktifkan oleh Admin QR.',
      };
    }

    if (check.kind === 'wrong_password') {
      this.recordFailure(throttleKey);
      return {
        ok: false,
        status: 401,
        errorCode: 'WRONG_PASSWORD',
        error: 'Kata sandi salah. Silakan periksa kembali.',
      };
    }

    if (check.kind === 'role_mismatch') {
      const expectedLabel = getRoleDisplayLabel(selectedRole);
      const actualLabel = getRoleDisplayLabel(check.account.role);
      return {
        ok: false,
        status: 403,
        errorCode: 'ROLE_MISMATCH',
        error: `Akun ini terdaftar pada peran "${actualLabel}", bukan "${expectedLabel}". Silakan pilih tab peran yang sesuai.`,
      };
    }

    this.clearFailures(throttleKey);
    const token = await this.signSessionTokenAsync(check.account);
    return {
      ok: true,
      user: toPublicAccount(check.account),
      token,
      storage: this.getStorageStatus(),
    };
  }

  public async createAccount(input: {
    name: unknown;
    email: unknown;
    password: unknown;
    role: unknown;
    positionLevel: unknown;
    title: unknown;
    unit: unknown;
    managedUnits?: unknown;
    createdAt?: unknown;
  }): Promise<
    | { ok: true; user: PublicUserAccount; accounts: PublicUserAccount[]; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode?: string; error: string }
  > {
    const name = sanitizeString(input.name, 120);
    const email = sanitizeString(input.email, 160).toLowerCase();
    const password = typeof input.password === 'string' ? input.password.trim() : '';
    const rawRole = sanitizeString(input.role, 32) as UserRole;
    const rawPos = sanitizeString(input.positionLevel, 32) as UserPositionLevel;
    const title = sanitizeString(input.title, 120);
    const unit = sanitizeString(input.unit, 80);

    if (!name || !title || !unit) {
      return { ok: false, status: 400, error: 'Nama, jabatan, dan unit wajib diisi.' };
    }
    if (!email || !email.includes('@')) {
      return { ok: false, status: 400, error: 'Format email karyawan tidak valid.' };
    }
    if (password.length < 6 || password.length > 128) {
      return { ok: false, status: 400, error: 'Kata sandi harus 6 sampai 128 karakter.' };
    }
    if (!VALID_ROLES.has(rawRole)) {
      return { ok: false, status: 400, error: 'Peran akun tidak valid.' };
    }
    const positionLevel: UserPositionLevel = VALID_POSITIONS.has(rawPos)
      ? rawPos
      : rawRole === 'kadep'
      ? 'kadept'
      : rawRole;

    try {
      const accounts = await this.ensureInitialized(true);
      if (accounts.some((acc) => acc.email.toLowerCase() === email)) {
        return { ok: false, status: 409, error: 'Email karyawan sudah terdaftar pada sistem.' };
      }

      const { scryptHash, scryptSalt } = hashPasswordScrypt(password);
      const nowIso = new Date().toISOString();
      const createdDate = sanitizeString(input.createdAt, 20) || nowIso.slice(0, 10);

      const record: StoredAccountRecord = {
        id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        name,
        email,
        role: rawRole,
        positionLevel,
        title,
        unit,
        managedUnits: sanitizeManagedUnits(input.managedUnits, rawRole, unit),
        active: true,
        createdAt: createdDate,
        updatedAt: nowIso,
        scryptHash,
        scryptSalt,
      };

      const next = [record, ...accounts];
      await this.persistAccounts(next);
      return {
        ok: true,
        user: toPublicAccount(record),
        accounts: next.map(toPublicAccount),
        storage: this.getStorageStatus(),
      };
    } catch (err) {
      if (err instanceof CloudStoragePersistenceError) {
        return { ok: false, status: err.status, errorCode: err.errorCode, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan akun baru ke penyimpanan.';
      return { ok: false, status: 500, error: msg };
    }
  }

  public async updateAccount(
    userId: string,
    actorUserId: string,
    patch: {
      name?: unknown;
      email?: unknown;
      role?: unknown;
      positionLevel?: unknown;
      title?: unknown;
      unit?: unknown;
      managedUnits?: unknown;
      active?: unknown;
    }
  ): Promise<
    | { ok: true; user: PublicUserAccount; accounts: PublicUserAccount[]; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode?: string; error: string }
  > {
    try {
      const accounts = await this.ensureInitialized(true);
      const idx = accounts.findIndex((acc) => acc.id === userId);
      if (idx === -1) {
        return { ok: false, status: 404, error: 'Akun tidak ditemukan.' };
      }

      const existing = accounts[idx];
      const nextName = patch.name !== undefined ? sanitizeString(patch.name, 120) : existing.name;
      const nextEmail =
        patch.email !== undefined ? sanitizeString(patch.email, 160).toLowerCase() : existing.email;
      const nextRole =
        patch.role !== undefined ? (sanitizeString(patch.role, 32) as UserRole) : existing.role;
      const nextPos =
        patch.positionLevel !== undefined
          ? (sanitizeString(patch.positionLevel, 32) as UserPositionLevel)
          : existing.positionLevel;
      const nextTitle = patch.title !== undefined ? sanitizeString(patch.title, 120) : existing.title;
      const nextUnit = patch.unit !== undefined ? sanitizeString(patch.unit, 80) : existing.unit;
      const nextActive = typeof patch.active === 'boolean' ? patch.active : existing.active;

      if (!nextName || !nextTitle || !nextUnit) {
        return { ok: false, status: 400, error: 'Nama, jabatan, dan unit wajib diisi.' };
      }
      if (!nextEmail || !nextEmail.includes('@')) {
        return { ok: false, status: 400, error: 'Format email tidak valid.' };
      }
      if (!VALID_ROLES.has(nextRole)) {
        return { ok: false, status: 400, error: 'Peran akun tidak valid.' };
      }
      if (!VALID_POSITIONS.has(nextPos)) {
        return { ok: false, status: 400, error: 'Tingkat jabatan tidak valid.' };
      }
      if (accounts.some((acc) => acc.id !== userId && acc.email.toLowerCase() === nextEmail)) {
        return { ok: false, status: 409, error: 'Email tersebut sudah digunakan akun lain.' };
      }
      if (userId === actorUserId && nextRole !== 'admin_qr') {
        return {
          ok: false,
          status: 400,
          error: 'Anda tidak dapat menurunkan peran Admin QR pada akun Anda sendiri.',
        };
      }
      if (userId === actorUserId && !nextActive) {
        return {
          ok: false,
          status: 400,
          error: 'Anda tidak dapat menonaktifkan akun yang sedang digunakan untuk login.',
        };
      }

      const updated: StoredAccountRecord = {
        ...existing,
        name: nextName,
        email: nextEmail,
        role: nextRole,
        positionLevel: nextPos,
        title: nextTitle,
        unit: nextUnit,
        managedUnits:
          patch.managedUnits !== undefined || patch.role !== undefined || patch.unit !== undefined
            ? sanitizeManagedUnits(patch.managedUnits ?? existing.managedUnits, nextRole, nextUnit)
            : existing.managedUnits,
        active: nextActive,
        updatedAt: new Date().toISOString(),
      };

      accounts[idx] = updated;
      await this.persistAccounts(accounts);
      return {
        ok: true,
        user: toPublicAccount(updated),
        accounts: accounts.map(toPublicAccount),
        storage: this.getStorageStatus(),
      };
    } catch (err) {
      if (err instanceof CloudStoragePersistenceError) {
        return { ok: false, status: err.status, errorCode: err.errorCode, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Gagal memperbarui data akun.';
      return { ok: false, status: 500, error: msg };
    }
  }

  public async resetPassword(
    userId: string,
    newPassword: unknown
  ): Promise<
    | { ok: true; user: PublicUserAccount; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode?: string; error: string }
  > {
    const cleanPwd = typeof newPassword === 'string' ? newPassword.trim() : '';
    if (cleanPwd.length < 6 || cleanPwd.length > 128) {
      return { ok: false, status: 400, error: 'Kata sandi baru minimal 6 karakter.' };
    }

    try {
      const accounts = await this.ensureInitialized(true);
      const idx = accounts.findIndex((acc) => acc.id === userId);
      if (idx === -1) {
        return { ok: false, status: 404, error: 'Akun tidak ditemukan.' };
      }

      const { scryptHash, scryptSalt } = hashPasswordScrypt(cleanPwd);
      accounts[idx] = {
        ...accounts[idx],
        scryptHash,
        scryptSalt,
        legacyPasswordHash: undefined,
        legacyPasswordSalt: undefined,
        updatedAt: new Date().toISOString(),
      };
      await this.persistAccounts(accounts);
      return { ok: true, user: toPublicAccount(accounts[idx]), storage: this.getStorageStatus() };
    } catch (err) {
      if (err instanceof CloudStoragePersistenceError) {
        return { ok: false, status: err.status, errorCode: err.errorCode, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Gagal mereset kata sandi.';
      return { ok: false, status: 500, error: msg };
    }
  }

  public async deleteAccount(
    userId: string,
    actorUserId: string
  ): Promise<
    | { ok: true; accounts: PublicUserAccount[]; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode?: string; error: string }
  > {
    if (userId === actorUserId) {
      return {
        ok: false,
        status: 400,
        error: 'Anda tidak dapat menghapus akun yang sedang digunakan untuk login.',
      };
    }

    try {
      const accounts = await this.ensureInitialized(true);
      const target = accounts.find((acc) => acc.id === userId);
      if (!target) {
        return { ok: false, status: 404, error: 'Akun tidak ditemukan.' };
      }
      const next = accounts.filter((acc) => acc.id !== userId);
      await this.persistAccounts(next);
      return { ok: true, accounts: next.map(toPublicAccount), storage: this.getStorageStatus() };
    } catch (err) {
      if (err instanceof CloudStoragePersistenceError) {
        return { ok: false, status: err.status, errorCode: err.errorCode, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Gagal menghapus akun.';
      return { ok: false, status: 500, error: msg };
    }
  }

  /**
   * Non-destructive one-time migration: imports custom accounts created in Admin QR's
   * browser localStorage prior to cloud persistence, preserving their salted hashes.
   */
  public async importLegacyAccounts(
    candidates: LegacyImportCandidate[]
  ): Promise<
    | { ok: true; importedCount: number; accounts: PublicUserAccount[]; storage: AccountStorageStatus }
    | { ok: false; status: number; errorCode?: string; error: string }
  > {
    try {
      const accounts = await this.ensureInitialized(true);
      const existingEmails = new Set(accounts.map((acc) => acc.email.toLowerCase()));
      let importedCount = 0;

      for (const raw of candidates.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const email = sanitizeString(raw.email, 160).toLowerCase();
        const name = sanitizeString(raw.name, 120);
        const title = sanitizeString(raw.title, 120);
        const unit = sanitizeString(raw.unit, 80);
        const role = normalizeUserRole(
          sanitizeString(raw.role, 32) as UserRole,
          sanitizeString(raw.positionLevel, 32) as UserPositionLevel
        );
        const rawPos = sanitizeString(raw.positionLevel, 32) as UserPositionLevel;
        const positionLevel: UserPositionLevel = VALID_POSITIONS.has(rawPos)
          ? rawPos
          : role === 'kadep'
          ? 'kadept'
          : role;
        const legacyHash = sanitizeString(raw.passwordHash, 200);
        const legacySalt = sanitizeString(raw.passwordSalt, 120);

        if (
          !email ||
          !email.includes('@') ||
          existingEmails.has(email) ||
          !name ||
          !title ||
          !unit ||
          !legacyHash.startsWith('mhkn_s1$') ||
          legacySalt.length < 8
        ) {
          continue;
        }

        const id =
          sanitizeString(raw.id, 80) ||
          `usr-mig-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        accounts.unshift({
          id: accounts.some((acc) => acc.id === id)
            ? `${id}-${crypto.randomBytes(2).toString('hex')}`
            : id,
          name,
          email,
          role,
          positionLevel,
          title,
          unit,
          managedUnits: sanitizeManagedUnits(raw.managedUnits, role, unit),
          active: typeof raw.active === 'boolean' ? raw.active : true,
          createdAt: sanitizeString(raw.createdAt, 20) || new Date().toISOString().slice(0, 10),
          updatedAt: new Date().toISOString(),
          legacyPasswordHash: legacyHash,
          legacyPasswordSalt: legacySalt,
        });
        existingEmails.add(email);
        importedCount += 1;
      }

      if (importedCount > 0) {
        await this.persistAccounts(accounts);
      }

      return {
        ok: true,
        importedCount,
        accounts: accounts.map(toPublicAccount),
        storage: this.getStorageStatus(),
      };
    } catch (err) {
      if (err instanceof CloudStoragePersistenceError) {
        return { ok: false, status: err.status, errorCode: err.errorCode, error: err.message };
      }
      const msg = err instanceof Error ? err.message : 'Gagal mengimpor akun lokal ke cloud.';
      return { ok: false, status: 500, error: msg };
    }
  }
}

function readBundledGasUrlFallback(): string {
  const fromEnv = (process.env.GAS_WEB_APP_URL ?? '').trim();
  if (fromEnv) return fromEnv;
  try {
    const configPath = path.resolve(process.cwd(), 'data', 'sikendi-sync-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { webAppUrl?: unknown };
      if (typeof parsed.webAppUrl === 'string' && parsed.webAppUrl.trim()) {
        return parsed.webAppUrl.trim();
      }
    }
  } catch {
    // Non-fatal on serverless runtimes without bundled data dir
  }
  return BUNDLED_SYNC_CONFIG.webAppUrl;
}

let sharedStoreSingleton: ServerAccountStore | null = null;

export function getSharedAccountStore(): ServerAccountStore {
  if (!sharedStoreSingleton) {
    sharedStoreSingleton = new ServerAccountStore({
      accountsFilePath: path.resolve(process.cwd(), 'data', 'sikendi-accounts.json'),
      isReadOnlyRuntime: process.env.VERCEL === '1',
      getGasWebAppUrl: readBundledGasUrlFallback,
      getGasSyncSecret: () => (process.env.GAS_SYNC_SECRET ?? '').trim(),
    });
  }
  return sharedStoreSingleton;
}
