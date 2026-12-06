import type React from 'react';
import { CollabCard } from './collab-card';
import { ConfirmButton } from '@/components/ConfirmButton';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { q } from '@/lib/db';
import { todayLocal, addDays } from '@/lib/dates';
import { eventTabs } from './tabs';
import { PageHeader, Card, Flash, fmt, dt, Btn, BtnGhost, BtnDanger, Input, InputLg, Lbl, Empty, SubTabs, Pill } from '@/components/dash';
import { listInstapaySubmissions } from '@/services/online-payments';
import { getWallets, walletOn, walletLabel } from '@/services/wallets';
import { getAdminBotConfig } from '@/services/admin-bot';
import { getWhatsAppConfig, normalizePhone } from '@/services/whatsapp';
import { tr, eventProfit, listPublicEvents, hiddenReason, EVENT_COLS } from '@/services/events';
import { Icon } from '@/components/icons';
import {
  checkInEventAction, cancelEventBookingAction, cancelEventDayAction, reopenEventDayAction, confirmEventBookingAction, findTicketAction,
  saveWalletsAction, saveCommunityAction, saveAdminBotAction, testAdminBotAction, saveWhatsAppAction, moveEventAction, toggleEventActiveAction, deleteEventAction,
} from './actions';

export const dynamic = 'force-dynamic';

const ST: Record<string, [string, string]> = {
  paid: ['Paid', 'bg-emerald-100 text-emerald-900'],
  pay_on_site: ['Pay at door', 'bg-sky-100 text-sky-900'],
  pending_verification: ['Receipt to check', 'bg-amber-100 text-amber-900'],
  awaiting_payment: ['Awaiting payment', 'bg-slate-100 text-slate-800'],
  expired: ['Not paid · hold ended', 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'],
  collab: ['Collab ticket', 'bg-violet-100 text-violet-900'],
  cancelled: ['Cancelled', 'bg-red-100 text-red-900'],
};
const METHOD: Record<string, string> = { paymob: 'Card (Paymob)', instapay: 'InstaPay', vodafone_cash: 'Vodafone Cash', cash: 'Pay at the door', card: 'Card (POS)' };
const mask = (t: string) => (t ? `${t.slice(0, 6)}…${t.slice(-4)}` : '');

export default async function EventsDashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser('events.bookings');
  const sp = await searchParams;
  const tab = sp.tab === 'events' ? 'events' : sp.tab === 'settings' ? 'settings' : 'bookings';
  const today = todayLocal();
  // Default: the last 7 days and the next 60, so recent bookings (paid or not) are never out of sight.
  const from = sp.from || addDays(today, -7);
  const to = sp.to || addDays(today, 60);
  const canVerify = can(user.role, 'frontdesk.use');
  const canEdit = can(user.role, 'events.manage');
  const isOwner = can(user.role, 'settings.manage');
  const [receipts, wallets, bot] = await Promise.all([listInstapaySubmissions(), getWallets(true), getAdminBotConfig()]);

  const tabs = eventTabs(canEdit);
  const current = tab === 'bookings' ? '/dashboard/events' : `/dashboard/events?tab=${tab}`;
  const anyWallet = walletOn(wallets, 'instapay') || walletOn(wallets, 'vodafone_cash');

  return (
    <>
      <PageHeader title="Events" sub="Bookings from the website, receipts to check, the events shown on the website, and how guests pay.">
        <form action={findTicketAction} className="flex gap-2">
          <input name="code" placeholder="Ticket code EV-…" className={Input + ' w-44'} aria-label="Ticket code" />
          <button className={BtnGhost + ' whitespace-nowrap'}>Find ticket</button>
        </form>
        {canEdit && <Link href="/dashboard/events/new" className={Btn}><Icon name="plus" size={16} /> New event</Link>}
      </PageHeader>
      <SubTabs tabs={tabs} current={current} />
      <Flash sp={sp} />

      {tab === 'bookings' && <Bookings {...{ sp, from, to, today, receipts, canVerify, canEdit }} />}
      {tab === 'events' && <EventsList {...{ from, to, canEdit }} />}
      {tab === 'settings' && canEdit && <Settings {...{ wallets, bot, isOwner }} />}
      {tab === 'bookings' && canEdit && (!anyWallet || !bot.token) && (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
          {!anyWallet && <>No InstaPay account is set, so guests cannot pay by transfer. </>}
          {!bot.token && <>The Telegram admin bot is not connected yet, so new bookings are not sent to you. </>}
          <Link className="font-semibold underline" href="/dashboard/events?tab=settings">Open settings</Link>
        </p>
      )}
    </>
  );
}

async function Bookings({ sp, from, to, today, receipts, canVerify, canEdit }: any) {
  const bookings = await q<any>(`
    SELECT b.*, e.title, e.slug, e.start_time, e.options, e.closed_dates, e.questions, ax.title addon_title,
      (SELECT o FROM jsonb_array_elements(ax.options) o WHERE o->>'key'=b.addon_option LIMIT 1) addon_opt
    FROM event_bookings b JOIN events e ON e.id=b.event_id LEFT JOIN events ax ON ax.id=b.addon_event_id
    -- Every person who booked stays on the list, paid or not (an InstaPay hold that ran out shows as «Not paid»).
    -- A search (name / phone / e-mail / ticket code) looks at every date.
    WHERE (CASE WHEN $4::text <> '' THEN (b.full_name ILIKE $4 OR b.phone ILIKE $4 OR coalesce(b.email,'') ILIKE $4 OR b.ticket_code ILIKE $4)
                ELSE b.event_date BETWEEN $1 AND $2 END)
      AND ($3::text IS NULL OR (CASE WHEN b.status='awaiting_payment' AND b.hold_expires_at < now() THEN 'expired' ELSE b.status END)=$3)
    ORDER BY b.event_date, e.start_time, b.created_at`, [from, to, sp.status && sp.status !== 'collab' ? sp.status : null, sp.q?.trim() ? `%${sp.q.trim()}%` : '']).then((rows) =>
    rows.map((b: any) => (b.status === 'awaiting_payment' && b.hold_expires_at && new Date(b.hold_expires_at) < new Date() ? { ...b, status: 'expired' } : b)));
  // Collab-event tickets of the same period (they are managed on the collab page, listed here so nobody is missed).
  const collabRows = sp.status && sp.status !== 'collab' ? [] : await q<any>(`
    SELECT r.*, c.id collab_id, c.slug collab_slug, c.title collab_title, c.partner_name, c.event_date, c.start_time, c.price_mode, c.price_cents
    FROM collab_rsvps r JOIN collabs c ON c.id=r.collab_id
    WHERE (CASE WHEN $3::text <> '' THEN (r.full_name ILIKE $3 OR r.phone ILIKE $3 OR coalesce(r.email,'') ILIKE $3)
                ELSE c.event_date BETWEEN $1 AND $2 END)
    ORDER BY c.event_date, c.start_time, r.created_at`, [from, to, sp.q?.trim() ? `%${sp.q.trim()}%` : '']).catch(() => []);
  const byDay = new Map<string, any[]>();
  for (const b of sp.status === 'collab' ? [] : bookings) byDay.set(b.event_date, [...(byDay.get(b.event_date) ?? []), b]);
  const collabByDay = new Map<string, any[]>();
  for (const r of collabRows) { const d = r.event_date ?? 'no-date'; collabByDay.set(d, [...(collabByDay.get(d) ?? []), r]); if (!byDay.has(d)) byDay.set(d, []); }
  const days = [...byDay.keys()].sort();
  const live = bookings.filter((b) => ['paid', 'pay_on_site', 'pending_verification'].includes(b.status));
  const people = live.reduce((s, b) => s + b.quantity, 0);
  const paidEgp = bookings.filter((b) => b.status === 'paid').reduce((s, b) => s + Number(b.total_cents), 0);
  const todayCount = live.filter((b) => b.event_date === today).reduce((s, b) => s + b.quantity, 0);
  // Dinner add-on: meals the kitchen prepares (live bookings only).
  const dinners = (rows: any[]) => rows.filter((b) => b.dinner && ['paid', 'pay_on_site', 'pending_verification'].includes(b.status)).reduce((s, b) => s + b.quantity, 0);
  const dinnersToday = dinners(live.filter((b) => b.event_date === today));

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[['Guests today', String(todayCount)], ['Dinners today (kitchen)', String(dinnersToday)], ['Booked (period)', String(people)], ['Paid (period)', fmt(paidEgp)], ['Receipts to check', String(receipts.length)]].map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-cocoa-200 bg-white p-4"><p className="text-xs text-slate-600">{k}</p><p className="mt-1 text-2xl font-semibold text-cocoa-800">{v}</p></div>
        ))}
      </div>

      {receipts.length > 0 && <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><b>{receipts.length}</b> InstaPay receipt(s) waiting. <Link className="font-semibold underline" href="/dashboard/payments">Check them in Payments to check</Link>.</p>}
      <section className="rounded-2xl border border-cocoa-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {[['Past 30 days', addDays(today, -30), addDays(today, -1)], ['Past 7 days', addDays(today, -7), addDays(today, -1)], ['Today', today, today], ['Tomorrow', addDays(today, 1), addDays(today, 1)], ['Next 7 days', today, addDays(today, 6)], ['Next 14 days', today, addDays(today, 13)], ['Next 30 days', today, addDays(today, 29)]].map(([l, f, t]) => {
            const on = from === f && to === t;
            return <Link key={l} href={`/dashboard/events?from=${f}&to=${t}${sp.status ? `&status=${sp.status}` : ''}`} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${on ? 'border-cocoa-800 bg-cocoa-800 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-cocoa-50'}`}>{l}</Link>;
          })}
          <form className="ms-auto flex flex-wrap items-center gap-2 text-sm">
            {sp.status && <input type="hidden" name="status" value={sp.status} />}
            <input type="date" name="from" defaultValue={from} aria-label="From" className="h-10 w-40 rounded-lg border border-slate-300 bg-white px-2 text-sm" />
            <span className="text-slate-400">→</span>
            <input type="date" name="to" defaultValue={to} aria-label="To" className="h-10 w-40 rounded-lg border border-slate-300 bg-white px-2 text-sm" />
            <button className={BtnGhost}>Show</button>
          </form>
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <form className="flex flex-1 flex-wrap items-center gap-2 text-sm">
            <input type="search" name="q" defaultValue={sp.q ?? ''} placeholder="Find a guest on any date: name, phone, e-mail or ticket code" aria-label="Find a guest" className="h-10 min-w-[16rem] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm" />
            <button className={BtnGhost}>Find</button>
            {sp.q && <Link className="text-xs underline" href={`/dashboard/events?from=${from}&to=${to}`}>Clear</Link>}
          </form>
          <a className={Btn} href={`/api/dashboard/event-bookings-xlsx?from=${from}&to=${to}${sp.status ? `&status=${sp.status}` : ''}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ''}`}><Icon name="download" size={16} /> Export to Excel</a>
        </div>
        {sp.q && <p className="mb-3 text-sm text-slate-600">Results for «{sp.q}» on every date.</p>}
        <div className="mb-5 flex flex-wrap gap-1.5 text-xs">
          {[['', 'All'], ...Object.entries(ST).map(([k, [l]]) => [k, l])].map(([k, l]) => (
            <Link key={k} href={`/dashboard/events?from=${from}&to=${to}${k ? `&status=${k}` : ''}`} className={`rounded-full px-2.5 py-1 font-semibold ${(sp.status || '') === k ? 'bg-cocoa-800 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{l}</Link>
          ))}
        </div>
        {days.length === 0 ? <Empty>No event bookings in this period.</Empty> : (
          days.map((day) => [day, byDay.get(day) ?? []] as [string, any[]]).map(([day, rows]) => (
            <div key={day} className="mb-6 last:mb-0">
              <h3 className="sticky top-0 z-[1] mb-2 flex flex-wrap items-center gap-2 bg-white py-1 text-sm font-semibold text-cocoa-800">
                {day === 'no-date' ? 'Collab events without a date' : new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))}
                {day === today && <span className="rounded-full bg-cocoa-800 px-2 py-0.5 text-xs text-white">Today</span>}
                <span className="text-xs font-normal text-slate-500">{rows.filter((b: any) => !['cancelled', 'expired'].includes(b.status)).reduce((t: number, b: any) => t + b.quantity, 0)} guest(s)</span>
                {dinners(rows) > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">{dinners(rows)} dinner{dinners(rows) === 1 ? '' : 's'} for the kitchen</span>}
                {[...new Map(rows.map((b: any) => [b.event_id, b])).values()].map((e: any) => (
                  <a key={e.event_id} className="ms-auto inline-flex items-center gap-1 rounded-full border border-cocoa-200 px-2.5 py-0.5 text-xs font-semibold text-cocoa-800 hover:bg-cocoa-50" href={`/api/dashboard/event-bookings-xlsx?event=${e.event_id}&date=${day}`} title="Every booking of this event on this day, as an Excel file"><Icon name="download" size={12} /> Excel · {tr(e.title, 'en')}</a>
                ))}
              </h3>
              {canEdit && day >= today && [...new Map(rows.map((b: any) => [b.event_id, b])).values()].map((e: any) => {
                const mine = rows.filter((b: any) => b.event_id === e.event_id);
                const live = mine.filter((b: any) => !['cancelled', 'expired'].includes(b.status));
                const closed = (e.closed_dates ?? []).includes(day);
                const back = `/dashboard/events?from=${from}&to=${to}`;
                if (closed && !live.length) return (
                  <form key={e.event_id} action={reopenEventDayAction} className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
                    <input type="hidden" name="eventId" value={e.event_id} /><input type="hidden" name="date" value={day} /><input type="hidden" name="back" value={back} />
                    <b>{tr(e.title, 'en')} is cancelled on this day</b> · closed for bookings
                    <button className={BtnGhost + ' ms-auto px-2 py-1 text-xs'}>Open it again</button>
                  </form>
                );
                if (!live.length) return null;
                const title = tr(e.title, 'en'), titleAr = tr(e.title, 'ar') || title;
                return (
                  <details key={e.event_id} className="mb-2 rounded-xl border border-red-200 bg-red-50/40 px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-semibold text-red-800">Cancel «{title}» on this day and message everyone ({live.length} booking{live.length === 1 ? '' : 's'} · {live.reduce((t: number, b: any) => t + b.quantity, 0)} people)</summary>
                    <form action={cancelEventDayAction} className="mt-3 grid gap-3">
                      <input type="hidden" name="eventId" value={e.event_id} /><input type="hidden" name="date" value={day} /><input type="hidden" name="back" value={back} />
                      <p className="text-xs text-slate-600">Each guest gets the message in their language. <b>{'{name}'}</b> = their first name, <b>{'{event}'}</b> = the event, <b>{'{date}'}</b> = the day. Sent on WhatsApp (when the WhatsApp API is set up) and by e-mail to guests who gave one; for the rest, a green WhatsApp button with the message ready appears next to each booking.</p>
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Message in English</span>
                          <textarea name="msgEn" rows={5} className={InputLg} defaultValue={'Hi {name}, we are sorry: {event} on {date} is cancelled. If you paid, we will refund you in full. Reply here with any question.\nVilla Layla'} /></label>
                        <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">الرسالة بالعربي</span>
                          <textarea name="msgAr" dir="rtl" rows={5} className={InputLg} defaultValue={'أهلاً {name}، بنعتذر جدًا: {event} يوم {date} اتلغى. لو كنت دفعت هنرجعلك فلوسك كاملة. لو عندك أي سؤال رد علينا هنا.\nفيلا ليلى'} /></label>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="keepOpen" /> Keep the day open for new bookings (normally it closes)</label>
                      <button className="justify-self-start rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">Cancel the event on {day} and send</button>
                      <p className="text-[11px] text-slate-500">Titles: {title}{titleAr !== title ? ` · ${titleAr}` : ''}</p>
                    </form>
                  </details>
                );
              })}
              {/* One card per booking, details listed top to bottom (paid or not, everyone who booked is here). */}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[...rows].sort((x: any, y: any) => Number(['cancelled', 'expired'].includes(x.status)) - Number(['cancelled', 'expired'].includes(y.status))).map((b: any) => {
                  const [label, cls] = ST[b.status] ?? [b.status, 'bg-slate-100'];
                  const opt = b.option_key ? (b.options as any[]).find((o) => o.key === b.option_key)?.en : null;
                  const phone = normalizePhone(b.phone);
                  const open = !['cancelled', 'expired'].includes(b.status);
                  const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
                    <div className="grid grid-cols-[92px_1fr] gap-2 border-t border-slate-100 py-1.5 text-sm first:border-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k}</dt><dd className="min-w-0 break-words text-slate-900">{children}</dd></div>
                  );
                  return (
                    <li key={b.id} className={`flex flex-col rounded-2xl border bg-white p-4 shadow-sm ${b.status === 'cancelled' ? 'border-slate-200 bg-slate-50 opacity-70' : b.status === 'expired' ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200'}`}>
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-base font-bold leading-snug text-cocoa-800">{b.full_name}</p>
                          {b.is_hotel_guest && <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">Hotel guest {b.stay_reference}</span>}
                        </div>
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>
                      </div>
                      <dl className="mb-3">
                        <Row k="Event">{tr(b.title, 'en')}{opt ? <span className="text-slate-600"> · {opt}</span> : null}</Row>
                        <Row k="Time">{b.start_time}</Row>
                        <Row k="People"><b>{b.quantity}</b>
                          {Array.isArray(b.attendees) && b.attendees.length > 0 && (
                            <details className="mt-1 text-xs text-slate-600"><summary className="cursor-pointer">{b.attendees.length} more: names & phones</summary>
                              <ul className="mt-1 space-y-0.5">{b.attendees.map((a: any, i: number) => <li key={i}>{i + 2}. {a.name} · <a className="underline" href={`tel:${a.phone}`} dir="ltr">{a.phone}</a></li>)}</ul></details>
                          )}</Row>
                        {b.dinner && <Row k="Dinner">Yes</Row>}
                        {b.addon_title && <Row k="Same day"><span className="font-semibold text-sky-800">{tr(b.addon_title, 'en')}{b.addon_opt ? ` · ${b.addon_opt.en || b.addon_opt.ar}` : ''}</span></Row>}
                        <Row k="Phone">{b.phone ? <a className="underline" dir="ltr" href={phone ? `https://wa.me/${phone}` : `tel:${b.phone}`} target="_blank" rel="noopener">{b.phone}</a> : '—'}</Row>
                        <Row k="E-mail">{b.email || '—'}</Row>
                        <Row k="Ticket"><Link className="font-mono underline" href={`/${b.language || 'en'}/tickets/${b.ticket_code}`}>{b.ticket_code}</Link></Row>
                        <Row k="Payment">{METHOD[b.pay_method] ?? b.pay_method}{b.checked_in_at ? ' · checked in' : b.attendance_confirmed_at ? ' · coming' : open && b.confirmed_at ? ' · confirmed' : ''}</Row>
                        <Row k="Total"><b className="tabular-nums">{fmt(Number(b.total_cents), b.currency)}</b></Row>
                        {(b.questions ?? []).map((qn: any) => { const a = b.answers?.[qn.id]; const v = Array.isArray(a) ? a.join(', ') : a; return v ? <Row key={qn.id} k={qn.label?.en || qn.label?.ar}>{String(v)}</Row> : null; })}
                        {b.pwyw_offer_cents != null && <Row k="Will pay">{fmt(Number(b.pwyw_offer_cents))}</Row>}
                        <Row k="Booked">{new Date(b.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Row>
                        {b.cancel_message && <Row k="Cancel"><span className="text-xs font-semibold text-red-700">{b.cancel_notified ? `Told: ${String(b.cancel_notified).replace('wa', 'WhatsApp').replace('email', 'e-mail').replace('+', ' + ')}` : 'Not told yet'}</span></Row>}
                      </dl>
                      <div className="mt-auto flex flex-wrap gap-1.5">
                        {b.status === 'paid' && !b.checked_in_at && <form action={checkInEventAction}><input type="hidden" name="id" value={b.id} /><button className={Btn}>Check in</button></form>}
                        {['pay_on_site', 'awaiting_payment', 'expired'].includes(b.status) && <a href="/pos" target="_blank" rel="noopener" className={Btn} title="POS → Event ticket payment">Pay on POS</a>}
                        {open && !b.confirmed_at && b.status !== 'pending_verification' && <form action={confirmEventBookingAction}><input type="hidden" name="id" value={b.id} /><button className={BtnGhost} title="Tells the guest on WhatsApp the booking is confirmed">Confirm</button></form>}
                        {b.cancel_message && phone && !String(b.cancel_notified ?? '').includes('wa')
                          ? <a className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700" href={`https://wa.me/${phone}?text=${encodeURIComponent(b.cancel_message)}`} target="_blank" rel="noopener">Send cancel on WhatsApp</a>
                          : phone && <a className={BtnGhost} href={`https://wa.me/${phone}`} target="_blank" rel="noopener" title="Open WhatsApp chat"><Icon name="message-square" size={16} /> WhatsApp</a>}
                        {open && !b.checked_in_at && <form action={cancelEventBookingAction}><input type="hidden" name="id" value={b.id} /><button className={BtnGhost + ' text-red-700'} title="The guest is told on WhatsApp">Cancel</button></form>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {(collabByDay.get(day) ?? []).length > 0 && [...new Map((collabByDay.get(day) ?? []).map((r: any) => [r.collab_id, r])).values()].map((c: any) => {
                const list = (collabByDay.get(day) ?? []).filter((r: any) => r.collab_id === c.collab_id);
                return (
                  <div key={c.collab_id} className="mt-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                      <b className="text-violet-900">{c.collab_title?.en || c.collab_title?.ar} · with {c.partner_name}</b>
                      <span className="text-xs text-slate-600">{list.filter((r: any) => r.status === 'going').reduce((t: number, r: any) => t + Number(r.people || 1), 0)} people</span>
                      <Link className="ms-auto text-xs font-semibold underline" href={`/dashboard/collabs/${c.collab_id}#list`}>Open the collab list</Link>
                      <a className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-violet-900" href={`/api/dashboard/event-bookings-xlsx?collab=${c.collab_id}`}><Icon name="download" size={12} /> Excel</a>
                    </div>
                    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {list.map((r: any) => (
                        <li key={r.id} className={`rounded-2xl border border-violet-100 bg-white p-4 text-sm shadow-sm ${r.status === 'going' ? '' : 'opacity-60'}`}>
                          <div className="mb-2 flex items-start justify-between gap-2">
                            <b className="text-base text-cocoa-800">{r.full_name}</b>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${r.status !== 'going' ? 'bg-red-100 text-red-900' : r.pay_status === 'paid' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-800'}`}>{r.status !== 'going' ? 'Cancelled' : r.pay_status === 'paid' ? 'Paid' : 'Not paid yet'}</span>
                          </div>
                          <dl className="grid grid-cols-[92px_1fr] gap-x-2 gap-y-1.5">
                            <dt className="text-xs font-semibold uppercase text-slate-500">People</dt><dd><b>{r.people}</b></dd>
                            <dt className="text-xs font-semibold uppercase text-slate-500">Phone</dt><dd><a className="underline" dir="ltr" href={`https://wa.me/${normalizePhone(r.phone)}`} target="_blank" rel="noopener">{r.phone}</a></dd>
                            <dt className="text-xs font-semibold uppercase text-slate-500">E-mail</dt><dd className="break-words">{r.email || '—'}</dd>
                            {r.total_cents != null && <><dt className="text-xs font-semibold uppercase text-slate-500">Total</dt><dd className="tabular-nums">EGP {(Number(r.total_cents) / 100).toLocaleString('en-US')}</dd></>}
                            <dt className="text-xs font-semibold uppercase text-slate-500">Arrived</dt><dd>{r.checked_in_at ? 'Yes' : 'Not yet'}</dd>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </section>
    </>
  );
}


function OrderButtons({ id, first, last, peers }: { id: string; first: boolean; last: boolean; peers: string }) {
  const B = 'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-cocoa-50 disabled:opacity-30';
  const arrow = (d: string) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
  const btn = (dir: string, label: string, d: string, off: boolean) => (
    <form action={moveEventAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="dir" value={dir} /><input type="hidden" name="peers" value={peers} />
      <button className={B} disabled={off} title={label} aria-label={label}>{arrow(d)}</button></form>
  );
  return (
    <div className="flex items-center gap-1">
      {btn('top', 'Show first', 'M6 4h12M12 20V9M7 13l5-5 5 5', first)}
      {btn('up', 'Move up', 'M12 19V5M6 11l6-6 6 6', first)}
      {btn('down', 'Move down', 'M12 5v14M6 13l6 6 6-6', last)}
    </div>
  );
}

async function EventsList({ from, to, canEdit }: { from: string; to: string; canEdit: boolean }) {
  const { listCollabs } = await import('@/services/collabs');
  const { siteBase } = await import('@/lib/base-url');
  const [collabs, base] = await Promise.all([listCollabs().catch(() => []), siteBase().catch(() => '')]);
  const todayC = new Date().toISOString().slice(0, 10);
  const collabShown = collabs.filter((c) => c.active && !c.cancelled_at && !(c.event_date != null && c.event_date < todayC));
  const collabHidden = collabs.filter((c) => !collabShown.includes(c));
  const [events, profit, pubEvents, mediaCounts] = await Promise.all([
    q<any>(`SELECT ${EVENT_COLS} FROM events ORDER BY active DESC, sort_order, slug`),
    eventProfit(from, to), listPublicEvents(),
    q<any>(`SELECT event_id, count(*) FILTER (WHERE kind='meal')::int meals, count(*) FILTER (WHERE kind='video')::int videos FROM event_media GROUP BY event_id`).catch(() => []),
  ]);
  const liveById = new Map(pubEvents.map((e) => [e.id, e]));
  const profitById = new Map(profit.map((p: any) => [p.id, p]));
  const media = new Map(mediaCounts.map((m: any) => [m.event_id, m]));
  const rows = events.map((e: any) => ({ e, why: hiddenReason(e) }));
  const shown = rows.filter((r) => !r.why);
  const hidden = rows.filter((r) => r.why);
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const when = (e: any) => (e.recurrence === 'once' ? `${e.once_date}` : e.recurrence === 'daily' ? 'Every day' : (e.weekdays as number[]).map((d) => DAYS[d]).join(' · '));

  const card = ({ e, why }: { e: any; why: string | null }, idx: number, list: any[]) => {
    const pe = liveById.get(e.id); const pr: any = profitById.get(e.id) ?? { tickets: 0, revenue: 0 };
    const profitCents = Number(pr.revenue) - Number(e.cost_per_attendee_cents) * pr.tickets;
    const m: any = media.get(e.id) ?? { meals: 0, videos: 0 };
    return (
      <article key={e.id} className={`flex flex-col overflow-hidden rounded-2xl border bg-white ${why ? 'border-slate-200 opacity-80' : 'border-cocoa-200'}`}>
        <div className="relative aspect-[16/9] bg-cocoa-50">
          {e.image ? <img src={e.image} alt="" className="h-full w-full object-cover" loading="lazy" /> : <div className="grid h-full place-items-center text-cocoa-400"><Icon name="calendar-days" size={36} /></div>}
          {!why && <span className="absolute start-3 top-3 grid h-8 min-w-8 place-items-center rounded-full bg-cocoa-800 px-2 text-sm font-bold text-white shadow" title="Position on the website">{idx + 1}</span>}
          <span className={`absolute end-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold shadow ${why ? 'bg-amber-100 text-amber-900' : 'bg-emerald-600 text-white'}`}>{why ? 'Hidden' : 'On the website'}</span>
        </div>
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div>
            <h3 className="text-base font-semibold leading-snug text-cocoa-900">{tr(e.title, 'en')}</h3>
            {(e.partners ?? []).length > 0 && <p className="mt-1 text-xs font-semibold text-violet-800">✦ Collab with {(e.partners as any[]).map((p) => p.name).join(' & ')}</p>}
            <p className="mt-0.5 text-xs text-slate-500">{e.kind === 'day_use' ? 'Day-use' : 'Event'} · {when(e)} · {e.start_time}–{e.end_time}</p>
            {why && <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">{why}</p>}
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-cocoa-50 px-2 py-2"><dt className="text-[11px] text-slate-500">Price</dt><dd className="text-sm font-semibold tabular-nums">{e.price_mode === 'free' ? 'Free' : e.price_mode === 'pwyw' ? 'Pay what you want' : fmt(Number(e.price_cents))}</dd></div>
            <div className="rounded-xl bg-cocoa-50 px-2 py-2"><dt className="text-[11px] text-slate-500">Sold</dt><dd className="text-sm font-semibold tabular-nums">{pr.tickets}{pr.pending ? <span className="text-xs text-amber-700"> +{pr.pending}</span> : null}</dd></div>
            <div className="rounded-xl bg-emerald-50 px-2 py-2"><dt className="text-[11px] text-slate-500">Profit</dt><dd className="text-sm font-semibold tabular-nums text-emerald-700">{fmt(profitCents)}</dd></div>
          </dl>
          {!why && <p className="text-xs text-slate-600">{pe?.soldOut ? <Pill tone="red">Sold out</Pill> : pe?.nextDate ? <>Next: <b>{pe.nextDate}</b>{e.capacity != null && <> · {pe.seatsLeftNext} of {e.capacity} seats left</>}</> : null}</p>}
          <p className="text-xs text-slate-500">{m.meals} meal photo{m.meals === 1 ? '' : 's'} · {m.videos} video{m.videos === 1 ? '' : 's'}</p>
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            {canEdit && !why && <OrderButtons id={e.id} first={idx === 0} last={idx === list.length - 1} peers={list.map((x: any) => x.e.id).join(',')} />}
            {!why && <a className={BtnGhost} href={`/en/events/${e.slug}`} target="_blank" rel="noopener">View</a>}
            {canEdit && (
              <form action={toggleEventActiveAction} className="inline">
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="active" value={e.active ? '0' : '1'} />
                <button
                  type="submit"
                  title={e.active ? 'Hide from website (إخفاء عن الموقع)' : 'Publish on website (نشر على الموقع)'}
                  className={`${BtnGhost} text-xs flex items-center gap-1 ${e.active ? 'text-amber-800 hover:bg-amber-50' : 'text-emerald-800 hover:bg-emerald-50'}`}
                >
                  <Icon name={e.active ? 'eye-off' : 'eye'} size={14} />
                  {e.active ? 'Hide' : 'Publish'}
                </button>
              </form>
            )}
            {canEdit && (
              <form action={deleteEventAction} className="inline">
                <input type="hidden" name="id" value={e.id} />
                <ConfirmButton
                  message={`Are you sure you want to permanently delete «${tr(e.title, 'en')}»? This cannot be undone.`}
                  className={`${BtnGhost} text-xs flex items-center gap-1 text-red-700 hover:bg-red-50`}
                >
                  <Icon name="trash" size={14} />
                  Delete
                </ConfirmButton>
              </form>
            )}
            {canEdit && <Link href={`/dashboard/events/edit/${e.id}`} className={Btn + ' ms-auto'}>Edit</Link>}
          </div>
        </div>
      </article>
    );
  };

  return (
    <>
      <div id="order" className="mb-4 rounded-xl border border-cocoa-200 bg-white px-4 py-3 text-sm text-slate-700">
        <b className="text-cocoa-800">{shown.length} on the website</b>, shown in this order on the home page and the Events page{canEdit ? ': use the arrows on each card to move it (the first arrow puts it first).' : '.'} Profit is for {from} to {to}.
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((r, i) => card(r, i, shown))}
        {/* Collab pages made before events had partners: same list, they open their own page and ticket list. */}
        {collabShown.map((c) => <CollabCard key={c.id} c={c} base={base} canEdit={canEdit} today={todayC} />)}
      </div>
      {hidden.length + collabHidden.length > 0 && (
        <details className="mt-10 border-t border-slate-200 pt-6" open>
          <summary className="cursor-pointer select-none text-base font-bold text-slate-800 flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">{hidden.length + collabHidden.length}</span>
            Hidden, past & draft events · فعاليات مخفية أو خلصت
          </summary>
          <p className="mt-1 text-xs text-slate-500">These events are not visible on the website. Click «Publish» to show on the website, or «Delete» to remove.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {hidden.map((r, i) => card(r, i, hidden))}
            {collabHidden.map((c) => <CollabCard key={c.id} c={c} base={base} canEdit={canEdit} today={todayC} />)}
          </div>
        </details>
      )}
    </>
  );
}

async function Settings({ wallets, bot, isOwner }: { wallets: Awaited<ReturnType<typeof getWallets>>; bot: Awaited<ReturnType<typeof getAdminBotConfig>>; isOwner: boolean }) {
  const wa = await getWhatsAppConfig();
  const { communityLink } = await import('@/services/settings');
  const community = await communityLink();
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card title="Payment accounts (shown to guests)">
        <form action={saveWalletsAction} className="space-y-5">
          <fieldset className="space-y-3">
            <legend className="mb-1 flex w-full items-center justify-between font-semibold text-cocoa-800">InstaPay
              <label className="flex items-center gap-2 text-sm font-normal"><input type="checkbox" name="ipOn" defaultChecked={wallets.instapay.enabled} /> Offer on the website</label></legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Lbl htmlFor="ip-a">InstaPay address (IPA)</Lbl><input id="ip-a" name="ipAddress" dir="ltr" placeholder="villalayla@instapay" defaultValue={wallets.instapay.address} className={Input} /></div>
              <div><Lbl htmlFor="ip-p">Or mobile number</Lbl><input id="ip-p" name="ipPhone" dir="ltr" placeholder="01xxxxxxxxx" defaultValue={wallets.instapay.phone} className={Input} /></div>
              <div><Lbl htmlFor="ip-n">Account name</Lbl><input id="ip-n" name="ipName" defaultValue={wallets.instapay.name} className={Input} /></div>
              <div><Lbl htmlFor="ip-l">Payment link (optional)</Lbl><input id="ip-l" name="ipLink" dir="ltr" placeholder="https://ipn.eg/S/…" defaultValue={wallets.instapay.link} className={Input} /></div>
            </div>
          </fieldset>
          {/* Vodafone Cash is no longer offered (owner, Oct 2026). Its saved settings are kept as they are. */}
          <input type="hidden" name="vfOn" value="" />
          <p className="text-xs text-slate-500">Guests who pick one of these see the account, send the money and upload the receipt with the booking. You approve it here or on Telegram; then the booking is confirmed.</p>
          <button className={Btn}><Icon name="check" size={16} /> Save accounts</button>
        </form>
      </Card>

      <Card title="WhatsApp community (website)">
        <form action={saveCommunityAction} className="space-y-3">
          <Lbl htmlFor="wa-com">Community / group invite link</Lbl>
          <input id="wa-com" name="community" dir="ltr" defaultValue={community ?? ''} placeholder="https://chat.whatsapp.com/…" className={Input} />
          <p className="text-xs text-slate-500">Shown next to «Events» on the home page and the events page, and on event pages that have no group of their own. Empty = hidden.</p>
          <button className={Btn}><Icon name="check" size={16} /> Save link</button>
        </form>
      </Card>

      <Card title="Telegram admin bot">
        {isOwner ? (
          <>
            <p className="mb-3 text-sm text-slate-600">New bookings and receipts are sent here with buttons to confirm, cancel or edit them. You can also create and edit events, add meal photos and videos from the bot. Make the bot in <b>@BotFather</b> (a different bot from the guest bot) and paste its token.</p>
            <form action={saveAdminBotAction} className="space-y-3">
              <div><Lbl htmlFor="ab-t">Bot token {bot.token && <span className="font-normal text-emerald-700">· saved ({mask(bot.token)})</span>}</Lbl>
                <input id="ab-t" name="token" type="password" autoComplete="off" dir="ltr" placeholder={bot.token ? 'Leave empty to keep the saved token' : '123456789:AA…'} className={Input} /></div>
              <div><Lbl htmlFor="ab-c">Chat IDs that may use the bot</Lbl><input id="ab-c" name="chatIds" dir="ltr" defaultValue={bot.chat_ids.join(', ')} className={Input} /></div>
              <div className="flex flex-wrap gap-2"><button className={Btn}><Icon name="check" size={16} /> Save</button></div>
            </form>
            {bot.token && <form action={testAdminBotAction} className="mt-2"><button className={BtnGhost}>Send a test message</button></form>}
            <p className="mt-3 text-xs text-slate-500">After saving, open the bot in Telegram and press Start. Commands: /bookings, /today, /events, /new.</p>
          </>
        ) : <p className="text-sm text-slate-600">Only the owner can change the bot.</p>}
      </Card>

      <Card title="WhatsApp messages to guests" className="xl:col-span-2">
        {isOwner ? (
          <>
            <p className="mb-3 text-sm text-slate-600">
              Guests get WhatsApp messages when a booking is confirmed or cancelled, and one hour before the event asking them to confirm they are coming.
              {wa.token && wa.phone_number_id ? ' They are sent automatically.' : ' Until the WhatsApp Cloud API is connected below, the Telegram bot gives you a one-tap WhatsApp link with the message already written.'}
            </p>
            <form action={saveWhatsAppAction} className="grid gap-3 md:grid-cols-3">
              <div><Lbl htmlFor="wa-t">Cloud API access token {wa.token && <span className="font-normal text-emerald-700">· saved</span>}</Lbl><input id="wa-t" name="token" type="password" autoComplete="off" dir="ltr" placeholder={wa.token ? 'Leave empty to keep it' : 'EAAG…'} className={Input} /></div>
              <div><Lbl htmlFor="wa-p">Phone number ID</Lbl><input id="wa-p" name="phoneNumberId" dir="ltr" defaultValue={wa.phone_number_id} className={Input} /></div>
              <div><Lbl htmlFor="wa-l">Template language</Lbl><input id="wa-l" name="templateLang" dir="ltr" defaultValue={wa.template_lang} className={Input} /></div>
              <div><Lbl htmlFor="wa-r">Reminder template name</Lbl><input id="wa-r" name="tplReminder" dir="ltr" defaultValue={wa.template_reminder} className={Input} /></div>
              <div><Lbl htmlFor="wa-c">Cancellation template name</Lbl><input id="wa-c" name="tplCancel" dir="ltr" defaultValue={wa.template_cancel} className={Input} /></div>
              <div><Lbl htmlFor="wa-k">Confirmation template name</Lbl><input id="wa-k" name="tplConfirm" dir="ltr" defaultValue={wa.template_confirm} className={Input} /></div>
              <p className="text-xs text-slate-500 md:col-span-3">WhatsApp only lets a business start a conversation with a template approved by Meta. Each template gets 4 values in this order: first name, event name, date and time, ticket link.</p>
              <div className="md:col-span-3"><button className={Btn}><Icon name="check" size={16} /> Save WhatsApp settings</button></div>
            </form>
          </>
        ) : <p className="text-sm text-slate-600">Only the owner can change WhatsApp settings.</p>}
      </Card>
    </div>
  );
}
