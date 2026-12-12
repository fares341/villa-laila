import { randomUUID, createHmac } from 'node:crypto';
import { q, tx } from '@/lib/db';
import { saveBuffer } from '@/lib/uploads';
import { audit } from './audit';
import { BookingError } from './errors';

/**
 * Collaboration events: an event made together with a partner. It has its own page (/c/<slug>) made to be shared on
 * Instagram stories: our logo & the partner's logo, the partner's name, the description, photos, the meals of the
 * night, then a short form to say "I'm coming". Managed in Dashboard → Collab events.
 */
export type Loc = { ar?: string; en?: string };
/** An extra question on the ticket form: free text, one choice, or several choices (checkboxes). */
export type CollabQuestion = { id: string; label: Loc; type: 'text' | 'choice' | 'multi'; options: Loc[]; required: boolean };
export type PriceMode = 'free' | 'pwyw' | 'fixed';
export type CollabMeal = { title: Loc; points: Loc; img: string | null; from?: string | null; price_cents?: number | null };
export type CoPartner = { name: string; logo: string | null; link: string | null };

/** Every partner of a collab, the main one first. */
export const partnersOf = (c: Pick<Collab, 'partner_name' | 'partner_logo' | 'partner_link'> & { partners?: CoPartner[] | null }): CoPartner[] =>
  [{ name: c.partner_name, logo: c.partner_logo, link: c.partner_link }, ...(c.partners ?? [])].filter((p) => p.name);
/** «A», «A & B», «A, B & C». */
export const partnerNames = (c: Parameters<typeof partnersOf>[0]) => { const n = partnersOf(c).map((p) => p.name); return n.length <= 1 ? n[0] ?? '' : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`; };

export type PartnerInstapay = { address?: string; name?: string; phone?: string; link?: string };

export type Collab = {
  id: string; slug: string; active: boolean; partner_name: string; partner_logo: string | null; partner_link: string | null;
  title: Loc; description: Loc; event_date: string | null; start_time: string | null; end_time: string | null; place: Loc; price_note: Loc;
  capacity: number | null; accent: string; photos: string[]; meals: CollabMeal[]; ask_email: boolean; notify_emails: string[]; questions: CollabQuestion[]; price_mode: PriceMode; price_cents: number | null;
  cancelled_at: string | null; cancel_message: string | null; cover: string | null; cover_video: string | null; inner_cover: string | null; map_url: string | null; whatsapp_group: string | null; signup_mode: 'here' | 'link'; signup_url: string | null;
  pay_methods: string[]; partner_instapay: PartnerInstapay; regular_video: string | null;
  /** The other partners (the first partner is partner_name / partner_logo / partner_link). */
  partners: CoPartner[];
  // Same options as a normal event.
  cost_cents: number | null; guest_mode: 'none' | 'free' | 'pwyw' | 'fixed' | 'percent'; guest_price_cents: number | null; guest_discount_pct: number | null;
  community_name: string | null; community_mode: 'none' | 'free' | 'pwyw' | 'fixed' | 'percent'; community_price_cents: number | null; community_discount_pct: number | null;
  dinner_cents: number | null; addon_event_ids: string[]; options: { key: string; en: string; ar: string; hidden?: boolean }[]; menu_kind: 'dinner' | 'breakfast' | 'none' | null;
  includes: { ar?: string[]; en?: string[] };
  created_at: string; updated_at: string;
};

const COLS = `id, slug, active, partner_name, partner_logo, partner_link, title, description, event_date::text event_date, start_time, end_time, place, price_note,
  capacity, accent, photos, meals, ask_email, notify_emails, questions, price_mode, price_cents, cancelled_at, cancel_message, cover, cover_video, inner_cover, map_url, whatsapp_group, signup_mode, signup_url, pay_methods, partner_instapay, regular_video, partners,
  cost_cents, guest_mode, guest_price_cents, guest_discount_pct, community_name, community_mode, community_price_cents, community_discount_pct, dinner_cents, addon_event_ids, options, menu_kind, includes, created_at, updated_at`;
const clean = (s: unknown, max: number) => String(s ?? '').trim().slice(0, max);
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'collab';
const MAX_IMG = 12 * 1024 * 1024;

export type Upload = { bytes: Buffer; mime: string; name?: string };

/** Saves a photo in the uploads folder and returns its address on the site. */
export async function savePhoto(f: Upload): Promise<string> {
  const byName = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' } as Record<string, string>)[/\.([a-z0-9]+)$/i.exec(f.name ?? '')?.[1]?.toLowerCase() ?? ''];
  if (!/^image\//.test(f.mime) && byName) f = { ...f, mime: byName };
  if (/heic|heif/i.test(f.mime) || /\.hei[cf]$/i.test(f.name ?? '')) throw new BookingError('INVALID_INPUT', `«${f.name ?? 'photo'}» is an iPhone HEIC photo. Pick it again from the phone (it is converted to JPG), or save it as JPG first`);
  if (!/^image\/(jpeg|png|webp|avif|gif)$/.test(f.mime)) throw new BookingError('INVALID_INPUT', `«${f.name ?? 'file'}» is not a photo. Photos must be JPG, PNG or WebP`);
  if (f.bytes.length > MAX_IMG) throw new BookingError('INVALID_INPUT', `«${f.name ?? 'photo'}» is over 10 MB. Pick a smaller photo`);
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' } as Record<string, string>)[f.mime];
  const id = randomUUID();
  await saveBuffer(`site/${id}.${ext}`, f.bytes);
  return `/api/media/site/${id}.${ext}`;
}

/** "a@x.com, b@y.com" or one per line → valid, unique addresses (at most 10). */
export function parseEmails(raw?: string | null): string[] {
  const out = new Set<string>();
  for (const e of String(raw ?? '').split(/[\s,;]+/)) if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) out.add(e.toLowerCase().slice(0, 120));
  return [...out].slice(0, 10);
}

export async function listCollabs(): Promise<(Collab & { going: number; people: number })[]> {
  return q<any>(`SELECT ${COLS},
      (SELECT count(*)::int FROM collab_rsvps r WHERE r.collab_id=c.id AND r.status='going') going,
      (SELECT COALESCE(sum(people),0)::int FROM collab_rsvps r WHERE r.collab_id=c.id AND r.status='going') people
    FROM collabs c ORDER BY COALESCE(event_date, created_at::date) DESC, created_at DESC`).catch(() => []);
}
export async function getCollab(id: string): Promise<Collab | null> {
  return (await q<Collab>(`SELECT ${COLS} FROM collabs WHERE id=$1`, [id]))[0] ?? null;
}
export async function getCollabBySlug(slug: string): Promise<Collab | null> {
  return (await q<Collab>(`SELECT ${COLS} FROM collabs WHERE slug=$1`, [slug]).catch(() => []))[0] ?? null;
}

export async function peopleGoing(collabId: string): Promise<number> {
  return Number((await q<any>(`SELECT COALESCE(sum(people),0)::int n FROM collab_rsvps WHERE collab_id=$1 AND status='going'`, [collabId]))[0]?.n ?? 0);
}

export type CollabInput = {
  id?: string | null; active: boolean; partnerName: string; partnerLink?: string; titleAr?: string; titleEn?: string; descAr?: string; descEn?: string;
  date?: string; startTime?: string; endTime?: string; placeAr?: string; placeEn?: string; priceAr?: string; priceEn?: string;
  capacity?: number | null; accent?: string; askEmail?: boolean; notifyEmails?: string;
  questions?: { labelAr: string; labelEn: string; type: string; optionsAr: string; optionsEn: string; required: boolean; id?: string }[];
  priceMode?: string; price?: string; signupMode?: string; signupUrl?: string; waGroup?: string; mapUrl?: string;
  logo?: Upload | null; cover?: Upload | null; removeCover?: boolean; innerCover?: Upload | null; removeInnerCover?: boolean; coverVideo?: string; removeCoverVideo?: boolean; newPhotos?: Upload[]; keepPhotos?: string[];
  meals?: { titleAr: string; titleEn: string; pointsAr: string; pointsEn: string; img: string | null; photo?: Upload | null; remove?: boolean; pick?: string; price?: string }[];
  payMethods?: string[]; partnerInstapayAddress?: string; partnerInstapayName?: string; partnerInstapayPhone?: string; partnerInstapayLink?: string;
  regularVideo?: string; removeRegularVideo?: boolean;
  /** Other partners, in order. A row without a name is dropped; `logo` is a new upload, `keepLogo` the one it had. */
  morePartners?: { name: string; link?: string; logo?: Upload | null; keepLogo?: string | null }[];
  // Same options as a normal event (absent = left as they are).
  eventFields?: {
    cost?: string; guestMode?: string; guestPrice?: string; guestPct?: string; dinner?: string;
    communityName?: string; communityMode?: string; communityPrice?: string; communityPct?: string;
    addonEventIds?: string[]; optionsJson?: string; menuKind?: string; includesAr?: string; includesEn?: string;
  };
};

const points = (s: unknown) => String(s ?? '').split(/\r?\n/).map((x) => x.trim().replace(/^[-•*·]\s*/, '').slice(0, 160)).filter(Boolean).slice(0, 6).join('\n');

/** Meals of the night from the editor rows: picked from the weekly menu, or a meal of its own (photo, name, points, price). Used by collab pages and events. */
export async function buildMeals(list: NonNullable<CollabInput['meals']>): Promise<CollabMeal[]> {
  const meals: CollabMeal[] = [];
  for (const m of list) {
    if (m.remove) continue;
    const priceCents = m.price && Number(m.price) > 0 ? Math.round(Number(m.price) * 100) : null;
    const pk = /^(dinner|breakfast):([0-6])$/.exec(m.pick ?? '');
    if (pk) {
      const { weeklyMenu } = await import('./weekly-menu');
      const d = (await weeklyMenu(pk[1] as 'dinner' | 'breakfast'))[Number(pk[2])];
      if (d && (d.title.ar || d.title.en)) {
        const pts = (x: 'ar' | 'en') => points(d.description[x] || d.dishes.map((y) => y[x] || '').filter(Boolean).join('\n'));
        meals.push({ title: { ar: d.title.ar ?? '', en: d.title.en ?? '' }, points: { ar: pts('ar'), en: pts('en') }, img: d.img, from: m.pick, price_cents: priceCents });
      }
      continue;
    }
    const t = { ar: clean(m.titleAr, 80), en: clean(m.titleEn, 80) };
    if (!t.ar && !t.en) continue;
    meals.push({ title: t, points: { ar: points(m.pointsAr), en: points(m.pointsEn) }, img: m.photo ? await savePhoto(m.photo) : m.img, price_cents: priceCents });
  }
  return meals.slice(0, 8);
}

export async function saveCollab(v: CollabInput, actor: string): Promise<string> {
  const partner = clean(v.partnerName, 80);
  if (!partner) throw new BookingError('INVALID_INPUT', 'Write the partner’s name');
  const title = { ar: clean(v.titleAr, 120), en: clean(v.titleEn, 120) };
  if (!title.ar && !title.en) throw new BookingError('INVALID_INPUT', 'Write the event title');
  const date = v.date && /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : null;
  const time = (t?: string) => (t && /^\d{2}:\d{2}$/.test(t) ? t : null);
  const accent = /^#[0-9a-f]{6}$/i.test(v.accent || '') ? v.accent! : '#D29A45';
  const link = /^https?:\/\/\S+$/i.test(v.partnerLink || '') ? clean(v.partnerLink, 300) : v.partnerLink ? `https://instagram.com/${clean(v.partnerLink, 60).replace(/^@/, '')}` : null;
  const old = v.id ? await getCollab(v.id) : null;
  if (v.id && !old) throw new BookingError('NOT_FOUND');
  const logo = v.logo ? await savePhoto(v.logo) : old?.partner_logo ?? null;
  const photos = [...(v.keepPhotos ?? old?.photos ?? []).filter((p) => (old?.photos ?? []).includes(p))];
  for (const f of v.newPhotos ?? []) photos.push(await savePhoto(f));
  const meals = await buildMeals(v.meals ?? []);

  const payMethods = (v.payMethods && v.payMethods.length ? v.payMethods : ['cash']).filter((m) => ['cash', 'instapay', 'paymob'].includes(m));
  const partnerInstapay: PartnerInstapay = {
    address: clean(v.partnerInstapayAddress, 100) || undefined,
    name: clean(v.partnerInstapayName, 100) || undefined,
    phone: clean(v.partnerInstapayPhone, 50) || undefined,
    link: clean(v.partnerInstapayLink, 300) || undefined,
  };
  const regVid = v.removeRegularVideo ? null : clean(v.regularVideo, 600) || old?.regular_video || null;

  const row = [partner, logo, link, JSON.stringify(title), JSON.stringify({ ar: clean(v.descAr, 4000), en: clean(v.descEn, 4000) }), date, time(v.startTime), time(v.endTime),
    JSON.stringify({ ar: clean(v.placeAr, 120), en: clean(v.placeEn, 120) }), JSON.stringify({ ar: clean(v.priceAr, 120), en: clean(v.priceEn, 120) }),
    v.capacity && v.capacity > 0 ? Math.min(5000, Math.trunc(v.capacity)) : null, accent, JSON.stringify(photos.slice(0, 20)), JSON.stringify(meals.slice(0, 8)), !!v.askEmail, v.active,
    payMethods, JSON.stringify(partnerInstapay), regVid];

  let id = v.id ?? null;
  if (id) {
    await q(`UPDATE collabs SET partner_name=$2, partner_logo=$3, partner_link=$4, title=$5, description=$6, event_date=$7, start_time=$8, end_time=$9, place=$10, price_note=$11,
      capacity=$12, accent=$13, photos=$14, meals=$15, ask_email=$16, active=$17, pay_methods=$18, partner_instapay=$19, regular_video=$20, updated_at=now() WHERE id=$1`, [id, ...row]);
  } else {
    let slug = slugify(`${partner} ${title.en || ''}`.trim());
    if ((await q('SELECT 1 FROM collabs WHERE slug=$1', [slug])).length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    id = (await q<any>(`INSERT INTO collabs(slug, partner_name, partner_logo, partner_link, title, description, event_date, start_time, end_time, place, price_note,
      capacity, accent, photos, meals, ask_email, active, pay_methods, partner_instapay, regular_video) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`, [slug, ...row]))[0].id;
  }

  // Extra questions (up to 8) and the entry price.
  const questions: CollabQuestion[] = [];
  for (const x of v.questions ?? []) {
    const label = { ar: clean(x.labelAr, 160), en: clean(x.labelEn, 160) };
    if (!label.ar && !label.en) continue;
    const type = x.type === 'choice' || x.type === 'multi' ? x.type : 'text';
    const oa = String(x.optionsAr ?? '').split(/\r?\n/).map((o) => clean(o, 80)), oe = String(x.optionsEn ?? '').split(/\r?\n/).map((o) => clean(o, 80));
    const options = Array.from({ length: Math.max(oa.length, oe.length) }, (_, i) => ({ ar: oa[i] || '', en: oe[i] || '' })).filter((o) => o.ar || o.en).slice(0, 12);
    if (type !== 'text' && options.length < 2) throw new BookingError('INVALID_INPUT', `Question «${label.en || label.ar}» needs at least 2 choices (one per line)`);
    questions.push({ id: x.id && /^q[a-z0-9]{2,12}$/.test(x.id) ? x.id : 'q' + randomUUID().slice(0, 6), label, type, options: type === 'text' ? [] : options, required: !!x.required });
  }
  const mode: PriceMode = v.priceMode === 'pwyw' || v.priceMode === 'fixed' ? v.priceMode : 'free';
  const pc = Math.round(Number(String(v.price ?? '').replace(/[^\d.]/g, '')) * 100);
  if (mode === 'fixed' && !(pc > 0)) throw new BookingError('INVALID_INPUT', 'Write the ticket price');
  // Tickets taken here (our form) or on another site: then the page shows a button to that link instead of the form.
  const signupMode = v.signupMode === 'link' ? 'link' : 'here';
  const rawUrl = clean(v.signupUrl, 500);
  const signupUrl = rawUrl ? (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`) : null;
  if (signupUrl && !/^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(signupUrl)) throw new BookingError('INVALID_INPUT', 'The ticket link does not look like a web address (e.g. https://tickets.example.com/...)');
  if (signupMode === 'link' && !signupUrl) throw new BookingError('INVALID_INPUT', 'Write the link where people get their tickets, or choose «On our page»');
  const { waGroupLink } = await import('./settings');
  const grp = waGroupLink(v.waGroup);
  if (String(v.waGroup ?? '').trim() && !grp) throw new BookingError('INVALID_INPUT', 'The WhatsApp group link must look like https://chat.whatsapp.com/…');
  await q(`UPDATE collabs SET whatsapp_group=$2 WHERE id=$1`, [id, grp]);
  if (v.morePartners) {
    const more: CoPartner[] = [];
    for (const r of v.morePartners.slice(0, 8)) {
      const name = clean(r.name, 80);
      if (!name) continue;
      const link = /^https?:\/\/\S+$/i.test(r.link || '') ? clean(r.link, 300) : r.link ? `https://instagram.com/${clean(r.link, 60).replace(/^@/, '')}` : null;
      const logo = r.logo ? await savePhoto(r.logo) : (r.keepLogo && (old?.partners ?? []).some((x) => x.logo === r.keepLogo) ? r.keepLogo : null);
      more.push({ name, logo, link });
    }
    await q(`UPDATE collabs SET partners=$2 WHERE id=$1`, [id, JSON.stringify(more)]);
  }
  if (v.eventFields) await saveCollabEventFields(id!, v.eventFields);
  // Where it happens when not at the villa: a Google Maps link (short links are saved as the full link with the pin).
  let map = clean(v.mapUrl, 600);
  if (map && !/^https?:\/\//i.test(map)) map = `https://${map}`;
  if (map && !/^https:\/\/\S+$/i.test(map)) throw new BookingError('INVALID_INPUT', 'The map link must be a web address (https://maps.app.goo.gl/…)');
  if (map) { const { resolveMapUrl } = await import('./maps'); const r = await resolveMapUrl(map); if (r?.lat != null) map = r.url; }
  await q(`UPDATE collabs SET map_url=$2 WHERE id=$1`, [id, map || null]);
  const cover = v.cover ? await savePhoto(v.cover) : v.removeCover ? null : old?.cover ?? null;
  const inner = v.innerCover ? await savePhoto(v.innerCover) : v.removeInnerCover ? null : old?.inner_cover ?? null;
  await q(`UPDATE collabs SET inner_cover=$2 WHERE id=$1`, [id, inner]);
  // Video cover: uploaded in pieces from the Covers card (only our own uploaded videos are accepted).
  const vid = String(v.coverVideo ?? '').trim();
  if (vid && !/^\/api\/media\/site\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(vid)) throw new BookingError('INVALID_INPUT', 'Upload the video again from the Covers card');
  await q(`UPDATE collabs SET cover_video=$2 WHERE id=$1`, [id, v.removeCoverVideo ? null : vid || old?.cover_video || null]);
  await q(`UPDATE collabs SET notify_emails=$2, questions=$3, price_mode=$4, price_cents=$5, cover=$6, signup_mode=$7, signup_url=$8 WHERE id=$1`,
    [id, parseEmails(v.notifyEmails), JSON.stringify(questions.slice(0, 8)), mode, pc > 0 ? Math.min(pc, 10_000_000) : null, cover, signupMode, signupUrl]);
  await audit(actor, old ? 'collab.update' : 'collab.create', 'collab', id!, { partner });
  return id!;
}

export async function deleteCollab(id: string, actor: string) {
  // Everyone who signed up stays on record (cancelled too): a page with tickets is switched off, never deleted.
  const n = Number((await q<any>(`SELECT count(*)::int n FROM collab_rsvps WHERE collab_id=$1`, [id]))[0]?.n ?? 0);
  if (n > 0) throw new BookingError('CONFLICT', `Cannot delete: ${n} sign-up(s) are on this page (cancelled ones too). Untick «Page is live» to hide it, so their tickets stay.`);
  await q(`DELETE FROM collabs WHERE id=$1`, [id]);
  await audit(actor, 'collab.delete', 'collab', id, {});
}

/* ───────── Sign-ups ───────── */

export type RsvpInput = {
  slug: string; fullName: string; phone: string; email?: string | null; people: number;
  instagram?: string | null; note?: string | null; answers?: Record<string, unknown>;
  offer?: unknown; payMethod?: string | null; proofUrl?: string | null;
  optionKey?: string | null; isHotelGuest?: boolean; isCommunityGuest?: boolean; dinner?: boolean; addonEventId?: string | null; addonOptionKey?: string | null;
};

export async function addRsvp(v: RsvpInput) {
  const name = clean(v.fullName, 80);
  const phone = clean(v.phone, 30);
  const people = Math.trunc(Number(v.people));
  if (name.length < 2) throw new BookingError('INVALID_INPUT', 'name');
  if (phone.replace(/\D/g, '').length < 7) throw new BookingError('INVALID_INPUT', 'phone');
  if (!(people >= 1 && people <= 10)) throw new BookingError('INVALID_INPUT', 'people');
  return tx(async (c) => {
    const ev = (await c.query(`SELECT ${COLS} FROM collabs WHERE slug=$1 AND active AND cancelled_at IS NULL FOR UPDATE`, [v.slug])).rows[0] as Collab | undefined;
    if (!ev || ev.signup_mode === 'link') throw new BookingError('NOT_FOUND');
    if (ev.event_date && ev.event_date < new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10)) throw new BookingError('BAD_STATE', 'over');
    if (ev.ask_email && !/^\S+@\S+\.\S+$/.test(v.email || '')) throw new BookingError('INVALID_INPUT', 'email');
    // The same phone twice: update that sign-up instead of adding another.
    const prev = (await c.query(`SELECT id, people, addon_booking_id FROM collab_rsvps WHERE collab_id=$1 AND regexp_replace(phone,'\\D','','g')=regexp_replace($2,'\\D','','g') AND status='going'`, [ev.id, phone])).rows[0];
    if (ev.capacity != null) {
      const taken = (await c.query(`SELECT COALESCE(sum(people),0)::int n FROM collab_rsvps WHERE collab_id=$1 AND status='going'`, [ev.id])).rows[0].n - (prev?.people ?? 0);
      if (taken + people > ev.capacity) throw new BookingError('NO_AVAILABILITY', String(Math.max(0, ev.capacity - taken)));
    }
    // Answers to the extra questions: each checked against its type and choices.
    const answers: Record<string, string | string[]> = {};
    for (const qn of ev.questions ?? []) {
      const raw = v.answers?.[qn.id];
      const allowed = qn.options.map((o) => o.en || o.ar || '');
      let a: string | string[] = '';
      if (qn.type === 'multi') a = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((x) => clean(x, 80)).filter((x) => allowed.includes(x));
      else if (qn.type === 'choice') a = allowed.includes(clean(raw, 80)) ? clean(raw, 80) : '';
      else a = clean(Array.isArray(raw) ? raw.join(', ') : raw, 500);
      if (qn.required && (Array.isArray(a) ? !a.length : !a)) throw new BookingError('INVALID_INPUT', 'q:' + qn.id);
      if (Array.isArray(a) ? a.length : a) answers[qn.id] = a;
    }
    // Pay what you want: the amount per ticket the guest says they will pay at the villa.
    let offer: number | null = null;
    if (ev.price_mode === 'pwyw' && !(v.isHotelGuest && ev.guest_mode && ev.guest_mode !== 'none' && ev.guest_mode !== 'pwyw')) {
      const n = Number(String(v.offer ?? '').replace(/[^\d.]/g, ''));
      if (String(v.offer ?? '').trim() === '' || !(n >= 0) || n > 100000) throw new BookingError('INVALID_INPUT', 'offer');
      offer = Math.round(n * 100);
    }
    // Same options as a normal event: booking choice, villa-guest price, community price, dinner add-on, another event the same day.
    const opts = (ev.options ?? []).filter((o) => !o.hidden);
    let optionKey: string | null = null;
    if (opts.length) { const o = opts.find((x) => x.key === v.optionKey); if (!o) throw new BookingError('INVALID_INPUT', 'option'); optionKey = o.key; }
    const isGuest = !!v.isHotelGuest && (ev.guest_mode ?? 'none') !== 'none';
    const isCommunity = !isGuest && !!v.isCommunityGuest && (ev.community_mode ?? 'none') !== 'none' && !!ev.community_name;
    if (isGuest && ev.guest_mode === 'pwyw') {
      const n = Number(String(v.offer ?? '').replace(/[^\d.]/g, ''));
      if (String(v.offer ?? '').trim() === '' || !(n >= 0) || n > 100000) throw new BookingError('INVALID_INPUT', 'offer');
      offer = Math.round(n * 100);
    } else if (isCommunity && ev.community_mode === 'pwyw') {
      const n = Number(String(v.offer ?? '').replace(/[^\d.]/g, ''));
      if (String(v.offer ?? '').trim() === '' || !(n >= 0) || n > 100000) throw new BookingError('INVALID_INPUT', 'offer');
      offer = Math.round(n * 100);
    }
    const day = ev.event_date;
    const dinnerEach = v.dinner && ev.dinner_cents && ev.dinner_cents > 0 ? ev.dinner_cents : 0;
    if (day) {
      const { mealDayStatus, dayKey } = await import('./weekly-menu');
      const st = await mealDayStatus(day, day);
      if (dinnerEach && st[dayKey(day, 'dinner')]) throw new BookingError('INVALID_INPUT', 'dinner_off');
      if (optionKey && ev.menu_kind === 'breakfast') { const i = opts.findIndex((o) => o.key === optionKey); if (i <= 1 && st[dayKey(day, 'breakfast', i)]) throw new BookingError('INVALID_INPUT', 'meal_off'); }
    }
    let addon: any = null, addonEach = 0;
    if (v.addonEventId) {
      if (!day || !(ev.addon_event_ids ?? []).includes(v.addonEventId)) throw new BookingError('INVALID_INPUT', 'addon');
      const { EVENT_COLS, seatsTaken, guestModeOf, guestUnitCents } = await import('./events');
      const { isBookableDate } = await import('@/lib/event-dates');
      addon = (await c.query(`SELECT ${EVENT_COLS} FROM events WHERE id=$1 AND active AND NOT coming_soon`, [v.addonEventId])).rows[0] ?? null;
      if (!addon || !isBookableDate(addon, day)) throw new BookingError('INVALID_INPUT', 'addon_date');
      const am = guestModeOf(addon);
      addonEach = isGuest && am === 'pwyw' ? 0 : isGuest && am !== 'none' ? (guestUnitCents(addon) ?? Number(addon.price_cents)) : Number(addon.price_cents);
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ev:' + addon.id + ':' + day]);
      if (addon.capacity != null && (await seatsTaken(c as any, addon.id, day)) + people > addon.capacity) throw new BookingError('NO_AVAILABILITY', 'addon');
    }
    // Ticket price per person: villa-guest price, community price, what they offered (pay what you want), or the fixed price.
    const unit = isGuest ? (ev.guest_mode === 'pwyw' ? offer ?? 0 : collabGuestUnit(ev) ?? 0)
      : isCommunity ? (ev.community_mode === 'pwyw' ? offer ?? 0 : collabCommunityUnit(ev) ?? 0)
      : ev.price_mode === 'fixed' ? ev.price_cents ?? 0 : ev.price_mode === 'pwyw' ? offer ?? 0 : 0;
    const total = (unit + dinnerEach + addonEach) * people;
    const payMethod = clean(v.payMethod, 30) || 'cash';
    const proofUrl = clean(v.proofUrl, 600) || null;
    const payStatus = payMethod === 'instapay' && proofUrl ? 'submitted' : 'pending';

    // The same-day event gets its own booking (paid at the villa), so its seats, door list and POS see these people.
    if (prev?.addon_booking_id) await c.query(`UPDATE event_bookings SET status='cancelled', updated_at=now() WHERE id=$1 AND status IN ('pay_on_site','awaiting_payment')`, [prev.addon_booking_id]);
    let addonBookingId: string | null = null;
    if (addon) {
      const { makeTicketCode } = await import('./events');
      let code = makeTicketCode();
      for (let i = 0; i < 5 && (await c.query('SELECT 1 FROM event_bookings WHERE ticket_code=$1', [code])).rows[0]; i++) code = makeTicketCode();
      addonBookingId = (await c.query(`INSERT INTO event_bookings(ticket_code,event_id,event_date,quantity,is_hotel_guest,full_name,email,phone,language,unit_price_cents,total_cents,currency,pay_method,status,staff_note,option_key)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'en',$9,$10,$11,'cash','pay_on_site',$12,$13) RETURNING id`,
        [code, addon.id, day, people, isGuest, name, v.email ? clean(v.email, 120) : '', phone, addonEach, addonEach * people, addon.currency || 'EGP', `With collab: ${ev.title.en || ev.title.ar || ev.partner_name}`, v.addonOptionKey || null])).rows[0].id;
    }
    const vals = [name, phone, v.email ? clean(v.email, 120) : null, people, v.instagram ? clean(v.instagram, 60).replace(/^@/, '') : null, v.note ? clean(v.note, 300) : null, JSON.stringify(answers), offer, payMethod, proofUrl, payStatus,
      optionKey, isGuest, dinnerEach > 0, dinnerEach || null, addon?.id ?? null, addonBookingId, total, isCommunity];
    const row = prev
      ? (await c.query(`UPDATE collab_rsvps SET full_name=$2, phone=$3, email=$4, people=$5, instagram=$6, note=$7, answers=$8, offer_cents=$9, pay_method=$10, proof_url=$11, pay_status=$12,
          option_key=$13, is_hotel_guest=$14, dinner=$15, dinner_cents=$16, addon_event_id=$17, addon_booking_id=$18, total_cents=$19, is_community_guest=$20 WHERE id=$1 RETURNING *`, [prev.id, ...vals])).rows[0]
      : (await c.query(`INSERT INTO collab_rsvps(collab_id, full_name, phone, email, people, instagram, note, answers, offer_cents, pay_method, proof_url, pay_status,
          option_key, is_hotel_guest, dinner, dinner_cents, addon_event_id, addon_booking_id, total_cents, is_community_guest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`, [ev.id, ...vals])).rows[0];
    return { rsvp: row, collab: ev, updated: !!prev };
  });
}

export async function listRsvps(collabId: string) {
  return q<any>(`SELECT * FROM collab_rsvps WHERE collab_id=$1 ORDER BY status='going' DESC, created_at`, [collabId]);
}

export async function setRsvp(id: string, op: 'cancel' | 'restore' | 'checkin' | 'uncheck', actor: string) {
  const set = op === 'cancel' ? `status='cancelled'` : op === 'restore' ? `status='going'` : op === 'checkin' ? `checked_in_at=now()` : `checked_in_at=NULL`;
  const r = (await q<any>(`UPDATE collab_rsvps SET ${set} WHERE id=$1 RETURNING collab_id, addon_booking_id`, [id]))[0];
  // The same-day event booked with this ticket follows it.
  if (r?.addon_booking_id && op === 'cancel') await q(`UPDATE event_bookings SET status='cancelled', updated_at=now() WHERE id=$1 AND status='pay_on_site'`, [r.addon_booking_id]);
  if (r?.addon_booking_id && op === 'restore') await q(`UPDATE event_bookings SET status='pay_on_site', updated_at=now() WHERE id=$1 AND status='cancelled'`, [r.addon_booking_id]);
  await audit(actor, 'collab.rsvp_' + op, 'collab_rsvp', id, {});
  return r?.collab_id as string | undefined;
}

/** The answer to one question as text ("a, b" for several choices). */
export const answerText = (r: any, qn: CollabQuestion) => { const a = r.answers?.[qn.id]; return Array.isArray(a) ? a.join(', ') : String(a ?? ''); };
/** What the ticket costs: fixed price × tickets, or what the guest offered per ticket (pay what you want). */
export const ticketMoney = (r: any, c: Pick<Collab, 'price_mode' | 'price_cents'>) =>
  r.total_cents != null && (r.total_cents > 0 || r.dinner || r.addon_event_id || r.is_hotel_guest || r.is_community_guest) ? `EGP ${r.total_cents / 100}${r.is_hotel_guest ? ' (villa guest)' : r.is_community_guest ? ' (community)' : ''}${r.dinner ? ' · with dinner' : ''}${r.addon_event_id ? ' · + same-day event' : ''}` :
  c.price_mode === 'fixed' && c.price_cents ? `EGP ${(c.price_cents * Number(r.people)) / 100}` : c.price_mode === 'pwyw' && r.offer_cents != null ? `EGP ${(r.offer_cents * Number(r.people)) / 100} (${r.offer_cents / 100} each, own choice)` : c.price_mode === 'free' ? 'Free' : '';

export const csvOf = (rows: any[], c?: Collab) => {
  const esc = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const qs = c?.questions ?? [];
  const head = ['Name', 'Phone', 'Email', 'Tickets', ...(c && c.price_mode !== 'free' ? ['To pay'] : []), 'Payment', 'Proof', ...qs.map((qn) => qn.label.en || qn.label.ar || ''), 'Instagram', 'Note', 'Status', 'Checked in', 'Booked'];
  return [head.map(esc).join(','), ...rows.map((r) => [r.full_name, r.phone, r.email, r.people, ...(c && c.price_mode !== 'free' ? [ticketMoney(r, c)] : []), r.pay_method || 'cash', r.proof_url || '', ...qs.map((qn) => answerText(r, qn)), r.instagram, r.note, r.status, r.checked_in_at ?? '', new Date(r.created_at).toISOString()].map(esc).join(','))].join('\n');
};

/** E-mails one sign-up to the addresses chosen for that collab (ours and the partner's). */
export async function emailCollabRsvp(r: any, c: Collab, updated: boolean, base = '') {
  const { sendMail, mailEnabled } = await import('@/lib/mailer');
  const to = Array.from(new Set([...(c.notify_emails ?? []), 'bookings@villalaylahostel.com']));
  if (!to.length) return;
  if (!mailEnabled()) { console.warn('[collab mail] SMTP_* not set in .env, sign-up not e-mailed'); return; }
  const title = c.title.en || c.title.ar || 'Collab event';
  const going = await peopleGoing(c.id);
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  const rows: [string, string][] = [
    ['Name', r.full_name], ['Phone / WhatsApp', r.phone], ['People', String(r.people)],
    ...(r.email ? [['E-mail', r.email] as [string, string]] : []),
    ...(r.instagram ? [['Instagram', '@' + r.instagram] as [string, string]] : []),
    ...(c.price_mode !== 'free' && ticketMoney(r, c) ? [['Total ticket price', ticketMoney(r, c)] as [string, string]] : []),
    ['Payment method', r.pay_method === 'instapay' ? 'InstaPay' + (r.proof_url ? ' (receipt attached)' : '') : 'Cash at event / reception'],
    ...(r.proof_url ? [['Receipt link', r.proof_url] as [string, string]] : []),
    ...(c.questions ?? []).filter((qn) => answerText(r, qn)).map((qn) => [qn.label.en || qn.label.ar || '', answerText(r, qn)] as [string, string]),
    ...(r.note ? [['Note', r.note] as [string, string]] : []),
  ];
  const total = `${going} people signed up${c.capacity ? ` of ${c.capacity}` : ''}`;
  const subject = `${updated ? 'Ticket changed' : 'New ticket'}: ${r.full_name} (${r.people}) · ${title}`;
  const text = [`${updated ? 'A ticket was changed' : 'New ticket'} for ${title} — Villa Layla & ${partnerNames(c)}${c.event_date ? ` (${c.event_date})` : ''}`, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '', total, base ? `Page: ${base}/c/${c.slug}` : ''].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#2F2925">
<p style="margin:0 0 4px;color:#9a7a55;font-size:12px;letter-spacing:.08em;text-transform:uppercase">Villa Layla &amp; ${esc(partnerNames(c))}</p>
<h2 style="margin:0 0 14px;font-size:20px">${updated ? 'Ticket changed' : 'New ticket'} · ${esc(title)}</h2>
<table style="border-collapse:collapse;width:100%;font-size:15px">${rows.map(([k, v]) => `<tr><td style="padding:8px 10px;border:1px solid #eadfce;color:#7a6a5c;width:150px">${esc(k)}</td><td style="padding:8px 10px;border:1px solid #eadfce;font-weight:bold">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:14px 0 0;font-size:14px">${esc(total)}${c.event_date ? ` · ${esc(c.event_date)}` : ''}</p>
${base ? `<p style="margin:6px 0 0;font-size:13px"><a href="${esc(base)}/c/${esc(c.slug)}">${esc(base)}/c/${esc(c.slug)}</a></p>` : ''}</div>`;
  await sendMail({ to, subject, text, html, replyTo: r.email || null });
}

/* ───────── Clone ───────── */

/** A copy of a collab event with a new date (everything but its tickets), saved hidden so it can be checked first. */
export async function cloneCollab(id: string, date: string | null, actor: string): Promise<string> {
  const c = await getCollab(id);
  if (!c) throw new BookingError('NOT_FOUND');
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const base = slugify(`${c.partner_name} ${c.title.en || ''} ${d ?? ''}`.trim());
  let slug = base;
  if ((await q('SELECT 1 FROM collabs WHERE slug=$1', [slug])).length) slug = `${base}-${Date.now().toString(36).slice(-4)}`;
  const nid = (await q<any>(`INSERT INTO collabs(slug, active, partner_name, partner_logo, partner_link, title, description, event_date, start_time, end_time, place, price_note,
      capacity, accent, photos, meals, ask_email, notify_emails, questions, price_mode, price_cents, cover, cover_video, inner_cover, map_url, whatsapp_group, signup_mode, signup_url, pay_methods, partner_instapay, regular_video, partners,
      cost_cents, guest_mode, guest_price_cents, guest_discount_pct, community_name, community_mode, community_price_cents, community_discount_pct, dinner_cents, addon_event_ids, options, menu_kind, includes)
    SELECT $2, false, partner_name, partner_logo, partner_link, title, description, $3::date, start_time, end_time, place, price_note,
      capacity, accent, photos, meals, ask_email, notify_emails, questions, price_mode, price_cents, cover, cover_video, inner_cover, map_url, whatsapp_group, signup_mode, signup_url, pay_methods, partner_instapay, regular_video, partners,
      cost_cents, guest_mode, guest_price_cents, guest_discount_pct, community_name, community_mode, community_price_cents, community_discount_pct, dinner_cents, addon_event_ids, options, menu_kind, includes FROM collabs WHERE id=$1 RETURNING id`, [id, slug, d]))[0].id;
  await audit(actor, 'collab.clone', 'collab', nid, { from: id, date: d });
  return nid;
}

/* ───────── Invitations ───────── */

export type Contact = { email: string; name: string; last: string; times: number; from: string; invited: boolean; optedOut: boolean };

/**
 * Everyone who left an e-mail before: collab tickets and event bookings, one line per address (the latest name,
 * the last event, how many times). `invited` = already invited to this collab; `optedOut` = asked for no more e-mails.
 */
export async function contactsFor(collabId: string): Promise<Contact[]> {
  return q<Contact>(`
    WITH all_rows AS (
      SELECT lower(trim(r.email)) email, r.full_name name, r.created_at at, COALESCE(c.title->>'en', c.title->>'ar', 'Collab') ev
        FROM collab_rsvps r JOIN collabs c ON c.id=r.collab_id WHERE r.email ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' AND r.collab_id <> $1
      UNION ALL
      SELECT lower(trim(b.email)), b.full_name, b.created_at, COALESCE(e.title->>'en', e.title->>'ar', 'Event')
        FROM event_bookings b JOIN events e ON e.id=b.event_id WHERE b.email ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' AND b.status <> 'cancelled'
    ), g AS (
      SELECT email, (array_agg(name ORDER BY at DESC))[1] name, (array_agg(ev ORDER BY at DESC))[1] "from", max(at)::date::text last, count(*)::int times FROM all_rows GROUP BY email
    )
    SELECT g.*, EXISTS(SELECT 1 FROM collab_invites i WHERE i.collab_id=$1 AND i.email=g.email AND i.status='sent') invited,
           EXISTS(SELECT 1 FROM email_optouts o WHERE o.email=g.email) "optedOut"
      FROM g ORDER BY last DESC, email`, [collabId]).catch(() => []);
}

export const listPastContacts = contactsFor;

export async function listInvites(collabId: string) {
  return q<any>(`SELECT * FROM collab_invites WHERE collab_id=$1 ORDER BY created_at DESC`, [collabId]).catch(() => []);
}

export type InviteResult = { sent: number; failed: number; skipped: number };

/** Signed token for the "no more invitations" link, so nobody can unsubscribe someone else. */
export function optoutToken(email: string) {
  return createHmac('sha256', process.env.AUTH_SECRET || 'villa-layla').update('optout:' + email.toLowerCase()).digest('hex').slice(0, 24);
}

export async function optOut(email: string, token: string) {
  const e = email.toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || token !== optoutToken(e)) return false;
  await q(`INSERT INTO email_optouts(email) VALUES($1) ON CONFLICT DO NOTHING`, [e]);
  return true;
}

export async function sendInvites(collabId: string, emails: string[], v: { subject?: string; message?: string; lang?: 'ar' | 'en' }, base: string, actor: string): Promise<InviteResult> {
  const c = await getCollab(collabId);
  if (!c) throw new BookingError('NOT_FOUND');
  const list = parseEmails(emails.join('\n'));
  if (!list.length) throw new BookingError('INVALID_INPUT', 'Pick at least one e-mail to invite');
  const opted = await q<any>(`SELECT lower(email) e FROM email_optouts WHERE lower(email) = ANY($1)`, [list]).catch(() => []);
  const out = new Set(opted.map((x) => x.e));
  const contacts = await listPastContacts(collabId);
  const names = new Map(contacts.map((x) => [x.email.toLowerCase(), x.name]));
  const { sendMail, mailEnabled } = await import('@/lib/mailer');
  if (!mailEnabled()) throw new BookingError('INVALID_INPUT', 'SMTP is not set up on this server; invitations cannot be sent');
  const ar = v.lang === 'ar';
  const title = c.title.ar || c.title.en || 'الفعالية';
  const when = c.event_date ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(c.event_date + 'T12:00:00Z')) : '';
  const where = (ar ? c.place.ar || c.place.en : c.place.en || c.place.ar) || (ar ? 'فيلا ليلى، السيدة زينب' : 'Villa Layla, El Sayeda Zeinab');
  const facts = [when, where].filter(Boolean).join(' · ');
  const page = `${base}/c/${c.slug}`;
  const photo = c.cover || c.inner_cover || c.photos[0] || null;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  const subject = (v.subject || '').trim() || (ar ? `دعوة خاصة: ${title} · فيلا ليلى & ${partnerNames(c)}` : `You're invited: ${title} · Villa Layla & ${partnerNames(c)}`);
  let sent = 0, failed = 0, skipped = 0;
  for (const email of list) {
    if (out.has(email)) { skipped++; continue; }
    const name = (names.get(email) || '').split(' ')[0];
    const msg = (v.message || '').trim().slice(0, 3000).replace(/\{name\}/g, name || (ar ? 'صديقنا' : 'friend'));
    const unsub = `${base}/api/collab/optout?e=${encodeURIComponent(email)}&t=${optoutToken(email)}`;
    const text = [msg, '', `${title} — Villa Layla & ${partnerNames(c)}`, facts, '', `${ar ? 'احجز تذكرتك' : 'Get your ticket'}: ${page}`, '', `${ar ? 'مش عايز دعوات تانية؟' : 'No more invitations?'} ${unsub}`].join('\n');
    const html = `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#2F2925;line-height:1.6">
${msg ? `<p style="white-space:pre-line;font-size:15px">${esc(msg)}</p>` : ''}
<div style="border:1px solid #eadfce;border-radius:16px;overflow:hidden;margin:18px 0">
${photo ? `<img src="${esc(photo)}" alt="" style="display:block;width:100%;max-height:300px;object-fit:cover">` : ''}
<div style="padding:16px 18px">
<p style="margin:0 0 4px;color:#9a7a55;font-size:12px;letter-spacing:.08em;text-transform:uppercase">Villa Layla &amp; ${esc(partnerNames(c))}</p>
<h2 style="margin:0 0 6px;font-size:21px">${esc(title)}</h2>
${facts ? `<p style="margin:0 0 14px;font-size:14px;color:#6b5d52">${esc(facts)}</p>` : ''}
<a href="${esc(page)}" style="display:inline-block;background:#4A3222;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:bold">${ar ? 'احجز تذكرتك' : 'Get your ticket'}</a>
</div></div>
<p style="font-size:11px;color:#9a8d82">Villa Layla · 20 Safiya Zaghloul St, Cairo · <a href="${esc(unsub)}" style="color:#9a8d82">${ar ? 'مش عايز دعوات تانية' : 'No more invitations'}</a></p></div>`;
    try {
      await sendMail({ to: [email], subject, text, html });
      sent++;
      await q(`INSERT INTO collab_invites(collab_id,email,name,status,error,sent_by) VALUES($1,$2,$3,'sent',NULL,$4)
               ON CONFLICT (collab_id,email) DO UPDATE SET status='sent', error=NULL, sent_by=EXCLUDED.sent_by, created_at=now()`, [collabId, email, names.get(email) ?? null, actor]);
    } catch (e) {
      failed++;
      await q(`INSERT INTO collab_invites(collab_id,email,name,status,error,sent_by) VALUES($1,$2,$3,'failed',$4,$5)
               ON CONFLICT (collab_id,email) DO UPDATE SET status='failed', error=EXCLUDED.error, created_at=now()`, [collabId, email, names.get(email) ?? null, (e as Error).message.slice(0, 200), actor]);
    }
  }
  await audit(actor, 'collab.invite', 'collab', collabId, { sent, failed, skipped });
  return { sent, failed, skipped };
}

/**
 * Cancels a whole collab event: the page says it is cancelled (no more tickets, off the events list), every ticket is
 * cancelled and each person gets the message ({name} = first name) on WhatsApp when the API is set up and by e-mail
 * when they gave one. The rest get a green «Send cancellation» button in the list.
 */
export async function cancelCollab(id: string, message: string, actor: string) {
  const msg = message.trim();
  if (!msg) throw new BookingError('INVALID_INPUT', 'Write the message for the people who booked');
  const c = await getCollab(id);
  if (!c) throw new BookingError('NOT_FOUND');
  await q(`UPDATE collabs SET cancelled_at=now(), cancel_message=$2, updated_at=now() WHERE id=$1`, [id, msg.slice(0, 2000)]);
  const rows = await q<any>(`SELECT id, full_name, phone, email FROM collab_rsvps WHERE collab_id=$1 AND status='going'`, [id]);
  const { sendWhatsApp } = await import('./whatsapp');
  const { sendMail, mailEnabled } = await import('@/lib/mailer');
  const title = c.title.en || c.title.ar || 'the event';
  let wa = 0, mail = 0;
  for (const r of rows) {
    const text = msg.replace(/\{name\}/g, String(r.full_name).split(/\s+/)[0]);
    const w = await sendWhatsApp(r.phone, text);
    let m = false;
    if (mailEnabled() && r.email) { try { await sendMail({ to: [r.email], subject: `Cancelled: ${title}`, text }); m = true; } catch { /* not told */ } }
    await q(`UPDATE collab_rsvps SET status='cancelled', cancel_notified=$2 WHERE id=$1`, [r.id, [w.sent ? 'wa' : '', m ? 'email' : ''].filter(Boolean).join('+') || null]);
    if (w.sent) wa++;
    if (m) mail++;
  }
  await audit(actor, 'collab.cancel', 'collab', id, { tickets: rows.length, wa, mail });
  return { tickets: rows.length, wa, mail, toTell: rows.length - wa };
}

/** Undo a cancellation: the page takes tickets again (cancelled tickets stay cancelled; restore them one by one). */
export async function uncancelCollab(id: string, actor: string) {
  await q(`UPDATE collabs SET cancelled_at=NULL, updated_at=now() WHERE id=$1`, [id]);
  await audit(actor, 'collab.uncancel', 'collab', id);
}

/* ───────── Options shared with normal events ───────── */

const egp = (x: unknown) => { const t = String(x ?? '').trim(); if (!t) return null; const n = Math.round(Number(t.replace(/[^\d.]/g, '')) * 100); return Number.isFinite(n) ? n : null; };

/** Cost, villa-guest price, dinner add-on, same-day events, booking choices, menu and «what's included» of a collab. */
async function saveCollabEventFields(id: string, f: NonNullable<CollabInput['eventFields']>) {
  const cost = egp(f.cost), dinner = egp(f.dinner), gPrice = egp(f.guestPrice);
  const MAX = 1_000_000_00;
  if ((cost ?? 0) < 0 || (cost ?? 0) > MAX || (dinner ?? 0) > MAX || (gPrice ?? 0) > MAX) throw new BookingError('INVALID_INPUT', 'A price looks wrong, check the number');
  if (dinner != null && dinner <= 0) throw new BookingError('INVALID_INPUT', 'Dinner price must be more than 0, or leave it empty for no dinner');
  const mode = ['free', 'pwyw', 'fixed', 'percent'].includes(String(f.guestMode)) ? String(f.guestMode) : 'none';
  const pct = f.guestPct ? Math.round(Number(f.guestPct)) : null;
  if (mode === 'percent' && !(pct != null && pct >= 1 && pct <= 100)) throw new BookingError('INVALID_INPUT', 'The villa-guest discount must be 1–100 %');
  if (mode === 'fixed' && gPrice == null) throw new BookingError('INVALID_INPUT', 'Write the villa-guest price');

  const cName = clean(f.communityName, 100) || null;
  const cMode = ['free', 'pwyw', 'fixed', 'percent'].includes(String(f.communityMode)) ? String(f.communityMode) : 'none';
  const cPrice = egp(f.communityPrice);
  const cPct = f.communityPct ? Math.round(Number(f.communityPct)) : null;
  if (cMode === 'percent' && !(cPct != null && cPct >= 1 && cPct <= 100)) throw new BookingError('INVALID_INPUT', 'The community discount must be 1–100 %');
  if (cMode === 'fixed' && cPrice == null) throw new BookingError('INVALID_INPUT', 'Write the price for community members');

  // Booking choices: keep each choice's key when its name stays the same (old tickets still match).
  let raw: any[] = [];
  try { raw = JSON.parse(f.optionsJson || '[]'); } catch { throw new BookingError('INVALID_INPUT', 'Could not read the booking choices'); }
  const old = ((await q<any>(`SELECT options FROM collabs WHERE id=$1`, [id]))[0]?.options ?? []) as { key: string; en: string }[];
  const used = new Set<string>(); const options: { key: string; en: string; ar: string; hidden?: boolean }[] = [];
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, 10)) {
    const en = clean(r?.en, 80), ar = clean(r?.ar, 80);
    if (!en && !ar) continue;
    const base = clean(r?.key, 30) || old.find((o) => o.en.toLowerCase() === en.toLowerCase())?.key || slugify(en || ar).slice(0, 30) || 'option';
    let k = base, n = 2; while (used.has(k)) k = `${base}-${n++}`; used.add(k);
    options.push({ key: k, en: en || ar, ar: ar || en, ...(r?.hidden ? { hidden: true } : {}) });
  }
  if (options.length && options.every((o) => o.hidden)) throw new BookingError('INVALID_INPUT', 'Show at least one booking choice, or remove them all');
  // Same-day events: only real, active events.
  const ids = (f.addonEventIds ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const addons = ids.length ? (await q<{ id: string }>(`SELECT id FROM events WHERE id = ANY($1::uuid[])`, [ids])).map((r) => r.id) : [];
  const menu = ['dinner', 'breakfast', 'none'].includes(String(f.menuKind)) ? f.menuKind : null;
  const lines = (s?: string) => String(s ?? '').split(/\r?\n/).map((x) => clean(x, 160)).filter(Boolean).slice(0, 12);
  await q(`UPDATE collabs SET cost_cents=$2, guest_mode=$3, guest_price_cents=$4, guest_discount_pct=$5, dinner_cents=$6, addon_event_ids=$7, options=$8, menu_kind=$9, includes=$10,
    community_name=$11, community_mode=$12, community_price_cents=$13, community_discount_pct=$14, updated_at=now() WHERE id=$1`,
    [id, cost, mode, mode === 'fixed' ? gPrice : null, mode === 'percent' ? pct : null, dinner, addons, JSON.stringify(options), menu, JSON.stringify({ ar: lines(f.includesAr), en: lines(f.includesEn) }),
     cName, cMode, cMode === 'fixed' ? cPrice : null, cMode === 'percent' ? cPct : null]);
}

/** What one villa guest pays per ticket on a collab (null = no villa-guest price, or they write the amount). */
export function collabGuestUnit(c: Pick<Collab, 'guest_mode' | 'guest_price_cents' | 'guest_discount_pct' | 'price_mode' | 'price_cents'>): number | null {
  if (c.guest_mode === 'free') return 0;
  if (c.guest_mode === 'fixed') return c.guest_price_cents ?? null;
  if (c.guest_mode === 'percent' && c.price_mode === 'fixed' && c.price_cents) return Math.max(0, Math.round((c.price_cents * (100 - Math.min(100, c.guest_discount_pct ?? 0))) / 100));
  return null;
}

/** What one community guest pays per ticket on a collab (null = no community price, or they write the amount). */
export function collabCommunityUnit(c: Pick<Collab, 'community_mode' | 'community_price_cents' | 'community_discount_pct' | 'price_mode' | 'price_cents'>): number | null {
  if (c.community_mode === 'free') return 0;
  if (c.community_mode === 'fixed') return c.community_price_cents ?? null;
  if (c.community_mode === 'percent' && c.price_mode === 'fixed' && c.price_cents) return Math.max(0, Math.round((c.price_cents * (100 - Math.min(100, c.community_discount_pct ?? 0))) / 100));
  return null;
}
