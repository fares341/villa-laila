import { showPrice } from '@/lib/display-currency';
import type { PriceView } from './visitor-currency';
import { addDays, todayLocal } from '@/lib/dates';
import { scheduleLabel, timeLabel, dateLabel } from '@/lib/event-dates';
import type { EventCard } from '@/components/events-section';
import { tr, guestModeOf, guestUnitCents, communityModeOf, communityUnitCents, type PublicEvent, type EventRow } from './events';
import { listCollabs, partnerNames } from './collabs';

export function priceLabel(cents: number, currency: string, lang: string) {
  const v = (cents / 100).toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { maximumFractionDigits: 2 });
  if (lang === 'ar' && currency === 'EGP') return `${v} ج.م`;
  return `${currency} ${v}`;
}

/** The visitor price: «Free», «Pay what you want», or the amount. */
export function visitorPriceLabel(e: { price_cents: number; currency: string; price_mode?: string }, lang: string, view?: PriceView) {
  if (e.price_mode === 'free') return lang === 'ar' ? 'مجانًا' : 'Free';
  if (e.price_mode === 'pwyw') return lang === 'ar' ? 'ادفع اللي تحبه' : 'Pay what you want';
  return view ? showPrice(e.price_cents, e.currency, view, lang) : priceLabel(e.price_cents, e.currency, lang);
}

export function whenLabel(date: string, lang: string) {
  const today = todayLocal();
  if (date === today) return lang === 'ar' ? 'اليوم' : 'Today';
  if (date === addDays(today, 1)) return lang === 'ar' ? 'غدًا' : 'Tomorrow';
  return dateLabel(date, lang);
}

/** "Free", "Pay what you want", "30% off · EGP 140" or "EGP 150": what villa guests pay. null = no guest price. */
export function guestPriceText(e: Pick<EventRow, 'guest_mode' | 'guest_price_cents' | 'price_cents' | 'currency'> & { guest_discount_pct?: number | null }, lang: string, view?: PriceView): string | null {
  const ar = lang === 'ar';
  const m = guestModeOf(e);
  if (m === 'none') return null;
  if (m === 'free') return ar ? 'مجانًا' : 'Free';
  if (m === 'pwyw') return ar ? 'ادفع اللي تحبه' : 'Pay what you want';
  const c = guestUnitCents(e) ?? 0;
  const money = view ? showPrice(c, e.currency, view, lang) : priceLabel(c, e.currency, lang);
  return m === 'percent' ? (ar ? `خصم ${e.guest_discount_pct}% · ${money}` : `${e.guest_discount_pct}% off · ${money}`) : money;
}

/** The «price / entry note» the team writes on the event (e.g. «musicians: EGP 100»), in the page's language. Shown next to the price on cards and on the event page. */
export const priceNoteText = (e: { price_note?: { ar?: string; en?: string } | null }, lang: string) =>
  ((lang === 'ar' ? e.price_note?.ar || e.price_note?.en : e.price_note?.en || e.price_note?.ar) || '').trim() || null;

/** The community discount (e.g. «I bring an instrument: EGP 100»). Not shown on cards / page any more (owner: the name stays on the booking checkbox only). */
export function communityPriceText(e: { community_name?: string | null; community_mode?: any; community_price_cents?: number | null; community_discount_pct?: number | null; price_cents: number; currency: string }, lang: string, view?: PriceView): { name: string; price: string } | null {
  const name = (e.community_name ?? '').trim();
  const m = communityModeOf(e as any);
  if (!name || m === 'none') return null;
  const ar = lang === 'ar';
  if (m === 'free') return { name, price: ar ? 'مجانًا' : 'Free' };
  if (m === 'pwyw') return { name, price: ar ? 'ادفع اللي تحبه' : 'Pay what you want' };
  const c = communityUnitCents(e as any);
  if (c == null) return null;
  const money = view ? showPrice(c, e.currency, view, lang) : priceLabel(c, e.currency, lang);
  return { name, price: m === 'percent' ? (ar ? `خصم ${e.community_discount_pct}% · ${money}` : `${e.community_discount_pct}% off · ${money}`) : money };
}

/** «Coming Soon» label in the page's language. */
export const comingSoonLabel = (lang: string) => (lang === 'ar' ? 'قريبًا' : 'Coming Soon');

export function toEventCard(e: PublicEvent, lang: string, view?: PriceView): EventCard {
  const today = todayLocal();
  // «Coming Soon»: the outside cover, the date and the badge only. Name, price, text and time are left out of the
  // card on purpose (not just hidden), and there is no link: the event page is closed to visitors.
  if (e.coming_soon) {
    // (the slug would give the name away, so the card gets a neutral key)
    return { slug: `soon-${String(e.id).slice(0, 8)}`, comingSoon: true, title: comingSoonLabel(lang), summary: '', image: e.image, price: '', schedule: '', time: '',
      next: e.nextDate ? dateLabel(e.nextDate, lang) : '', soon: false };
  }
  return {
    slug: e.slug,
    title: tr(e.title, lang),
    summary: tr(e.summary, lang),
    image: e.image,
    price: visitorPriceLabel(e, lang, view),
    schedule: scheduleLabel(e, lang, (d) => dateLabel(d, lang)),
    time: `${timeLabel(e.start_time, lang)} – ${timeLabel(e.end_time, lang)}`,
    next: e.nextDate ? whenLabel(e.nextDate, lang) : '',
    soon: !!e.nextDate && (e.nextDate === today || e.nextDate === addDays(today, 1)),
    soldOut: !!e.soldOut,
    left: e.seatsLeftNext ?? null,
    guest: guestPriceText(e, lang, view),
    note: priceNoteText(e as any, lang),
    // An event with partners is a collab event: «Collaboration» badge, partner names on the card.
    ...((e.partners ?? []).length ? { partner: partnerList(e.partners!) } : {}),
  };
}

/** «A», «A & B», «A, B & C». */
export const partnerList = (ps: { name: string }[]) => { const n = ps.map((p) => p.name).filter(Boolean); return n.length <= 1 ? n[0] ?? '' : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`; };

/** Upcoming collab events as cards that look exactly like the villa's own events (they open the collab page). */
export async function collabCards(lang: string): Promise<{ card: EventCard; date: string }[]> {
  const today = todayLocal();
  const ar = lang === 'ar';
  const t = (x: { ar?: string; en?: string } | undefined) => (ar ? x?.ar || x?.en : x?.en || x?.ar) || '';
  const plain = (s: string) => s.split(/\n+/).map((l) => l.replace(/^\s*(#+|-|\*)\s*/, '').replace(/\*\*|__|\*|_/g, '').trim()).filter(Boolean).map((l) => (/[.!?؟:،,]$/.test(l) ? l : l + '.')).join(' ');
  return (await listCollabs())
    .filter((c) => c.active && !c.cancelled_at && (!c.event_date || c.event_date >= today))
    .sort((a, b) => (a.event_date ?? '9999').localeCompare(b.event_date ?? '9999'))
    .map((c) => {
      const left = c.capacity == null ? null : Math.max(0, c.capacity - c.people);
      const d = c.event_date ?? '';
      return {
        date: d,
        card: {
          slug: `c-${c.slug}`,
          href: `/c/${c.slug}?lang=${lang}`,
          partner: partnerNames(c),
          title: t(c.title),
          summary: plain(t(c.description)).slice(0, 180),
          image: c.cover ?? c.photos[0] ?? c.partner_logo,
          price: c.price_mode === 'fixed' && c.price_cents ? priceLabel(c.price_cents, 'EGP', lang)
            : c.price_mode === 'pwyw' ? (ar ? 'ادفع اللي تحبه' : 'Pay what you want')
            : t(c.price_note) || (ar ? 'مجانًا' : 'Free'),
          schedule: `Villa Layla & ${partnerNames(c)}`,
          time: [c.start_time, c.end_time].filter(Boolean).map((x) => timeLabel(x!, lang)).join(' – '),
          next: d ? whenLabel(d, lang) : ar ? 'قريبًا' : 'Coming soon',
          soon: !!d && (d === today || d === addDays(today, 1)),
          soldOut: c.signup_mode !== 'link' && left === 0,
          left: c.signup_mode === 'link' ? null : left,
        },
      };
    });
}

/** Puts the collab cards in the middle of the villa's events (within the first `limit` cards when the list is cut). */
export async function withCollabs(events: EventCard[], lang: string, limit?: number): Promise<EventCard[]> {
  const collabs = await collabCards(lang).catch(() => []);
  if (!collabs.length) return events;
  const out = [...events];
  const room = limit ? Math.min(out.length, Math.max(0, limit - collabs.length)) : out.length;
  out.splice(Math.ceil(room / 2), 0, ...collabs.map((c) => c.card));
  return out;
}

/**
 * "More at the villa" under a collab event: the villa's events and the other collabs. Events that run on the
 * collab's own day come first (badge "Same day", their link opens that date); the rest in their usual order.
 */
export async function moreEventsFor(collab: { slug: string; event_date: string | null }, lang: string, view?: PriceView): Promise<EventCard[]> {
  const ar = lang === 'ar';
  const { listPublicEvents } = await import('./events');
  const day = collab.event_date;
  const today = todayLocal();
  const same: EventCard[] = [], rest: EventCard[] = [];
  for (const e of await listPublicEvents().catch(() => [])) {
    const card = toEventCard(e, lang, view);
    if (day && day >= today && e.dates.includes(day)) {
      same.push({ ...card, hl: true, left: null, soldOut: false, badge: `${ar ? 'نفس اليوم' : 'Same day'} · ${dateLabel(day, lang)}`, href: `/${lang}/events/${e.slug}?date=${day}#book` });
    } else if (e.nextDate) rest.push(card);
  }
  for (const { card, date } of await collabCards(lang).catch(() => [])) {
    if (card.href?.startsWith(`/c/${collab.slug}?`)) continue;
    if (day && date === day) same.push({ ...card, hl: true, badge: `${ar ? 'نفس اليوم' : 'Same day'} · ${dateLabel(day, lang)}` });
    else rest.push(card);
  }
  return [...same, ...rest];
}
