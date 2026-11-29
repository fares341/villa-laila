import { NextResponse, type NextRequest } from 'next/server';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp } from '@/lib/base-url';
import { addGuestReview } from '@/services/tours';
import { BookingError } from '@/services/errors';

export const dynamic = 'force-dynamic';

/** A guest reviews the tour they booked (needs the private link from their booking). */
export async function POST(req: NextRequest) {
  if (!rateLimit('tourreview:' + (await clientIp()), 10, 10 * 60_000)) return NextResponse.json({ ok: false, error: 'rate_limit' }, { status: 429 });
  const b = await req.json().catch(() => ({} as any));
  try {
    await addGuestReview(String(b.code ?? ''), String(b.k ?? ''), { rating: b.rating, guide: b.guide, organization: b.organization, value: b.value, service: b.service, body: b.body ? String(b.body) : '', country: b.country ? String(b.country) : '' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ ok: false, error: `${e.code.toLowerCase()}${e.message && e.message !== e.code ? ':' + e.message : ''}` }, { status: 400 });
    console.error('[tour review]', e);
    return NextResponse.json({ ok: false, error: 'generic' }, { status: 500 });
  }
}
