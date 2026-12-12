import { todayLocal } from '@/lib/dates';
import { scheduleLabel, timeLabel, dateLabel, upcomingDates } from '@/lib/event-dates';
import { tr, listPublicEvents, type PublicEvent } from './events';
import { collabCards, priceLabel, guestPriceText, partnerList, visitorPriceLabel, priceNoteText } from './event-view';

export type DailyIcon = 'pool' | 'breakfast' | 'dinner' | 'star';
export type DailyCard = { slug: string; title: string; image: string | null; schedule: string; time: string; href: string; icon: DailyIcon; price: string; guestPrice: string | null; note?: string | null; soon?: boolean };
/** One event on one date of the calendar. kind: a one-off event, a repeating one, or a collab. */
export type CalItem = { date: string; title: string; time: string; image: string | null; href: string; kind: 'event' | 'weekly' | 'collab'; partner?: string; soldOut?: boolean; icon: DailyIcon; price: string; guestPrice: string | null; note?: string | null; soon?: boolean };
export type EventsBoard = { daily: DailyCard[]; items: CalItem[]; today: string };

const isDaily = (e: PublicEvent) => e.daily ?? (e.recurrence === 'daily' || (e.recurrence === 'weekly' && (e.weekdays ?? []).length >= 5));
const iconOf = (e: PublicEvent): DailyIcon => {
  const s = `${e.slug} ${e.title?.en ?? ''} ${e.title?.ar ?? ''}`.toLowerCase();
  // Meals first: «Poolside breakfast» is a breakfast.
  if (/breakfast|brunch|فطار|فطور/.test(s) || e.menu_kind === 'breakfast') return 'breakfast';
  if (/dinner|عشا|عشاء/.test(s) || e.menu_kind === 'dinner') return 'dinner';
  if (/pool|swim|مسبح|بيسين|حمام سباحة/.test(s)) return 'pool';
  return 'star';
};

/**
 * The events section: «Daily Experiences» (events marked daily, in the dashboard order) and the «Events Calendar»
 * (every other event on each of its dates for the next four months, and the collab events on their day).
 */
export async function eventsBoard(lang: string): Promise<EventsBoard> {
  const today = todayLocal();
  const events = await listPublicEvents();
  const daily: DailyCard[] = [];
  const items: CalItem[] = [];
  for (const e of events) {
    // «Coming Soon»: cover + badge on its date only. No name, time, price or link (its page is closed to visitors).
    if (e.coming_soon) {
      const label = lang === 'ar' ? 'قريبًا' : 'Coming Soon';
      for (const d of upcomingDates(e, 120, new Date(), 122)) items.push({ date: d, title: label, time: '', image: e.image, href: '', kind: 'event', icon: iconOf(e), price: '', guestPrice: null, soon: true });
      continue;
    }
    const title = tr(e.title, lang);
    const time = `${timeLabel(e.start_time, lang)} – ${timeLabel(e.end_time, lang)}`;
    if (isDaily(e)) {
      const price = visitorPriceLabel({ ...e, price_cents: Number(e.price_cents), currency: e.currency || 'EGP' }, lang);
      const guestPrice = guestPriceText(e, lang);
      daily.push({ slug: e.slug, title, image: e.image, schedule: scheduleLabel(e, lang, (d) => dateLabel(d, lang)), time, href: `/${lang}/events/${e.slug}`, icon: iconOf(e), price, guestPrice, note: priceNoteText(e as any, lang) });
      continue;
    }
    const price = Number(e.price_cents) > 0 || e.price_mode === 'pwyw' ? visitorPriceLabel({ ...e, price_cents: Number(e.price_cents), currency: e.currency || 'EGP' }, lang) : (lang === 'ar' ? 'مجانًا' : 'Free');
    const guestPrice = guestPriceText(e, lang);
    for (const d of upcomingDates(e, 120, new Date(), 122)) {
      const withPartners = (e.partners ?? []).length > 0;
      items.push({ date: d, title, time, image: e.image, href: `/${lang}/events/${e.slug}?date=${d}#book`, kind: withPartners ? 'collab' : e.recurrence === 'once' ? 'event' : 'weekly', partner: withPartners ? partnerList(e.partners!) : undefined, soldOut: d === e.nextDate ? false : undefined, icon: iconOf(e), price, guestPrice, note: priceNoteText(e as any, lang) });
    }
  }
  for (const { card, date } of await collabCards(lang).catch(() => [])) {
    if (!date) continue;
    items.push({ date, title: card.title, time: card.time, image: card.image, href: card.href ?? '#', kind: 'collab', partner: card.partner, soldOut: card.soldOut, icon: 'star', price: card.price, guestPrice: card.guest ?? null });
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return { daily, items, today };
}
