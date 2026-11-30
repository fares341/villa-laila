import { NextRequest, NextResponse } from 'next/server';
import { isIsoDate, todayLocal, addDays } from '@/lib/dates';

export const dynamic = 'force-dynamic';

const cache = new Map<string, { at: number; data: Record<string, string> }>();

/**
 * For rooms that are full on the guest's dates: the first check-in date (within 30 days) when the same number of
 * nights is free. ?checkIn=&checkOut=&guests=&codes=a,b → { next: { code: 'YYYY-MM-DD' } }. Codes not found are left out.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ci = sp.get('checkIn') ?? '', co = sp.get('checkOut') ?? '';
  const today = todayLocal();
  const from = isIsoDate(ci) && ci >= today ? ci : addDays(today, 1);
  const nightsRaw = isIsoDate(co) && co > from ? Math.round((Date.parse(co) - Date.parse(from)) / 86400000) : 1;
  const nights = Math.max(1, Math.min(14, nightsRaw));
  const guests = Math.max(1, Math.min(40, parseInt(sp.get('guests') || '2', 10) || 2));
  const want = Array.from(new Set((sp.get('codes') ?? '').split(',').map((s) => s.trim()).filter((s) => /^[\w-]{1,60}$/.test(s)))).slice(0, 30);
  if (!want.length) return NextResponse.json({ next: {} });
  const key = `${from}|${nights}|${guests}|${want.sort().join(',')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return NextResponse.json({ next: hit.data });
  const { availabilityFor } = await import('@/services/availability');
  const next: Record<string, string> = {};
  const left = new Set(want);
  for (let i = 1; i <= 30 && left.size; i++) {
    const d = addDays(from, i);
    try {
      for (const a of await availabilityFor(d, addDays(d, nights), guests)) {
        if (left.has(a.code) && a.canFit && !a.closedOnline && !a.priceMissing) { next[a.code] = d; left.delete(a.code); }
      }
    } catch { break; }
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), data: next });
  return NextResponse.json({ next });
}
