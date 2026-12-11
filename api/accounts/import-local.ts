import {
  getSharedAccountStore,
  type LegacyImportCandidate,
} from '../../src/server/accountStore.ts';
import {
  getJsonBody,
  requireAdminQrSession,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../src/server/httpAuth.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse): Promise<void> {
  setNoStoreSecurityHeaders(res);

  if ((req.method ?? '').toUpperCase() !== 'POST') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      error: 'Metode HTTP tidak diizinkan. Gunakan POST.',
    });
    return;
  }

  const store = getSharedAccountStore();
  const claims = await requireAdminQrSession(req, res, store);
  if (!claims) return;

  const body = getJsonBody(req);
  const rawList = Array.isArray(body.accounts) ? (body.accounts as LegacyImportCandidate[]) : [];
  const result = await store.importLegacyAccounts(rawList);
  if (!result.ok) {
    res.status(result.status).json({
      ok: false,
      errorCode: result.errorCode,
      error: result.error,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    importedCount: result.importedCount,
    accounts: result.accounts,
    storage: result.storage,
  });
}
