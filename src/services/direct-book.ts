import { q } from '@/lib/db';
import { addDays, eachNight, todayLocal } from '@/lib/dates';
import { setSetting } from './settings';

/**
 * Prices from the hostel's own booking engine (Little Hotelier's direct-book.com page). The direct-reader service opens
 * the public page for one night at a time, reads each room's price and whether it can be booked, and keeps them in
 * direct_prices. Read-only: it never selects a room or fills the form.
 *
 *   DIRECT_BOOK_URL        default https://direct-book.com/properties/laylahostel
 *   DIRECT_BOOK_DAYS       how many nights ahead are kept fresh (default 550)
 */
export const DIRECT_BOOK_URL = () => (process.env.DIRECT_BOOK_URL || 'https://direct-book.com/properties/laylahostel').replace(/\?.*$/, '');

/** Room names on direct-book → our room type codes. */
export const ROOMS: Record<string, string> = {
  '10 bed mixed dormitory': 'mixed-dorm-10',
  'spacious 8-bed female dormitory': 'female-dorm-8',
  '8 bed male dormitory': 'male-dorm-8',
  'spacious 8-bed male dormitory': 'male-dorm-8-pool',
  '6 bed female dormitory': 'female-dorm-6',
  'golden room': 'golden-room',
  'triple': 'triple',
  'folklore': 'folklore',
  'sheherazade': 'sheherazade',
  'violet': 'violet',
  'islamic': 'islamic',
  'amira': 'amira',
  'ibn battuta': 'ibn-battuta',
  'french lady': 'french-lady',
  'mamluk': 'mamluk',
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const normLoose = (s: string) => s.toLowerCase().replace(/[-–—_]+/g, ' ').replace(/\s+/g, ' ').trim();

const LOOSE_ROOMS: Record<string, string> = Object.fromEntries(
  Object.entries(ROOMS).map(([k, v]) => [normLoose(k), v])
);

/** Our room code → its canonical name on direct-book (lower case), to find it on the page. */
export function directNameFor(code: string): string | null {
  return Object.entries(ROOMS).find(([, c]) => c === code)?.[0] ?? null;
}

export function roomCodeFor(name: string): string | null {
  const tryMatch = (raw: string): string | null => {
    const n = norm(raw);
    if (ROOMS[n]) return ROOMS[n];
    const nl = normLoose(raw);
    if (LOOSE_ROOMS[nl]) return LOOSE_ROOMS[nl];
    const slug = n.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return Object.values(ROOMS).includes(slug) ? slug : null;
  };
  return tryMatch(name) ?? tryMatch(name.replace(/\s+(bed|room)s?\s*$/i, ''));
}

export function directBookUrl(checkIn: string, checkOut: string, adults = 1, currency = 'USD') {
  const u = new URL(DIRECT_BOOK_URL());
  u.searchParams.set('locale', 'en');
  u.searchParams.set('items[0][adults]', String(adults));
  u.searchParams.set('items[0][children]', '0');
  u.searchParams.set('items[0][infants]', '0');
  u.searchParams.set('currency', currency);
  u.searchParams.set('checkInDate', checkIn);
  u.searchParams.set('checkOutDate', checkOut);
  u.searchParams.set('trackPage', 'no');
  return u.toString();
}

export type DirectRoom = {
  name: string;
  code: string | null;
  available: boolean;
  unitsLeft: number | null;
  priceCents: number | null;
  currency: string;
  rate: string | null;
  cancellation: string | null;
  deposit: string | null;
};

/**
 * Reads the room list out of the page text. Each room has a "skip past <name> carousel" line, then either its
 * rate(s) with a price ("USD 18.00") or "… are unavailable" / "Find available dates".
 * Hardened so that if "unavailable" / "sold out" / "find available dates" appears without an active Select action,
 * the room is strictly marked unavailable even if a fallback price string is present in the card.
 */
export function parseDirectBook(text: string): DirectRoom[] {
  const t = text.replace(/\r/g, '');
  const end = t.search(/\nBooking summary\b/);
  const body = end > 0 ? t.slice(0, end) : t;
  const re = /skip past (.+?) carousel[^\n]*\n/g;
  const marks: { name: string; start: number; idx: number }[] = [];
  for (let m; (m = re.exec(body));) marks.push({ name: m[1].trim(), start: m.index + m[0].length, idx: m.index });
  const out: DirectRoom[] = [];
  marks.forEach((mk, i) => {
    const seg = body.slice(mk.start, i + 1 < marks.length ? marks[i + 1].idx : body.length);
    const lines = seg.split('\n').map((l) => l.trim()).filter(Boolean);
    const prices = [...seg.matchAll(/\b(USD|EUR|EGP|GBP)\s?([\d,]+(?:\.\d+)?)/g)]
      .map((p) => ({ cur: p[1], cents: Math.round(Number(p[2].replace(/,/g, '')) * 100) }))
      .filter((p) => p.cents > 0);
    const hasSelectOrBook = lines.some((l) => /^(select|selected|book(\s*now)?)$/i.test(l));
    const hasUnavailableFlag = /are unavailable|not available|sold out|find available dates/i.test(seg);
    const unavailable = hasUnavailableFlag && !hasSelectOrBook;
    const best = prices.sort((a, b) => a.cents - b.cents)[0];
    const isAvail = !unavailable && !!best;
    out.push({
      name: mk.name,
      code: roomCodeFor(mk.name),
      available: isAvail,
      unitsLeft: isAvail ? null : 0,
      priceCents: best?.cents ?? null,
      currency: best?.cur ?? 'USD',
      rate: !unavailable ? lines.find((l) => !/^skip to|^more info|^select$/i.test(l) && !/cancell|deposit/i.test(l)) ?? null : null,
      cancellation: lines.find((l) => /cancell|refundable/i.test(l)) ?? null,
      deposit: lines.find((l) => /deposit/i.test(l)) ?? null,
    });
  });
  // The same room listed twice (two rates in separate blocks): keep the cheapest available one.
  const byName = new Map<string, DirectRoom>();
  for (const r of out) {
    const p = byName.get(r.name);
    if (!p || (r.available && (!p.available || (r.priceCents ?? Infinity) < (p.priceCents ?? Infinity)))) byName.set(r.name, r);
  }
  return [...byName.values()];
}

/** Reads one night from the booking engine page using GraphQL inventory, text parsing, and DOM combobox verification. */
export async function readDirectNight(page: any, date: string): Promise<DirectRoom[]> {
  let gqlRoomTypes: { uuid: string; name: string }[] = [];
  let gqlQuoteSets: { roomTypeId: string; available: number }[] = [];

  const onResponse = async (res: any) => {
    try {
      const u = String(res.url?.() || '');
      if (u.includes('operationName=roomTypes')) {
        const j = await res.json().catch(() => null);
        if (Array.isArray(j?.data?.roomTypes)) {
          gqlRoomTypes = j.data.roomTypes.map((r: any) => ({ uuid: String(r.uuid), name: String(r.name || '') }));
        }
      } else if (u.includes('operationName=quoteSets')) {
        const j = await res.json().catch(() => null);
        if (Array.isArray(j?.data?.quoteSets)) {
          gqlQuoteSets = j.data.quoteSets.map((qs: any) => {
            const quoteMax = Array.isArray(qs.quotes)
              ? qs.quotes.reduce((m: number, qItem: any) => Math.max(m, typeof qItem?.available === 'number' ? qItem.available : 0), 0)
              : 0;
            const topAvail = typeof qs?.available === 'number' ? qs.available : quoteMax;
            return { roomTypeId: String(qs.roomTypeId), available: Math.max(0, topAvail) };
          });
        }
      }
    } catch {}
  };

  page.on?.('response', onResponse);
  try {
    await page.goto(directBookUrl(date, addDays(date, 1)), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForFunction(
      () => /Cost for|are unavailable|find available dates|Booking summary/i.test(document.body?.innerText || ''),
      null,
      { timeout: 30000 }
    ).catch(() => {});
    await page.waitForTimeout(1500);

    const text: string = await page.locator('main').first().innerText({ timeout: 10000 }).catch(async () => page.evaluate(() => document.body.innerText || ''));
    const parsed = parseDirectBook(text);

    // Supplement with DOM-level check for availability AND exact dorm bed dropdown options (#aria-owns / local options)
    const domCards: { name: string; unavailableDom: boolean; text: string; comboMax: number | null }[] = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.room-type, .content-box, [id*="roomType"]'));
      return cards.map((c) => {
        const h = c.querySelector('h1, h2, h3, h4, .room-title, .room-name');
        const name = (h?.textContent || '').trim();
        const cardTxt = (c as HTMLElement).innerText || '';
        const btns = Array.from(c.querySelectorAll('button')).map((b) => (b.textContent || '').trim());
        const hasFindDates = btns.some((b) => /find available dates/i.test(b));
        const hasUnavailableText = /are unavailable|not available|sold out/i.test(cardTxt);

        let maxBeds = 0;
        const combos = Array.from(c.querySelectorAll('[role="combobox"], input.input-target, select'));
        for (const el of combos) {
          const owns = el.getAttribute('aria-owns') || el.getAttribute('aria-controls');
          const menu = owns ? document.getElementById(owns) : null;
          const optNodes = [
            ...(menu ? Array.from(menu.querySelectorAll('[role="option"], li, div')) : []),
            ...Array.from((el.closest('.dropdown, .select, .el-select') || el.parentElement || c).querySelectorAll('[role="option"], li, option')),
          ];
          for (const o of optNodes) {
            const m = (o.textContent || '').trim().match(/^(\d+)\s*(?:bed|room)?s?\b/i);
            if (m) {
              const n = parseInt(m[1], 10);
              if (n > 0 && n <= 40 && n > maxBeds) maxBeds = n;
            }
          }
        }

        return {
          name,
          unavailableDom: hasFindDates || hasUnavailableText,
          text: cardTxt,
          comboMax: maxBeds > 0 ? maxBeds : null,
        };
      }).filter((x) => x.name.length > 1);
    }).catch(() => []);

    // Map GraphQL roomTypeId -> room code -> exact available units
    const gqlUnitsByCode = new Map<string, number>();
    if (gqlRoomTypes.length && gqlQuoteSets.length) {
      const idToCode = new Map<string, string>();
      for (const rt of gqlRoomTypes) {
        const code = roomCodeFor(rt.name);
        if (code) idToCode.set(rt.uuid, code);
      }
      for (const qs of gqlQuoteSets) {
        const code = idToCode.get(qs.roomTypeId);
        if (code) {
          const prev = gqlUnitsByCode.get(code);
          gqlUnitsByCode.set(code, prev == null ? qs.available : Math.max(prev, qs.available));
        }
      }
    }

    const domUnitsByCode = new Map<string, number>();
    const byCode = new Map<string, DirectRoom>();
    for (const r of parsed) {
      if (r.code) byCode.set(r.code, r);
    }

    for (const dc of domCards) {
      const code = roomCodeFor(dc.name);
      if (!code) continue;
      if (dc.comboMax != null && dc.comboMax > 0) {
        const prev = domUnitsByCode.get(code);
        domUnitsByCode.set(code, prev == null ? dc.comboMax : Math.max(prev, dc.comboMax));
      }
      const existing = byCode.get(code);
      if (existing) {
        if (dc.unavailableDom) existing.available = false;
      } else {
        const prices = [...dc.text.matchAll(/\b(USD|EUR|EGP|GBP)\s?([\d,]+(?:\.\d+)?)/g)]
          .map((p) => ({ cur: p[1], cents: Math.round(Number(p[2].replace(/,/g, '')) * 100) }))
          .filter((p) => p.cents > 0);
        const best = prices.sort((a, b) => a.cents - b.cents)[0];
        const lines = dc.text.split('\n').map((l) => l.trim()).filter(Boolean);
        const isAvail = !dc.unavailableDom && !!best;
        byCode.set(code, {
          name: dc.name.replace(/\s+(bed|room)s?\s*$/i, ''),
          code,
          available: isAvail,
          unitsLeft: isAvail ? null : 0,
          priceCents: best?.cents ?? null,
          currency: best?.cur ?? 'USD',
          rate: !dc.unavailableDom ? lines.find((l) => !/^skip to|^more info|^select$/i.test(l) && !/cancell|deposit/i.test(l)) ?? null : null,
          cancellation: lines.find((l) => /cancell|refundable/i.test(l)) ?? null,
          deposit: lines.find((l) => /deposit/i.test(l)) ?? null,
        });
      }
    }

    // Resolve authoritative unitsLeft for every room using both DOM combobox options and GraphQL quoteSets
    for (const [code, room] of byCode.entries()) {
      const gqlU = gqlUnitsByCode.get(code);
      const domU = domUnitsByCode.get(code);
      if (!room.available || gqlU === 0) {
        room.available = false;
        room.unitsLeft = 0;
      } else if (domU != null && gqlU != null) {
        room.unitsLeft = Math.min(domU, gqlU);
      } else if (domU != null) {
        room.unitsLeft = domU;
      } else if (gqlU != null) {
        room.unitsLeft = gqlU;
      } else {
        // Available single-unit private room
        room.unitsLeft = 1;
      }
      if (room.unitsLeft !== null && room.unitsLeft <= 0) {
        room.available = false;
        room.unitsLeft = 0;
      }
    }

    const finalRooms = [...byCode.values(), ...parsed.filter((r) => !r.code)];

    // If the page loaded validly (at least 5 known rooms present), any known room in ROOMS completely omitted
    // from the page on this date is marked unavailable so stale availability never lingers.
    if (byCode.size >= 5) {
      for (const [canonicalName, code] of Object.entries(ROOMS)) {
        if (!byCode.has(code)) {
          finalRooms.push({
            name: canonicalName,
            code,
            available: false,
            unitsLeft: 0,
            priceCents: null,
            currency: 'USD',
            rate: null,
            cancellation: null,
            deposit: null,
          });
        }
      }
    }

    return finalRooms;
  } finally {
    page.off?.('response', onResponse);
  }
}

export async function saveNight(date: string, rooms: DirectRoom[]) {
  for (const r of rooms) {
    if (!r.code) continue;
    const unitsLeft = !r.available ? 0 : r.unitsLeft;
    await q(`INSERT INTO direct_prices(stay_date,room_code,room_name,available,units_left,price_cents,currency,rate_name,cancellation,deposit,checked_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
             ON CONFLICT (stay_date,room_code) DO UPDATE SET room_name=EXCLUDED.room_name, available=EXCLUDED.available,
               units_left=COALESCE(EXCLUDED.units_left, CASE WHEN NOT EXCLUDED.available THEN 0 ELSE direct_prices.units_left END),
               price_cents=COALESCE(EXCLUDED.price_cents, direct_prices.price_cents), currency=EXCLUDED.currency, rate_name=EXCLUDED.rate_name,
               cancellation=EXCLUDED.cancellation, deposit=EXCLUDED.deposit, checked_at=now()`,
      [date, r.code, r.name, r.available, unitsLeft, r.priceCents, r.currency, r.rate, r.cancellation, r.deposit]);
  }
}

/** Immediately refreshes a specific date range [checkIn, checkOut) in direct_prices (called right after a booking push). */
export async function refreshDirectRange(page: any, checkIn: string, checkOut: string, log: (m: string) => void) {
  const nights = eachNight(checkIn, checkOut).slice(0, 14);
  for (const d of nights) {
    try {
      const rooms = await readDirectNight(page, d);
      if (rooms.length) await saveNight(d, rooms);
    } catch (e) {
      log(`direct-book targeted refresh ${d} error: ${(e as Error).message.slice(0, 100)}`);
    }
  }
}

/**
 * One pass: refreshes the nights that are due —
 *   - Hot window (0..30 days): every 25 minutes
 *   - Warm window (31..120 days): every 3 hours
 *   - Cold window (121..550 days): every 12 hours
 * Yields immediately between nights if `shouldYield()` returns true (e.g. when a new booking push arrives).
 */
export async function readDirectBook(
  page: any,
  log: (m: string) => void,
  max = 24,
  shouldYield?: () => Promise<boolean>
) {
  const days = Math.min(730, Math.max(14, Number(process.env.DIRECT_BOOK_DAYS || 550)));
  const today = todayLocal();
  const seen = new Map(
    (await q<{ d: string; at: string }>(`SELECT stay_date::text d, max(checked_at)::text at FROM direct_prices WHERE stay_date >= $1 GROUP BY 1`, [today]))
      .map((r) => [r.d, Date.parse(r.at)])
  );
  const due: { d: string; never: boolean; tier: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    const at = seen.get(d);
    const maxAge = i < 14 ? 8 * 60_000 : i < 30 ? 20 * 60_000 : i < 120 ? 3 * 3600_000 : 12 * 3600_000;
    const tier = i < 14 ? 0 : i < 30 ? 1 : i < 120 ? 2 : 3;
    if (at == null || Date.now() - at > maxAge) due.push({ d, never: at == null, tier });
  }
  // Prioritize: (1) Hot-window never-read, (2) Any never-read, (3) Tier 0->1->2, (4) Earliest date.
  due.sort((a, b) =>
    Number(b.never && b.tier === 0) - Number(a.never && a.tier === 0) ||
    Number(b.never) - Number(a.never) ||
    a.tier - b.tier ||
    a.d.localeCompare(b.d)
  );
  let ok = 0;
  const errors: string[] = [];
  for (const { d } of due.slice(0, max)) {
    if (shouldYield && (await shouldYield().catch(() => false))) {
      log(`direct-book: yielding scrape pass after ${ok} night(s) to process queued booking push immediately`);
      break;
    }
    try {
      const rooms = await readDirectNight(page, d);
      if (!rooms.length) {
        errors.push(`${d}: no rooms on the page`);
        continue;
      }
      await saveNight(d, rooms);
      ok++;
      const unknown = rooms.filter((r) => !r.code).map((r) => r.name);
      if (unknown.length) errors.push(`${d}: unknown room ${unknown.join(', ')}`);
    } catch (e) {
      errors.push(`${d}: ${(e as Error).message.slice(0, 100)}`);
    }
  }
  if (ok || errors.length) {
    log(`direct-book: ${ok} night(s) read (due: ${due.length})${errors.length ? ` · ${errors.slice(0, 3).join(' | ')}` : ''}`);
    await setSetting('direct_book_status', { at: new Date().toISOString(), read: ok, due: due.length, errors: errors.slice(0, 10) });
  }
  return { read: ok, due: due.length, errors };
}

/** Fresh direct-book prices for one night, by room code. */
export async function directPricesFor(date: string): Promise<Record<string, { available: boolean; unitsLeft: number | null; priceCents: number | null; currency: string; cancellation: string | null; deposit: string | null }>> {
  const rows = await q<any>(`
    SELECT DISTINCT ON (room_code)
      room_code, available, units_left, price_cents, currency, cancellation, deposit
    FROM direct_prices
    WHERE stay_date=$1
    ORDER BY room_code, checked_at DESC
  `, [date]).catch(() => []);
  return Object.fromEntries(rows.map((r: any) => [r.room_code, {
    available: r.available,
    unitsLeft: r.units_left == null ? null : Number(r.units_left),
    priceCents: r.price_cents == null ? null : Number(r.price_cents),
    currency: r.currency,
    cancellation: r.cancellation,
    deposit: r.deposit,
  }]));
}

/**
 * Prices for the home page room cards (whole units, the currency they were read in), by room code: the booking
 * engine first; Hostelworld (cached) for any room the booking engine has nothing fresh for.
 */
export async function homeRoomPrices(date: string, guests = 1) {
  const { readCachedRates, getDefaultRates } = await import('./hostelworld-sync');
  const hw = readCachedRates()?.rooms ?? getDefaultRates().rooms;
  const direct = await directPricesFor(date);
  const out: Record<string, { price: number; currency: string; available: boolean; bedsAvailable: number | null; status: 'available' | 'few_left' | 'sold_out'; source: string }> = {};
  for (const [code, h] of Object.entries(hw ?? {})) out[code] = { price: h.price, currency: h.currency || 'USD', available: h.available, bedsAvailable: h.bedsAvailable, status: h.status, source: 'hostelworld' };
  for (const [code, r] of Object.entries(direct)) {
    const isDorm = code.includes('dorm');
    const needed = isDorm ? Math.max(1, guests) : 1;
    const enoughUnits = r.unitsLeft == null ? true : r.unitsLeft >= needed;
    const isAvail = r.available && enoughUnits && (r.unitsLeft == null || r.unitsLeft > 0);
    out[code] = {
      price: r.priceCents != null ? Math.round(r.priceCents / 100) : out[code]?.price ?? 0,
      currency: r.priceCents != null ? r.currency : out[code]?.currency ?? 'USD',
      available: isAvail,
      bedsAvailable: r.unitsLeft,
      status: !isAvail ? 'sold_out' : (isDorm && r.unitsLeft != null && r.unitsLeft <= 2 ? 'few_left' : 'available'),
      source: 'direct_book',
    };
  }
  return out;
}

/** "10% deposit required" → 10. */
export const depositPctOf = (text: string | null | undefined): number | null => {
  const m = String(text ?? '').match(/(\d{1,3}(?:\.\d+)?)\s*%/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
};

/**
 * The deposit a website booking pays online, in percent: what the booking engine says for that room on the
 * arrival night, else the setting website_deposit_pct (default 10).
 */
export async function websiteDepositPct(roomTypeId: string, checkIn: string): Promise<number> {
  const row = (await q<any>(`SELECT d.deposit FROM direct_prices d JOIN room_types t ON t.code=d.room_code WHERE t.id=$1 AND d.stay_date=$2`, [roomTypeId, checkIn]).catch(() => []))[0];
  const fromEngine = depositPctOf(row?.deposit);
  if (fromEngine) return fromEngine;
  const s = (await q<any>(`SELECT value FROM settings WHERE key='website_deposit_pct'`).catch(() => []))[0]?.value;
  return Number(s) > 0 && Number(s) <= 100 ? Number(s) : 10;
}
