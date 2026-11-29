import { NextResponse, type NextRequest } from 'next/server';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp } from '@/lib/base-url';
import { submitTourProof } from '@/services/tours';
import { BookingError } from '@/services/errors';

export const dynamic = 'force-dynamic';

/** The InstaPay receipt for a tour booking: kept on the booking and sent to the team on Telegram. */
export async function POST(req: NextRequest) {
  if (!rateLimit('tourproof:' + (await clientIp()), 10, 10 * 60_000)) return NextResponse.json({ ok: false, error: 'rate_limit' }, { status: 429 });
  const f = await req.formData().catch(() => null);
  const file = f?.get('proof');
  try {
    const proof = file && typeof file !== 'string' && (file as File).size ? { bytes: Buffer.from(await (file as File).arrayBuffer()), mime: (file as File).type || 'application/octet-stream' } : null;
    const id = await submitTourProof(String(f?.get('code') ?? ''), proof);
    import('@/services/admin-bot').then((m) => m.notifyTourBooking(id, 'proof')).catch((e) => console.error('[tour proof notify]', e));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ ok: false, error: `${e.code.toLowerCase()}${e.message && e.message !== e.code ? ':' + e.message : ''}` }, { status: 400 });
    console.error('[tour proof]', e);
    return NextResponse.json({ ok: false, error: 'generic' }, { status: 500 });
  }
}
