import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

// The meal photo of a weekday (0 = Sunday … 6 = Saturday) or library meal UUID, uploaded in Events → Meals.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    const r = (await q<any>(`SELECT photo, photo_mime FROM meals_library WHERE id=$1 AND photo IS NOT NULL`, [id]))[0];
    if (!r) return new Response('Not found', { status: 404 });
    return new Response(new Uint8Array(r.photo), {
      headers: {
        'Content-Type': r.photo_mime || 'image/jpeg',
        'Cache-Control': 'public, max-age=604800, immutable',
      },
    });
  }
  if (!/^[0-6]$/.test(id)) return new Response('Not found', { status: 404 });
  const meal = new URL(req.url).searchParams.get('meal') === 'breakfast' ? 'breakfast' : 'dinner';
  const r = (await q<any>(`SELECT photo, photo_mime FROM weekly_menu WHERE weekday=$1 AND meal=$2 AND photo IS NOT NULL`, [Number(id), meal]))[0];
  if (!r) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(r.photo), {
    headers: {
      'Content-Type': r.photo_mime || 'image/jpeg',
      'Cache-Control': 'public, max-age=604800, immutable',
    },
  });
}
