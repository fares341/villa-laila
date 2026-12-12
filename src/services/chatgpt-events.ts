/**
 * Events from ChatGPT (like Luma's ChatGPT app): an MCP server the owner adds in ChatGPT as a connector.
 * ChatGPT can list events, create one (hidden until published), fill or change its texts, dates and price,
 * put a photo on it (one ChatGPT made, or a link), publish / hide it, and see booking counts (no guest data).
 * Every change goes through the same saveEvent() checks as the dashboard and is written to the audit log as «chatgpt».
 */
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { q } from '@/lib/db';
import { audit } from './audit';
import { getSetting, setSetting } from './settings';
import { EVENT_COLS, saveEvent, setEventCovers, tr, type EventRow, type EventInput } from './events';
import { savePhoto } from './collabs';
import { upcomingDates } from '@/lib/event-dates';

const ACTOR = 'chatgpt';
const KEY = 'chatgpt_connector';
type Conn = { token: string; createdAt: string; createdBy: string; lastUsedAt?: string | null };

/* ───────── The connection link (secret in the URL; a new one replaces the old) ───────── */

export async function connectorInfo(): Promise<Conn | null> {
  const c = await getSetting<Conn | null>(KEY).catch(() => null);
  return c?.token ? c : null;
}
export async function newConnector(by: string): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  await setSetting(KEY, { token, createdAt: new Date().toISOString(), createdBy: by, lastUsedAt: null });
  await audit(by, 'chatgpt.connect', 'settings', KEY, {});
  return token;
}
export async function removeConnector(by: string) {
  await setSetting(KEY, null);
  await audit(by, 'chatgpt.disconnect', 'settings', KEY, {});
}
export async function checkToken(token: string): Promise<boolean> {
  const c = await connectorInfo();
  if (!c || !token) return false;
  const a = createHash('sha256').update(token).digest(), b = createHash('sha256').update(c.token).digest();
  const ok = timingSafeEqual(a, b);
  if (ok && (!c.lastUsedAt || Date.now() - Date.parse(c.lastUsedAt) > 60_000)) await setSetting(KEY, { ...c, lastUsedAt: new Date().toISOString() }).catch(() => {});
  return ok;
}

/* ───────── Helpers ───────── */

class ToolError extends Error {}
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const str = (v: unknown, n = 4000) => (v == null ? undefined : String(v).replace(/\u0000/g, '').trim().slice(0, n));
const lines = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)).join('\n') : str(v));
const egp = (v: unknown) => { if (v == null || v === '') return undefined; const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new ToolError('Prices must be a number of EGP, zero or more'); return Math.round(n * 100); };

async function findEvent(ref: unknown): Promise<EventRow> {
  const r = String(ref ?? '').trim();
  if (!r) throw new ToolError('Say which event (its id or slug from list_events)');
  const row = (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE id::text=$1 OR slug=$1 LIMIT 1`, [r]))[0];
  if (!row) throw new ToolError(`No event «${r}». Use list_events to see the ids.`);
  return row;
}
async function base() { const { siteBase } = await import('@/lib/base-url'); return siteBase().catch(() => ''); }

function brief(e: EventRow, site: string) {
  const dates = e.active ? upcomingDates(e, 6, new Date()) : [];
  return {
    id: e.id, slug: e.slug, title_en: tr(e.title, 'en'), title_ar: tr(e.title, 'ar'), published: !!e.active, coming_soon: !!(e.active && e.coming_soon),
    repeats: e.recurrence === 'once' ? `once on ${e.once_date ? String(e.once_date).slice(0, 10) : '?'}` : e.recurrence === 'daily' ? 'every day' : `weekly on ${(e.weekdays ?? []).map((d) => WD[d]).join(', ')}`,
    time: `${String(e.start_time).slice(0, 5)}–${String(e.end_time).slice(0, 5)}`,
    price: e.price_mode === 'free' ? 'free' : e.price_mode === 'pwyw' ? 'pay what you want' : `EGP ${Number(e.price_cents) / 100}`,
    capacity: e.capacity, partners: (e.partners ?? []).map((p) => p.name), next_dates: dates,
    page: `${site}/en/events/${e.slug}${e.active ? '' : '?preview=1'}`, edit_in_dashboard: `${site}/dashboard/events/edit/${e.id}`,
  };
}

function toInput(e: EventRow): EventInput {
  const inc = (e.includes ?? []) as { en?: string; ar?: string }[];
  return {
    id: e.id, kind: ((e as any).kind as any) ?? 'event', titleEn: tr(e.title, 'en') ?? '', titleAr: (e.title as any)?.ar ?? '', summaryEn: (e.summary as any)?.en ?? '', summaryAr: (e.summary as any)?.ar ?? '',
    descriptionEn: (e.description as any)?.en ?? '', descriptionAr: (e.description as any)?.ar ?? '', priceCents: Number(e.price_cents), costCents: Number((e as any).cost_per_attendee_cents ?? 0),
    guestPriceCents: e.guest_price_cents == null ? null : Number(e.guest_price_cents), capacity: e.capacity ?? null, recurrence: e.recurrence as any, weekdays: e.weekdays ?? [],
    onceDate: e.once_date ? String(e.once_date).slice(0, 10) : null, endsOn: e.ends_on ? String(e.ends_on).slice(0, 10) : null,
    startTime: String(e.start_time).slice(0, 5), endTime: String(e.end_time).slice(0, 5), payMethods: (e.pay_methods ?? []) as any, active: !!e.active,
    includesEn: inc.map((x) => x.en ?? '').join('\n'), includesAr: inc.map((x) => x.ar ?? '').join('\n'),
  };
}

/** The fields ChatGPT may set on create / update, applied onto an EventInput. */
function apply(v: EventInput, a: Record<string, any>) {
  const set = <K extends keyof EventInput>(k: K, x: EventInput[K] | undefined) => { if (x !== undefined) v[k] = x; };
  set('titleEn', str(a.title_en, 140)); set('titleAr', str(a.title_ar, 140));
  set('summaryEn', str(a.summary_en, 300)); set('summaryAr', str(a.summary_ar, 300));
  set('descriptionEn', str(a.description_en)); set('descriptionAr', str(a.description_ar));
  set('includesEn', lines(a.includes_en)); set('includesAr', lines(a.includes_ar));
  set('startTime', str(a.start_time, 5)); set('endTime', str(a.end_time, 5));
  set('priceCents', egp(a.price_egp)); set('costCents', egp(a.cost_per_person_egp));
  if (a.villa_guest_price_egp !== undefined) v.guestPriceCents = a.villa_guest_price_egp === null || a.villa_guest_price_egp === '' ? null : egp(a.villa_guest_price_egp)!;
  if (a.capacity !== undefined) v.capacity = a.capacity === null || a.capacity === '' ? null : Number(a.capacity);
  if (a.date) { v.recurrence = 'once'; v.onceDate = str(a.date, 10)!; v.weekdays = []; }
  if (a.repeats === 'weekly' || (Array.isArray(a.weekdays) && a.weekdays.length && !a.date)) {
    v.recurrence = 'weekly'; v.onceDate = null;
    if (Array.isArray(a.weekdays)) v.weekdays = Array.from(new Set(a.weekdays.map((d: any) => (typeof d === 'number' ? d : WD.findIndex((w) => String(d).toLowerCase().startsWith(w.toLowerCase())))).filter((d: number) => d >= 0 && d <= 6)));
  }
  if (a.repeats === 'daily') { v.recurrence = 'daily'; v.onceDate = null; v.weekdays = []; }
  if (a.repeat_until !== undefined) v.endsOn = a.repeat_until ? str(a.repeat_until, 10)! : null;
}

async function setPriceMode(id: string, a: Record<string, any>) {
  if (a.price_mode === undefined && a.price_note_en === undefined && a.price_note_ar === undefined) return;
  const e = await findEvent(id);
  const mode = a.price_mode === undefined ? e.price_mode ?? 'fixed' : ['free', 'pwyw'].includes(a.price_mode) ? a.price_mode : 'fixed';
  const note = { en: a.price_note_en === undefined ? e.price_note?.en ?? '' : str(a.price_note_en, 120) ?? '', ar: a.price_note_ar === undefined ? e.price_note?.ar ?? '' : str(a.price_note_ar, 120) ?? '' };
  await q(`UPDATE events SET price_mode=$2, price_note=$3, price_cents = CASE WHEN $2='free' THEN 0 ELSE price_cents END, updated_at=now() WHERE id=$1`, [id, mode, JSON.stringify(note)]);
}

/** The real type of an image from its first bytes (what a file says about itself is not trusted). */
function sniff(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (b.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(b.toString('ascii', 8, 12))) return 'image/avif';
  return null;
}
const checked = (f: { bytes: Buffer; mime: string; name: string }) => {
  const mime = sniff(f.bytes);
  if (!mime) throw new ToolError('That file is not a photo (JPG, PNG, WebP). Send the image again.');
  if (f.bytes.length > 10 * 1024 * 1024) throw new ToolError('The image is over 10 MB');
  const ext = mime.split('/')[1].replace('jpeg', 'jpg');
  return { bytes: f.bytes, mime, name: `chatgpt.${ext}` };
};

/** A photo from ChatGPT: a file it made or the user gave (download_url), a public https link, or base64. Private / local addresses are refused. */
async function fetchImage(a: Record<string, any>): Promise<{ bytes: Buffer; mime: string; name: string }> {
  if (a.image_base64) {
    const m = /^data:(image\/[a-z+]+);base64,(.*)$/i.exec(String(a.image_base64));
    const bytes = Buffer.from(m ? m[2] : String(a.image_base64), 'base64');
    return checked({ bytes, mime: m?.[1] ?? 'image/png', name: 'chatgpt.png' });
  }
  const url = typeof a.image === 'object' && a.image ? a.image.download_url : a.image_url || (typeof a.image === 'string' ? a.image : '');
  if (!url) throw new ToolError('Give the image: the picture in the chat (image), an https image_url, or image_base64');
  let u = new URL(String(url));
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== 'https:') throw new ToolError('The image link must be https');
    const addrs = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true });
    if (addrs.some(({ address: ip }) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80:|::ffff:(10|127|192\.168|169\.254)\.)/i.test(ip))) throw new ToolError('That image address is not allowed');
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location')!, u); continue; }
    if (!r.ok) throw new ToolError(`Could not download the image (${r.status})`);
    const mime = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (mime && !/^(image\/|application\/octet-stream|binary\/)/.test(mime)) throw new ToolError('That link is not an image');
    const len = Number(r.headers.get('content-length') || 0);
    if (len > 10 * 1024 * 1024) throw new ToolError('The image is over 10 MB');
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) throw new ToolError('The image is over 10 MB');
    return checked({ bytes, mime, name: 'image' });
  }
  throw new ToolError('Too many redirects for the image link');
}

/* ───────── The tools ───────── */

const textFields = {
  title_en: { type: 'string', description: 'Event name in English (short)' },
  title_ar: { type: 'string', description: 'Event name in Egyptian Arabic' },
  summary_en: { type: 'string', description: 'One line under the title, English' },
  summary_ar: { type: 'string', description: 'One line under the title, Egyptian Arabic' },
  description_en: { type: 'string', description: 'Full description, English (short paragraphs; can use **bold** and - lists)' },
  description_ar: { type: 'string', description: 'Full description, Egyptian Arabic' },
  includes_en: { type: 'array', items: { type: 'string' }, description: '«What’s included», one item each, English' },
  includes_ar: { type: 'array', items: { type: 'string' }, description: '«What’s included», same items in Egyptian Arabic, same order' },
  date: { type: 'string', description: 'A one-day event: YYYY-MM-DD (Cairo)' },
  repeats: { type: 'string', enum: ['weekly', 'daily'], description: 'A repeating event (use with weekdays for weekly)' },
  weekdays: { type: 'array', items: { type: 'string', enum: WD }, description: 'Weekly: the days' },
  repeat_until: { type: ['string', 'null'], description: 'Repeating: last day YYYY-MM-DD, or null' },
  start_time: { type: 'string', description: 'HH:MM, 24h, Cairo' },
  end_time: { type: 'string', description: 'HH:MM, 24h, Cairo' },
  price_egp: { type: 'number', description: 'Ticket price for visitors in EGP' },
  price_mode: { type: 'string', enum: ['fixed', 'free', 'pwyw'], description: 'fixed price, free, or pay what you want' },
  price_note_en: { type: 'string', description: 'Short note under the price, English' },
  price_note_ar: { type: 'string', description: 'Short note under the price, Arabic' },
  villa_guest_price_egp: { type: ['number', 'null'], description: 'Price for guests staying at the villa (null = same as visitors)' },
  cost_per_person_egp: { type: 'number', description: 'Our cost per person (only staff see it)' },
  capacity: { type: ['integer', 'null'], description: 'Max people per day (null = no limit)' },
} as const;
const eventRef = { event: { type: 'string', description: 'The event id or slug (from list_events)' } } as const;

export const TOOLS = [
  { name: 'list_events', title: 'List events', description: 'All Villa Layla events (published and hidden drafts) with their id, dates, time, price and page link. Use it first to find an event.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'get_event', title: 'Read an event', description: 'Everything written on one event (texts in English and Arabic, dates, price, partners, photos).',
    inputSchema: { type: 'object', properties: { ...eventRef }, required: ['event'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'create_event', title: 'Create an event (hidden draft)', description: 'Creates a new event as a HIDDEN draft (not on the website until publish_event). Write both English and Egyptian Arabic texts. Needs a title, a date (or repeats + weekdays), start and end time, and a price. Then add a photo with set_event_image.',
    inputSchema: { type: 'object', properties: { ...textFields }, required: ['title_en', 'start_time', 'end_time'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'update_event', title: 'Change an event', description: 'Changes only the fields given (texts, date or weekdays, time, price, capacity…). Everything else stays as it is.',
    inputSchema: { type: 'object', properties: { ...eventRef, ...textFields }, required: ['event'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'set_event_image', title: 'Put a photo on an event', description: 'Puts a photo on an event: «outside» = the card and shared-link photo (wide 16:9 is best), «inside» = the big photo at the top of the event page, «gallery» = adds it to the photos on the page. Pass the image from the chat (one you generated or the user attached) as image, or an https image_url.',
    inputSchema: { type: 'object', properties: { ...eventRef, slot: { type: 'string', enum: ['outside', 'inside', 'gallery'], description: 'Where the photo goes (default outside)' },
      image: { type: 'object', description: 'The image file from the conversation', properties: { download_url: { type: 'string' }, file_id: { type: 'string' }, file_name: { type: 'string' } } },
      image_url: { type: 'string', description: 'Or a public https link to the image' }, image_base64: { type: 'string', description: 'Or the image as base64 / data URL' } }, required: ['event'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false }, _meta: { 'openai/fileParams': ['image'] } },
  { name: 'publish_event', title: 'Show or hide an event on the website', description: 'published=true shows the event on the website (people can book); false hides it. coming_soon=true (with published=true) announces it instead: only its outside photo, date and a «Coming Soon» badge show, its page is closed and nobody can book. Ask the user before publishing.',
    inputSchema: { type: 'object', properties: { ...eventRef, published: { type: 'boolean' }, coming_soon: { type: 'boolean', description: 'Announce only (Coming Soon). Default false.' } }, required: ['event', 'published'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: 'event_booking_counts', title: 'How many booked', description: 'Booking numbers for an event by day: people booked, paid, checked in (no guest names or contacts).',
    inputSchema: { type: 'object', properties: { ...eventRef }, required: ['event'], additionalProperties: false }, annotations: { readOnlyHint: true } },
];

export async function callTool(name: string, a: Record<string, any>): Promise<{ text: string; data?: unknown }> {
  const site = await base();
  try {
    switch (name) {
      case 'list_events': {
        const rows = await q<EventRow>(`SELECT ${EVENT_COLS} FROM events ORDER BY active DESC, sort_order, slug LIMIT 100`);
        const list = rows.map((e) => brief(e, site));
        return { text: list.length ? list.map((e) => `• ${e.title_en} [${e.coming_soon ? 'coming soon' : e.published ? 'published' : 'hidden'}] id=${e.id} · ${e.repeats} · ${e.time} · ${e.price}`).join('\n') : 'No events yet.', data: { events: list } };
      }
      case 'get_event': {
        const e = await findEvent(a.event);
        const full = { ...brief(e, site), summary: e.summary, description: e.description, includes: e.includes, price_note: e.price_note, outside_photo: e.image, inside_photo: e.inner_cover, photos: e.photos, partners: e.partners, villa_guest_price_egp: e.guest_price_cents == null ? null : Number(e.guest_price_cents) / 100 };
        return { text: `«${full.title_en}» (${full.coming_soon ? 'coming soon' : full.published ? 'published' : 'hidden draft'}) · ${full.repeats} · ${full.time} · ${full.price}\nPage: ${full.page}`, data: full };
      }
      case 'create_event': {
        const v: EventInput = { kind: 'event', titleEn: '', priceCents: 0, costCents: 0, guestPriceCents: null, capacity: null, recurrence: 'once', weekdays: [], onceDate: null, endsOn: null, startTime: '19:00', endTime: '22:00', payMethods: ['instapay', 'cash'], active: false };
        apply(v, a);
        v.active = false; // a draft until the owner says publish
        const id = await saveEvent(v, ACTOR);
        await setPriceMode(id, a);
        const e = await findEvent(id);
        return { text: `Created «${tr(e.title, 'en')}» as a hidden draft. Preview (staff only): ${brief(e, site).page}. Next: add a photo (set_event_image), then publish_event when the user agrees.`, data: brief(e, site) };
      }
      case 'update_event': {
        const e = await findEvent(a.event);
        const v = toInput(e);
        apply(v, a);
        await saveEvent(v, ACTOR);
        await setPriceMode(e.id, a);
        const n = await findEvent(e.id);
        return { text: `Updated «${tr(n.title, 'en')}». ${brief(n, site).page}`, data: brief(n, site) };
      }
      case 'set_event_image': {
        const e = await findEvent(a.event);
        const img = await fetchImage(a);
        const slot = a.slot === 'inside' || a.slot === 'gallery' ? a.slot : 'outside';
        if (slot === 'outside') {
          const url = await savePhoto(img); // checks it is a real JPG / PNG / WebP under 10 MB
          await q(`UPDATE events SET image=$2, image_bytes=NULL, image_mime=NULL, updated_at=now() WHERE id=$1`, [e.id, url]);
        } else if (slot === 'inside') await setEventCovers(e.id, { innerCover: img }, ACTOR);
        else await setEventCovers(e.id, { newPhotos: [img] }, ACTOR);
        await audit(ACTOR, 'event.image', 'event', e.id, { slot });
        return { text: `Photo set (${slot}) on «${tr(e.title, 'en')}». ${brief(e, site).page}` };
      }
      case 'publish_event': {
        const e = await findEvent(a.event);
        const on = a.published === true;
        if (on && !e.image) throw new ToolError('Add an outside photo first (set_event_image), so the event card is not empty.');
        const soon = on && a.coming_soon === true;
        await q(`UPDATE events SET active=$2, coming_soon=$3, updated_at=now() WHERE id=$1`, [e.id, on, soon]);
        await audit(ACTOR, soon ? 'event.coming_soon' : on ? 'event.publish' : 'event.hide', 'event', e.id, {});
        if (soon) return { text: `«${tr(e.title, 'en')}» is on the website as Coming Soon (photo + date only, page closed, no booking).` };
        return { text: on ? `«${tr(e.title, 'en')}» is now on the website: ${site}/en/events/${e.slug}` : `«${tr(e.title, 'en')}» is hidden from the website.` };
      }
      case 'event_booking_counts': {
        const e = await findEvent(a.event);
        const rows = await q<any>(`SELECT event_date::text d, sum(quantity) FILTER (WHERE status<>'cancelled')::int booked, sum(quantity) FILTER (WHERE status='paid')::int paid,
            sum(quantity) FILTER (WHERE checked_in_at IS NOT NULL)::int inside FROM event_bookings WHERE event_id=$1 AND event_date >= (now() AT TIME ZONE 'Africa/Cairo')::date - 30
            GROUP BY event_date ORDER BY event_date`, [e.id]);
        return { text: rows.length ? rows.map((r) => `${r.d}: ${r.booked ?? 0} booked · ${r.paid ?? 0} paid · ${r.inside ?? 0} checked in`).join('\n') : 'No bookings in the last 30 days or coming.', data: { days: rows } };
      }
      default: throw new ToolError(`Unknown tool ${name}`);
    }
  } catch (e) {
    const m = (e as Error).message || 'Something went wrong';
    if (!(e instanceof ToolError)) console.error('[chatgpt tool]', name, m);
    throw new ToolError(m);
  }
}
export { ToolError };
