import { getSharedAccountStore } from '../../src/server/accountStore.ts';
import {
  requireAuthenticatedSession,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../src/server/httpAuth.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse): Promise<void> {
  setNoStoreSecurityHeaders(res);

  if ((req.method ?? '').toUpperCase() !== 'GET') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      error: 'Metode HTTP tidak diizinkan. Gunakan GET.',
    });
    return;
  }

  const store = getSharedAccountStore();
  const claims = await requireAuthenticatedSession(req, res, store);
  if (!claims) return;

  const user = await store.getPublicAccountById(claims.sub, false);
  if (!user) {
    res.status(401).json({
      ok: false,
      errorCode: 'UNAUTHORIZED',
      error: 'Akun tidak ditemukan.',
    });
    return;
  }

  res.status(200).json({
    ok: true,
    user,
    token: claims.rawToken,
    storage: store.getStorageStatus(),
  });
}
