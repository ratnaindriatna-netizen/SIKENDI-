import {
  setNoStoreSecurityHeaders,
  type HttpLikeRequest,
  type HttpLikeResponse,
} from '../src/server/httpAuth.ts';

export default function handler(req: HttpLikeRequest, res: HttpLikeResponse): void {
  setNoStoreSecurityHeaders(res);

  if ((req.method ?? '').toUpperCase() !== 'GET') {
    res.status(405).json({ ok: false, error: 'Metode HTTP tidak diizinkan. Gunakan GET.' });
    return;
  }

  const now = new Date();
  res.status(200).json({
    ok: true,
    utcIso: now.toISOString(),
    epochMs: now.getTime(),
    timeZone: 'Asia/Jakarta',
  });
}
