'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { normalizeGovernorate } from '@/services/policy';
import { createReservation } from '@/services/reservations';
import { BookingError } from '@/services/errors';
import { rateLimit } from '@/lib/ratelimit';
import { isSiteLang } from '@/i18n/site';
import { q } from '@/lib/db';
import { normalizeNationality } from '@/bot/flow';
import { siteBase } from '@/lib/base-url';
import { startReservationPaymob, submitReservationInstapay } from '@/services/online-payments';
import { websiteDepositPct } from '@/services/direct-book';

const schema = z.object({
  lang: z.string(), checkIn: z.string(), checkOut: z.string(), guests: z.coerce.number().int().min(1).max(40),
  roomTypeId: z.string().uuid(),
  firstName: z.string().trim().min(1).max(40), lastName: z.string().trim().min(1).max(40),
  email: z.string().trim().email().max(120), emailConfirm: z.string().trim().max(120),
  phone: z.string().trim().min(6).max(30),
  address1: z.string().trim().min(1).max(120), address2: z.string().trim().max(120).optional(), city: z.string().trim().min(1).max(60),
  state: z.string().trim().max(60).optional(), postcode: z.string().trim().min(1).max(20), country: z.string().trim().regex(/^[A-Z]{2}$/),
  arrivalTime: z.string().trim().regex(/^(\d{2}:\d{2})?$/).optional(), nationality: z.string().trim().max(40).optional(), idGovernorate: z.string().trim().max(40).optional(), notes: z.string().trim().max(500).optional(),
  payMethod: z.enum(['paymob', 'instapay', 'hostel']).default('hostel'),
  website: z.string().optional(), // honeypot
});

export async function submitBooking(formData: FormData) {
  const raw = Object.fromEntries(formData.entries()) as Record<string, string>;
  const lang = isSiteLang(raw.lang) ? raw.lang : 'en';
  const back = (code: string) => redirect(`/${lang}/book?checkIn=${encodeURIComponent(raw.checkIn ?? '')}&checkOut=${encodeURIComponent(raw.checkOut ?? '')}&guests=${encodeURIComponent(raw.guests ?? '')}${raw.room ? '&room=' + encodeURIComponent(raw.room) : ''}&error=${code}`);
  if (raw.website) redirect(`/${lang}`); // bot filled the honeypot
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  if (!rateLimit('book:' + ip, 6, 10 * 60_000)) return back('rate_limit');
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    try {
      const { notifyBookingFailure } = await import('@/services/admin-bot');
      await notifyBookingFailure({
        fullName: `${raw.firstName || ''} ${raw.lastName || ''}`.trim(),
        email: raw.email,
        phone: raw.phone,
        checkIn: raw.checkIn,
        checkOut: raw.checkOut,
        guests: Number(raw.guests) || 1,
        roomTypeId: raw.roomTypeId,
        payMethod: raw.payMethod,
        error: `بيانات الإدخال غير مكتملة أو غير صالحة: ${parsed.error.errors.map((err) => `${err.path.join('.')}: ${err.message}`).join(', ')}`,
      });
    } catch {}
    return back('invalid_input');
  }
  const v = parsed.data;
  const fullName = `${v.firstName} ${v.lastName}`.replace(/\s+/g, ' ').trim();
  if (v.email.toLowerCase() !== v.emailConfirm.toLowerCase()) {
    try {
      const { notifyBookingFailure } = await import('@/services/admin-bot');
      await notifyBookingFailure({
        fullName, email: v.email, phone: v.phone, checkIn: v.checkIn, checkOut: v.checkOut, guests: v.guests, roomTypeId: v.roomTypeId, payMethod: v.payMethod,
        error: 'تأكيد البريد الإلكتروني غير متطابق',
      });
    } catch {}
    return back('invalid_input');
  }
  // Idempotency check: if the guest double-clicked submit and an identical booking was created in the last 3 minutes, redirect straight to it!
  const dupRecent = (await q<any>(
    `SELECT r.reference FROM reservations r JOIN guests g ON g.id=r.guest_id
     WHERE lower(g.email)=lower($1) AND r.room_type_id=$2 AND r.check_in=$3::date AND r.check_out=$4::date
       AND r.guests_count=$5 AND r.source='website' AND r.status IN ('pending','confirmed')
       AND r.created_at > now() - interval '3 minutes'
     ORDER BY r.created_at DESC LIMIT 1`,
    [v.email, v.roomTypeId, v.checkIn, v.checkOut, v.guests]
  ))[0];
  if (dupRecent?.reference) {
    redirect(`/${lang}/booked/${dupRecent.reference}${v.payMethod === 'instapay' ? '?pay=instapay#pay' : ''}`);
  }
  const recent = (await q<any>(`SELECT count(*)::int n FROM reservations r JOIN guests g ON g.id=r.guest_id WHERE lower(g.email)=lower($1) AND r.source='website' AND r.created_at > now() - interval '1 hour'`, [v.email]))[0].n;
  if (recent >= 3) return back('rate_limit');
  let ref: string;
  try {
    const res = await createReservation({
      guest: { fullName, email: v.email, phone: v.phone || null, nationality: v.nationality ? normalizeNationality(v.nationality) : null, language: lang },
      roomTypeId: v.roomTypeId, checkIn: v.checkIn, checkOut: v.checkOut, guestsCount: v.guests, source: 'website', status: 'pending',
      guestNotes: v.notes || undefined, facts: { nationality: v.nationality ? normalizeNationality(v.nationality) : undefined, id_governorate: v.idGovernorate ? normalizeGovernorate(v.idGovernorate) : undefined }, actor: 'website',
    });
    ref = res.reference;
    // The same details the booking engine asks for: address on the guest, arrival time on the booking.
    await q(`UPDATE guests SET address=$2 WHERE id=$1`, [res.guest_id, JSON.stringify({ line1: v.address1, line2: v.address2 || null, city: v.city, state: v.state || null, postcode: v.postcode, country: v.country })]);
    await q(`UPDATE reservations SET arrival_time=$2 WHERE id=$1`, [res.id, v.arrivalTime || null]);
    // Paid online: the beds are held for the temporary hold duration (default 15 minutes) for the payment; once confirmed, reception reviews it.
    if (v.payMethod === 'paymob') {
      const { getSetting } = await import('@/services/settings');
      const holdMin = Number(await getSetting<number>('temp_hold_minutes')) || 15;
      const pct = await websiteDepositPct(v.roomTypeId, v.checkIn);
      await q(`UPDATE reservations SET hold_expires_at=now() + ($3 || ' minutes')::interval, deposit_cents=GREATEST(100, round(total_cents * $2::numeric / 100)) WHERE id=$1 AND status='pending'`, [res.id, pct, String(holdMin)]);
    }
    // Owner's Telegram notification (always awaited before redirect)
    try {
      const { notifyNewRoomBooking } = await import('@/services/admin-bot');
      await notifyNewRoomBooking(res.id);
    } catch (e: any) {
      console.error('[admin bot room notify]', e?.message);
    }
    // Paid at the villa: copied into direct-book (Little Hotelier) right away
    if (v.payMethod !== 'paymob') {
      try {
        const { queueDirectBooking } = await import('@/services/direct-book-push');
        await queueDirectBooking(res.id, 'new website booking');
      } catch (e: any) {
        console.error('[direct push queue]', e?.message);
      }
    }
  } catch (e: any) {
    try {
      const { notifyBookingFailure } = await import('@/services/admin-bot');
      const errMsg = e instanceof BookingError
        ? `BookingError [${e.code}]: ${e.message || e.code}`
        : (e?.message || String(e));
      await notifyBookingFailure({
        fullName, email: v.email, phone: v.phone, checkIn: v.checkIn, checkOut: v.checkOut, guests: v.guests, roomTypeId: v.roomTypeId, payMethod: v.payMethod,
        error: errMsg,
        stack: e?.stack,
      });
    } catch (notifyErr) {
      console.error('[notifyBookingFailure catch error]', notifyErr);
    }
    if (e instanceof BookingError && e.code === 'POLICY_BLOCKED') return back('blocked_' + (((e.detail as any)?.key as string) ?? 'x'));
    if (e instanceof BookingError) return back(e.code.toLowerCase());
    console.error('[website booking]', e);
    return back('generic');
  }
  if (v.payMethod === 'paymob') {
    let url: string | null = null;
    try { url = await startReservationPaymob(ref, await siteBase()); }
    catch (e) { console.error('[booking paymob]', e); }
    if (url) redirect(url);
    redirect(`/${lang}/booked/${ref}?payment=unavailable`);
  }
  redirect(`/${lang}/booked/${ref}${v.payMethod === 'instapay' ? '?pay=instapay#pay' : ''}`);
}

export async function payReservationPaymobAction(formData: FormData) {
  const lang = isSiteLang(String(formData.get('lang'))) ? String(formData.get('lang')) : 'en';
  const ref = String(formData.get('ref') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  let url: string | null = null;
  try { url = await startReservationPaymob(ref, await siteBase()); }
  catch (e) { console.error('[booking paymob retry]', e); }
  if (url) redirect(url);
  redirect(`/${lang}/booked/${ref}?payment=unavailable`);
}

export async function submitReservationInstapayAction(formData: FormData) {
  const lang = isSiteLang(String(formData.get('lang'))) ? String(formData.get('lang')) : 'en';
  const ref = String(formData.get('ref') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const name = String(formData.get('payerName') || '').trim().slice(0, 80);
  const tref = String(formData.get('payerRef') || '').trim().slice(0, 60);
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  if (!rateLimit('ipr:' + ip, 10, 10 * 60_000)) redirect(`/${lang}/booked/${ref}?error=rate_limit`);
  if (name.length < 2 || tref.length < 3) redirect(`/${lang}/booked/${ref}?pay=instapay&error=instapay_input#pay`);
  let failed = false;
  const pf = formData.get('proof');
  const proof = pf && typeof pf !== 'string' && (pf as File).size ? { bytes: Buffer.from(await (pf as File).arrayBuffer()), mime: (pf as File).type || 'application/octet-stream' } : null;
  if (!proof) redirect(`/${lang}/booked/${ref}?pay=instapay&error=proof_required#pay`);
  try { await submitReservationInstapay(ref, name, tref, proof); } catch (e) { console.error('[instapay room]', e); failed = true; }
  redirect(`/${lang}/booked/${ref}?payment=${failed ? 'error' : 'submitted'}`);
}
