import { getSharedAccountStore } from '../../../src/server/accountStore.ts';
import {
  getJsonBody,
  getRouteParam,
  requireAdminQrSession,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../../src/server/httpAuth.ts';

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

  const targetId = getRouteParam(req, 'id');
  if (!targetId) {
    res.status(400).json({ ok: false, error: 'ID akun tidak valid.' });
    return;
  }

  const body = getJsonBody(req);
  const result = await store.resetPassword(targetId, body.newPassword);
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
    storage: result.storage,
  });
}
