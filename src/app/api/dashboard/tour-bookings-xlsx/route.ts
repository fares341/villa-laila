import * as XLSX from 'xlsx';
import { requireUser } from '@/lib/auth';
import { listTourBookings, t } from '@/services/tours';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = {
  paid: 'Paid', pay_on_site: 'Pays at the villa', pending_verification: 'Receipt to check', awaiting_payment: 'Waiting for payment', expired: 'Not paid (hold ended)', cancelled: 'Cancelled',
};
const day = (d: unknown) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : '');

/** Tour bookings as an Excel file (?from=&to=&tour=&q=), paid or not. */
export async function GET(req: Request) {
  await requireUser('site_tours.bookings');
  const sp = new URL(req.url).searchParams;
  const ok = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const from = ok(sp.get('from')) ?? '2000-01-01', to = ok(sp.get('to')) ?? '2100-01-01';
  const rows = await listTourBookings({ from, to, tourId: /^[0-9a-f-]{36}$/i.test(sp.get('tour') ?? '') ? sp.get('tour') : null, q: sp.get('q')?.trim() || null });
  const data = rows.map((r) => {
    const opt = (r.options ?? []).find((o: any) => o.key === r.option_key);
    return {
      Date: day(r.tour_date), Time: r.start_time ?? '', Tour: t(r.title, 'en'), Option: opt ? t(opt.name, 'en') : r.option_key, Code: r.code, Name: r.full_name, Phone: r.phone, Email: r.email ?? '',
      People: r.people, Ages: Object.entries(r.counts ?? {}).map(([k, n]) => `${n} ${(r.age_categories ?? []).find((a: any) => a.key === k)?.label?.en ?? k}`).join(', '),
      Total: Number(r.total_cents) / 100, Currency: r.currency, Payment: r.pay_method === 'cash' ? 'At the villa' : r.pay_method === 'paymob' ? 'Card (Paymob)' : 'InstaPay',
      Status: STATUS[r.status] ?? r.status, Note: r.note ?? '', 'Booked at': r.created_at ? new Date(r.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) : '',
    };
  });
  const ws = XLSX.utils.json_to_sheet(data.length ? data : [{ Note: 'No bookings' }]);
  const keys = Object.keys(data[0] ?? { Note: '' });
  ws['!cols'] = keys.map((k) => ({ wch: Math.min(48, Math.max(k.length + 2, ...data.map((r: any) => String(r[k] ?? '').length + 1))) }));
  ws['!autofilter'] = { ref: ws['!ref'] ?? 'A1' };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tour bookings');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new Response(new Uint8Array(buf), { headers: {
    'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition': `attachment; filename="tour-bookings-${from}-${to}.xlsx"`, 'cache-control': 'no-store',
  } });
}
