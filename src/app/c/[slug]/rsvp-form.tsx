'use client';

import React, { useState } from 'react';

const ERR: Record<string, [string, string]> = {
  'invalid_input:name': ['Write your name.', 'اكتب اسمك.'],
  'invalid_input:phone': ['Write a phone number we can reach on WhatsApp.', 'اكتب رقم موبايل عليه واتساب.'],
  'invalid_input:email': ['Write a valid e-mail.', 'اكتب إيميل صحيح.'],
  'invalid_input:people': ['Choose how many people (1–10).', 'اختار عددكم (من 1 لـ 10).'],
  no_availability: ['Not enough places left for that many people.', 'مفيش أماكن كفاية للعدد ده.'],
  'bad_state:over': ['This event has already taken place.', 'الإيفنت ده خلص.'],
  rate_limit: ['Too many tries. Please wait a few minutes.', 'محاولات كتير. استنى دقايق وجرب تاني.'],
  'invalid_input:option': ['Choose one of the options.', 'اختار واحد من الاختيارات.'],
  'invalid_input:dinner_off': ['Dinner is not available on this day.', 'العشا مش متاح في اليوم ده.'],
  'invalid_input:meal_off': ['That choice is not available on this day.', 'الاختيار ده مش متاح في اليوم ده.'],
  'invalid_input:addon_date': ['That event does not run on this day.', 'الإيفنت ده مش موجود في اليوم ده.'],
  'no_availability:addon': ['The other event is full for that many people.', 'الإيفنت التاني مفيهوش أماكن كفاية.'],
  'invalid_input:offer': ['Write how much you would like to pay per ticket (0 is fine).', 'اكتب المبلغ اللي حابب تدفعه للتذكرة (صفر عادي).'],
};

type Extras = {
  options: { key: string; label: string; off: string | null }[];
  guestMode: string; guestUnit: number | null;
  communityName?: string | null; communityMode?: string; communityUnit?: number | null;
  dinnerCents: number | null; dinnerOff: boolean;
  addons: { id: string; slug?: string; title: string; summary?: string; image?: string | null; time?: string; href?: string; price: number; guest: number | null; options?: { key: string; label: string }[] }[];
};
type Q = { id: string; label: { ar?: string; en?: string }; type: 'text' | 'choice' | 'multi'; options: { ar?: string; en?: string }[]; required: boolean };

/** "I'm coming": name, phone, how many people; payment choice & receipt upload; then a thank-you with add-to-calendar and share. */
export function RsvpForm({
  slug,
  ar,
  askEmail,
  maxPeople,
  title,
  partner,
  calendarUrl,
  questions = [],
  priceMode = 'free',
  priceCents = null,
  payMethods = ['cash'],
  partnerInstapay = {},
  extras,
}: {
  slug: string;
  ar: boolean;
  askEmail: boolean;
  maxPeople: number;
  title: string;
  partner: string;
  calendarUrl: string | null;
  questions?: Q[];
  priceMode?: 'free' | 'pwyw' | 'fixed';
  priceCents?: number | null;
  payMethods?: string[];
  partnerInstapay?: { address?: string; name?: string; phone?: string; link?: string };
  extras?: Extras;
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const tx = (x: { ar?: string; en?: string }) => (ar ? x.ar || x.en : x.en || x.ar) || '';
  const money = (c: number) => (ar ? `${(c / 100).toLocaleString('en-US')} ج.م` : `EGP ${(c / 100).toLocaleString('en-US')}`);
  const [people, setPeople] = useState(1);
  const ex = extras ?? { options: [], guestMode: 'none', guestUnit: null, dinnerCents: null, dinnerOff: false, addons: [] };
  const [opt, setOpt] = useState<string>(ex.options.find((o) => !o.off)?.key ?? '');
  const [isGuest, setIsGuest] = useState(false);
  const [isCommunityGuest, setIsCommunityGuest] = useState(false);
  const [dinner, setDinner] = useState(false);
  const [addonId, setAddonId] = useState('');
  const [addonOpt, setAddonOpt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<null | { name: string; people: number; updated: boolean }>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const availablePay = Array.isArray(payMethods) && payMethods.length > 0 ? payMethods : ['cash'];
  const hasCash = availablePay.includes('cash');
  const hasInstapay = availablePay.includes('instapay');
  const defaultPay = hasCash ? 'cash' : (availablePay[0] || 'cash');
  const [payMethod, setPayMethod] = useState<string>(defaultPay);

  const copy = (val: string, key: string) => {
    try {
      navigator.clipboard?.writeText(val);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch { /* ignore */ }
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    try {
      const answers: Record<string, string | string[]> = {};
      for (const qn of questions) {
        const all = f.getAll('a_' + qn.id).map(String).filter(Boolean);
        answers[qn.id] = qn.type === 'multi' ? all : all[0] ?? '';
      }
      const missing = questions.find((qn) => qn.required && (Array.isArray(answers[qn.id]) ? !answers[qn.id].length : !answers[qn.id]));
      if (missing) {
        setErr(L(`Please answer: ${tx(missing.label)}`, `جاوب على: ${tx(missing.label)}`));
        setBusy(false);
        return;
      }

      f.set('slug', slug);
      f.set('people', String(people));
      f.set('payMethod', payMethod);
      f.set('answers', JSON.stringify(answers));
      if (opt) f.set('optionKey', opt);
      if (isGuest) f.set('isHotelGuest', '1');
      if (isCommunityGuest) f.set('isCommunityGuest', '1');
      if (dinner && ex.dinnerCents && !ex.dinnerOff) f.set('dinner', '1');
      if (addonId) f.set('addonEventId', addonId);

      const r = await fetch('/api/collab/rsvp', {
        method: 'POST',
        body: f,
      });
      const d = await r.json().catch(() => null);
      if (d?.ok) {
        setDone({ name: String(f.get('fullName') || '').split(' ')[0], people, updated: !!d.updated });
        document.getElementById('join')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (String(d?.error ?? '').startsWith('invalid_input:q:')) {
        const qn = questions.find((x) => x.id === String(d.error).slice(16));
        setErr(L(`Please answer: ${qn ? tx(qn.label) : ''}`, `جاوب على: ${qn ? tx(qn.label) : ''}`));
      } else {
        const m = ERR[d?.error] ?? ERR[String(d?.error ?? '').split(':')[0]];
        setErr(m ? (ar ? m[1] : m[0]) : L('Something went wrong. Try again or message us on WhatsApp.', 'حصلت مشكلة. جرب تاني أو كلمنا على واتساب.'));
      }
    } catch {
      setErr(L('No connection. Try again.', 'مفيش اتصال. جرب تاني.'));
    }
    setBusy(false);
  };

  if (done) {
    const share = `${title} · Villa Layla & ${partner}\n${typeof window !== 'undefined' ? window.location.href.split('#')[0] : ''}`;
    return (
      <div className="cbx-done">
        <div className="cbx-tick" aria-hidden><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></div>
        <h3>{done.updated ? L(`Ticket updated, ${done.name}!`, `تذكرتك اتعدلت يا ${done.name}!`) : L(`Your ticket is booked, ${done.name}!`, `تذكرتك اتحجزت يا ${done.name}!`)}</h3>
        <p>{L(`${done.people} ${done.people === 1 ? 'ticket' : 'tickets'} · see you there. We’ll message you on WhatsApp before the event.`, `${done.people} ${done.people === 1 ? 'تذكرة' : 'تذاكر'} · مستنيينك. هنبعتلك على واتساب قبل الإيفنت.`)}</p>
        <div className="cbx-done-acts">
          {calendarUrl && <a className="btn btn-line" href={calendarUrl} target="_blank" rel="noopener noreferrer">{L('Add to calendar', 'ضيفه للتقويم')}</a>}
          <a className="btn btn-wa" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener noreferrer">{L('Send to a friend', 'ابعته لصاحبك')}</a>
        </div>
      </div>
    );
  }

  const guestOn = ex.guestMode !== 'none';
  const guestPwyw = isGuest && ex.guestMode === 'pwyw';
  const communityOn = (ex.communityMode ?? 'none') !== 'none' && !!ex.communityName;
  const communityPwyw = isCommunityGuest && ex.communityMode === 'pwyw';
  const addon = ex.addons.find((a) => a.id === addonId);
  const dinnerEach = dinner && ex.dinnerCents && !ex.dinnerOff ? ex.dinnerCents : 0;
  const addonEach = addon ? (isGuest && addon.guest != null ? addon.guest : addon.price) : 0;
  const ticketEach = isGuest
    ? (guestPwyw ? null : ex.guestUnit ?? 0)
    : isCommunityGuest
    ? (communityPwyw ? null : ex.communityUnit ?? 0)
    : priceMode === 'fixed' && priceCents ? priceCents : priceMode === 'free' ? 0 : null;
  const isFree = priceMode === 'free' && !dinnerEach && !addonEach;
  const totalCents = ticketEach != null && (priceMode === 'fixed' || dinnerEach || addonEach || isGuest || isCommunityGuest) ? (ticketEach + dinnerEach + addonEach) * people : null;

  return (
    <form className="evb" onSubmit={submit}>
      <p className="evb-fine cbx-sub">
        {isFree
          ? L('Free ticket · takes 20 seconds, no payment now.', 'تذكرة مجانية · هتاخد ٢٠ ثانية ومفيش دفع دلوقتي.')
          : priceMode === 'fixed' && priceCents
            ? (hasInstapay && !hasCash
                ? L(`Ticket ${money(priceCents)} · transfer via InstaPay to ${partner}.`, `التذكرة ${money(priceCents)} · الدفع عبر إنستاباي مباشرة لـ ${partner}.`)
                : L(`Ticket ${money(priceCents)} · choose your payment method below.`, `التذكرة ${money(priceCents)} · اختار طريقة الدفع بالأسفل.`))
            : L('Pay what you want · choose your payment method below.', 'ادفع اللي تحبه · اختار طريقة الدفع بالأسفل.')}
      </p>

      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="cbx-hp" />
      <div className="evb-field"><label htmlFor="cb-name">{L('Full name', 'الاسم')}</label><input id="cb-name" name="fullName" required minLength={2} maxLength={80} autoComplete="name" /></div>
      <div className="evb-field"><label htmlFor="cb-phone">{L('Mobile / WhatsApp', 'رقم الموبايل / واتساب')}</label><input id="cb-phone" name="phone" type="tel" required minLength={7} maxLength={30} autoComplete="tel" dir="ltr" placeholder="+20 1xx xxx xxxx" /></div>
      {askEmail && <div className="evb-field"><label htmlFor="cb-email">{L('Email', 'البريد الإلكتروني')}</label><input id="cb-email" name="email" type="email" required autoComplete="email" dir="ltr" /></div>}
      <div className="evb-qty">
        <span>{L('How many tickets?', 'عدد التذاكر')}</span>
        <div className="evb-stepper">
          <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))} disabled={people <= 1} aria-label={L('Fewer', 'أقل')}>−</button>
          <output aria-live="polite" className="num">{people}</output>
          <button type="button" onClick={() => setPeople((p) => Math.min(maxPeople, p + 1))} disabled={people >= maxPeople} aria-label={L('More', 'أكتر')}>+</button>
        </div>
      </div>
      {ex.options.length > 0 && (
        <fieldset className="cbx-q">
          <legend>{L('Choose', 'اختار')}</legend>
          {ex.options.map((o) => (
            <label key={o.key} className={`cbx-opt evb-opt ${o.off ? 'na' : ''}`}><input type="radio" name="_opt" value={o.key} checked={opt === o.key} disabled={!!o.off} onChange={() => setOpt(o.key)} /> <span>{o.label}</span>{o.off && <span className="evb-na">{L('Not available', 'مش متاح')}</span>}</label>
          ))}
        </fieldset>
      )}
      {guestOn && (
        <label className="cbx-opt"><input type="checkbox" checked={isGuest} onChange={(e) => { setIsGuest(e.target.checked); if (e.target.checked) setIsCommunityGuest(false); }} /> <span>{L('I’m staying at Villa Layla', 'أنا نازل في فيلا ليلى')}
          {ex.guestMode === 'free' ? L(' · free', ' · مجانًا') : ex.guestMode !== 'pwyw' && ex.guestUnit != null ? ` · ${money(ex.guestUnit)}` : L(' · pay what you want', ' · ادفع اللي تحبه')}</span></label>
      )}
      {communityOn && (
        <label className="cbx-opt"><input type="checkbox" checked={isCommunityGuest} onChange={(e) => { setIsCommunityGuest(e.target.checked); if (e.target.checked) setIsGuest(false); }} /> <span>{L(`I’m with ${ex.communityName}`, `أنا مع ${ex.communityName}`)}
          {ex.communityMode === 'free' ? L(' · free', ' · مجانًا') : ex.communityMode !== 'pwyw' && ex.communityUnit != null ? ` · ${money(ex.communityUnit)}` : L(' · pay what you want', ' · ادفع اللي تحبه')}</span></label>
      )}
      {ex.dinnerCents ? (
        <label className={`cbx-opt evb-opt ${ex.dinnerOff ? 'na' : ''}`}><input type="checkbox" checked={dinner && !ex.dinnerOff} disabled={ex.dinnerOff} onChange={(e) => setDinner(e.target.checked)} /> <span>{L('Home-cooked dinner by the pool', 'عشا بيتي جنب البيسين')} · +{money(ex.dinnerCents)} {L('each', 'للفرد')}</span>{ex.dinnerOff && <span className="evb-na">{L('Not available on this day', 'مش متاح اليوم ده')}</span>}</label>
      ) : null}
      {ex.addons.map((a) => (
        <div key={a.id} className="cbx-addon-card rounded-xl border border-cocoa-200/80 bg-white/70 dark:bg-slate-900/60 p-3 space-y-2 my-2">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" className="mt-1" checked={addonId === a.id} onChange={(e) => { setAddonId(e.target.checked ? a.id : ''); if (e.target.checked && a.options?.length) setAddonOpt(a.options[0].key); else setAddonOpt(''); }} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-cocoa-900 dark:text-cocoa-100">{L('Add', 'أضف')} {a.title}</span>
                <span className="text-xs font-bold text-cocoa-800 dark:text-cocoa-200 shrink-0" dir="ltr">
                  {(isGuest && a.guest != null ? a.guest : a.price) > 0 ? `+${money(isGuest && a.guest != null ? a.guest : a.price)} ${L('each', 'للفرد')}` : L('free', 'مجانًا')}
                </span>
              </div>
              {a.summary && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">{a.summary}</p>}
            </div>
          </label>
          {addonId === a.id && a.options && a.options.length > 0 && (
            <div className="pt-2 border-t border-cocoa-200/60 space-y-1.5">
              <span className="text-xs font-semibold text-cocoa-900 dark:text-cocoa-100 block">
                {L('Choose option:', 'اختار نوع الفطار:')}
              </span>
              <div className="flex flex-wrap gap-2">
                {a.options.map((opt) => (
                  <label
                    key={opt.key}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                      addonOpt === opt.key
                        ? 'border-primary-600 bg-primary-50 text-primary-900 font-bold dark:bg-primary-950/40 dark:text-primary-200'
                        : 'border-slate-200 bg-white/60 dark:border-slate-700 dark:bg-slate-800/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="addonOptionKey"
                      value={opt.key}
                      checked={addonOpt === opt.key}
                      onChange={() => setAddonOpt(opt.key)}
                      className="sr-only"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {a.href && (
            <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
              {a.time && <span className="text-slate-500 text-[11px]">{a.time}</span>}
              <a
                href={a.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 font-semibold text-cocoa-700 hover:text-cocoa-900 dark:text-cocoa-300 underline text-xs ms-auto"
              >
                <span>{L('Details & photos ↗', 'التفاصيل والصور ↗')}</span>
              </a>
            </div>
          )}
        </div>
      ))}
      {(priceMode === 'pwyw' && !(isGuest && ex.guestMode !== 'pwyw') && !(isCommunityGuest && ex.communityMode !== 'pwyw')) || guestPwyw || communityPwyw ? (
        <div className="evb-field"><label htmlFor="cb-offer">{L('How much would you like to pay per ticket? (EGP)', 'حابب تدفع كام للتذكرة؟ (جنيه)')}</label>
          <input id="cb-offer" name="offer" type="number" inputMode="decimal" min={0} step="any" required dir="ltr" placeholder={priceCents ? String(priceCents / 100) : '0'} />
          {priceCents ? <small className="evb-fine">{L(`Suggested: ${money(priceCents)}`, `المقترح: ${money(priceCents)}`)}</small> : null}</div>
      ) : null}

      {totalCents !== null ? (
        <p className="cbx-total">{L('Total amount', 'المبلغ الإجمالي')}: <b dir="ltr">{money(totalCents)}</b></p>
      ) : null}

      {!isFree && (
        <fieldset className="cbx-q border-t border-slate-200 dark:border-slate-800 pt-3 mt-3">
          <legend className="font-semibold text-sm mb-2">{L('Payment method', 'طريقة الدفع')}</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {hasCash && (
              <label className={`cbx-opt flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${payMethod === 'cash' ? 'border-primary-600 bg-primary-50/50 dark:bg-primary-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
                <input type="radio" name="_pay_choice" value="cash" checked={payMethod === 'cash'} onChange={() => setPayMethod('cash')} />
                <span className="text-xs font-medium">💵 {L('Cash at the venue', 'كاش في المكان')}</span>
              </label>
            )}
            {hasInstapay && (
              <label className={`cbx-opt flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${payMethod === 'instapay' ? 'border-primary-600 bg-primary-50/50 dark:bg-primary-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
                <input type="radio" name="_pay_choice" value="instapay" checked={payMethod === 'instapay'} onChange={() => setPayMethod('instapay')} />
                <span className="text-xs font-medium">📱 {L(`InstaPay (to ${partner})`, `إنستاباي (مباشرة لـ ${partner})`)}</span>
              </label>
            )}
          </div>

          {payMethod === 'instapay' && (
            <div className="mt-3 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2.5 text-start">
              <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                {L(`Transfer directly to ${partner}:`, `بيانات التحويل لـ ${partner}:`)}
              </p>

              {partnerInstapay.name && (
                <div className="text-xs flex items-center justify-between">
                  <span className="text-slate-500">{L('Account name:', 'اسم الحساب:')}</span>
                  <b className="text-slate-800 dark:text-slate-200">{partnerInstapay.name}</b>
                </div>
              )}

              {partnerInstapay.address && (
                <div className="flex items-center justify-between text-xs bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="overflow-hidden mr-2">
                    <span className="text-slate-500 block text-[11px]">{L('InstaPay username / IPA:', 'عنوان إنستاباي:')}</span>
                    <b className="font-mono text-emerald-600 dark:text-emerald-400 select-all text-xs" dir="ltr">{partnerInstapay.address}</b>
                  </div>
                  <button type="button" onClick={() => copy(partnerInstapay.address!, 'ipa')} className="px-2 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition shrink-0">
                    {copied === 'ipa' ? (ar ? 'تم النسخ ✓' : 'Copied ✓') : (ar ? 'نسخ' : 'Copy')}
                  </button>
                </div>
              )}

              {partnerInstapay.phone && (
                <div className="flex items-center justify-between text-xs bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                  <div className="overflow-hidden mr-2">
                    <span className="text-slate-500 block text-[11px]">{L('Mobile number:', 'رقم الموبايل:')}</span>
                    <b className="font-mono select-all text-xs" dir="ltr">{partnerInstapay.phone}</b>
                  </div>
                  <button type="button" onClick={() => copy(partnerInstapay.phone!, 'phone')} className="px-2 py-1 text-xs rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition shrink-0">
                    {copied === 'phone' ? (ar ? 'تم النسخ ✓' : 'Copied ✓') : (ar ? 'نسخ' : 'Copy')}
                  </button>
                </div>
              )}

              {partnerInstapay.link && (
                <div className="pt-0.5">
                  <a href={partnerInstapay.link} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-600 dark:text-emerald-400 underline inline-flex items-center gap-1">
                    <span>{L('Open InstaPay transfer link ↗', 'فتح رابط التحويل بإنستاباي ↗')}</span>
                  </a>
                </div>
              )}

              <div className="evb-field pt-2 border-t border-emerald-500/20">
                <label htmlFor="cb-proof" className="text-xs font-semibold block mb-1 text-slate-800 dark:text-slate-200">
                  {L('Transfer receipt screenshot *', 'صورة إيصال التحويل *')}
                </label>
                <input id="cb-proof" name="proof" type="file" accept="image/*" required className="text-xs w-full block file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:bg-emerald-600 file:text-white hover:file:bg-emerald-700 cursor-pointer" />
                <small className="text-[11px] text-slate-500 block mt-1">
                  {L('Please attach the screenshot to confirm your ticket immediately.', 'يرجى إرفاق لقطة شاشة للإيصال لتأكيد التذكرة فوراً.')}
                </small>
              </div>
            </div>
          )}
        </fieldset>
      )}

      {questions.map((qn) => (
        qn.type === 'text' ? (
          <div className="evb-field" key={qn.id}><label htmlFor={'cb-' + qn.id}>{tx(qn.label)}{!qn.required && L(' (optional)', ' (اختياري)')}</label>
            <input id={'cb-' + qn.id} name={'a_' + qn.id} required={qn.required} maxLength={500} /></div>
        ) : (
          <fieldset className="cbx-q" key={qn.id}>
            <legend>{tx(qn.label)}{!qn.required && L(' (optional)', ' (اختياري)')}{qn.type === 'multi' && <small>{L(' · choose any', ' · اختار أكتر من واحد')}</small>}</legend>
            {qn.options.map((o, k) => (
              <label key={k} className="cbx-opt"><input type={qn.type === 'multi' ? 'checkbox' : 'radio'} name={'a_' + qn.id} value={o.en || o.ar} required={qn.type === 'choice' && qn.required} /> <span>{tx(o)}</span></label>
            ))}
          </fieldset>
        )
      ))}
      <div className="evb-field"><label htmlFor="cb-ig">{L('Instagram (optional)', 'إنستجرام (اختياري)')}</label><input id="cb-ig" name="instagram" maxLength={60} dir="ltr" placeholder="@" /></div>
      <div className="evb-field"><label htmlFor="cb-note">{L('Anything we should know? (optional)', 'حاجة عايزنا نعرفها؟ (اختياري)')}</label><textarea id="cb-note" name="note" rows={2} maxLength={300} /></div>
      {err && <p className="form-msg evb-err" role="alert">{err}</p>}
      <button type="submit" className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy} aria-busy={busy}>{busy ? L('Booking…', 'بنحجز…') : L('Book my ticket', 'احجز تذكرتي')}</button>
    </form>
  );
}
