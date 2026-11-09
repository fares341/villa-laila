import type { Q } from '@/lib/db';
import { eachNight } from '@/lib/dates';
import { BookingError } from './errors';

export type NightLine = { date: string; unitPriceCents: number; rate: string };
export type Quote = { nights: number; units: number; lines: NightLine[]; perUnitCents: number; totalCents: number; demo: boolean };

/**
 * Rate for one room type on one calendar date. The owner's rates (Rooms, beds & prices) decide: a dated (seasonal)
 * rate wins over the base rate. Old daily rates imported from Little Hotelier are only used for a date that has no
 * rate of our own. Never multiplies one night's price across other dates.
 */
export async function dayRate(c: Q, roomTypeId: string, date: string): Promise<{ cents: number; name: string; source: 'little_hotelier' | 'local_rate' | 'direct_book'; demo: boolean } | null> {
  // 1. The hostel's own booking engine (direct-book.com), read by the direct-reader in the last 2 days: the price the
  //    guest would see there, converted to the hostel currency at today's rate.
  const db = await c.query(
    `SELECT d.price_cents, d.currency, d.available, (SELECT value FROM settings WHERE key='currency') hc, (SELECT value FROM settings WHERE key='fx_rates') fx
       FROM direct_prices d JOIN room_types t ON t.code=d.room_code
      WHERE t.id=$1 AND d.stay_date=$2::date AND d.checked_at > now() - interval '2 days'`,
    [roomTypeId, date]).catch(() => ({ rows: [] as any[] }));
  const dr = db.rows[0];
  if (dr) {
    if (!dr.available || Number(dr.price_cents) <= 0) {
      // Room is explicitly marked UNAVAILABLE / CLOSED on Little Hotelier for this date!
      // Do NOT fall back to local rates. The room is closed in Little Hotelier.
      return null;
    }
    const hc = String((typeof dr.hc === 'string' ? dr.hc : dr.hc ?? 'EGP')).replace(/"/g, '').toUpperCase() || 'EGP';
    const from = String(dr.currency).toUpperCase();
    const fx = (typeof dr.fx === 'string' ? JSON.parse(dr.fx) : dr.fx) ?? {};
    const egpPer = (cur: string) => (cur === 'EGP' ? 1 : Number(fx?.[cur]) > 0 ? Number(fx[cur]) : null);
    const a = egpPer(from), b = egpPer(hc);
    if (a && b) return { cents: Math.round(Number(dr.price_cents) * a / b), name: 'Booking engine price', source: 'direct_book', demo: false };
  }
  const r = await c.query(
    `SELECT price_cents, name, is_demo FROM rates WHERE room_type_id=$1 AND valid_during @> $2::date ORDER BY priority DESC, price_cents ASC LIMIT 1`,
    [roomTypeId, date]);
  if (r.rows[0]) return { cents: Number(r.rows[0].price_cents), name: r.rows[0].name, source: 'local_rate', demo: !!r.rows[0].is_demo };
  const ch = await c.query(`SELECT rate_cents, source FROM channel_daily_rates WHERE room_type_id=$1 AND rate_date=$2::date`, [roomTypeId, date]);
  if (ch.rows[0]) return { cents: Number(ch.rows[0].rate_cents), name: 'Imported daily rate', source: 'little_hotelier', demo: false };
  return null;
}

/** Price every night with the highest-priority matching rate. Never guesses: a missing rate is an error. */
export async function quote(c: Q, roomTypeId: string, checkIn: string, checkOut: string, units: number): Promise<Quote> {
  const nights = eachNight(checkIn, checkOut);
  const lines: NightLine[] = [];
  let demo = false;
  for (const d of nights) {
    const r = await dayRate(c, roomTypeId, d);
    if (!r) throw new BookingError('NO_RATE', `No rate configured for ${d}`);
    if (r.demo) demo = true;
    lines.push({ date: d, unitPriceCents: r.cents, rate: r.name });
  }
  const perUnit = lines.reduce((s, l) => s + l.unitPriceCents, 0);
  return { nights: nights.length, units, lines, perUnitCents: perUnit, totalCents: perUnit * units, demo };
}