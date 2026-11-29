import { NextResponse, type NextRequest } from 'next/server';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp, siteBase } from '@/lib/base-url';
import { createTourBooking, startTourPaymob } from '@/services/tours';
import { BookingError } from '@/services/errors';

export const dynamic = 'force-dynamic';

/** Book a tour from its page. The server prices it; Paymob bookings get the checkout link back. */
export async function POST(req: NextRequest) {
  const ip = await clientIp();
  if (!rateLimit('tour:' + ip, 20, 10 * 60_000)) return NextResponse.json({ ok: false, error: 'rate_limit' }, { status: 429 });
  const b = await req.json().catch(() => ({} as any));
  if (b.website) return NextResponse.json({ ok: true, code: null });
  try {
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(b.counts ?? {})) if (/^[a-z]{1,20}$/.test(k)) counts[k] = Number(v);
    const { booking } = await createTourBooking({
      slug: String(b.slug ?? ''), optionKey: String(b.option ?? ''), date: String(b.date ?? ''), time: b.time ? String(b.time) : null, counts,
      fullName: String(b.fullName ?? ''), phone: String(b.phone ?? ''), email: b.email ? String(b.email) : null, language: String(b.lang ?? 'en'), note: b.note ? String(b.note) : null,
      payMethod: String(b.payMethod ?? ''),
    });
    import('@/services/admin-bot').then((m) => m.notifyTourBooking(booking.id)).catch((e) => console.error('[tour notify]', e));
    const ticket = `/${booking.language}/tours/booked/${booking.code}?k=${booking.review_token}`;
    if (booking.pay_method === 'paymob' && booking.status === 'awaiting_payment') {
      try { return NextResponse.json({ ok: true, code: booking.code, go: await startTourPaymob(booking.code, await siteBase()) }); }
      catch (e) { console.error('[tour paymob]', e); }
    }
    return NextResponse.json({ ok: true, code: booking.code, go: ticket });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ ok: false, error: `${e.code.toLowerCase()}${e.message && e.message !== e.code ? ':' + e.message : ''}` }, { status: 400 });
    console.error('[tour book]', e);
    return NextResponse.json({ ok: false, error: 'generic' }, { status: 500 });
  }
}
