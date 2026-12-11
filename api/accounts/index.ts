import { getSharedAccountStore } from '../../src/server/accountStore.ts';
import {
  getJsonBody,
  requireAdminQrSession,
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../../src/server/httpAuth.ts';

export default async function handler(req: HttpLikeRequest, res: HttpLikeResponse): Promise<void> {
  setNoStoreSecurityHeaders(res);

  const method = (req.method ?? '').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    res.status(405).json({
      ok: false,
      errorCode: 'METHOD_NOT_ALLOWED',
      error: 'Metode HTTP tidak diizinkan. Gunakan GET atau POST.',
    });
    return;
  }

  const store = getSharedAccountStore();
  const claims = await requireAdminQrSession(req, res, store);
  if (!claims) return;

  if (method === 'GET') {
    const accounts = await store.listPublicAccounts(true);
    res.status(200).json({
      ok: true,
      accounts,
      storage: store.getStorageStatus(),
    });
    return;
  }

  const body = getJsonBody(req);
  const result = await store.createAccount({
    name: body.name,
    email: body.email,
    password: body.password,
    role: body.role,
    positionLevel: body.positionLevel,
    title: body.title,
    unit: body.unit,
    managedUnits: body.managedUnits,
    createdAt: body.createdAt,
  });

  if (!result.ok) {
    res.status(result.status).json({
      ok: false,
      errorCode: result.errorCode,
      error: result.error,
    });
    return;
  }

  res.status(201).json({
    ok: true,
    user: result.user,
    accounts: result.accounts,
    storage: result.storage,
  });
}
