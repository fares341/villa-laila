import { randomInt, randomUUID } from 'node:crypto';
import { methodsFor } from '@/lib/event-pay';
import { q, tx } from '@/lib/db';
import type { Q } from '@/lib/db';
import { upcomingDates, isBookableDate, type Schedule } from '@/lib/event-dates';
import { BookingError } from './errors';
import { audit } from './audit';
import { paymobEnabled } from './paymob';
import { getWallets, type Wallets } from './wallets';

export type Loc = { en?: string; ar?: string; [k: string]: string | undefined };
export type EventOption = { key: string; en: string; ar: string; hidden?: boolean };
/** Choices shown on the website booking form (hidden ones stay for the POS and old bookings). */
export const visibleOptions = (ev: { options?: EventOption[] | null }) => (ev.options ?? []).filter((o) => !o.hidden);
/** Breakfast events: the 1st booking choice is «Breakfast 1» of the weekly menu, the 2nd «Breakfast 2» (slot 0 / 1). */
export const isBreakfastEv = (ev: { menu_kind?: string | null; title?: { en?: string; ar?: string } | null; slug?: string }) =>
  ev.menu_kind === 'breakfast' || (ev.menu_kind == null && /breakfast|فطور|فطار/i.test(`${ev.title?.en ?? ''} ${ev.title?.ar ?? ''} ${ev.slug ?? ''}`));
export function breakfastSlotOf(ev: { menu_kind?: string | null; title?: { en?: string; ar?: string } | null; slug?: string; options?: EventOption[] | null }, optionKey?: string | null): number | null {
  if (!optionKey || !isBreakfastEv(ev)) return null;
  const i = (ev.options ?? []).findIndex((o) => o.key === optionKey);
  return i === 0 || i === 1 ? i : null;
}
export type PayMethod = 'paymob' | 'instapay' | 'vodafone_cash' | 'cash';

export type EventRow = Schedule & {
  id: string; slug: string; title: Loc; summary: Loc; description: Loc; includes: Loc[]; image: string | null;
  price_cents: number; guest_price_cents: number | null; deposit_cents?: number | null; dinner_cents?: number | null; currency: string;
  capacity: number | null; options: EventOption[]; pay_methods: PayMethod[]; note: Loc; active: boolean; sort_order: number;
  /** Villa guests: pay what they want (pwyw), a fixed price (guest_price_cents), free, a % off (guest_discount_pct), or no villa-guest option (none). */
  guest_mode?: GuestMode;
  guest_discount_pct?: number | null;
  community_name?: string | null;
  community_mode?: GuestMode;
  community_price_cents?: number | null;
  community_discount_pct?: number | null;
  /** Written address and map link of this event (empty = the villa's own). */
  address?: { ar?: string; en?: string } | null;
  map_url?: string | null;
  whatsapp_group?: string | null;
  /** Other events the guest can add on the same day. */
  addon_event_ids?: string[];
  /** Which weekly menu the page shows: dinner, breakfast, none; null = automatic. */
  menu_kind?: 'dinner' | 'breakfast' | 'none' | null;
  /** Shown in «Daily Experiences» at the top of the events section (instead of on the calendar). */
  daily?: boolean;
  /** Partners of a collab event (empty = a villa-only event). */
  partners?: { name: string; logo: string | null; link: string | null }[];
  /** Visitors: a fixed price (price_cents), free, or pay what you want. */
  price_mode?: 'fixed' | 'free' | 'pwyw';
  price_note?: { ar?: string; en?: string };
  /** InstaPay of the partner: when set, InstaPay bookings are paid to them. */
  partner_instapay?: { address?: string; name?: string; phone?: string; link?: string };
  questions?: EventQuestion[];
  notify_emails?: string[];
  /** 'link': tickets are taken on another site (signup_url), the page shows a button instead of the form. */
  signup_mode?: 'here' | 'link';
  signup_url?: string | null;
  accent?: string | null;
  /** Inside cover (top of the page; image is the outside cover on cards and shared links), video cover, a video under the description, photo strip. */
  inner_cover?: string | null; cover_video?: string | null; regular_video?: string | null; photos?: string[];
  /** «Coming Soon»: shown on the website as its cover + a Coming Soon badge only; page closed, no booking. */
  coming_soon?: boolean;
  /** Meals of the night (like collab pages): from the weekly menu or its own (photo, name, points, price). */
  meals?: { title: { ar?: string; en?: string }; points: { ar?: string; en?: string }; img: string | null; from?: string | null; price_cents?: number | null }[];
};
export type GuestMode = 'pwyw' | 'fixed' | 'free' | 'percent' | 'none';
export const guestModeOf = (e: Pick<EventRow, 'guest_mode' | 'guest_price_cents'> & { guest_discount_pct?: number | null }): GuestMode =>
  e.guest_mode === 'none' ? 'none' : e.guest_mode === 'free' ? 'free'
    : e.guest_mode === 'percent' && e.guest_discount_pct != null && e.guest_discount_pct > 0 ? 'percent'
    : e.guest_mode === 'fixed' && e.guest_price_cents != null ? 'fixed' : 'pwyw';

export const communityModeOf = (e: Pick<EventRow, 'community_mode' | 'community_price_cents'> & { community_discount_pct?: number | null }): GuestMode =>
  e.community_mode === 'none' ? 'none' : e.community_mode === 'free' ? 'free'
    : e.community_mode === 'percent' && e.community_discount_pct != null && e.community_discount_pct > 0 ? 'percent'
    : e.community_mode === 'fixed' && e.community_price_cents != null ? 'fixed' : (e.community_mode === 'pwyw' ? 'pwyw' : 'none');

/**
 * What one villa guest pays per ticket: free → 0, a % off → the visitor price less that %, fixed → the guest price.
 * null = they write the amount themselves (pay what you want) or there is no guest option.
 */
export function guestUnitCents(e: Pick<EventRow, 'guest_mode' | 'guest_price_cents' | 'price_cents'> & { guest_discount_pct?: number | null }): number | null {
  const m = guestModeOf(e);
  if (m === 'free') return 0;
  if (m === 'fixed') return Number(e.guest_price_cents);
  if (m === 'percent') return Math.max(0, Math.round((Number(e.price_cents) * (100 - Math.min(100, Number(e.guest_discount_pct)))) / 100));
  return null;
}

/** What one community member pays per ticket. */
export function communityUnitCents(e: Pick<EventRow, 'community_mode' | 'community_price_cents' | 'price_cents'> & { community_discount_pct?: number | null }): number | null {
  const m = communityModeOf(e);
  if (m === 'free') return 0;
  if (m === 'fixed') return e.community_price_cents == null ? null : Number(e.community_price_cents);
  if (m === 'percent') return Math.max(0, Math.round((Number(e.price_cents) * (100 - Math.min(100, Number(e.community_discount_pct)))) / 100));
  return null;
}

export type PublicEvent = EventRow & { dates: string[]; nextDate: string | null; methods: PayMethod[]; soldOut?: boolean; seatsLeftNext?: number | null };

export const tr = (v: Loc | null | undefined, lang: string) => (v ? v[lang] || v.en || v.ar || '' : '');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeTicketCode = () => 'EV-' + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/**
 * Payment methods this event accepts that are actually switched on right now.
 * InstaPay / Vodafone Cash only need to be switched on (EGP): the guest books, goes to WhatsApp, and reception sends the
 * number there, so no account details have to be on the website.
 */
export const eventPaymobOn = (currency?: string) => process.env.EVENT_PAYMOB === '1' && paymobEnabled(currency);

/** The event's own InstaPay account (a partner's or any other), when it has one. */
export const eventInstapay = (ev: { partner_instapay?: EventRow['partner_instapay'] | null }) => {
  const p = ev.partner_instapay ?? {};
  return p.address || p.phone || p.link ? { address: p.address || '', phone: p.phone || '', name: p.name || '', link: p.link || '' } : null;
};

export function liveMethods(ev: Pick<EventRow, 'pay_methods' | 'currency'> & { partner_instapay?: EventRow['partner_instapay'] | null }, w: Wallets): PayMethod[] {
  const egp = (ev.currency || 'EGP').toUpperCase() === 'EGP';
  // InstaPay is offered when the event is ticked for it and there is an account to send to: the event's own
  // (like collab pages), else the main one (Events → Payment accounts, switched on).
  const instapayOk = egp && (!!eventInstapay(ev) || (w.instapay.enabled && !!(w.instapay.address || w.instapay.phone || w.instapay.link)));
  // Vodafone Cash is no longer offered (owner, Oct 2026); old bookings paid that way still show as such.
  // Card (Paymob) only when EVENT_PAYMOB=1 (owner, Nov 2026: Paymob goes live later; until then pay at the villa).
  const live = ev.pay_methods.filter((m) => (m === 'paymob' ? eventPaymobOn(ev.currency) : m === 'instapay' ? instapayOk : m === 'cash'));
  // An event that only took the card still takes bookings: pay at the villa, reception confirms.
  return live.length ? live : ['cash'];
}

function toPublic(e: EventRow, w: Wallets, now = new Date()): PublicEvent {
  const dates = upcomingDates(e, 30, now);
  return { ...e, dates, nextDate: dates[0] ?? null, methods: liveMethods(e, w) };
}

/** Why an event is not on the website right now (null = it is listed). Shown in the dashboard. */
export function hiddenReason(e: EventRow, now = new Date()): string | null {
  if (!e.active) return 'Hidden from website (Draft / مخفي كمسودة)';
  if (!upcomingDates(e, 1, now).length) return e.recurrence === 'once' ? 'Its date has passed' : 'No date coming up (check weekdays / "repeat until")';
  return null;
}

export type MediaItem = { id: string; kind: 'meal' | 'video' | 'gallery' | 'hero'; src: string; mime: string | null; caption: string | null; external: boolean; orientation: 'landscape' | 'portrait'; size: number | null };
/** Meal photos and videos of an event, in display order. Uploaded files are served by /api/media/event-media/[id]. */
export async function eventMedia(eventId: string): Promise<MediaItem[]> {
  const rows = await q<any>(`SELECT id, kind, mime, url, caption, orientation, COALESCE(size_bytes, octet_length(bytes))::bigint size, (bytes IS NOT NULL OR file_path IS NOT NULL) up, extract(epoch from created_at)::bigint v FROM event_media WHERE event_id=$1 ORDER BY kind, sort_order, created_at`, [eventId]).catch(() => []);
  return rows.map((r: any) => ({ id: r.id, kind: r.kind, mime: r.mime, caption: r.caption, orientation: r.orientation === 'portrait' ? 'portrait' : 'landscape', size: r.size == null ? null : Number(r.size), external: !r.up, src: r.up ? `/api/media/event-media/${r.id}?v=${r.v}` : r.url }));
}

/** Active events that still have a date coming up, in the dashboard order. Never throws (site keeps working if the table is missing). */
export async function listPublicEvents(): Promise<PublicEvent[]> {
  try {
    const [rows, w] = await Promise.all([q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE active ORDER BY sort_order, slug`), getWallets()]);
    // The order is the one set in the dashboard (Events list → Website order), not the date.
    const list = rows.map((r) => toPublic(r, w)).filter((e) => e.nextDate);
    for (const e of list) {
      if (e.capacity == null) continue;
      const left = await seatsLeft({ ...e, dates: e.dates.slice(0, 14) });
      const firstOpen = e.dates.slice(0, 14).find((d) => (left[d] ?? 1) > 0) ?? null;
      e.soldOut = !firstOpen;
      if (firstOpen) e.nextDate = firstOpen;
      e.seatsLeftNext = firstOpen ? left[firstOpen] : 0;
    }
    return list;
  } catch (e) {
    console.error('[events] list failed', (e as Error).message);
    return [];
  }
}

/** preview: staff may open an event that is hidden from the website (the page says so and booking is off). */
export async function getPublicEvent(slug: string, preview = false): Promise<PublicEvent | null> {
  const r = (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE slug=$1 AND ((active AND NOT coming_soon) OR $2)`, [slug, preview]))[0];
  return r ? toPublic(r, await getWallets()) : null;
}

/** Every column except the image bytes. */
export type EventQuestion = { id: string; label: { ar: string; en: string }; type: 'text' | 'choice' | 'multi'; options: { ar: string; en: string }[]; required: boolean };

export const EVENT_COLS = `id, slug, title, summary, description, includes, image, price_cents, guest_price_cents, deposit_cents, dinner_cents, currency, start_time, end_time, recurrence, weekdays,
  once_date, ends_on, capacity, options, pay_methods, note, active, sort_order, cost_per_attendee_cents, kind, guest_mode, guest_discount_pct, community_name, community_mode, community_price_cents, community_discount_pct, address, map_url, whatsapp_group, addon_event_ids, menu_kind, closed_dates, (image_bytes IS NOT NULL) has_upload, daily, partners,
  price_mode, price_note, partner_instapay, questions, notify_emails, signup_mode, signup_url, accent, meals, inner_cover, cover_video, regular_video, photos, coming_soon`;

const HELD = `(status IN ('paid','pending_verification','pay_on_site') OR (status='awaiting_payment' AND (hold_expires_at IS NULL OR hold_expires_at > now())))`;

export async function seatsTaken(c: Q, eventId: string, date: string): Promise<number> {
  const r = await c.query(`SELECT COALESCE(sum(quantity),0)::int n FROM event_bookings WHERE (event_id=$1 OR addon_event_id=$1) AND event_date=$2 AND ${HELD}`, [eventId, date]);
  return r.rows[0].n as number;
}

/** Seats left per date (null = unlimited). */
export async function seatsLeft(ev: PublicEvent): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  if (ev.capacity == null) { for (const d of ev.dates) out[d] = null; return out; }
  const rows = await q<{ event_date: string; n: number }>(
    `SELECT event_date, COALESCE(sum(quantity),0)::int n FROM event_bookings WHERE (event_id=$1 OR addon_event_id=$1) AND event_date = ANY($2::date[]) AND ${HELD} GROUP BY event_date`,
    [ev.id, ev.dates]);
  const taken = new Map(rows.map((r) => [r.event_date, r.n]));
  for (const d of ev.dates) out[d] = Math.max(0, ev.capacity - (taken.get(d) ?? 0));
  return out;
}

export type EventBookingInput = {
  slug: string; date: string; quantity: number; optionKey?: string | null;
  isHotelGuest?: boolean; isCommunityGuest?: boolean; stayReference?: string | null; pwywOfferCents?: number | null;
  /** Name and phone of each person after the first (the booker). */
  attendees?: { name: string; phone: string }[];
  /** The website asks a name and phone for every person after the first. */
  requireAttendees?: boolean;
  /** Another event on the same day, added to this booking. */
  addonEventId?: string | null;
  /** The choice made on that same-day event (e.g. which breakfast). */
  addonOptionKey?: string | null;
  /** Optional add-on: home-cooked dinner by the pool, per person (only when the event offers it). */
  dinner?: boolean;
  /** Answers to the event's extra questions, by question id. */
  answers?: Record<string, unknown>;
  fullName: string; email: string; phone?: string | null; language: string; payMethod: PayMethod;
};

const HOLD_MIN: Record<PayMethod, number | null> = { paymob: 30, instapay: 12 * 60, vodafone_cash: 12 * 60, cash: null };

export async function createEventBooking(input: EventBookingInput) {
  const qty = Math.trunc(input.quantity);
  if (!(qty >= 1 && qty <= 20)) throw new BookingError('INVALID_INPUT', 'quantity');
  if (!input.fullName?.trim() || input.fullName.trim().length < 2) throw new BookingError('INVALID_INPUT', 'name');
  if (!/^\S+@\S+\.\S+$/.test(input.email || '')) throw new BookingError('INVALID_INPUT', 'email');

  const wallets = await getWallets();
  return tx(async (c) => {
    const ev = (await c.query(`SELECT ${EVENT_COLS} FROM events WHERE slug=$1 AND active AND NOT coming_soon`, [input.slug])).rows[0] as EventRow | undefined;
    if (!ev) throw new BookingError('NOT_FOUND', 'event');
    if (!isBookableDate(ev, input.date)) throw new BookingError('INVALID_DATES');
    // Hostel guests may pay at the villa; everyone else pays by InstaPay (see methodsFor).
    // A community discount (e.g. «I bring an instrument») follows the event's payment settings like a normal ticket;
    // only a free / pay-what-you-want one (nothing fixed to send) is paid at the villa. Same for free / pwyw events.
    const communityAtVilla = !!input.isCommunityGuest && !!ev.community_name && ['free', 'pwyw'].includes(communityModeOf(ev));
    const isSpecial = !!input.isHotelGuest || communityAtVilla || ev.price_mode === 'free' || ev.price_mode === 'pwyw';
    if (!methodsFor(liveMethods(ev, wallets), isSpecial).includes(input.payMethod)) throw new BookingError('INVALID_INPUT', 'pay_method');

    let optionKey: string | null = null;
    const shown = visibleOptions(ev);
    if (shown.length) {
      const opt = shown.find((o) => o.key === input.optionKey);
      if (!opt) throw new BookingError('INVALID_INPUT', 'option');
      optionKey = opt.key;
    }

    // Villa guests (when the event offers it): pay what they want, or the event's guest price, at the villa.
    // Only the dinner add-on, if chosen, keeps its full price.
    if (ev.signup_mode === 'link' && ev.signup_url) throw new BookingError('NOT_FOUND');
    const mode = guestModeOf(ev);
    // Visitors: free or pay what you want (then the amount they write is a note; the money is taken at the villa / POS).
    const vMode = ev.price_mode === 'free' || ev.price_mode === 'pwyw' ? ev.price_mode : 'fixed';
    let unit = vMode === 'fixed' ? ev.price_cents : 0;
    let isGuest = false;
    let isCommunity = false;
    let stayRef: string | null = null;
    // No booking reference needed for now: the guest just ticks it and leaves name and phone; reception checks at the villa.
    if (input.isHotelGuest && mode !== 'none') {
      stayRef = (input.stayReference || '').trim().toUpperCase().slice(0, 20) || null;
      unit = guestUnitCents(ev) ?? 0;
      isGuest = true;
    } else if (input.isCommunityGuest && ev.community_mode && ev.community_mode !== 'none' && ev.community_name) {
      unit = communityUnitCents(ev) ?? 0;
      isCommunity = true;
    }
    // What the guest says they will pay for the tickets (a note for reception; the money is taken on the POS).
    const isPwyw = (isGuest && mode === 'pwyw') || (isCommunity && ev.community_mode === 'pwyw') || (!isGuest && !isCommunity && vMode === 'pwyw');
    // Answers to the extra questions: each checked against its type and choices.
    const answers: Record<string, string | string[]> = {};
    const cleanA = (x: unknown, n: number) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
    for (const qn of ev.questions ?? []) {
      const raw = input.answers?.[qn.id];
      const allowed = qn.options.map((o) => o.en || o.ar || '');
      let a: string | string[] = '';
      if (qn.type === 'multi') a = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((x) => cleanA(x, 80)).filter((x) => allowed.includes(x));
      else if (qn.type === 'choice') a = allowed.includes(cleanA(raw, 80)) ? cleanA(raw, 80) : '';
      else a = cleanA(Array.isArray(raw) ? raw.join(', ') : raw, 500);
      if (qn.required && (Array.isArray(a) ? !a.length : !a)) throw new BookingError('INVALID_INPUT', 'q:' + qn.id);
      if (Array.isArray(a) ? a.length : a) answers[qn.id] = a;
    }
    const offer = isPwyw && input.pwywOfferCents != null && Number.isFinite(input.pwywOfferCents) ? Math.max(0, Math.round(input.pwywOfferCents)) : null;
    if (offer != null && offer > 100_000_00) throw new BookingError('INVALID_INPUT', 'pwyw');
    if (isPwyw && offer == null) throw new BookingError('INVALID_INPUT', 'pwyw');

    // Every person after the first: name and phone (the booker is person 1).
    const attendees = (input.attendees ?? []).slice(0, qty - 1).map((a) => ({ name: String(a.name ?? '').trim().slice(0, 80), phone: String(a.phone ?? '').trim().slice(0, 30) }));
    if (input.requireAttendees && qty > 1 && (attendees.length < qty - 1 || attendees.some((a) => a.name.length < 2 || a.phone.replace(/\D/g, '').length < 6))) throw new BookingError('INVALID_INPUT', 'attendees');

    // Another event the same day, added to this booking (same people). Its seats are held with this booking.
    let addon: EventRow | null = null;
    let addonEach = 0;
    let addonOption: string | null = null;
    if (input.addonEventId) {
      if (!(ev.addon_event_ids ?? []).includes(input.addonEventId)) throw new BookingError('INVALID_INPUT', 'addon');
      addon = (await c.query(`SELECT ${EVENT_COLS} FROM events WHERE id=$1 AND active AND NOT coming_soon`, [input.addonEventId])).rows[0] ?? null;
      if (!addon || !isBookableDate(addon, input.date)) throw new BookingError('INVALID_INPUT', 'addon_date');
      const am = guestModeOf(addon);
      addonEach = isGuest && am === 'pwyw' ? 0 : isGuest && am !== 'none' ? (guestUnitCents(addon) ?? Number(addon.price_cents)) : Number(addon.price_cents);
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ev:' + addon.id + ':' + input.date]);
      if (addon.capacity != null && (await seatsTaken(c as unknown as Q, addon.id, input.date)) + qty > addon.capacity) throw new BookingError('NO_AVAILABILITY', 'addon');
      // Its choice (which breakfast…): one of its shown choices; the first one when none was sent.
      const aOpts = visibleOptions(addon);
      if (aOpts.length) {
        const o = aOpts.find((x) => x.key === input.addonOptionKey) ?? (input.addonOptionKey ? null : aOpts[0]);
        if (!o) throw new BookingError('INVALID_INPUT', 'addon_option');
        addonOption = o.key;
        const { mealDayStatus, dayKey } = await import('./weekly-menu');
        const slot = breakfastSlotOf(addon, o.key);
        if (slot != null && (await mealDayStatus(input.date, input.date))[dayKey(input.date, 'breakfast', slot)]) throw new BookingError('INVALID_INPUT', 'meal_off');
      }
    }

    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ev:' + ev.id + ':' + input.date]);
    if (ev.capacity != null) {
      const taken = await seatsTaken(c as unknown as Q, ev.id, input.date);
      if (taken + qty > ev.capacity) throw new BookingError('NO_AVAILABILITY');
    }

    // Dinner add-on: (ticket + dinner) × people. The ticket price stays in unit_price_cents; dinner is kept apart for the kitchen.
    const dinnerEach = input.dinner && ev.dinner_cents != null && Number(ev.dinner_cents) > 0 ? Number(ev.dinner_cents) : 0;
    // A meal switched off for this date in Dashboard → Weekly menu (hidden / not available) can't be booked.
    {
      const { mealDayStatus, dayKey } = await import('./weekly-menu');
      const st = await mealDayStatus(input.date, input.date);
      if (dinnerEach > 0 && st[dayKey(input.date, 'dinner')]) throw new BookingError('INVALID_INPUT', 'dinner_off');
      const slot = breakfastSlotOf(ev, input.optionKey);
      if (slot != null && st[dayKey(input.date, 'breakfast', slot)]) throw new BookingError('INVALID_INPUT', 'meal_off');
    }
    const total = (unit + dinnerEach + addonEach) * qty;
    const status = input.payMethod === 'cash' || total === 0 || isGuest || (isCommunity && communityAtVilla) ? 'pay_on_site' : 'awaiting_payment';
    // Deposit events: InstaPay / Vodafone Cash ask only the deposit now; the rest is paid at the villa (POS).
    const deposit = !isGuest && !isCommunity && ev.deposit_cents && (input.payMethod === 'instapay' || input.payMethod === 'vodafone_cash') ? Math.min(total, Number(ev.deposit_cents) * qty) : null;
    const holdMin = status === 'awaiting_payment' ? HOLD_MIN[input.payMethod] : null;
    let code = makeTicketCode();
    for (let i = 0; i < 5; i++) {
      const dup = (await c.query('SELECT 1 FROM event_bookings WHERE ticket_code=$1', [code])).rows[0];
      if (!dup) break;
      code = makeTicketCode();
    }
    const row = (await c.query(
      `INSERT INTO event_bookings(ticket_code,event_id,event_date,quantity,option_key,is_hotel_guest,is_community_guest,stay_reference,full_name,email,phone,language,
         unit_price_cents,total_cents,currency,pay_method,status,hold_expires_at,deposit_cents,dinner,dinner_cents,pwyw_offer_cents,attendees,addon_event_id,addon_cents,addon_option,answers)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, CASE WHEN $18::int IS NULL THEN NULL ELSE now() + make_interval(mins => $18::int) END, $19, $20, $21, $22, $23, $24, $25, $26, $27)
       RETURNING *`,
      [code, ev.id, input.date, qty, optionKey, isGuest, isCommunity, stayRef, input.fullName.trim(), input.email.trim(), input.phone?.trim() || null, input.language,
        unit, total, ev.currency, input.payMethod, status, holdMin, deposit, dinnerEach > 0, dinnerEach, offer,
        attendees.length ? JSON.stringify(attendees) : null, addon?.id ?? null, addon ? addonEach : null, addonOption, Object.keys(answers).length ? JSON.stringify(answers) : null])).rows[0];
    await audit('website', 'event_booking.create', 'event_booking', row.id, { code, slug: ev.slug, date: input.date, qty, total, method: input.payMethod, dinner: dinnerEach > 0 }, c as unknown as Q);
    return { booking: row, event: ev };
  });
}

export type TicketView = {
  booking: any; event: EventRow;
};

export async function getTicket(code: string): Promise<TicketView | null> {
  const b = (await q<any>('SELECT * FROM event_bookings WHERE ticket_code=$1', [code.toUpperCase()]))[0];
  if (!b) return null;
  // Release an unpaid hold that ran out.
  if (b.status === 'awaiting_payment' && b.hold_expires_at && new Date(b.hold_expires_at) < new Date()) {
    await q(`UPDATE event_bookings SET status='expired', updated_at=now() WHERE id=$1 AND status='awaiting_payment'`, [b.id]);
    b.status = 'expired';
  }
  const ev = (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE id=$1`, [b.event_id]))[0];
  return { booking: b, event: ev };
}

/** Ticket is valid at the door when paid, or reserved to pay cash there. */
export const ticketValid = (status: string) => status === 'paid' || status === 'pay_on_site';

/* ───────── staff actions ───────── */

/** Paid at the desk. Cash needs an open POS shift so it is counted in that drawer. */
export async function markEventBookingPaid(bookingId: string, actor: string, note?: string, cash?: { shiftId: string | null }) {
  if (cash && !cash.shiftId) throw new BookingError('BAD_STATE', 'Open a POS shift first so this cash is counted in the drawer');
  const r = await q(`UPDATE event_bookings SET status='paid', paid_at=now(), hold_expires_at=NULL, staff_note=COALESCE($2,staff_note), updated_at=now(),
                       shift_id=COALESCE($3, shift_id), pay_method=CASE WHEN $3::uuid IS NOT NULL THEN 'cash' ELSE pay_method END,
                       pos_cents=CASE WHEN $3::uuid IS NOT NULL THEN total_cents - paid_cents ELSE pos_cents END, pos_method=CASE WHEN $3::uuid IS NOT NULL THEN 'cash' ELSE pos_method END,
                       pos_paid_at=CASE WHEN $3::uuid IS NOT NULL THEN now() ELSE pos_paid_at END, paid_cents=total_cents
                     WHERE id=$1 AND status IN ('awaiting_payment','pending_verification','pay_on_site','expired') RETURNING id`, [bookingId, note ?? null, cash?.shiftId ?? null]);
  if (!r.length) throw new BookingError('BAD_STATE');
  await audit(actor, 'event_booking.paid', 'event_booking', bookingId, { note });
}

export async function checkInTicket(bookingId: string, actor: string) {
  const r = await q(`UPDATE event_bookings SET checked_in_at=now(), updated_at=now() WHERE id=$1 AND status='paid' AND checked_in_at IS NULL RETURNING id`, [bookingId]);
  if (!r.length) {
    const b = (await q<any>(`SELECT status FROM event_bookings WHERE id=$1`, [bookingId]))[0];
    throw new BookingError('BAD_STATE', b?.status === 'pay_on_site' ? 'Take the cash first (it goes into the drawer), then check the guest in' : 'Ticket is not valid or already used');
  }
  await audit(actor, 'event_booking.checkin', 'event_booking', bookingId);
}

export async function cancelEventBooking(bookingId: string, actor: string) {
  const r = await q(`UPDATE event_bookings SET status='cancelled', updated_at=now() WHERE id=$1 AND status <> 'cancelled' RETURNING id`, [bookingId]);
  if (!r.length) throw new BookingError('BAD_STATE');
  await audit(actor, 'event_booking.cancel', 'event_booking', bookingId);
}

export async function updateEventSettings(eventId: string, v: { priceCents: number; guestPriceCents: number | null; capacity: number | null; active: boolean }, actor: string) {
  await q(`UPDATE events SET price_cents=$2, guest_price_cents=$3, capacity=$4, active=$5, updated_at=now() WHERE id=$1`, [eventId, v.priceCents, v.guestPriceCents, v.capacity, v.active]);
  await audit(actor, 'event.update', 'event', eventId, v);
}


/* ───────── Dashboard: create / edit events (published to the website on save) ───────── */

export type EventInput = {
  id?: string; kind: 'event' | 'day_use'; titleEn: string; titleAr?: string; summaryEn?: string; summaryAr?: string; descriptionEn?: string; descriptionAr?: string;
  priceCents: number; costCents: number; guestPriceCents: number | null; capacity: number | null;
  recurrence: 'daily' | 'weekly' | 'once'; weekdays: number[]; onceDate: string | null; endsOn: string | null; startTime: string; endTime: string;
  payMethods: PayMethod[]; active: boolean; includesEn?: string; includesAr?: string; image?: { bytes: Buffer; mime: string } | null; imageUrl?: string | null;
};

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'event';

export async function saveEvent(v: EventInput, actor: string) {
  if (!v.titleEn?.trim()) throw new BookingError('INVALID_INPUT', 'Title is required');
  if (!/^\d{2}:\d{2}$/.test(v.startTime) || !/^\d{2}:\d{2}$/.test(v.endTime)) throw new BookingError('INVALID_INPUT', 'Start and end time are required');
  if (v.recurrence === 'once' && !v.onceDate) throw new BookingError('INVALID_INPUT', 'Pick the event date');
  if (v.recurrence === 'weekly' && !v.weekdays.length) throw new BookingError('INVALID_INPUT', 'Pick at least one weekday');
  if (!(v.priceCents >= 0) || !(v.costCents >= 0)) throw new BookingError('INVALID_INPUT', 'Prices must be zero or more');
  const MAXP = 1_000_000_00; // EGP 1,000,000
  if (v.priceCents > MAXP || v.costCents > MAXP || (v.guestPriceCents ?? 0) > MAXP) throw new BookingError('INVALID_INPUT', 'A price looks too high, check the number');
  if (v.guestPriceCents != null && v.guestPriceCents < 0) throw new BookingError('INVALID_INPUT', 'The villa-guest price must be zero or more');
  if (v.capacity != null && !(Number.isInteger(v.capacity) && v.capacity >= 1 && v.capacity <= 5000)) throw new BookingError('INVALID_INPUT', 'Capacity must be a whole number from 1 to 5000 (or empty = unlimited)');
  if (v.startTime === v.endTime) throw new BookingError('INVALID_INPUT', 'Start and end time must be different');
  if (v.recurrence === 'once' && v.onceDate && !/^\d{4}-\d{2}-\d{2}$/.test(v.onceDate)) throw new BookingError('INVALID_INPUT', 'Pick a valid date');
  if (v.endsOn && v.recurrence !== 'once' && v.endsOn < new Date().toISOString().slice(0, 10) && v.active) throw new BookingError('INVALID_INPUT', '«Repeat until» is in the past: the event would have no dates. Change it or switch the event off');
  const loc = (en?: string, ar?: string) => JSON.stringify({ en: (en || '').trim(), ar: (ar || '').trim() || (en || '').trim() });
  // «What's included»: one item per line, English and Arabic side by side (a missing language uses the other one).
  const incLines = (s?: string) => (s || '').split(/\n/).map((x) => x.replace(/^[-•*\s]+/, '').trim()).filter(Boolean).slice(0, 20);
  const incEn = incLines(v.includesEn), incAr = incLines(v.includesAr);
  const includes = JSON.stringify(Array.from({ length: Math.max(incEn.length, incAr.length) }, (_, i) => ({ en: incEn[i] || incAr[i], ar: incAr[i] || incEn[i] })));
  const methods = v.payMethods.filter((m) => ['paymob', 'instapay', 'vodafone_cash', 'cash'].includes(m));
  const vals = [v.kind, loc(v.titleEn, v.titleAr), loc(v.summaryEn, v.summaryAr), loc(v.descriptionEn, v.descriptionAr), includes, v.priceCents, v.costCents, v.guestPriceCents,
    v.capacity, v.recurrence, v.weekdays, v.recurrence === 'once' ? v.onceDate : null, v.endsOn || null, v.startTime, v.endTime, methods.length ? methods : ['paymob', 'instapay', 'vodafone_cash'], v.active];
  let id = v.id;
  if (id) {
    await q(`UPDATE events SET kind=$2, title=$3, summary=$4, description=$5, includes=$6, price_cents=$7, cost_per_attendee_cents=$8, guest_price_cents=$9, capacity=$10,
               recurrence=$11, weekdays=$12, once_date=$13, ends_on=$14, start_time=$15, end_time=$16, pay_methods=$17, active=$18, updated_at=now() WHERE id=$1`, [id, ...vals]);
  } else {
    let slug = slugify(v.titleEn);
    if ((await q('SELECT 1 FROM events WHERE slug=$1', [slug])).length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    id = (await q<any>(`INSERT INTO events(slug,kind,title,summary,description,includes,price_cents,cost_per_attendee_cents,guest_price_cents,capacity,recurrence,weekdays,once_date,ends_on,start_time,end_time,pay_methods,active,sort_order)
                        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,(SELECT COALESCE(max(sort_order),0)+10 FROM events)) RETURNING id`, [slug, ...vals]))[0].id;
  }
  if (v.image) await q(`UPDATE events SET image_bytes=$2, image_mime=$3, image='/api/media/event/' || id::text || '?v=' || extract(epoch from now())::bigint WHERE id=$1`, [id, v.image.bytes, v.image.mime]);
  else if (v.imageUrl) await q(`UPDATE events SET image=$2 WHERE id=$1`, [id, v.imageUrl]);
  await audit(actor, v.id ? 'event.update' : 'event.create', 'event', id!, { title: v.titleEn, price: v.priceCents, capacity: v.capacity });
  return id!;
}

/** Sold tickets, revenue and net profit per event (net = (ticket price − cost per attendee) × tickets). */
export async function eventProfit(from: string, to: string) {
  return q<any>(`
    SELECT e.id, e.slug, e.title, e.kind, e.capacity, e.cost_per_attendee_cents,
      COALESCE(sum(b.quantity) FILTER (WHERE b.status IN ('paid','pay_on_site')),0)::int tickets,
      COALESCE(sum(b.total_cents) FILTER (WHERE b.status='paid'),0)::bigint revenue_paid,
      COALESCE(sum(b.total_cents) FILTER (WHERE b.status IN ('paid','pay_on_site')),0)::bigint revenue,
      COALESCE(sum(b.quantity) FILTER (WHERE b.status='pending_verification'),0)::int pending
    FROM events e LEFT JOIN event_bookings b ON b.event_id=e.id AND b.event_date BETWEEN $1 AND $2
    GROUP BY e.id ORDER BY revenue DESC, e.sort_order`, [from, to]);
}

/** Dinner add-on price per person (EGP cents); null = not offered on this event. */
export async function setEventDinner(eventId: string, dinnerCents: number | null, actor: string) {
  if (dinnerCents != null && !(Number.isInteger(dinnerCents) && dinnerCents > 0)) throw new BookingError('INVALID_INPUT', 'Dinner price must be more than 0');
  await q(`UPDATE events SET dinner_cents=$2, updated_at=now() WHERE id=$1`, [eventId, dinnerCents]);
  await audit(actor, 'event.dinner', 'event', eventId, { dinnerCents });
}

/** Deposit per ticket asked online (InstaPay / Vodafone Cash); null = pay the full price online. */
export async function setEventDeposit(eventId: string, depositCents: number | null, actor: string) {
  if (depositCents != null && !(Number.isInteger(depositCents) && depositCents > 0)) throw new BookingError('INVALID_INPUT', 'Deposit must be more than 0');
  const ev = (await q<any>(`SELECT price_cents FROM events WHERE id=$1`, [eventId]))[0];
  if (!ev) throw new BookingError('NOT_FOUND');
  if (depositCents != null && depositCents >= Number(ev.price_cents)) depositCents = null; // a deposit equal to the price is just the price
  await q(`UPDATE events SET deposit_cents=$2, updated_at=now() WHERE id=$1`, [eventId, depositCents]);
  await audit(actor, 'event.deposit', 'event', eventId, { depositCents });
}

/**
 * Moves an event in the website grid order (up, down, or to the top) among `peers` — the events shown on the
 * website, in their current order. Those come first, the rest keep their order after them; renumbered 10, 20, 30…
 */
export async function moveEvent(id: string, dir: 'up' | 'down' | 'top' | 'bottom', actor: string, peers: string[] = []) {
  const all = (await q<{ id: string }>(`SELECT id FROM events ORDER BY active DESC, sort_order, slug`)).map((r) => r.id);
  const group = peers.filter((p) => all.includes(p));
  const list = group.includes(id) ? group : all;
  const i = list.indexOf(id);
  if (i < 0) return;
  const next = [...list];
  next.splice(i, 1);
  const to = dir === 'top' ? 0 : dir === 'bottom' ? next.length : Math.max(0, Math.min(next.length, i + (dir === 'up' ? -1 : 1)));
  next.splice(to, 0, id);
  const order = list === all ? next : [...next, ...all.filter((x) => !next.includes(x))];
  await q(`UPDATE events e SET sort_order = v.n, updated_at = now() FROM (SELECT unnest($1::uuid[]) id, generate_series(10, $2::int * 10, 10) n) v WHERE e.id = v.id AND e.sort_order <> v.n`, [order, order.length]);
  await audit(actor, 'event.move', 'event', id, { dir, position: to + 1 });
}

/** Villa-guest pricing, same-day add-on events and the menu shown on the page. */
export async function setEventExtras(eventId: string, v: {
  guestMode: string; addonEventIds: string[]; menuKind: string; daily?: boolean; guestPct?: string;
  communityName?: string; communityMode?: string; communityPrice?: string; communityPct?: string;
  addressAr?: string; addressEn?: string; mapUrl?: string; waGroup?: string;
}, actor: string) {
  const mode = ['pwyw', 'fixed', 'free', 'percent', 'none'].includes(v.guestMode) ? v.guestMode : 'pwyw';
  const pct = Math.round(Number(String(v.guestPct ?? '').replace(/[^\d.]/g, '')));
  if (mode === 'percent' && !(pct >= 1 && pct <= 100)) throw new BookingError('INVALID_INPUT', 'Write the discount for villa guests (1–100 %)');

  const cName = String(v.communityName ?? '').trim().slice(0, 100) || null;
  const cMode = ['pwyw', 'fixed', 'free', 'percent', 'none'].includes(v.communityMode ?? '') ? v.communityMode : 'none';
  const cPrice = v.communityPrice != null && String(v.communityPrice).trim() !== '' ? Math.round(Number(String(v.communityPrice).replace(/[^\d.]/g, '')) * 100) : null;
  const cPct = v.communityPct ? Math.round(Number(String(v.communityPct).replace(/[^\d.]/g, ''))) : null;
  if (cMode === 'percent' && !(cPct != null && cPct >= 1 && cPct <= 100)) throw new BookingError('INVALID_INPUT', 'Write the discount for community (1–100 %)');
  if (cMode === 'fixed' && cPrice == null) throw new BookingError('INVALID_INPUT', 'Write the price community members pay');

  let map = String(v.mapUrl ?? '').trim();
  if (map && !/^https?:\/\/\S+$/i.test(map)) throw new BookingError('INVALID_INPUT', 'The map link must start with https://');
  // A short Google Maps link (maps.app.goo.gl) is saved as the full link, which has the pin for the page's map.
  if (map) { const { resolveMapUrl } = await import('./maps'); const r = await resolveMapUrl(map); if (r?.lat != null) map = r.url; }
  const { waGroupLink } = await import('./settings');
  const grp = waGroupLink(v.waGroup);
  if (String(v.waGroup ?? '').trim() && !grp) throw new BookingError('INVALID_INPUT', 'The WhatsApp group link must look like https://chat.whatsapp.com/…');
  await q(`UPDATE events SET whatsapp_group=$2 WHERE id=$1`, [eventId, grp]);
  await q(`UPDATE events SET guest_discount_pct=$2, address=$3, map_url=$4 WHERE id=$1`, [eventId, mode === 'percent' ? pct : null,
    JSON.stringify({ ar: String(v.addressAr ?? '').trim().slice(0, 200), en: String(v.addressEn ?? '').trim().slice(0, 200) }), map ? map.slice(0, 500) : null]);
  if (mode === 'fixed') {
    const g = (await q<any>(`SELECT guest_price_cents FROM events WHERE id=$1`, [eventId]))[0];
    if (g?.guest_price_cents == null) throw new BookingError('INVALID_INPUT', 'Write the price villa guests pay');
  }
  const ids = [...new Set(v.addonEventIds.filter((x) => /^[0-9a-f-]{36}$/i.test(x) && x !== eventId))].slice(0, 6);
  const menu = ['dinner', 'breakfast', 'none'].includes(v.menuKind) ? v.menuKind : null;
  await q(`UPDATE events SET guest_mode=$2, addon_event_ids=$3::uuid[], menu_kind=$4,
    community_name=$5, community_mode=$6, community_price_cents=$7, community_discount_pct=$8,
    updated_at=now() WHERE id=$1`,
    [eventId, mode, ids, menu, cName, cMode, cMode === 'fixed' ? cPrice : null, cMode === 'percent' ? cPct : null]);
  if (v.daily !== undefined) await q(`UPDATE events SET daily=$2 WHERE id=$1`, [eventId, v.daily]);
  await audit(actor, 'event.extras', 'event', eventId, { mode, addons: ids.length, menu });
}

/**
 * The booking-form choices of an event, from the dashboard editor (JSON). Keeps each choice's key when its English
 * name is the same, so old bookings and the POS still match; at most 10; a choice needs a name in one language.
 */
export async function setEventOptions(eventId: string, json: string, actor: string) {
  let raw: any[] = [];
  try { raw = JSON.parse(json || '[]'); } catch { throw new BookingError('INVALID_INPUT', 'Could not read the booking choices'); }
  if (!Array.isArray(raw)) raw = [];
  const old = ((await q<any>(`SELECT options FROM events WHERE id=$1`, [eventId]))[0]?.options ?? []) as EventOption[];
  const used = new Set<string>();
  const out: EventOption[] = [];
  for (const r of raw.slice(0, 10)) {
    const en = String(r?.en ?? '').trim().slice(0, 80), ar = String(r?.ar ?? '').trim().slice(0, 80);
    if (!en && !ar) continue;
    let key = String(r?.key ?? '').trim() || old.find((o) => o.en.trim().toLowerCase() === en.toLowerCase())?.key || slugify(en || ar).slice(0, 30) || 'option';
    let k = key, n = 2;
    while (used.has(k)) k = `${key}-${n++}`;
    used.add(k);
    out.push({ key: k, en: en || ar, ar: ar || en, ...(r?.hidden ? { hidden: true } : {}) });
  }
  if (out.length && out.every((o) => o.hidden)) throw new BookingError('INVALID_INPUT', 'Show at least one booking choice, or remove them all');
  await q(`UPDATE events SET options=$2::jsonb, updated_at=now() WHERE id=$1`, [eventId, JSON.stringify(out)]);
  await audit(actor, 'event.options', 'event', eventId, { options: out.map((o) => `${o.key}${o.hidden ? ' (hidden)' : ''}`) });
}

/**
 * Permanently delete an event if it has no active or paid guest bookings.
 * Cleans up unconfirmed/expired test bookings without payments, removes it from addon_event_ids in other events,
 * deletes media, and removes the event row.
 */
export async function deleteEvent(eventId: string, actor: string): Promise<string> {
  if (!eventId || !/^[0-9a-f-]{36}$/i.test(eventId)) throw new BookingError('INVALID_INPUT', 'Invalid event ID');
  const rows = await q<any>(`SELECT id, slug, title FROM events WHERE id=$1`, [eventId]);
  if (!rows.length) throw new BookingError('NOT_FOUND', 'Event not found');
  const ev = rows[0];
  const title = tr(ev.title, 'en') || ev.slug || 'Event';

  // Check bookings
  const bookings = await q<any>(`SELECT id, status, total_cents FROM event_bookings WHERE event_id=$1`, [eventId]);
  // Everyone who booked stays on record (paid or not, cancelled or not), so an event with bookings is hidden, never deleted.
  if (bookings.length > 0) {
    throw new BookingError('CONFLICT', `Cannot delete «${title}» because ${bookings.length} people booked it (paid or not). Hide it from the website instead, so their bookings stay.`);
  }

  // Remove from addon_event_ids in other events
  await q(`UPDATE events SET addon_event_ids = array_remove(addon_event_ids, $1::uuid) WHERE $1::uuid = ANY(addon_event_ids)`, [eventId]);

  // Remove event media
  await q(`DELETE FROM event_media WHERE event_id=$1`, [eventId]);

  // Delete event
  await q(`DELETE FROM events WHERE id=$1`, [eventId]);

  await audit(actor, 'event.delete', 'event', eventId, { title });
  return title;
}


/** Saves an event's partners (a collab event when there is at least one). Logos are already stored by the caller. */
export async function setEventPartners(eventId: string, list: { name: string; logo?: string | null; link?: string | null }[], actor: string) {
  const clean = list.slice(0, 8).map((p) => {
    const name = String(p.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const raw = String(p.link ?? '').trim();
    const link = !raw ? null : /^https?:\/\/\S+$/i.test(raw) ? raw.slice(0, 300) : `https://instagram.com/${raw.replace(/^@/, '').replace(/[^\w.]/g, '').slice(0, 60)}`;
    return { name, logo: p.logo && /^\/[\w/.-]+$|^https:\/\//.test(p.logo) ? p.logo : null, link };
  }).filter((p) => p.name);
  await q(`UPDATE events SET partners=$2, updated_at=now() WHERE id=$1`, [eventId, JSON.stringify(clean)]);
  await audit(actor, 'event.partners', 'event', eventId, { partners: clean.map((p) => p.name) });
}

/* ───────── The options collab events had, on every event ───────── */

export type EventCollabInput = {
  priceMode?: string; priceNoteAr?: string; priceNoteEn?: string;
  instapayAddress?: string; instapayName?: string; instapayPhone?: string; instapayLink?: string;
  questions?: { id?: string; labelAr: string; labelEn: string; type: string; optionsAr: string; optionsEn: string; required: boolean }[];
  notifyEmails?: string; signupMode?: string; signupUrl?: string; accent?: string;
};

export async function setEventCollabOptions(eventId: string, v: EventCollabInput, actor: string) {
  const clean = (x: unknown, n: number) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  const priceMode = v.priceMode === 'free' || v.priceMode === 'pwyw' ? v.priceMode : 'fixed';
  const questions: EventQuestion[] = [];
  for (const x of v.questions ?? []) {
    const label = { ar: clean(x.labelAr, 160), en: clean(x.labelEn, 160) };
    if (!label.ar && !label.en) continue;
    const type = x.type === 'choice' || x.type === 'multi' ? x.type : 'text';
    const oa = String(x.optionsAr ?? '').split(/\r?\n/).map((o) => clean(o, 80)), oe = String(x.optionsEn ?? '').split(/\r?\n/).map((o) => clean(o, 80));
    const options = Array.from({ length: Math.max(oa.length, oe.length) }, (_, i) => ({ ar: oa[i] || '', en: oe[i] || '' })).filter((o) => o.ar || o.en).slice(0, 12);
    if (type !== 'text' && options.length < 2) throw new BookingError('INVALID_INPUT', `Question «${label.en || label.ar}» needs at least 2 choices (one per line)`);
    questions.push({ id: x.id && /^q[a-z0-9]{2,12}$/.test(x.id) ? x.id : 'q' + randomUUID().slice(0, 6), label, type, options: type === 'text' ? [] : options, required: !!x.required });
  }
  const emails = Array.from(new Set(String(v.notifyEmails ?? '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^\S+@\S+\.\S+$/.test(e)))).slice(0, 10);
  const signupMode = v.signupMode === 'link' ? 'link' : 'here';
  const rawUrl = clean(v.signupUrl, 500);
  const signupUrl = rawUrl ? (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`) : null;
  if (signupMode === 'link' && !signupUrl) throw new BookingError('INVALID_INPUT', 'Write the ticket link (for «On another link»)');
  const link = clean(v.instapayLink, 300);
  // This event's own InstaPay (any account, a partner's or not): same rules as the main account.
  // «yucimoune» or «yucimoune@instapay» or «@yucimoune»: saved as yucimoune@instapay.
  let ipAddr = clean(v.instapayAddress, 80).replace(/\s+/g, '').toLowerCase().replace(/^@/, '');
  if (ipAddr && !ipAddr.includes('@')) ipAddr += '@instapay';
  const ipPhone = clean(v.instapayPhone, 30).replace(/[^\d+]/g, '').replace(/^\+?20(?=1)/, '0');
  if (ipAddr && !/^[a-z0-9._-]{2,40}@instapay$/.test(ipAddr)) throw new BookingError('INVALID_INPUT', `InstaPay address «${ipAddr}» was not saved: it looks like name@instapay (letters, numbers, . _ -)`);
  if (ipPhone && !/^01[0125]\d{8}$/.test(ipPhone)) throw new BookingError('INVALID_INPUT', `InstaPay number «${ipPhone}» was not saved: write an Egyptian mobile like 01012345678`);
  if (link && !/^https:\/\/\S+$/i.test(link)) throw new BookingError('INVALID_INPUT', 'The event InstaPay link must start with https://');
  const instapay = { address: ipAddr, name: clean(v.instapayName, 80), phone: ipPhone, link };
  const accent = /^#[0-9a-f]{6}$/i.test(v.accent || '') && v.accent!.toLowerCase() !== '#d29a45' ? v.accent!.toLowerCase() : null;
  await q(`UPDATE events SET price_mode=$2, price_note=$3, partner_instapay=$4, questions=$5, notify_emails=$6, signup_mode=$7, signup_url=$8, accent=$9,
      price_cents = CASE WHEN $2='free' THEN 0 ELSE price_cents END, updated_at=now() WHERE id=$1`,
    [eventId, priceMode, JSON.stringify({ ar: clean(v.priceNoteAr, 120), en: clean(v.priceNoteEn, 120) }), JSON.stringify(instapay),
      JSON.stringify(questions.slice(0, 8)), emails, signupMode, signupUrl, accent]);
  await audit(actor, 'event.collab_options', 'event', eventId, { priceMode, questions: questions.length, emails: emails.length, signupMode });
}

/** A copy of an event (everything, its photos and videos too) for another date. The copy starts hidden, so it can be checked first. */
export async function cloneEvent(eventId: string, date: string | null, actor: string): Promise<string> {
  const src = (await q<any>(`SELECT slug FROM events WHERE id=$1`, [eventId]))[0];
  if (!src) throw new BookingError('NOT_FOUND', 'Event not found');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BookingError('INVALID_INPUT', 'Pick a valid date');
  const cols = (await q<{ c: string }>(`SELECT column_name c FROM information_schema.columns WHERE table_name='events' AND table_schema=current_schema()
      AND column_name NOT IN ('id','slug','active','created_at','updated_at','closed_dates')`)).map((r) => `"${r.c}"`);
  const slug = `${String(src.slug).replace(/-copy(-[a-z0-9]+)?$/, '')}-copy-${Date.now().toString(36).slice(-4)}`;
  const id = await tx(async (c) => {
    const row = (await c.query(`INSERT INTO events(slug, active, ${cols.join(',')}) SELECT $2, false, ${cols.join(',')} FROM events WHERE id=$1 RETURNING id`, [eventId, slug])).rows[0];
    if (date) await c.query(`UPDATE events SET recurrence='once', once_date=$2, weekdays='{}', ends_on=NULL, sort_order=(SELECT COALESCE(max(sort_order),0)+10 FROM events) WHERE id=$1`, [row.id, date]);
    const mcols = (await c.query(`SELECT column_name c FROM information_schema.columns WHERE table_name='event_media' AND table_schema=current_schema() AND column_name NOT IN ('id','event_id','created_at')`)).rows.map((r: any) => `"${r.c}"`);
    if (mcols.length) await c.query(`INSERT INTO event_media(event_id, ${mcols.join(',')}) SELECT $2, ${mcols.join(',')} FROM event_media WHERE event_id=$1`, [eventId, row.id]);
    return row.id as string;
  });
  // A copy with its own image bytes keeps its own image link.
  await q(`UPDATE events SET image='/api/media/event/' || id::text || '?v=' || extract(epoch from now())::bigint WHERE id=$1 AND image_bytes IS NOT NULL`, [id]);
  await audit(actor, 'event.clone', 'event', id, { from: eventId, date });
  return id;
}

/** Meals of the night of an event (rows from the editor, the same as on collab pages). */
export async function setEventMeals(eventId: string, rows: Parameters<typeof import('./collabs').buildMeals>[0], actor: string) {
  const { buildMeals } = await import('./collabs');
  const meals = await buildMeals(rows);
  await q(`UPDATE events SET meals=$2, updated_at=now() WHERE id=$1`, [eventId, JSON.stringify(meals)]);
  await audit(actor, 'event.meals', 'event', eventId, { meals: meals.length });
}

/** Covers & videos of an event (the same as on collab pages). */
export async function setEventCovers(eventId: string, v: {
  innerCover?: { bytes: Buffer; mime: string; name: string } | null; removeInnerCover?: boolean;
  coverVideo?: string; removeCoverVideo?: boolean; regularVideo?: string; removeRegularVideo?: boolean;
  keepPhotos?: string[]; newPhotos?: { bytes: Buffer; mime: string; name: string }[];
}, actor: string) {
  const { savePhoto } = await import('./collabs');
  const old = (await q<any>(`SELECT inner_cover, cover_video, regular_video, photos FROM events WHERE id=$1`, [eventId]))[0];
  if (!old) throw new BookingError('NOT_FOUND');
  const inner = v.innerCover ? await savePhoto(v.innerCover) : v.removeInnerCover ? null : old.inner_cover ?? null;
  // Video cover: only our own uploaded videos (sent in pieces from the Covers card).
  const vid = String(v.coverVideo ?? '').trim();
  if (vid && !/^\/api\/media\/site\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(vid)) throw new BookingError('INVALID_INPUT', 'Upload the video cover again');
  const coverVideo = v.removeCoverVideo ? null : vid || old.cover_video || null;
  // A video under the description: our upload, or a YouTube / Instagram / video link.
  const reg = String(v.regularVideo ?? '').trim().slice(0, 600);
  if (reg && !/^(https:\/\/\S+|\/api\/media\/site\/\S+)$/i.test(reg)) throw new BookingError('INVALID_INPUT', 'The video link must start with https://');
  const regular = v.removeRegularVideo ? null : reg || old.regular_video || null;
  const was: string[] = old.photos ?? [];
  const photos = (v.keepPhotos ?? was).filter((p) => was.includes(p));
  for (const f of v.newPhotos ?? []) photos.push(await savePhoto(f));
  await q(`UPDATE events SET inner_cover=$2, cover_video=$3, regular_video=$4, photos=$5, updated_at=now() WHERE id=$1`, [eventId, inner, coverVideo, regular, JSON.stringify(photos.slice(0, 20))]);
  await audit(actor, 'event.covers', 'event', eventId, { inner: !!inner, coverVideo: !!coverVideo, regular: !!regular, photos: photos.length });
}

/** «Coming Soon» on / off (the event's active flag says whether it is on the website at all). */
export async function setEventComingSoon(eventId: string, on: boolean, actor: string) {
  const r = await q<{ was: boolean }>(`UPDATE events e SET coming_soon=$2, updated_at=now() FROM (SELECT coming_soon was FROM events WHERE id=$1) o WHERE e.id=$1 RETURNING o.was`, [eventId, on]);
  if (r[0] && r[0].was !== on) await audit(actor, on ? 'event.coming_soon' : 'event.coming_soon_off', 'event', eventId, {});
}
