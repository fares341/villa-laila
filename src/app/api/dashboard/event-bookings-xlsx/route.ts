import * as XLSX from 'xlsx';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { tr } from '@/services/events';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = {
  paid: 'Paid', pay_on_site: 'Pay at the door', pending_verification: 'Receipt to check', awaiting_payment: 'Awaiting payment',
  expired: 'Not paid (hold ended)', cancelled: 'Cancelled',
};
const METHOD: Record<string, string> = { paymob: 'Card (Paymob)', instapay: 'InstaPay', vodafone_cash: 'Vodafone Cash', cash: 'Pay at the door', card: 'Card (POS)' };
const day = (d: unknown) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : '');
const when = (d: unknown) => (d ? new Date(d as string).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) : '');
const money = (c: unknown) => (c == null ? '' : Number(c) / 100);

function sheet(rows: Record<string, unknown>[], title: string) {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: 'No bookings' }]);
  const keys = Object.keys(rows[0] ?? { Note: '' });
  ws['!cols'] = keys.map((k) => ({ wch: Math.min(48, Math.max(k.length + 2, ...rows.map((r) => String(r[k] ?? '').length + 1))) }));
  ws['!autofilter'] = { ref: ws['!ref'] ?? 'A1' };
  ws['!freeze'] = { xSplit: 0, ySplit: 1 };
  return [ws, title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Bookings'] as const;
}

/**
 * Event bookings as an Excel file. ?event=<id>&date=<day> one event on one day · ?collab=<id> a collab event's
 * tickets · ?from=&to=(&status=&q=) everything in the Bookings tab (events + collab tickets, one sheet each).
 * Every person who booked is included, paid or not.
 */
export async function GET(req: Request) {
  await requireUser('events.bookings');
  const sp = new URL(req.url).searchParams;
  const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const isId = (s: string | null) => !!s && /^[0-9a-f-]{36}$/i.test(s);
  const wb = XLSX.utils.book_new();
  let name = 'event-bookings';

  const eventRows = async (where: string, params: unknown[]) => (await q<any>(`
    SELECT b.*, e.title, e.start_time, e.options, e.questions, ax.title addon_title,
      (SELECT o FROM jsonb_array_elements(ax.options) o WHERE o->>'key'=b.addon_option LIMIT 1) addon_opt
    FROM event_bookings b JOIN events e ON e.id=b.event_id LEFT JOIN events ax ON ax.id=b.addon_event_id
    WHERE ${where} ORDER BY b.event_date, e.start_time, b.created_at`, params)).map((b) => {
    const st = b.status === 'awaiting_payment' && b.hold_expires_at && new Date(b.hold_expires_at) < new Date() ? 'expired' : b.status;
    const opt = b.option_key ? (b.options as any[] ?? []).find((o) => o.key === b.option_key)?.en ?? b.option_key : '';
    const others = Array.isArray(b.attendees) ? b.attendees.map((a: any) => `${a.name} ${a.phone ?? ''}`.trim()).join(' | ') : '';
    return {
      Date: day(b.event_date), Time: b.start_time, Event: tr(b.title, 'en'), 'Ticket code': b.ticket_code, Name: b.full_name, Phone: b.phone,
      Email: b.email ?? '', People: b.quantity, Choice: opt, Dinner: b.dinner ? 'Yes' : '', 'Same-day add-on': b.addon_title ? `${tr(b.addon_title, 'en')}${b.addon_opt ? ` · ${b.addon_opt.en || b.addon_opt.ar}` : ''}` : '',
      'Villa guest': b.is_hotel_guest ? 'Yes' : '', Total: money(b.total_cents), Currency: b.currency, Payment: METHOD[b.pay_method] ?? b.pay_method,
      Status: STATUS[st] ?? st, 'Checked in': b.checked_in_at ? when(b.checked_in_at) : '', 'Other guests': others,
      Language: b.language, 'Booked at': when(b.created_at), 'Staff note': b.staff_note ?? '',
      // Answers to the event's extra questions, one column each.
      ...Object.fromEntries((b.questions ?? []).map((qn: any) => { const a = b.answers?.[qn.id]; return [qn.label?.en || qn.label?.ar || qn.id, Array.isArray(a) ? a.join(', ') : a ?? '']; })),
    };
  });

  const collabRows = async (where: string, params: unknown[]) => {
    const rows = await q<any>(`SELECT r.*, c.title ctitle, c.partner_name, c.event_date, c.start_time, c.questions, c.options copts, (SELECT title FROM events WHERE id=r.addon_event_id) atitle FROM collab_rsvps r JOIN collabs c ON c.id=r.collab_id
      WHERE ${where} ORDER BY c.event_date, r.created_at`, params);
    return rows.map((r) => {
      const qs = (r.questions ?? []) as { id: string; labelEn?: string; label?: { en?: string } }[];
      const extra = Object.fromEntries(qs.map((qn) => [qn.labelEn || qn.label?.en || qn.id, ([] as string[]).concat((r.answers ?? {})[qn.id] ?? []).join(', ')]));
      return {
        Date: day(r.event_date), Time: r.start_time ?? '', Event: `${r.ctitle?.en || r.ctitle?.ar || ''} · with ${r.partner_name}`, Name: r.full_name, Phone: r.phone,
        Email: r.email ?? '', People: r.people,
        Choice: ((r.copts ?? []) as { key: string; en: string }[]).find((o) => o.key === r.option_key)?.en ?? '', 'Villa guest': r.is_hotel_guest ? 'Yes' : '', Dinner: r.dinner ? 'Yes' : '', 'Same-day event': r.atitle?.en || r.atitle?.ar || '', Total: money(r.total_cents), Instagram: r.instagram ?? '', Offer: money(r.offer_cents), Payment: r.pay_method ?? '',
        'Payment status': r.status !== 'going' ? 'Cancelled' : r.pay_status === 'paid' ? 'Paid' : 'Not paid yet', Arrived: r.checked_in_at ? when(r.checked_in_at) : '',
        Note: r.note ?? '', ...extra, 'Booked at': when(r.created_at),
      };
    });
  };

  if (isId(sp.get('event')) && isDay(sp.get('date'))) {
    const rows = await eventRows('b.event_id=$1 AND b.event_date=$2', [sp.get('event'), sp.get('date')]);
    const [ws, t] = sheet(rows, `${rows[0]?.Event ?? 'Event'} ${sp.get('date')}`);
    XLSX.utils.book_append_sheet(wb, ws, t);
    name = `${String(rows[0]?.Event ?? 'event').replace(/[^\w]+/g, '-').toLowerCase()}-${sp.get('date')}`;
  } else if (isId(sp.get('collab'))) {
    const rows = await collabRows('r.collab_id=$1', [sp.get('collab')]);
    const [ws, t] = sheet(rows, 'Tickets');
    XLSX.utils.book_append_sheet(wb, ws, t);
    name = `collab-${String(rows[0]?.Event ?? 'tickets').replace(/[^\w]+/g, '-').toLowerCase()}`;
  } else {
    const from = isDay(sp.get('from')) ? sp.get('from')! : '2000-01-01', to = isDay(sp.get('to')) ? sp.get('to')! : '2100-01-01';
    const term = sp.get('q')?.trim() ? `%${sp.get('q')!.trim()}%` : '';
    const status = sp.get('status') || '';
    if (status !== 'collab') {
      const rows = (await eventRows(`(CASE WHEN $3::text <> '' THEN (b.full_name ILIKE $3 OR b.phone ILIKE $3 OR coalesce(b.email,'') ILIKE $3 OR b.ticket_code ILIKE $3) ELSE b.event_date BETWEEN $1 AND $2 END)`, [from, to, term]))
        .filter((r) => !status || r.Status === (STATUS[status] ?? status));
      const [ws, t] = sheet(rows, 'Event bookings'); XLSX.utils.book_append_sheet(wb, ws, t);
    }
    if (!status || status === 'collab') {
      const rows = await collabRows(`(CASE WHEN $3::text <> '' THEN (r.full_name ILIKE $3 OR r.phone ILIKE $3 OR coalesce(r.email,'') ILIKE $3) ELSE c.event_date BETWEEN $1 AND $2 END)`, [from, to, term]);
      const [ws, t] = sheet(rows, 'Collab tickets'); XLSX.utils.book_append_sheet(wb, ws, t);
    }
    name = `event-bookings-${from}-to-${to}`;
  }
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}.xlsx"`, 'Cache-Control': 'no-store' },
  });
}
