import { randomInt } from 'node:crypto';
import { q, tx } from '@/lib/db';
import { audit } from './audit';
import { BookingError } from './errors';

/* ───────── Types ───────── */

export type Loc = { ar?: string; en?: string };
export type LocList = { ar?: string[]; en?: string[] };
export type AgeCat = { key: string; label: Loc; min: number; max: number };
export type TourOption = {
  key: string; name: Loc; text?: Loc; duration?: Loc;
  times: string[]; weekdays: number[]; prices: Record<string, number>; capacity?: number | null; hidden?: boolean;
};
export type ItinStop = { kind: 'start' | 'stop' | 'end'; name: Loc; minutes?: number | null; text?: Loc; admission?: 'included' | 'free' | 'extra' | null };
export type Faq = { q: Loc; a: Loc };
export type Tour = {
  id: string; slug: string; active: boolean; sort_order: number;
  category: Loc; provider: string | null; title: Loc; summary: Loc; badges: string[]; cover: string | null; gallery: string[];
  free_cancel: boolean; free_cancel_hours: number; free_cancel_text: Loc; reserve_later: boolean;
  duration_value: number | null; duration_unit: 'minutes' | 'hours' | 'days'; duration_text: Loc;
  guide_langs: string[]; audio_langs: string[]; wheelchair: boolean; group_type: 'public' | 'small' | 'private'; group_max: number | null;
  pickup: boolean; pickup_text: Loc;
  highlights: LocList; description: Loc; itinerary: ItinStop[]; includes: LocList; excludes: LocList;
  meeting_text: Loc; meeting_lat: number | null; meeting_lng: number | null; meeting_map_url: string | null;
  not_suitable: LocList; bring: LocList; not_allowed: LocList; know_before: LocList; faqs: Faq[];
  age_categories: AgeCat[]; options: TourOption[]; min_people: number; max_people: number; book_ahead_hours: number;
  pay_methods: string[]; currency: string; site_tour_id: string | null; updated_at: string;
};

export const TOUR_COLS = `id, slug, active, sort_order, category, provider, title, summary, badges, cover, gallery,
  free_cancel, free_cancel_hours, free_cancel_text, reserve_later, duration_value::float AS duration_value, duration_unit, duration_text,
  guide_langs, audio_langs, wheelchair, group_type, group_max, pickup, pickup_text,
  highlights, description, itinerary, includes, excludes, meeting_text, meeting_lat::float AS meeting_lat, meeting_lng::float AS meeting_lng, meeting_map_url,
  not_suitable, bring, not_allowed, know_before, faqs, age_categories, options, min_people, max_people, book_ahead_hours,
  pay_methods, currency, site_tour_id, updated_at`;

export const BADGES: Record<string, Loc> = {
  bestseller: { en: 'Bestseller', ar: 'الأكثر مبيعًا' },
  likely_to_sell_out: { en: 'Likely to sell out', ar: 'غالبًا هيخلص' },
  top_rated: { en: 'Top rated', ar: 'الأعلى تقييمًا' },
  new: { en: 'New activity', ar: 'نشاط جديد' },
  skip_line: { en: 'Skip the line', ar: 'من غير طابور' },
  villa_pick: { en: 'Villa Layla pick', ar: 'اختيار فيلا ليلى' },
};
export const LANGS: Record<string, Loc> = {
  en: { en: 'English', ar: 'الإنجليزية' }, ar: { en: 'Arabic', ar: 'العربية' }, fr: { en: 'French', ar: 'الفرنسية' }, de: { en: 'German', ar: 'الألمانية' },
  es: { en: 'Spanish', ar: 'الإسبانية' }, it: { en: 'Italian', ar: 'الإيطالية' }, ru: { en: 'Russian', ar: 'الروسية' }, zh: { en: 'Chinese', ar: 'الصينية' },
  ja: { en: 'Japanese', ar: 'اليابانية' }, pt: { en: 'Portuguese', ar: 'البرتغالية' }, nl: { en: 'Dutch', ar: 'الهولندية' }, tr: { en: 'Turkish', ar: 'التركية' },
};
export const AGE_PRESETS: AgeCat[] = [
  { key: 'adult', label: { en: 'Adult', ar: 'بالغ' }, min: 12, max: 64 },
  { key: 'senior', label: { en: 'Senior', ar: 'كبير السن' }, min: 65, max: 99 },
  { key: 'youth', label: { en: 'Youth', ar: 'شاب' }, min: 12, max: 17 },
  { key: 'child', label: { en: 'Child', ar: 'طفل' }, min: 4, max: 11 },
  { key: 'infant', label: { en: 'Infant', ar: 'رضيع' }, min: 0, max: 3 },
];
export const PAY_METHODS = ['instapay', 'cash', 'paymob'] as const;

export const t = (x: Loc | null | undefined, lang: string) => (lang === 'ar' ? x?.ar || x?.en : x?.en || x?.ar) || '';
export const tl = (x: LocList | null | undefined, lang: string) => ((lang === 'ar' ? (x?.ar?.length ? x.ar : x?.en) : (x?.en?.length ? x.en : x?.ar)) ?? []).filter(Boolean);

/* ───────── Reading ───────── */

export async function listTours(opts: { active?: boolean } = {}): Promise<Tour[]> {
  return q<Tour>(`SELECT ${TOUR_COLS} FROM tours ${opts.active ? 'WHERE active' : ''} ORDER BY sort_order, created_at`).catch(() => []);
}
export async function getTour(id: string): Promise<Tour | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await q<Tour>(`SELECT ${TOUR_COLS} FROM tours WHERE id=$1`, [id]))[0] ?? null;
}
export async function getTourBySlug(slug: string): Promise<Tour | null> {
  return (await q<Tour>(`SELECT ${TOUR_COLS} FROM tours WHERE slug=$1 AND active`, [slug]).catch(() => []))[0] ?? null;
}

/** Lowest adult (or first category) price over the shown options: the «From EGP …» on cards and the page. */
export function fromPrice(tour: Pick<Tour, 'options' | 'age_categories'>): number | null {
  const main = tour.age_categories[0]?.key ?? 'adult';
  const ps = tour.options.filter((o) => !o.hidden).map((o) => o.prices?.[main]).filter((p): p is number => typeof p === 'number' && p > 0);
  return ps.length ? Math.min(...ps) : null;
}

export function durationLabel(tour: Pick<Tour, 'duration_value' | 'duration_unit' | 'duration_text'>, lang: string): string {
  if (tour.duration_value) {
    const n = Number(tour.duration_value);
    const u = tour.duration_unit;
    if (lang === 'ar') return `${n} ${u === 'minutes' ? 'دقيقة' : u === 'days' ? (n <= 2 ? (n === 1 ? 'يوم' : 'يومين') : 'أيام') : n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : 'ساعات'}`.replace(/^2 (يومين|ساعتين)$/, '$1');
    return `${n} ${u === 'minutes' ? 'minutes' : u === 'days' ? (n === 1 ? 'day' : 'days') : n === 1 ? 'hour' : 'hours'}`;
  }
  return t(tour.duration_text, lang);
}

/* ───────── Dates, seats and price ───────── */

const pad = (n: number) => String(n).padStart(2, '0');
/** Cairo wall-clock time, kept in a Date as if it were UTC (Egypt has summer time, so no fixed offset). */
const cairoNow = () => new Date(new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).replace(' ', 'T') + 'Z');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Can this option start on that date and time, given the weekdays and how far ahead it must be booked? */
export function slotOpen(tour: Pick<Tour, 'book_ahead_hours'>, opt: TourOption, date: string, time: string | null): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const wd = new Date(date + 'T12:00:00Z').getUTCDay();
  if (!(opt.weekdays ?? []).includes(wd)) return false;
  if (opt.times?.length && !(time && opt.times.includes(time))) return false;
  const start = new Date(`${date}T${time || '08:00'}:00Z`).getTime(); // in Cairo wall time
  return start - cairoNow().getTime() >= (tour.book_ahead_hours ?? 12) * 3600_000;
}

/** Next `days` dates on which at least one shown option runs. */
export function openDates(tour: Tour, days = 60): string[] {
  const out: string[] = [];
  const base = cairoNow();
  for (let i = 0; i < days; i++) {
    const d = ymd(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + i)));
    if (tour.options.some((o) => !o.hidden && ((o.times?.length ? o.times : [null]) as (string | null)[]).some((tm) => slotOpen(tour, o, d, tm)))) out.push(d);
  }
  return out;
}

/**
 * What the booking widget can offer: for each open date, each shown option's start times with the places left
 * (null = no limit). An option without times uses "" as its one slot.
 */
export async function tourSlots(tour: Tour, days = 90): Promise<Record<string, Record<string, Record<string, number | null>>>> {
  const dates = openDates(tour, days);
  if (!dates.length) return {};
  const taken = await q<any>(`SELECT option_key, to_char(tour_date,'YYYY-MM-DD') d, COALESCE(start_time,'') tm, sum(people)::int n FROM tour_web_bookings
    WHERE tour_id=$1 AND tour_date BETWEEN $2::date AND $3::date AND (status IN ('pending_verification','pay_on_site','paid') OR (status='awaiting_payment' AND hold_expires_at > now()))
    GROUP BY 1,2,3`, [tour.id, dates[0], dates[dates.length - 1]]).catch(() => []);
  const used = new Map(taken.map((r) => [`${r.option_key}|${r.d}|${r.tm}`, Number(r.n)]));
  const out: Record<string, Record<string, Record<string, number | null>>> = {};
  for (const d of dates) {
    for (const o of tour.options.filter((x) => !x.hidden)) {
      const cap = tour.group_type === 'small' ? Math.min(o.capacity ?? Infinity, tour.group_max ?? Infinity) : o.capacity ?? Infinity;
      for (const tm of (o.times?.length ? o.times : [''])) {
        if (!slotOpen(tour, o, d, tm || null)) continue;
        const left = Number.isFinite(cap) ? Math.max(0, cap - (used.get(`${o.key}|${d}|${tm}`) ?? 0)) : null;
        ((out[d] ??= {})[o.key] ??= {})[tm] = left;
      }
    }
  }
  return out;
}

export async function seatsTaken(c: { query: (s: string, p?: unknown[]) => Promise<{ rows: any[] }> }, tourId: string, optionKey: string, date: string, time: string | null) {
  return Number((await c.query(
    `SELECT COALESCE(sum(people),0)::int n FROM tour_web_bookings WHERE tour_id=$1 AND option_key=$2 AND tour_date=$3 AND COALESCE(start_time,'')=COALESCE($4,'')
       AND (status IN ('pending_verification','pay_on_site','paid') OR (status='awaiting_payment' AND hold_expires_at > now()))`,
    [tourId, optionKey, date, time])).rows[0].n);
}

/** Total for the chosen people per age category. Every chosen category must have a price on that option. */
export function priceFor(tour: Tour, opt: TourOption, counts: Record<string, number>) {
  let people = 0, total = 0;
  const clean: Record<string, number> = {};
  for (const cat of tour.age_categories) {
    const n = Math.trunc(Number(counts?.[cat.key] ?? 0));
    if (!n) continue;
    if (!(n > 0 && n <= 50)) throw new BookingError('INVALID_INPUT', 'counts');
    const p = opt.prices?.[cat.key];
    if (typeof p !== 'number' || p < 0) throw new BookingError('INVALID_INPUT', 'no_price:' + cat.key);
    clean[cat.key] = n; people += n; total += p * n;
  }
  return { counts: clean, people, total };
}

/* ───────── Saving (dashboard) ───────── */

const S = (x: unknown, max: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const L = (x: any, max = 200): Loc => ({ ar: S(x?.ar, max), en: S(x?.en, max) });
const LL = (x: any, max = 200, n = 20): LocList => {
  const f = (a: unknown) => (Array.isArray(a) ? a : String(a ?? '').split(/\r?\n/)).map((s) => S(s, max)).filter(Boolean).slice(0, n);
  return { ar: f(x?.ar), en: f(x?.en) };
};
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const rich = (s: unknown) => String(s ?? '').replace(/<\s*(script|style|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '').slice(0, 20000);
const cents = (x: unknown) => { const n = Math.round(Number(String(x ?? '').replace(/[^\d.]/g, '')) * 100); return Number.isFinite(n) && String(x ?? '').trim() !== '' ? n : null; };

/** The whole tour from the editor (one JSON object), checked field by field. Photos are already saved by the caller. */
export async function saveTour(raw: any, media: { cover?: string | null; gallery?: string[] }, actor: string): Promise<string> {
  const title = L(raw.title, 140);
  if (!title.en && !title.ar) throw new BookingError('INVALID_INPUT', 'Write the tour title');
  const id: string | null = /^[0-9a-f-]{36}$/i.test(raw.id || '') ? raw.id : null;
  const old = id ? await getTour(id) : null;
  if (id && !old) throw new BookingError('NOT_FOUND');

  // Age categories: known keys, sensible ages, at least one.
  const cats: AgeCat[] = [];
  for (const c of Array.isArray(raw.age_categories) ? raw.age_categories : []) {
    const key = S(c?.key, 20).toLowerCase().replace(/[^a-z]/g, '');
    if (!key || cats.some((x) => x.key === key)) continue;
    const min = Math.max(0, Math.min(120, Math.trunc(Number(c.min) || 0))), max = Math.max(min, Math.min(120, Math.trunc(Number(c.max) || 99)));
    cats.push({ key, label: L(c.label, 40), min, max });
  }
  if (!cats.length) throw new BookingError('INVALID_INPUT', 'Add at least one age category (e.g. Adult)');

  // Options: a name, days, times and a price per category (in EGP from the editor).
  const options: TourOption[] = [];
  for (const o of (Array.isArray(raw.options) ? raw.options : []).slice(0, 12)) {
    const name = L(o?.name, 100);
    if (!name.en && !name.ar) continue;
    let key = S(o.key, 30) || slugify(name.en || name.ar || 'option') || 'option';
    for (let n = 2; options.some((x) => x.key === key); n++) key = `${key}-${n}`;
    const times = Array.from(new Set((Array.isArray(o.times) ? o.times : String(o.times ?? '').split(/[\s,]+/)).map((x: unknown) => S(x, 5)).filter((x: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)))).sort().slice(0, 12) as string[];
    const weekdays = Array.from(new Set((Array.isArray(o.weekdays) ? o.weekdays : []).map(Number).filter((d: number) => d >= 0 && d <= 6))).sort() as number[];
    if (!weekdays.length) throw new BookingError('INVALID_INPUT', `Option «${name.en || name.ar}»: tick at least one day`);
    const prices: Record<string, number> = {};
    for (const c of cats) { const p = cents(o.prices?.[c.key]); if (p != null) { if (p < 0 || p > 10_000_000) throw new BookingError('INVALID_INPUT', 'A price looks wrong'); prices[c.key] = p; } }
    if (prices[cats[0].key] == null) throw new BookingError('INVALID_INPUT', `Option «${name.en || name.ar}»: write the ${cats[0].label.en || cats[0].key} price`);
    const cap = o.capacity ? Math.trunc(Number(o.capacity)) : null;
    options.push({ key, name, text: L(o.text, 400), duration: L(o.duration, 60), times, weekdays, prices, capacity: cap && cap > 0 ? Math.min(cap, 1000) : null, ...(o.hidden ? { hidden: true } : {}) });
  }

  const itinerary: ItinStop[] = (Array.isArray(raw.itinerary) ? raw.itinerary : []).slice(0, 20).map((s: any) => ({
    kind: s?.kind === 'start' || s?.kind === 'end' ? s.kind : 'stop', name: L(s?.name, 120), minutes: s?.minutes ? Math.max(0, Math.min(10000, Math.trunc(Number(s.minutes)))) : null,
    text: L(s?.text, 600), admission: ['included', 'free', 'extra'].includes(s?.admission) ? s.admission : null,
  })).filter((s: ItinStop) => s.name.en || s.name.ar);
  const faqs: Faq[] = (Array.isArray(raw.faqs) ? raw.faqs : []).slice(0, 20).map((f: any) => ({ q: L(f?.q, 200), a: L(f?.a, 1200) })).filter((f: Faq) => (f.q.en || f.q.ar) && (f.a.en || f.a.ar));
  const langs = (a: unknown) => (Array.isArray(a) ? a : []).map(String).filter((x) => x in LANGS);
  const num = (x: unknown) => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  const lat = num(raw.meeting_lat), lng = num(raw.meeting_lng);
  if ((lat != null && Math.abs(lat) > 90) || (lng != null && Math.abs(lng) > 180)) throw new BookingError('INVALID_INPUT', 'The map point looks wrong');
  const mapUrl = /^https:\/\/\S+$/i.test(raw.meeting_map_url || '') ? S(raw.meeting_map_url, 500) : null;
  const payMethods = (Array.isArray(raw.pay_methods) ? raw.pay_methods : []).filter((m: string) => (PAY_METHODS as readonly string[]).includes(m));
  const reserveLater = !!raw.reserve_later;
  // «Pay at the villa» is what «reserve now, pay later» means; without it, people pay online.
  const methods = reserveLater ? Array.from(new Set([...payMethods, 'cash'])) : payMethods.filter((m: string) => m !== 'cash');
  if (!methods.length) throw new BookingError('INVALID_INPUT', 'Choose a way to pay: InstaPay, card or «Pay at the villa» · اختار طريقة دفع');
  const groupType = ['public', 'small', 'private'].includes(raw.group_type) ? raw.group_type : 'public';
  const groupMax = groupType === 'small' ? Math.max(2, Math.min(100, Math.trunc(Number(raw.group_max) || 10))) : null;
  const dv = num(raw.duration_value);
  const minP = Math.max(1, Math.min(50, Math.trunc(Number(raw.min_people) || 1))), maxP = Math.max(minP, Math.min(100, Math.trunc(Number(raw.max_people) || 15)));

  const row: unknown[] = [
    !!raw.active, Math.trunc(Number(raw.sort_order) || 0), JSON.stringify(L(raw.category, 60)), S(raw.provider, 100) || null, JSON.stringify(title), JSON.stringify(L(raw.summary, 300)),
    (Array.isArray(raw.badges) ? raw.badges : []).filter((b: string) => b in BADGES), ('cover' in media ? media.cover ?? null : old?.cover ?? null), JSON.stringify((media.gallery ?? old?.gallery ?? []).slice(0, 30)),
    !!raw.free_cancel, Math.max(0, Math.min(720, Math.trunc(Number(raw.free_cancel_hours) || 24))), JSON.stringify(L(raw.free_cancel_text, 300)), reserveLater,
    dv != null && dv > 0 ? Math.min(dv, 9999) : null, ['minutes', 'hours', 'days'].includes(raw.duration_unit) ? raw.duration_unit : 'hours', JSON.stringify(L(raw.duration_text, 60)),
    langs(raw.guide_langs), langs(raw.audio_langs), !!raw.wheelchair, groupType, groupMax, !!raw.pickup, JSON.stringify(L(raw.pickup_text, 300)),
    JSON.stringify(LL(raw.highlights, 200, 10)), JSON.stringify({ ar: rich(raw.description?.ar), en: rich(raw.description?.en) }), JSON.stringify(itinerary),
    JSON.stringify(LL(raw.includes)), JSON.stringify(LL(raw.excludes)), JSON.stringify(L(raw.meeting_text, 500)), lat, lng, mapUrl,
    JSON.stringify(LL(raw.not_suitable)), JSON.stringify(LL(raw.bring)), JSON.stringify(LL(raw.not_allowed)), JSON.stringify(LL(raw.know_before, 300)), JSON.stringify(faqs),
    JSON.stringify(cats), JSON.stringify(options), minP, maxP, Math.max(0, Math.min(720, Math.trunc(Number(raw.book_ahead_hours) || 0))), methods,
  ];
  const cols = `active, sort_order, category, provider, title, summary, badges, cover, gallery, free_cancel, free_cancel_hours, free_cancel_text, reserve_later,
    duration_value, duration_unit, duration_text, guide_langs, audio_langs, wheelchair, group_type, group_max, pickup, pickup_text,
    highlights, description, itinerary, includes, excludes, meeting_text, meeting_lat, meeting_lng, meeting_map_url,
    not_suitable, bring, not_allowed, know_before, faqs, age_categories, options, min_people, max_people, book_ahead_hours, pay_methods`;
  const n = row.length;
  let out = id;
  if (id) {
    const sets = cols.split(',').map((c, i) => `${c.trim()}=$${i + 2}`).join(', ');
    await q(`UPDATE tours SET ${sets}, updated_at=now() WHERE id=$1`, [id, ...row]);
  } else {
    let slug = slugify(title.en || title.ar || 'tour') || 'tour';
    if ((await q('SELECT 1 FROM tours WHERE slug=$1', [slug])).length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    out = (await q<any>(`INSERT INTO tours(slug, ${cols}) VALUES($1, ${Array.from({ length: n }, (_, i) => `$${i + 2}`).join(',')}) RETURNING id`, [slug, ...row]))[0].id;
  }
  await audit(actor, id ? 'tour.update' : 'tour.create', 'tour', out!, { title: title.en || title.ar });
  return out!;
}

export async function deleteTour(id: string, actor: string) {
  const used = (await q<any>(`SELECT count(*)::int n FROM tour_web_bookings WHERE tour_id=$1`, [id]))[0].n;
  if (used) { await q(`UPDATE tours SET active=false, updated_at=now() WHERE id=$1`, [id]); await audit(actor, 'tour.hide', 'tour', id); return 'hidden'; }
  await q(`DELETE FROM tours WHERE id=$1`, [id]);
  await audit(actor, 'tour.delete', 'tour', id);
  return 'deleted';
}

/** Show or hide a tour from the list, without opening it. A tour needs a photo and a price to be shown. */
export async function setTourActive(id: string, on: boolean, actor: string) {
  const t = await getTour(id);
  if (!t) throw new BookingError('NOT_FOUND');
  if (on && !t.cover && !t.gallery.length) throw new BookingError('INVALID_INPUT', 'Add a photo before showing the tour · ضيف صورة الأول');
  if (on && fromPrice(t) == null) throw new BookingError('INVALID_INPUT', 'Write a price before showing the tour · اكتب السعر الأول');
  await q(`UPDATE tours SET active=$2, updated_at=now() WHERE id=$1`, [id, on]);
  await audit(actor, on ? 'tour.show' : 'tour.hide', 'tour', id);
}

/** Move a tour one place up or down on the website (the list is renumbered 10, 20, 30…). */
export async function moveTour(id: string, dir: -1 | 1, actor: string) {
  const ids = (await q<{ id: string }>(`SELECT id FROM tours ORDER BY sort_order, created_at`)).map((r) => r.id);
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await q(`UPDATE tours t SET sort_order = x.n * 10 FROM unnest($1::uuid[]) WITH ORDINALITY x(id, n) WHERE t.id = x.id`, [ids]);
  await audit(actor, 'tour.move', 'tour', id, { dir });
}

/** A hidden copy of a tour (no reviews, no bookings), to start a similar one quickly. */
export async function cloneTour(id: string, actor: string): Promise<string> {
  const t = await getTour(id);
  if (!t) throw new BookingError('NOT_FOUND');
  const base = `${t.slug}-copy`;
  let slug = base;
  for (let n = 2; (await q('SELECT 1 FROM tours WHERE slug=$1', [slug])).length; n++) slug = `${base}-${n}`;
  const cols = TOUR_COLS.split(',').map((c) => c.trim().replace(/::.*$/, '')).filter((c) => !['id', 'slug', 'active', 'title', 'site_tour_id', 'updated_at'].includes(c));
  const title = { en: t.title.en ? `${t.title.en} (copy)` : '', ar: t.title.ar ? `${t.title.ar} (نسخة)` : '' };
  const out = (await q<{ id: string }>(`INSERT INTO tours(slug, active, title, ${cols.join(', ')}) SELECT $2, false, $3::jsonb, ${cols.join(', ')} FROM tours WHERE id=$1 RETURNING id`, [id, slug, JSON.stringify(title)]))[0].id;
  await audit(actor, 'tour.clone', 'tour', out, { from: id });
  return out;
}

/* ───────── Booking (website) ───────── */

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => 'TR-' + Array.from({ length: 6 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
const HOLD_MIN: Record<string, number | null> = { instapay: 12 * 60, paymob: 30, cash: null };

export type TourBookingInput = {
  slug: string; optionKey: string; date: string; time?: string | null; counts: Record<string, number>;
  fullName: string; phone: string; email?: string | null; language: string; note?: string | null; payMethod: string;
};

export async function createTourBooking(v: TourBookingInput) {
  const name = S(v.fullName, 80), phone = S(v.phone, 30), email = v.email ? S(v.email, 120) : null;
  if (name.length < 2) throw new BookingError('INVALID_INPUT', 'name');
  if (phone.replace(/\D/g, '').length < 7) throw new BookingError('INVALID_INPUT', 'phone');
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new BookingError('INVALID_INPUT', 'email');
  return tx(async (c) => {
    const tour = (await c.query(`SELECT ${TOUR_COLS} FROM tours WHERE slug=$1 AND active`, [v.slug])).rows[0] as Tour | undefined;
    if (!tour) throw new BookingError('NOT_FOUND');
    const opt = tour.options.find((o) => o.key === v.optionKey && !o.hidden);
    if (!opt) throw new BookingError('INVALID_INPUT', 'option');
    const time = opt.times?.length ? (v.time && opt.times.includes(v.time) ? v.time : null) : null;
    if (opt.times?.length && !time) throw new BookingError('INVALID_INPUT', 'time');
    if (!slotOpen(tour, opt, v.date, time)) throw new BookingError('INVALID_DATES');
    if (!tour.pay_methods.includes(v.payMethod)) throw new BookingError('INVALID_INPUT', 'pay_method');
    if (v.payMethod === 'paymob' && !(await import('./paymob')).paymobEnabled(tour.currency)) throw new BookingError('INVALID_INPUT', 'paymob_off');
    const { counts, people, total } = priceFor(tour, opt, v.counts);
    if (people < tour.min_people) throw new BookingError('INVALID_INPUT', 'min_people:' + tour.min_people);
    if (people > tour.max_people) throw new BookingError('INVALID_INPUT', 'max_people:' + tour.max_people);
    // Infants and children need an adult with them (when the tour has an adult category).
    const grown = tour.age_categories.filter((a) => a.min >= 12).map((a) => a.key);
    if (grown.length && !grown.some((k) => counts[k])) throw new BookingError('INVALID_INPUT', 'need_adult');
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tour:${tour.id}:${opt.key}:${v.date}:${time ?? ''}`]);
    const cap = tour.group_type === 'small' ? Math.min(opt.capacity ?? Infinity, tour.group_max ?? Infinity) : opt.capacity ?? null;
    if (cap != null && Number.isFinite(cap)) {
      const left = cap - (await seatsTaken(c, tour.id, opt.key, v.date, time));
      if (people > left) throw new BookingError('NO_AVAILABILITY', String(Math.max(0, left)));
    }
    const status = v.payMethod === 'cash' || total === 0 ? 'pay_on_site' : 'awaiting_payment';
    const hold = status === 'awaiting_payment' ? HOLD_MIN[v.payMethod] : null;
    let code = newCode();
    for (let i = 0; i < 5 && (await c.query('SELECT 1 FROM tour_web_bookings WHERE code=$1', [code])).rows[0]; i++) code = newCode();
    const row = (await c.query(
      `INSERT INTO tour_web_bookings(code, tour_id, option_key, tour_date, start_time, counts, people, total_cents, currency, full_name, phone, email, language, note, pay_method, status, hold_expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, CASE WHEN $17::int IS NULL THEN NULL ELSE now() + make_interval(mins => $17::int) END) RETURNING *`,
      [code, tour.id, opt.key, v.date, time, JSON.stringify(counts), people, total, tour.currency, name, phone, email, v.language === 'ar' ? 'ar' : 'en', v.note ? S(v.note, 400) : null, v.payMethod, status, hold])).rows[0];
    await audit('website', 'tour_booking.create', 'tour_booking', row.id, { code, slug: tour.slug, date: v.date, people, total, method: v.payMethod }, c as any);
    return { booking: row, tour };
  });
}

export async function getTourBooking(code: string) {
  const b = (await q<any>(`SELECT * FROM tour_web_bookings WHERE code=$1`, [String(code).toUpperCase()]))[0];
  if (!b) return null;
  if (b.status === 'awaiting_payment' && b.hold_expires_at && new Date(b.hold_expires_at) < new Date()) {
    await q(`UPDATE tour_web_bookings SET status='expired', updated_at=now() WHERE id=$1 AND status='awaiting_payment'`, [b.id]);
    b.status = 'expired';
  }
  const tour = (await q<Tour>(`SELECT ${TOUR_COLS} FROM tours WHERE id=$1`, [b.tour_id]))[0];
  return { booking: b, tour };
}

/** The guest sent the money by InstaPay and uploaded the receipt: it waits for staff to check. */
export async function submitTourProof(code: string, proof: { bytes: Buffer; mime: string } | null) {
  if (!proof?.bytes?.length) throw new BookingError('INVALID_INPUT', 'proof_required');
  if (proof.bytes.length > 5 * 1024 * 1024) throw new BookingError('INVALID_INPUT', 'proof_too_big');
  if (!/^image\/(png|jpe?g|webp|heic|heif)$|^application\/pdf$/.test(proof.mime)) throw new BookingError('INVALID_INPUT', 'proof_type');
  const r = await q<any>(`UPDATE tour_web_bookings SET proof=$2, proof_mime=$3, status='pending_verification', hold_expires_at=NULL, updated_at=now()
    WHERE code=$1 AND status IN ('awaiting_payment','pending_verification') AND pay_method='instapay' RETURNING id`, [String(code).toUpperCase(), proof.bytes, proof.mime]);
  if (!r.length) throw new BookingError('BAD_STATE');
  return r[0].id as string;
}

export async function startTourPaymob(code: string, base: string): Promise<string> {
  const { createIntention, paymobEnabled } = await import('./paymob');
  const b = (await q<any>(`SELECT * FROM tour_web_bookings WHERE code=$1`, [String(code).toUpperCase()]))[0];
  if (!b) throw new BookingError('NOT_FOUND');
  if (b.status !== 'awaiting_payment' || b.total_cents <= 0) throw new BookingError('BAD_STATE');
  if (!paymobEnabled(b.currency)) throw new BookingError('INVALID_INPUT', 'paymob_off');
  const tour = (await getTour(b.tour_id))!;
  const ref = `TRP-${Date.now().toString(36).toUpperCase()}-${randomInt(16 ** 6).toString(16).toUpperCase()}`;
  const op = (await q<any>(`INSERT INTO online_payments(merchant_ref,kind,tour_booking_id,provider,amount_cents,currency,status) VALUES($1,'tour',$2,'paymob',$3,$4,'created') RETURNING id`,
    [ref, b.id, b.total_cents, b.currency]))[0];
  await q(`UPDATE tour_web_bookings SET pay_method='paymob', hold_expires_at=now() + interval '30 minutes', updated_at=now() WHERE id=$1`, [b.id]);
  const it = await createIntention({
    amountCents: b.total_cents, currency: b.currency, merchantRef: ref,
    itemName: `${t(tour.title, 'en')} × ${b.people}`, itemDescription: `${t(tour.title, 'en')} — ${b.tour_date} — ${b.code}`, quantity: b.people,
    customer: { name: b.full_name, email: b.email || 'guest@villalaylahostel.com', phone: b.phone },
    notificationUrl: `${base}/api/paymob/webhook`, redirectionUrl: `${base}/api/paymob/return`,
  });
  await q(`UPDATE online_payments SET provider_order_id=$2, raw=$3, updated_at=now() WHERE id=$1`, [op.id, it.orderId, JSON.stringify({ intention: it.intentionId })]);
  return it.checkoutUrl;
}

/* ───────── Staff ───────── */

export async function setTourBooking(id: string, op: 'paid' | 'cancel' | 'restore' | 'reject_proof', actor: string) {
  const sql = {
    paid: `UPDATE tour_web_bookings SET status='paid', paid_at=now(), hold_expires_at=NULL, updated_at=now() WHERE id=$1 AND status IN ('awaiting_payment','pending_verification','pay_on_site','expired') RETURNING id`,
    cancel: `UPDATE tour_web_bookings SET status='cancelled', updated_at=now() WHERE id=$1 AND status <> 'cancelled' RETURNING id`,
    restore: `UPDATE tour_web_bookings SET status=CASE WHEN paid_at IS NOT NULL THEN 'paid' WHEN pay_method='cash' THEN 'pay_on_site' ELSE 'awaiting_payment' END, hold_expires_at=CASE WHEN paid_at IS NULL AND pay_method<>'cash' THEN now() + interval '12 hours' END, updated_at=now() WHERE id=$1 AND status IN ('cancelled','expired') RETURNING id`,
    reject_proof: `UPDATE tour_web_bookings SET status='awaiting_payment', proof=NULL, proof_mime=NULL, hold_expires_at=now() + interval '12 hours', updated_at=now() WHERE id=$1 AND status='pending_verification' RETURNING id`,
  }[op];
  if (!(await q(sql, [id])).length) throw new BookingError('BAD_STATE');
  await audit(actor, 'tour_booking.' + op, 'tour_booking', id);
}

export async function listTourBookings(f: { from: string; to: string; tourId?: string | null; q?: string | null }) {
  const params: unknown[] = [f.from, f.to];
  let where = `b.tour_date BETWEEN $1::date AND $2::date`;
  if (f.tourId) { params.push(f.tourId); where += ` AND b.tour_id=$${params.length}`; }
  if (f.q) { params.push('%' + f.q + '%'); where = `(b.full_name ILIKE $${params.length} OR b.phone ILIKE $${params.length} OR b.code ILIKE $${params.length})` + (f.tourId ? ` AND b.tour_id=$3` : ''); }
  return q<any>(`SELECT b.id, b.code, b.tour_id, b.option_key, b.tour_date, b.start_time, b.counts, b.people, b.total_cents, b.currency, b.full_name, b.phone, b.email, b.note,
      b.pay_method, b.status, b.hold_expires_at, b.paid_at, b.created_at, b.proof IS NOT NULL AS has_proof, t.title, t.options, t.age_categories, t.slug
    FROM tour_web_bookings b JOIN tours t ON t.id=b.tour_id WHERE ${where} ORDER BY b.tour_date, b.start_time NULLS FIRST, b.created_at`, params);
}

/* ───────── Reviews (real only) ───────── */

export type ReviewStats = { count: number; avg: number | null; guide: number | null; organization: number | null; value: number | null; service: number | null; stars: Record<number, number> };

export async function reviewStats(tourId: string): Promise<ReviewStats> {
  const r = (await q<any>(`SELECT count(*)::int n, avg(rating)::float a, avg(r_guide)::float g, avg(r_organization)::float o, avg(r_value)::float v, avg(r_service)::float s,
      count(*) FILTER (WHERE rating=5)::int s5, count(*) FILTER (WHERE rating=4)::int s4, count(*) FILTER (WHERE rating=3)::int s3, count(*) FILTER (WHERE rating=2)::int s2, count(*) FILTER (WHERE rating=1)::int s1
    FROM tour_reviews WHERE tour_id=$1 AND NOT hidden`, [tourId]).catch(() => [{}]))[0] ?? {};
  return { count: r.n ?? 0, avg: r.a ?? null, guide: r.g ?? null, organization: r.o ?? null, value: r.v ?? null, service: r.s ?? null, stars: { 5: r.s5 ?? 0, 4: r.s4 ?? 0, 3: r.s3 ?? 0, 2: r.s2 ?? 0, 1: r.s1 ?? 0 } };
}
export async function allReviewStats(): Promise<Record<string, { count: number; avg: number }>> {
  const rows = await q<any>(`SELECT tour_id, count(*)::int n, avg(rating)::float a FROM tour_reviews WHERE NOT hidden GROUP BY tour_id`).catch(() => []);
  return Object.fromEntries(rows.map((r) => [r.tour_id, { count: r.n, avg: r.a }]));
}
export async function listReviews(tourId: string, opts: { all?: boolean; limit?: number } = {}) {
  return q<any>(`SELECT id, source, source_name, source_url, author, country, rating, r_guide, r_organization, r_value, r_service, body, lang, visited_on, hidden, created_at
    FROM tour_reviews WHERE tour_id=$1 ${opts.all ? '' : 'AND NOT hidden'} ORDER BY created_at DESC LIMIT $2`, [tourId, opts.limit ?? 200]).catch(() => []);
}

const star = (x: unknown, req = false) => { const n = Math.trunc(Number(x)); if (n >= 1 && n <= 5) return n; if (req) throw new BookingError('INVALID_INPUT', 'rating'); return null; };

/** A guest reviews their own booking, from the link on their ticket, once the tour date has passed. */
export async function addGuestReview(code: string, token: string, v: { rating: unknown; guide?: unknown; organization?: unknown; value?: unknown; service?: unknown; body?: string; country?: string }) {
  const b = (await q<any>(`SELECT * FROM tour_web_bookings WHERE code=$1 AND review_token=$2`, [String(code).toUpperCase(), String(token)]))[0];
  if (!b) throw new BookingError('NOT_FOUND');
  if (!['paid', 'pay_on_site'].includes(b.status)) throw new BookingError('BAD_STATE', 'not_taken');
  if (b.tour_date > ymd(cairoNow())) throw new BookingError('BAD_STATE', 'too_early');
  await q(`INSERT INTO tour_reviews(tour_id, booking_id, source, author, country, rating, r_guide, r_organization, r_value, r_service, body, lang, visited_on)
    VALUES($1,$2,'guest',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (booking_id) DO UPDATE SET rating=EXCLUDED.rating, r_guide=EXCLUDED.r_guide, r_organization=EXCLUDED.r_organization, r_value=EXCLUDED.r_value, r_service=EXCLUDED.r_service, body=EXCLUDED.body, country=EXCLUDED.country`,
    [b.tour_id, b.id, b.full_name.split(' ')[0], v.country ? S(v.country, 40) : null, star(v.rating, true), star(v.guide), star(v.organization), star(v.value), star(v.service), v.body ? String(v.body).trim().slice(0, 2000) : null, b.language, b.tour_date]);
}

/** A real review that is public elsewhere (Google, TripAdvisor, GetYourGuide…): copied with its source and link. */
export async function importReview(tourId: string, v: { author: string; country?: string; rating: unknown; guide?: unknown; organization?: unknown; value?: unknown; service?: unknown; body?: string; sourceName: string; sourceUrl: string; visitedOn?: string }, actor: string) {
  const author = S(v.author, 60), src = S(v.sourceName, 60), url = S(v.sourceUrl, 500);
  if (!author) throw new BookingError('INVALID_INPUT', 'Write the reviewer’s name as shown on the source');
  if (!src || !/^https?:\/\/\S+\.\S+/.test(url)) throw new BookingError('INVALID_INPUT', 'A copied review needs its source and the link to the original review');
  const r = await q<any>(`INSERT INTO tour_reviews(tour_id, source, source_name, source_url, author, country, rating, r_guide, r_organization, r_value, r_service, body, visited_on)
    VALUES($1,'imported',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [tourId, src, url, author, v.country ? S(v.country, 40) : null, star(v.rating, true), star(v.guide), star(v.organization), star(v.value), star(v.service), v.body ? String(v.body).trim().slice(0, 2000) : null,
      /^\d{4}-\d{2}-\d{2}$/.test(v.visitedOn || '') ? v.visitedOn : null]);
  await audit(actor, 'tour_review.import', 'tour_review', r[0].id, { tourId, src, url });
}

export async function setReviewHidden(id: string, hidden: boolean, actor: string) {
  await q(`UPDATE tour_reviews SET hidden=$2 WHERE id=$1`, [id, hidden]);
  await audit(actor, hidden ? 'tour_review.hide' : 'tour_review.show', 'tour_review', id);
}
