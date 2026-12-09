'use client';

import { useState } from 'react';
import { InstapayCard } from '@/components/instapay-card';

/** The InstaPay account in Events → Payment accounts, with a live preview of what guests see on the booking form. */
export function InstapaySettings({ initial, waiting }: { initial: { address: string; phone: string; name: string; link: string; enabled: boolean }; waiting: number }) {
  const [v, setV] = useState(initial);
  const put = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const ready = !!(v.address.trim() || v.phone.trim() || /^https:\/\//i.test(v.link.trim()));
  const live = v.enabled && ready;
  const inp = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-200';
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <div className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm ${live ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
          <span className={`h-2.5 w-2.5 rounded-full ${live ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <b>{live ? 'InstaPay is on the website' : v.enabled ? 'Add the address or the number to switch it on' : 'InstaPay is off'}</b>
          <label className="ms-auto flex cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" name="ipOn" checked={v.enabled} onChange={put('enabled')} className="h-4 w-4 accent-violet-700" /> Offer on the website
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">InstaPay address (IPA)</span>
            <input name="ipAddress" dir="ltr" placeholder="villalayla@instapay" value={v.address} onChange={put('address')} className={inp} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Mobile number on InstaPay</span>
            <input name="ipPhone" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={v.phone} onChange={put('phone')} className={inp} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Account name (as the guest sees it in the app)</span>
            <input name="ipName" placeholder="Villa Layla Hostel" value={v.name} onChange={put('name')} className={inp} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Payment link (optional)</span>
            <input name="ipLink" dir="ltr" placeholder="https://ipn.eg/S/…" value={v.link} onChange={put('link')} className={inp} /></label>
        </div>
        <ol className="list-decimal space-y-1 ps-5 text-xs text-slate-600">
          <li>The guest picks InstaPay on the booking form and sees this account and the amount, with Copy buttons.</li>
          <li>They transfer in the InstaPay app and attach the screenshot (with the booking, or later from their ticket page).</li>
          <li>The receipt comes to <a className="font-semibold underline" href="/dashboard/payments">Payments to check</a> and Telegram. Approve when the money is in the app: the ticket is confirmed and paid.</li>
        </ol>
        {waiting > 0 && <a href="/dashboard/payments" className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-sm font-semibold text-white">{waiting} receipt{waiting === 1 ? '' : 's'} waiting → check now</a>}
        <p className="text-xs text-slate-500">Any event can use another InstaPay account (a partner’s or any other): open the event → «InstaPay of this event».</p>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">What guests see</p>
        <div className={live ? '' : 'opacity-50'} dir="rtl" aria-hidden>
          <InstapayCard ar amount="400 ج.م" address={v.address.trim()} phone={v.phone.trim()} name={v.name.trim()} link={/^https:\/\//i.test(v.link) ? v.link : ''} upload uploadRequired />
        </div>
      </div>
    </div>
  );
}
