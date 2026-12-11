import { getSharedAccountStore } from '../../src/server/accountStore.ts';
import {
  getClientIp,
  getJsonBody,
  setNoStoreSecurityHeaders,
  setSessionCookie,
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
  const body = getJsonBody(req);
  const result = await store.authenticate({
    email: body.email,
    password: body.password,
    selectedRole: body.selectedRole,
    clientKey: getClientIp(req),
  });

  if (!result.ok) {
    res.status(result.status).json({
      ok: false,
      errorCode: result.errorCode,
      error: result.error,
    });
    return;
  }

  setSessionCookie(req, res, result.token);
  res.status(200).json({
    ok: true,
    user: result.user,
    token: result.token,
    storage: result.storage,
  });
}
