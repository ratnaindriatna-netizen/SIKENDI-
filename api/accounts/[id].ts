import { getSharedAccountStore } from '../../src/server/accountStore.ts';
import {
  getJsonBody,
  getRouteParam,
  requireAdminQrSession,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../src/server/httpAuth.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse): Promise<void> {
  setNoStoreSecurityHeaders(res);

  const method = (req.method ?? '').toUpperCase();
  if (method !== 'PATCH' && method !== 'DELETE') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      error: 'Metode HTTP tidak diizinkan. Gunakan PATCH atau DELETE.',
    });
    return;
  }

  const store = getSharedAccountStore();
  const claims = await requireAdminQrSession(req, res, store);
  if (!claims) return;

  const targetId = getRouteParam(req, 'id');
  if (!targetId) {
    res.status(400).json({ ok: false, error: 'ID akun tidak valid.' });
    return;
  }

  if (method === 'PATCH') {
    const body = getJsonBody(req);
    const result = await store.updateAccount(targetId, claims.sub, {
      name: body.name,
      email: body.email,
      role: body.role,
      positionLevel: body.positionLevel,
      title: body.title,
      unit: body.unit,
      managedUnits: body.managedUnits,
      active: body.active,
    });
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
      user: result.user,
      accounts: result.accounts,
      storage: result.storage,
    });
    return;
  }

  const result = await store.deleteAccount(targetId, claims.sub);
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
    accounts: result.accounts,
    storage: result.storage,
  });
}
