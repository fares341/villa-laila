import { q } from '@/lib/db';
import { tr } from './events';

/** What a scanned QR (or a typed code) is: the ticket code inside a ticket link, or the code itself. */
export function codeFromScan(text: string): string | null {
  const s = String(text ?? '').trim();
  const m = /\/tickets\/([A-Za-z0-9-]{4,20})/.exec(s) || /^(EV-?[A-Za-z0-9]{4,10})$/i.exec(s.replace(/\s+/g, ''));
  if (!m) return null;
  let c = m[1].toUpperCase();
  if (/^EV[A-Z0-9]{4,10}$/.test(c)) c = 'EV-' + c.slice(2);
  return c;
}

export type ScanResult = {
  id: string; code: string; name: string; phone: string | null; event: string; option: string | null; date: string; time: string | null;
  people: number; status: string; paid: boolean; checkedInAt: string | null; total: number; paidCents: number; currency: string;
  method: string; villaGuest: boolean; dinner: boolean; addon: string | null; today: boolean;
};

/** The ticket behind a scanned code, for the door: who, which event and day, paid or not, already inside or not. */
export async function scanLookup(code: string): Promise<ScanResult | null> {
  const r = (await q<any>(`
    SELECT b.*, e.title, e.start_time, e.options, ax.title addon_title
      FROM event_bookings b JOIN events e ON e.id=b.event_id LEFT JOIN events ax ON ax.id=b.addon_event_id
     WHERE upper(b.ticket_code)=upper($1)`, [code]))[0];
  if (!r) return null;
  const opt = r.option_key ? (r.options ?? []).find((o: any) => o.key === r.option_key) : null;
  const date = String(r.event_date instanceof Date ? r.event_date.toISOString() : r.event_date).slice(0, 10);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  return {
    id: r.id, code: r.ticket_code, name: r.full_name, phone: r.phone ?? null, event: tr(r.title, 'en') || tr(r.title, 'ar') || '',
    option: opt ? opt.en || opt.ar : null, date, time: r.start_time ? String(r.start_time).slice(0, 5) : null, people: Number(r.quantity),
    status: r.status, paid: r.status === 'paid', checkedInAt: r.checked_in_at ? new Date(r.checked_in_at).toISOString() : null,
    total: Number(r.total_cents), paidCents: Number(r.paid_cents ?? 0), currency: r.currency || 'EGP', method: r.pay_method,
    villaGuest: !!r.is_hotel_guest, dinner: !!r.dinner, addon: r.addon_title ? tr(r.addon_title, 'en') : null, today: date === today,
  };
}

/** Today's events at the door: how many people booked, paid and are inside. */
export async function doorToday() {
  return q<any>(`
    SELECT e.title, b.event_date::text d,
           sum(b.quantity) FILTER (WHERE b.status <> 'cancelled')::int booked,
           sum(b.quantity) FILTER (WHERE b.status = 'paid')::int paid,
           sum(b.quantity) FILTER (WHERE b.checked_in_at IS NOT NULL)::int inside
      FROM event_bookings b JOIN events e ON e.id=b.event_id
     WHERE b.event_date = (now() AT TIME ZONE 'Africa/Cairo')::date
     GROUP BY e.title, b.event_date ORDER BY e.title->>'en'`).catch(() => []);
}
