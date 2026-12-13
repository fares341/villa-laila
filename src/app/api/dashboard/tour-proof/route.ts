import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** The InstaPay receipt a guest uploaded for a tour booking (staff only). */
export async function GET(req: Request) {
  await requireUser('site_tours.bookings');
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 });
  const r = (await q<any>(`SELECT proof, proof_mime FROM tour_web_bookings WHERE id=$1`, [id]))[0];
  if (!r?.proof) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(r.proof), { headers: { 'content-type': r.proof_mime || 'application/octet-stream', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}
