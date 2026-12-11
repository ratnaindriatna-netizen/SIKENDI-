import {
  clearSessionCookie,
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

  clearSessionCookie(req, res);
  res.status(200).json({ ok: true });
}
