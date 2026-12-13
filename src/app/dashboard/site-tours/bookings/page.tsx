import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { PageHeader, Card, Flash, BtnGhost, Input, Empty, Pill, SubTabs, fmt } from '@/components/dash';
import { Icon } from '@/components/icons';
import { listTourBookings, listTours, t } from '@/services/tours';
import { tourBookingAction } from '../actions';
import { TOUR_TABS } from '../tabs';

export const dynamic = 'force-dynamic';

const ST: Record<string, [string, 'green' | 'amber' | 'red' | 'blue' | 'slate']> = {
  paid: ['Paid', 'green'], pay_on_site: ['Pays at the villa', 'blue'], pending_verification: ['Receipt to check', 'amber'],
  awaiting_payment: ['Waiting for payment', 'amber'], expired: ['Not paid · hold ended', 'red'], cancelled: ['Cancelled', 'slate'],
};
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Dashboard → Tours → Bookings: every booking from the website, unpaid ones included, with receipts to check. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser('site_tours.bookings');
  const sp = await searchParams;
  const today = new Date();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : day(new Date(today.getTime() - 7 * 86400_000));
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? sp.to! : day(new Date(today.getTime() + 60 * 86400_000));
  const tourId = /^[0-9a-f-]{36}$/i.test(sp.tour ?? '') ? sp.tour! : null;
  const [rows, tours] = await Promise.all([listTourBookings({ from, to, tourId, q: sp.q?.trim() || null }), listTours()]);
  const back = `/dashboard/site-tours/bookings?from=${from}&to=${to}${tourId ? `&tour=${tourId}` : ''}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ''}`;
  const xlsx = `/api/dashboard/tour-bookings-xlsx?from=${from}&to=${to}${tourId ? `&tour=${tourId}` : ''}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ''}`;
  const byDay = new Map<string, any[]>();
  for (const r of rows) { const k = typeof r.tour_date === 'string' ? r.tour_date : day(r.tour_date); byDay.set(k, [...(byDay.get(k) ?? []), r]); }
  const canPay = can(u.role, 'payment.record') || can(u.role, 'site_tours.manage');

  return (
    <>
      <PageHeader title="Tour bookings" sub="Everyone who booked a tour on the website. Unpaid bookings stay here too, marked." />
      <SubTabs tabs={TOUR_TABS} current="/dashboard/site-tours/bookings" />
      <Flash sp={sp} />
      <Card>
        <form className="flex flex-wrap items-end gap-2 text-sm">
          <label>From<input type="date" name="from" defaultValue={from} className={Input} /></label>
          <label>To<input type="date" name="to" defaultValue={to} className={Input} /></label>
          <label>Tour<select name="tour" defaultValue={tourId ?? ''} className={Input}><option value="">All tours</option>{tours.map((x) => <option key={x.id} value={x.id}>{t(x.title, 'en')}</option>)}</select></label>
          <label className="min-w-[200px] flex-1">Search (any date)<input name="q" defaultValue={sp.q ?? ''} placeholder="Name, phone or TR-code" className={Input} /></label>
          <button className={BtnGhost}>Show</button>
          <a href={xlsx} className={BtnGhost}><Icon name="download" size={16} /> Export to Excel</a>
        </form>
      </Card>
      {rows.length === 0 ? <Card className="mt-4"><Empty>No tour bookings in these dates.</Empty></Card> : [...byDay.entries()].map(([d, list]) => (
        <Card key={d} title={`${new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} · ${list.reduce((s, r) => s + (['cancelled', 'expired'].includes(r.status) ? 0 : r.people), 0)} people`} className="mt-4">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-slate-600"><tr><th className="py-2">Guest</th><th>Tour · option</th><th>People</th><th>Total</th><th>Payment</th><th></th></tr></thead>
            <tbody>{list.map((r) => {
              const opt = (r.options ?? []).find((o: any) => o.key === r.option_key);
              const who = Object.entries(r.counts ?? {}).map(([k, n]) => `${n} ${(r.age_categories ?? []).find((a: any) => a.key === k)?.label?.en ?? k}`).join(', ');
              const [label, tone] = ST[r.status] ?? [r.status, 'slate'];
              const act = (op: string, text: string, cls = BtnGhost) => (
                <form action={tourBookingAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="op" value={op} /><input type="hidden" name="back" value={back} /><button className={cls + ' !px-2.5 !py-1 text-xs'}>{text}</button></form>);
              return (
                <tr key={r.id} className={`border-t border-slate-100 align-top ${r.status === 'cancelled' ? 'opacity-50' : ''}`}>
                  <td className="py-2"><b>{r.full_name}</b> <span className="font-mono text-xs text-slate-500">{r.code}</span>
                    <div className="text-xs"><a className="underline" dir="ltr" href={`https://wa.me/${String(r.phone).replace(/\D/g, '').replace(/^0/, '20')}`} target="_blank" rel="noopener">{r.phone}</a>{r.email ? ` · ${r.email}` : ''}</div>
                    {r.note && <div className="text-xs text-slate-500">“{r.note}”</div>}</td>
                  <td>{t(r.title, 'en')}<div className="text-xs text-slate-500">{opt ? t(opt.name, 'en') : r.option_key}{r.start_time ? ` · ${r.start_time}` : ''}</div></td>
                  <td>{r.people}<div className="text-xs text-slate-500">{who}</div></td>
                  <td className="tabular-nums">{fmt(Number(r.total_cents), r.currency)}</td>
                  <td><Pill tone={tone}>{label}</Pill><div className="text-xs text-slate-500">{r.pay_method === 'cash' ? 'At the villa' : r.pay_method === 'paymob' ? 'Card (Paymob)' : 'InstaPay'}</div>
                    {r.has_proof && <a className="text-xs underline" href={`/api/dashboard/tour-proof?id=${r.id}`} target="_blank">See the receipt ↗</a>}</td>
                  <td><div className="flex flex-wrap justify-end gap-1">
                    {r.status === 'pending_verification' && canPay && act('paid', 'Receipt OK · paid')}
                    {r.status === 'pending_verification' && canPay && act('reject_proof', 'Receipt wrong')}
                    {['pay_on_site', 'awaiting_payment', 'expired'].includes(r.status) && canPay && act('paid', 'Mark paid')}
                    {!['cancelled'].includes(r.status) && act('cancel', 'Cancel')}
                    {['cancelled', 'expired'].includes(r.status) && act('restore', 'Restore')}
                  </div></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </Card>
      ))}
    </>
  );
}
