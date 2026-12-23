import { NextRequest, NextResponse } from 'next/server';
import { homeRoomPrices } from '@/services/direct-book';
import { isIsoDate, todayLocal, addDays } from '@/lib/dates';

export const dynamic = 'force-dynamic';

/** Room prices & availability for home page cards: supports single date or full checkIn..checkOut range. */
export async function GET(req: NextRequest) {
  const d = req.nextUrl.searchParams.get('checkIn') || req.nextUrl.searchParams.get('date') || '';
  const outDate = req.nextUrl.searchParams.get('checkOut') || '';
  const guests = Math.max(1, Math.min(40, parseInt(req.nextUrl.searchParams.get('guests') || '2', 10)));
  const date = isIsoDate(d) && d >= todayLocal() ? d : addDays(todayLocal(), 1);

  if (outDate && isIsoDate(outDate) && outDate > date) {
    try {
      const { availabilityFor } = await import('@/services/availability');
      const avail = await availabilityFor(date, outDate, guests);
      const rooms: Record<string, { price: number; currency: string; available: boolean; bedsAvailable: number | null; status: 'available' | 'few_left' | 'sold_out'; source: string }> = {};
      for (const a of avail) {
        const isAvail = a.canFit && !a.closedOnline && !a.priceMissing;
        rooms[a.code] = {
          price: a.totalCents ? Math.round(a.totalCents / 100 / a.nights) : 0,
          currency: 'USD',
          available: isAvail,
          bedsAvailable: a.freeCount ?? null,
          status: isAvail ? 'available' : 'sold_out',
          source: 'direct_book',
        };
      }
      return NextResponse.json({ date, checkOut: outDate, rooms });
    } catch (e) {
      // Fallback to single-night prices if availability calculation encounters an issue
    }
  }

  return NextResponse.json({ date, rooms: await homeRoomPrices(date, guests) });
}