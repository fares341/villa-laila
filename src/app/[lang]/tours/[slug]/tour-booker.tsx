'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

type Cat = { key: string; label: { ar?: string; en?: string }; min: number; max: number };
type Opt = { key: string; name: string; text: string; duration: string; times: string[]; weekdays: number[]; prices: Record<string, number> };
type Slots = Record<string, Record<string, Record<string, number | null>>>;

const ERR: Record<string, [string, string]> = {
  'invalid_input:name': ['Write your full name.', 'اكتب اسمك بالكامل.'],
  'invalid_input:phone': ['Write a phone number with WhatsApp.', 'اكتب رقم موبايل عليه واتساب.'],
  'invalid_input:email': ['Write a valid e-mail, or leave it empty.', 'اكتب إيميل صحيح أو سيبه فاضي.'],
  'invalid_input:need_adult': ['Children need an adult with them.', 'الأطفال لازم يكون معاهم شخص كبير.'],
  'invalid_input:option': ['Choose an option.', 'اختار نوع الجولة.'],
  'invalid_input:time': ['Choose a starting time.', 'اختار ميعاد البداية.'],
  'invalid_input:pay_method': ['That way to pay isn’t available. Choose another.', 'طريقة الدفع دي مش متاحة. اختار غيرها.'],
  'invalid_input:paymob_off': ['Card payment isn’t available right now. Choose InstaPay.', 'الدفع بالكارت مش متاح دلوقتي. اختار إنستاباي.'],
  invalid_dates: ['That date or time is no longer available. Pick another.', 'اليوم أو الميعاد ده مبقاش متاح. اختار غيره.'],
  no_availability: ['Not enough places left at that time. Pick another time or fewer people.', 'مفيش أماكن كفاية في الميعاد ده. اختار ميعاد تاني أو عدد أقل.'],
  rate_limit: ['Too many tries. Wait a few minutes.', 'محاولات كتير. استنى شوية.'],
  generic: ['Something went wrong. Try again or message us on WhatsApp.', 'حصلت مشكلة. جرّب تاني أو كلمنا على واتساب.'],
};

/**
 * The booking box, GetYourGuide's way: participants by age, a date, then the options that run that day with their
 * start times and the total; then name, phone and how to pay. The server prices and checks everything again.
 */
export function TourBooker({ ar, lang, slug, currency, fromLabel, cats, min, max, options, slots, methods, reserveLater, freeCancel }: {
  ar: boolean; lang: string; slug: string; currency: string; fromLabel: string | null; cats: Cat[]; min: number; max: number;
  options: Opt[]; slots: Slots; methods: string[]; reserveLater: boolean; freeCancel: string | null;
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const tx = (x: { ar?: string; en?: string }) => (ar ? x.ar || x.en : x.en || x.ar) || '';
  const money = (c: number) => (ar ? `${(c / 100).toLocaleString('en-US')} ${currency === 'EGP' ? 'ج.م' : currency}` : `${currency} ${(c / 100).toLocaleString('en-US')}`);
  const dates = useMemo(() => Object.keys(slots).sort(), [slots]);
  const [counts, setCounts] = useState<Record<string, number>>(() => ({ [cats[0]?.key ?? 'adult']: Math.max(1, min) }));
  const [openPax, setOpenPax] = useState(false);
  const [date, setDate] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [checked, setChecked] = useState(false);
  const [pick, setPick] = useState<{ opt: string; time: string } | null>(null);
  const [step, setStep] = useState<'choose' | 'details'>('choose');
  const [pay, setPay] = useState(methods.includes('cash') && reserveLater ? 'cash' : methods[0] ?? 'instapay');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const paxRef = useRef<HTMLDivElement>(null);
  const people = Object.values(counts).reduce((a, b) => a + b, 0);

  useEffect(() => {
    if (!openPax) return;
    const close = (e: MouseEvent) => { if (paxRef.current && !paxRef.current.contains(e.target as Node)) setOpenPax(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [openPax]);
  useEffect(() => { setPick(null); setStep('choose'); setErr(null); }, [date, JSON.stringify(counts)]);

  const paxLabel = cats.filter((c) => counts[c.key]).map((c) => `${tx(c.label)} × ${counts[c.key]}`).join(', ') || L('Add participants', 'اختار عدد الأفراد');
  const dLabel = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  const tLabel = (tm: string) => new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`2000-01-01T${tm}:00Z`));
  // An option fits when every chosen age has a price on it.
  const priceOf = (o: Opt) => { let s = 0; for (const [k, n] of Object.entries(counts)) { if (!n) continue; const p = o.prices[k]; if (typeof p !== 'number') return null; s += p * n; } return s; };
  const dayOpts = date ? options.filter((o) => slots[date]?.[o.key]) : [];
  const chosen = pick ? options.find((o) => o.key === pick.opt) : null;
  const total = chosen ? priceOf(chosen) : null;
  const grownKeys = cats.filter((c) => c.min >= 12).map((c) => c.key);
  const needAdult = grownKeys.length > 0 && people > 0 && !grownKeys.some((k) => counts[k]);
  const shownDates = showAll ? dates : dates.slice(0, 12);

  const check = () => {
    if (needAdult) { setErr(L('Children need an adult with them.', 'الأطفال لازم يكون معاهم شخص كبير.')); return; }
    if (!date) { setErr(L('Choose a date.', 'اختار اليوم.')); return; }
    setErr(null); setChecked(true);
    setTimeout(() => document.getElementById('tb-opts')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !pick) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    try {
      const r = await fetch('/api/tours/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        slug, option: pick.opt, date, time: pick.time || null, counts, lang, payMethod: pay,
        fullName: f.get('fullName'), phone: f.get('phone'), email: f.get('email'), note: f.get('note'), website: f.get('website'),
      }) });
      const d = await r.json().catch(() => null);
      if (d?.ok && d.go) { window.location.href = d.go; return; }
      const k = String(d?.error ?? 'generic');
      const m = ERR[k] ?? ERR[k.split(':').slice(0, 2).join(':')] ?? ERR[k.split(':')[0]];
      setErr(k.startsWith('invalid_input:min_people') ? L(`At least ${min} people per booking.`, `أقل عدد ${min} أفراد في الحجز.`)
        : k.startsWith('invalid_input:max_people') ? L(`At most ${max} people per booking.`, `أكتر عدد ${max} أفراد في الحجز.`)
        : k.startsWith('invalid_input:no_price') ? L('This option can’t be booked for one of the ages you chose.', 'النوع ده مينفعش يتحجز لواحد من الأعمار اللي اخترتها.')
        : m ? (ar ? m[1] : m[0]) : ar ? ERR.generic[1] : ERR.generic[0]);
    } catch { setErr(L('No connection. Try again.', 'مفيش اتصال. جرّب تاني.')); }
    setBusy(false);
  };

  return (
    <>
      <div className="tb">
        <div className="tb-from">
          {fromLabel ? <><small>{L('From', 'تبدأ من')}</small><b dir="ltr">{fromLabel}</b><small>{L('per person', 'للفرد')}</small></> : <b>{L('Ask us for the price', 'اسألنا عن السعر')}</b>}
        </div>

        <div className="tb-row" ref={paxRef}>
          <button type="button" className="tb-field" aria-expanded={openPax} onClick={() => setOpenPax((x) => !x)}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></svg>
            <span><small>{L('Participants', 'الأفراد')}</small><b>{paxLabel}</b></span>
          </button>
          {openPax && (
            <div className="tb-pop" role="dialog" aria-label={L('Participants', 'الأفراد')}>
              {cats.map((c) => (
                <div key={c.key} className="tb-cat">
                  <div><b>{tx(c.label)}</b><small>{L(`Age ${c.min}–${c.max}`, `السن ${c.min}–${c.max}`)}</small></div>
                  <div className="evb-stepper">
                    <button type="button" aria-label={L('Fewer', 'أقل')} disabled={!counts[c.key]} onClick={() => setCounts((x) => ({ ...x, [c.key]: Math.max(0, (x[c.key] ?? 0) - 1) }))}>−</button>
                    <output className="num">{counts[c.key] ?? 0}</output>
                    <button type="button" aria-label={L('More', 'أكتر')} disabled={people >= max} onClick={() => setCounts((x) => ({ ...x, [c.key]: (x[c.key] ?? 0) + 1 }))}>+</button>
                  </div>
                </div>
              ))}
              <small className="tb-fine">{L(`Up to ${max} people per booking.`, `لحد ${max} أفراد في الحجز.`)}</small>
              <button type="button" className="btn btn-book tb-done" onClick={() => setOpenPax(false)}>{L('Done', 'تمام')}</button>
            </div>
          )}
        </div>

        <div className="tb-dates" role="radiogroup" aria-label={L('Choose a date', 'اختار اليوم')}>
          <p className="tb-lbl">{L('Choose a date', 'اختار اليوم')}</p>
          {dates.length === 0 ? <p className="tb-fine">{L('No dates open right now. Message us on WhatsApp.', 'مفيش أيام متاحة دلوقتي. كلّمنا على واتساب.')}</p> : (
            <div className="tb-chips">
              {shownDates.map((d) => (
                <button key={d} type="button" role="radio" aria-checked={date === d} className={`tb-chip ${date === d ? 'on' : ''}`} onClick={() => setDate(d)}>
                  <small>{dLabel(d, { weekday: 'short' })}</small><b>{dLabel(d, { day: 'numeric' })}</b><small>{dLabel(d, { month: 'short' })}</small>
                </button>
              ))}
              {dates.length > 12 && !showAll && <button type="button" className="tb-chip tb-more" onClick={() => setShowAll(true)}>{L('More dates', 'أيام أكتر')}</button>}
            </div>
          )}
        </div>

        <button type="button" className="btn btn-book tb-check" onClick={check} disabled={!dates.length}>{L('Check availability', 'شوف المتاح')}</button>
        {err && step === 'choose' && <p className="form-msg evb-err" role="alert">{err}</p>}

        <ul className="tb-trust">
          {freeCancel && <li><b>{L('Free cancellation', 'إلغاء مجاني')}</b> · {freeCancel}</li>}
          {reserveLater && <li><b>{L('Reserve now & pay later', 'احجز دلوقتي وادفع بعدين')}</b> · {L('Book your spot and pay at the villa.', 'احجز مكانك وادفع في الفيلا.')}</li>}
        </ul>
      </div>

      {checked && date && (
        <div className="tb tb-opts" id="tb-opts">
          <h3>{L(`Options on ${dLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}`, `المتاح يوم ${dLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}`)}</h3>
          {dayOpts.length === 0 && <p className="tb-fine">{L('Nothing runs that day. Pick another date.', 'مفيش حاجة اليوم ده. اختار يوم تاني.')}</p>}
          {dayOpts.map((o) => {
            const p = priceOf(o);
            const times = Object.entries(slots[date][o.key]);
            const sel = pick?.opt === o.key;
            return (
              <div key={o.key} className={`tb-opt ${sel ? 'on' : ''} ${p == null ? 'na' : ''}`}>
                <div className="tb-opt-h"><b>{o.name}</b>{o.duration && <small>{o.duration}</small>}</div>
                {o.text && <p>{o.text}</p>}
                {p == null ? <p className="tb-fine">{L('Not bookable for the ages you chose.', 'مينفعش يتحجز للأعمار اللي اخترتها.')}</p> : (
                  <>
                    <div className="tb-times">{times.map(([tm, left]) => {
                      const full = left != null && left < people;
                      return (
                        <button key={tm || 'any'} type="button" disabled={full} className={`tb-time ${sel && pick?.time === tm ? 'on' : ''}`} onClick={() => setPick({ opt: o.key, time: tm })}>
                          {tm ? <span dir="ltr">{tLabel(tm)}</span> : L('Choose', 'اختار')}{full ? <small>{L('Full', 'كامل')}</small> : left != null && left <= 5 ? <small>{L(`${left} left`, `فاضل ${left}`)}</small> : null}
                        </button>);
                    })}</div>
                    <div className="tb-sum">
                      {cats.filter((c) => counts[c.key]).map((c) => <span key={c.key}>{counts[c.key]} × {tx(c.label)} <b dir="ltr">{money(o.prices[c.key] ?? 0)}</b></span>)}
                      <strong>{L('Total', 'الإجمالي')} <b dir="ltr">{money(p)}</b></strong>
                    </div>
                  </>
                )}
              </div>
            );
          })}
          {pick && step === 'choose' && <button type="button" className="btn btn-book tb-check" onClick={() => { setStep('details'); setTimeout(() => document.getElementById('tb-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}>{L('Continue', 'كمّل')}</button>}
        </div>
      )}

      {step === 'details' && chosen && total != null && (
        <form className="tb tb-form evb" id="tb-form" onSubmit={submit}>
          <h3>{L('Your details', 'بياناتك')}</h3>
          <p className="tb-recap">{chosen.name} · {dLabel(date, { weekday: 'short', day: 'numeric', month: 'short' })}{pick?.time ? <> · <span dir="ltr">{tLabel(pick.time)}</span></> : null} · {paxLabel}</p>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="cbx-hp" />
          <div className="evb-field"><label htmlFor="tb-n">{L('Full name', 'الاسم بالكامل')}</label><input id="tb-n" name="fullName" required minLength={2} maxLength={80} autoComplete="name" /></div>
          <div className="evb-field"><label htmlFor="tb-p">{L('Mobile / WhatsApp', 'الموبايل / واتساب')}</label><input id="tb-p" name="phone" type="tel" required minLength={7} maxLength={30} dir="ltr" autoComplete="tel" placeholder="+20 1xx xxx xxxx" /></div>
          <div className="evb-field"><label htmlFor="tb-e">{L('E-mail (optional)', 'الإيميل (اختياري)')}</label><input id="tb-e" name="email" type="email" maxLength={120} dir="ltr" autoComplete="email" /></div>
          <div className="evb-field"><label htmlFor="tb-no">{L('Anything we should know? (optional)', 'حاجة عايزنا نعرفها؟ (اختياري)')}</label><textarea id="tb-no" name="note" rows={2} maxLength={400} /></div>
          <fieldset className="tb-pay">
            <legend>{L('How to pay', 'طريقة الدفع')}</legend>
            {methods.map((m) => (
              <label key={m} className={`tb-pm ${pay === m ? 'on' : ''}`}><input type="radio" name="_pay" value={m} checked={pay === m} onChange={() => setPay(m)} />
                <span><b>{m === 'cash' ? L('Pay at the villa', 'ادفع في الفيلا') : m === 'paymob' ? L('Card', 'كارت') : 'InstaPay'}</b>
                  <small>{m === 'cash' ? L('Reserve now, pay before the tour at reception.', 'احجز دلوقتي وادفع في الريسبشن قبل الجولة.') : m === 'paymob' ? L('Pay securely now by card.', 'ادفع دلوقتي بالكارت بأمان.') : L('Transfer, then upload the receipt on the next page.', 'حوّل وارفع صورة الإيصال في الصفحة الجاية.')}</small></span>
              </label>
            ))}
          </fieldset>
          <p className="cbx-total">{L('Total', 'الإجمالي')}: <b dir="ltr">{money(total)}</b></p>
          {err && <p className="form-msg evb-err" role="alert">{err}</p>}
          <button className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy} aria-busy={busy}>{busy ? L('Booking…', 'بنحجز…') : pay === 'paymob' ? L('Book and pay', 'احجز وادفع') : L('Book now', 'احجز دلوقتي')}</button>
          <button type="button" className="tb-back" onClick={() => setStep('choose')}>{L('← Change option', '→ غيّر الاختيار')}</button>
        </form>
      )}

      <div className="tb-bar">
        <div>{fromLabel ? <><small>{L('From', 'تبدأ من')}</small> <b dir="ltr">{fromLabel}</b> <small>{L('per person', 'للفرد')}</small></> : null}</div>
        <a href="#book" className="btn btn-book">{L('Check availability', 'شوف المتاح')}</a>
      </div>
    </>
  );
}
