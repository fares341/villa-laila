'use client';

import { InstapayCard } from '@/components/instapay-card';
import { showPrice, type DisplayCurrency, type Fx } from '@/lib/display-currency';
type PriceView = { cur: DisplayCurrency; fx: Fx };

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { bookEventAction } from '../actions';
import { MealLink, MealModal, DATE_EVENT, type DayMeal } from './meal-modal';
import { PICK_EVENT } from './week-menu';
import { methodsFor } from '@/lib/event-pay';

type DateChip = { date: string; label: string; sub: string; left: number | null };
type Method = 'paymob' | 'instapay' | 'vodafone_cash' | 'cash';
type WalletInfo = { instapay: { address: string; phone: string; name: string; link: string }; vodafone_cash: { number: string; name: string } };

const fmt = (cents: number, cur: string, ar: boolean) => {
  const v = (cents / 100).toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-US', { maximumFractionDigits: 2 });
  return ar && cur === 'EGP' ? `${v} ج.م` : `${cur} ${v}`;
};

const BOOK_ERR: Record<string, { ar: string; en: string }> = {
  'invalid_input:attendees': { ar: 'اكتب اسم ورقم موبايل كل فرد جاي معاك.', en: 'Write the name and phone of every person coming with you.' },
  'invalid_input:pwyw': { ar: 'اكتب المبلغ اللي حابب تدفعه للتذاكر.', en: 'Write how much you would like to pay for the tickets.' },
  'invalid_input:dinner_off': { en: 'Dinner isn’t available on that day. Untick dinner or pick another day.', ar: 'العشا مش متاح في اليوم ده. شيل العشا أو اختار يوم تاني.' },
  'invalid_input:meal_off': { en: 'That meal isn’t available on that day. Pick another meal or another day.', ar: 'الوجبة دي مش متاحة في اليوم ده. اختار وجبة تانية أو يوم تاني.' },
  'invalid_input:addon_option': { en: 'Choose one of the breakfasts.', ar: 'اختار نوع الفطار.' },
  'invalid_input:addon_date': { ar: 'الإيفنت الإضافي مش موجود في اليوم ده. اختار يوم تاني أو شيله.', en: 'The extra event isn’t on that day. Pick another day or untick it.' },
  'no_availability:addon': { ar: 'الإيفنت الإضافي مفيهوش أماكن كفاية في اليوم ده.', en: 'There aren’t enough places left in the extra event on that day.' },
  no_availability: { ar: 'عذرًا، الأماكن المتبقية في هذا اليوم لا تكفي. اختر يومًا آخر أو عددًا أقل.', en: 'Sorry, there aren’t enough places left on that date. Pick another date or fewer tickets.' },
  invalid_dates: { ar: 'هذا اليوم لم يعد متاحًا. اختر يومًا آخر.', en: 'That date is no longer available. Please pick another one.' },
  'invalid_input:pay_method': { ar: 'طريقة الدفع دي مش متاحة. اختار طريقة تانية.', en: 'That payment method isn’t available. Choose another one.' },
  'invalid_input:option': { ar: 'من فضلك اختر نوع التذكرة.', en: 'Please choose an option.' },
  pwyw: { ar: 'اكتب المبلغ اللي حابب تدفعه للتذاكر (رقم، صفر أو أكتر).', en: 'Write how much you want to pay for the tickets (a number, 0 or more).' },
  rate_limit: { ar: 'محاولات كثيرة. انتظر دقائق وحاول مرة أخرى.', en: 'Too many attempts. Please wait a few minutes and try again.' },
  not_found: { ar: 'الفعالية دي مش متاحة للحجز دلوقتي.', en: 'This event isn’t open for booking right now.' },
  invalid_input: { ar: 'راجع بياناتك وحاول مرة أخرى.', en: 'Please check your details and try again.' },
};

function Submit({ label, busy, loading }: { label: string; busy: string; loading?: boolean }) {
  const { pending } = useFormStatus();
  const isBusy = pending || loading;
  return (
    <button type="submit" className={`btn btn-book evb-submit ${isBusy ? 'loading' : ''}`} disabled={isBusy} aria-busy={isBusy}>
      {isBusy ? busy : label}
    </button>
  );
}

export function EventBooker(props: {
  lang: string; slug: string; dates: DateChip[]; initialDate: string;
  options: { key: string; label: string }[]; priceCents: number; guestPriceCents: number | null; depositCents?: number | null; dinnerCents?: number | null; menu?: Record<number, DayMeal | null>; currency: string; methods: Method[]; wallets?: WalletInfo;
  /** The visitor's currency (Egypt EGP, Europe EUR, else USD) and today's rates: prices are shown in it, paid in EGP. */
  view?: PriceView;
  /** Villa guests: pay what they want, a fixed price, or no villa-guest option. */
  guestMode?: 'pwyw' | 'fixed' | 'free' | 'percent' | 'none'; guestPct?: number | null;
  communityName?: string | null; communityMode?: 'pwyw' | 'fixed' | 'free' | 'percent' | 'none'; communityPriceCents?: number | null; communityPct?: number | null;
  /** Other events the guest can add on the same day (only those happening on the chosen date are shown). */
  /** Meals switched off on a date (Weekly menu → Day by day): dinner, and breakfast choices by key. */
  mealDays?: Record<string, { dinner?: 'hidden' | 'unavailable'; opts?: Record<string, 'hidden' | 'unavailable'> }>;
  addons?: { id: string; title: string; summary?: string; image?: string | null; priceCents: number; guestMode: 'pwyw' | 'fixed' | 'free' | 'percent' | 'none'; guestPriceCents: number | null; time: string; left: Record<string, number | null>; when?: string; next?: string | null; href?: string }[];
  hasBreakfastPair?: boolean;
  /** The same-day breakfast event chosen with the picture cards above (its checkbox row is not shown). */
  pairAddonId?: string | null;
  /** For that breakfast: its choices not available on each date. */
  pairNa?: Record<string, string[]>;
  /** Extra questions of the event (asked after name, e-mail and phone). */
  questions?: { id: string; label: string; type: 'text' | 'choice' | 'multi'; required: boolean; options: { value: string; label: string }[] }[];
  /** Visitors: a fixed price, free, or pay what you want. */
  visitorMode?: 'fixed' | 'free' | 'pwyw';
  /** The event has its own InstaPay account: who gets the money («InstaPay (directly to …)»). */
  instapayTo?: string | null;
}) {
  const { mealDays = {}, questions = [], visitorMode = 'fixed' } = props;
  const { lang, slug, dates, options, priceCents, depositCents = null, dinnerCents = null, menu = {}, currency, methods, view, guestMode = 'pwyw', communityName = null, communityMode = 'none', addons = [], hasBreakfastPair = false, pairAddonId = null, pairNa = {} } = props;
  const show = (c: number) => (view ? showPrice(c, currency, view, lang) : fmt(c, currency, lang === 'ar'));
  const foreign = !!view && view.cur !== currency.toUpperCase();
  const ar = lang === 'ar';
  const [date, setDate] = useState(props.initialDate);
  const [showAll, setShowAll] = useState(() => dates.findIndex((d) => d.date === props.initialDate) >= 6);
  const [qty, setQty] = useState(1);
  const [option, setOption] = useState(options[0]?.key ?? '');
  const [hotelGuest, setHotelGuest] = useState(false);
  const [communityGuest, setCommunityGuest] = useState(false);
  const [pwywStr, setPwywStr] = useState('');
  const [dinner, setDinner] = useState(false);
  const [addonId, setAddonId] = useState('');
  const [addonOpt, setAddonOpt] = useState('');
  // Breakfast picture cards → the same-day breakfast and its choice; and back, so the cards show what is added.
  useEffect(() => {
    if (!pairAddonId) return;
    const onChoose = (e: any) => {
      if (e.detail?.id !== pairAddonId) return;
      if (e.detail.key) { setAddonId(pairAddonId); setAddonOpt(e.detail.key); } else { setAddonId(''); setAddonOpt(''); }
    };
    window.addEventListener('vl:choose-addon', onChoose);
    return () => window.removeEventListener('vl:choose-addon', onChoose);
  }, [pairAddonId]);
  // Tell the breakfast cards which day is picked; drop a picked breakfast that is not available that day.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('vl:date-changed', { detail: { date } }));
    if (pairAddonId && addonId === pairAddonId && date && (pairNa[date] ?? []).includes(addonOpt)) { setAddonId(''); setAddonOpt(''); }
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pairAddonId) window.dispatchEvent(new CustomEvent('vl:addon-changed', { detail: { id: pairAddonId, on: addonId === pairAddonId, key: addonOpt } }));
  }, [pairAddonId, addonId, addonOpt]);

  useEffect(() => {
    const handler = (e: any) => {
      const idx = e.detail?.index;
      if (idx != null && options[idx]) {
        setOption(options[idx].key);
      }
    };
    window.addEventListener('vl:choose-option', handler);
    return () => window.removeEventListener('vl:choose-option', handler);
  }, [options]);

  useEffect(() => {
    const idx = options.findIndex((o) => o.key === option);
    if (idx >= 0) {
      window.dispatchEvent(new CustomEvent('vl:option-changed', { detail: { index: idx, key: option } }));
    }
  }, [option, options]);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (method === 'paymob') return; // Paymob checkout runs via server action

    e.preventDefault();
    if (submitting) return;

    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    const fd = new FormData(form);
    if (communityGuest) fd.set('communityGuest', '1');
    // Answers to the extra questions, sent together (several ticks for «choose any»).
    if (questions.length) {
      const answers: Record<string, string | string[]> = {};
      for (const qn of questions) { const all = fd.getAll('a_' + qn.id).map(String).filter(Boolean); answers[qn.id] = qn.type === 'multi' ? all : all[0] ?? ''; }
      const missing = questions.find((qn) => qn.required && (Array.isArray(answers[qn.id]) ? !answers[qn.id].length : !answers[qn.id]));
      if (missing) { setFormErr(ar ? `جاوب على: ${missing.label}` : `Please answer: ${missing.label}`); setSubmitting(false); return; }
      fd.set('answers', JSON.stringify(answers));
    }

    const buildFallbackWa = () => {
      const num = '201040551515';
      const optObj = options.find((o) => o.key === option);
      const optText = optObj ? ` (${optObj.label})` : '';
      const when = chosen ? `${chosen.label} (${date})` : date;
      const payLabel = method === 'cash' ? (ar ? 'كاش في المكان' : 'Cash at the villa')
        : method === 'instapay' ? 'InstaPay'
        : method === 'vodafone_cash' ? (ar ? 'فودافون كاش' : 'Vodafone Cash') : method || (ar ? 'نتفق عليها' : 'to agree');
      const lines = (ar ? [
        'مرحباً فيلا ليلى 👋',
        'أرغب في تأكيد حجز فعالية:',
        `• الفعالية: ${slug}${optText}`,
        `• الموعد: ${when}`,
        `• عدد التذاكر: ${n}`,
        `• العشاء: ${dinner ? `نعم (${n} وجبة)` : 'لا'}`,
        hotelGuest ? (pwywMode ? `• نزيل بالفيلا · ادفع اللي تحبه${pwyw != null ? ` · سأدفع ${fmt(pwyw, currency, ar)}` : ''}` : '• نزيل بالفيلا')
        : communityGuest ? (pwywMode ? `• مع ${communityName || 'الكوميونيتي'} · ادفع اللي تحبه${pwyw != null ? ` · سأدفع ${fmt(pwyw, currency, ar)}` : ''}` : `• مع ${communityName || 'الكوميونيتي'}`) : '',
        addon ? `• + ${addon.title}` : '',
        `• الإجمالي: ${fmt(grand, currency, ar)}`,
        `• طريقة الدفع: ${payLabel}`,
        `• الاسم: ${String(fd.get('fullName') || '')}`,
        `• الموبايل: ${String(fd.get('phone') || '')}`,
        `• الإيميل: ${String(fd.get('email') || '')}`,
      ] : [
        'Hello Villa Layla 👋',
        'I would like to confirm an event booking:',
        `• Event: ${slug}${optText}`,
        `• When: ${when}`,
        `• Tickets: ${n}`,
        `• Dinner: ${dinner ? `Yes (${n} meal)` : 'No'}`,
        hotelGuest ? (pwywMode ? `• Hostel guest · pay what you want${pwyw != null ? ` · I will pay ${fmt(pwyw, currency, ar)}` : ''}` : '• Hostel guest')
        : communityGuest ? (pwywMode ? `• With ${communityName || 'community'} · pay what you want${pwyw != null ? ` · I will pay ${fmt(pwyw, currency, ar)}` : ''}` : `• With ${communityName || 'community'}`) : '',
        addon ? `• + ${addon.title}` : '',
        `• Total: ${fmt(grand, currency, ar)}`,
        `• Payment: ${payLabel}`,
        `• Name: ${String(fd.get('fullName') || '')}`,
        `• Phone: ${String(fd.get('phone') || '')}`,
        `• Email: ${String(fd.get('email') || '')}`,
      ]).filter(Boolean).join(String.fromCharCode(10));
      return `https://wa.me/${num}?text=${encodeURIComponent(lines)}`;
    };

    setFormErr(null);
    // No payment method can be offered right now (e.g. InstaPay has no account): the booking goes to the villa on
    // WhatsApp with all its details, instead of a «check your details» dead end.
    if (!shownMethods.length) { window.location.href = buildFallbackWa(); return; }
    try {
      const res = await fetch('/api/events/book', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json().catch(() => null);
      // Booked: straight to the ticket with its QR (download it, show it at the door). The WhatsApp button to the villa is on top there.
      if (data?.ok && data?.ticketCode) {
        window.location.href = `/${ar ? 'ar' : 'en'}/tickets/${encodeURIComponent(data.ticketCode)}?new=1`;
        return;
      }
      if (data?.ok && data?.waUrl) {
        window.location.href = data.waUrl;
        return;
      }
      // The booking was refused (sold out, date gone, missing amount…): say why and let them fix it.
      if (res.status >= 400 && res.status < 500 && data?.error) {
        const code = String(data.error);
        const qn = code.startsWith('invalid_input:q:') ? questions.find((x) => x.id === code.slice(16)) : null;
        const msg = qn ? { ar: `جاوب على: ${qn.label}`, en: `Please answer: ${qn.label}` } : BOOK_ERR[code] ?? BOOK_ERR[code.split(':')[0]] ?? BOOK_ERR.invalid_input;
        setFormErr(ar ? msg.ar : msg.en);
        setSubmitting(false);
        return;
      }
    } catch (err) {
      console.error('[Event booking submit error]:', err);
    }

    // Server unreachable: still let the guest reach reception on WhatsApp with their details.
    window.location.href = buildFallbackWa();
  };
  const [mealOpen, setMealOpen] = useState(false);
  const closeMeal = useCallback(() => setMealOpen(false), []);
  const isMealOption = (label: string) => /عشاء|dinner|meal|وجبة/i.test(label);
  // An event can have both options like "game only" / "game + dinner" and the dinner add-on: keep them in step so
  // the price is right (picking "+ dinner" ticks the add-on, unticking the add-on goes back to the option without it).
  const hasDinner = dinnerCents != null && dinnerCents > 0;
  const mealOpt = hasDinner ? options.find((o) => isMealOption(o.label)) : undefined;
  const plainOpt = hasDinner ? options.find((o) => !isMealOption(o.label)) : undefined;
  const pickOption = (key: string) => {
    setOption(key);
    if (mealOpt) setDinner(key === mealOpt.key);
  };
  const toggleDinner = (on: boolean) => {
    setDinner(on);
    if (mealOpt && on) setOption(mealOpt.key);
    else if (mealOpt && !on && option === mealOpt.key && plainOpt) setOption(plainOpt.key);
  };
  useEffect(() => { if (mealOpt && option === mealOpt.key) setDinner(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Hostel & community guests may pay at the villa (cash or instapay); everyone else pays by InstaPay.
  // Free / pay what you want for visitors too: nothing to send online, it is paid at the villa.
  // A community discount with a price (fixed / percent) pays like a normal ticket (the event's methods, InstaPay with receipt);
  // only a free / pay-what-you-want community discount is paid at the villa.
  const communityAtVilla = communityGuest && (communityMode === 'free' || communityMode === 'pwyw');
  const isSpecialGuest = hotelGuest || communityAtVilla || visitorMode !== 'fixed';
  const shownMethods = methodsFor(methods, isSpecialGuest) as Method[];
  const [method, setMethod] = useState<Method>(shownMethods[0] ?? methods[0]);
  useEffect(() => { if (shownMethods.length) setMethod(shownMethods[0]); }, [hotelGuest, communityGuest, visitorMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const left = dates.find((d) => d.date === date)?.left ?? null;
  const maxQty = Math.max(1, Math.min(20, left ?? 20));
  // Villa guests & Partner/Community guests: pay what you want (0 now) or the discounted price.
  const guestFixed = ['fixed', 'free', 'percent'].includes(guestMode) && props.guestPriceCents != null;
  const communityFixed = ['fixed', 'free', 'percent'].includes(communityMode) && props.communityPriceCents != null;
  const pwywMode = (hotelGuest && guestMode === 'pwyw') || (communityGuest && communityMode === 'pwyw') || (!hotelGuest && !communityGuest && visitorMode === 'pwyw');
  const unit = hotelGuest ? (guestFixed ? Number(props.guestPriceCents) : 0)
    : communityGuest ? (communityFixed ? Number(props.communityPriceCents) : 0)
    : visitorMode === 'fixed' ? priceCents : 0;

  // Same-day add-on events happening on the chosen date (with seats left).
  const dayAddons = addons.filter((a) => date in a.left && a.left[date] !== 0);
  const addon = dayAddons.find((a) => a.id === addonId) ?? null;
  const addonEach = !addon ? 0 : hotelGuest && addon.guestMode === 'pwyw' ? 0 : hotelGuest && addon.guestMode !== 'none' && addon.guestPriceCents != null ? addon.guestPriceCents : addon.priceCents;
  // Meals switched off on the chosen day: dinner can't be added; a breakfast choice is hidden or greyed.
  const dayOff = date ? mealDays[date] ?? {} : {};
  const dinnerOff = dayOff.dinner ?? null;
  const optOff = (k: string) => dayOff.opts?.[k] ?? null;
  useEffect(() => {
    if (dinnerOff && dinner) toggleDinner(false);
    if (option && optOff(option)) { const ok = options.find((o) => !optOff(o.key)); if (ok) setOption(ok.key); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);
  const dinnerEach = dinner && !dinnerOff && dinnerCents != null && dinnerCents > 0 ? dinnerCents : 0;
  const n = Math.min(qty, maxQty);
  // Guest: the amount they want to pay for all the tickets (whole pounds; Arabic digits accepted).
  const pwywNum = Number(pwywStr.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[,\s]/g, ''));
  const pwyw = pwywMode && pwywStr.trim() !== '' && Number.isFinite(pwywNum) && pwywNum >= 0 ? Math.round(pwywNum * 100) : null;
  const total = (unit + dinnerEach + addonEach) * n;
  const grand = total + (pwyw ?? 0);
  // Deposit events: only the deposit is sent now by InstaPay / Vodafone Cash; the rest is paid at the villa.
  const deposit = !hotelGuest && !communityAtVilla && depositCents && (method === 'instapay' || method === 'vodafone_cash') ? Math.min(total, depositCents * Math.min(qty, maxQty)) : null;
  const chosen = useMemo(() => dates.find((d) => d.date === date), [dates, date]);
  // Weekly menu: the dishes of the chosen date's weekday (0 = Sunday).
  const dayMeal = date ? menu[new Date(date + 'T12:00:00Z').getUTCDay()] ?? null : null;
  const dayName = chosen?.label ?? null;
  // The meal card beside the booking box shows the chosen date's meal.
  useEffect(() => { if (date) window.dispatchEvent(new CustomEvent(DATE_EVENT, { detail: date })); }, [date]);
  // A day picked in the week's menu: select it here (if it still has seats).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      const i = dates.findIndex((x) => x.date === d);
      if (i < 0 || dates[i].left === 0) return;
      setDate(d);
      setQty((q) => Math.min(q, Math.max(1, dates[i].left ?? 20)));
      if (i >= 6) setShowAll(true);
    };
    window.addEventListener(PICK_EVENT, on);
    return () => window.removeEventListener(PICK_EVENT, on);
  }, [dates]);

  const M: Record<Method, { t: string; d: string; icon: React.ReactNode }> = {
    paymob: {
      t: ar ? 'بطاقة أو محفظة إلكترونية' : 'Card or mobile wallet',
      d: ar ? 'فيزا، ماستركارد أو ميزة. دفع آمن عبر Paymob والتذكرة تصلك فورًا.' : 'Visa, Mastercard or Meeza. Secure checkout by Paymob, ticket instantly.',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6 15h4" /></svg>,
    },
    instapay: {
      t: props.instapayTo ? (ar ? `إنستاباي (مباشرة لـ ${props.instapayTo})` : `InstaPay (directly to ${props.instapayTo})`) : (ar ? 'إنستاباي' : 'InstaPay'),
      d: ar ? 'حوّل على الحساب اللي هيظهر تحت وارفع صورة الإيصال، وهنأكدلك التذكرة.' : 'Transfer to the account shown below and attach the receipt screenshot; we confirm your ticket.',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>,
    },
    vodafone_cash: {
      t: ar ? 'فودافون كاش' : 'Vodafone Cash',
      d: ar ? 'بعد ما تبعت رسالة الحجز على واتساب، الاستقبال هيبعتلك رقم فودافون كاش تحوّل عليه.' : 'After you send the booking message on WhatsApp, reception sends you the Vodafone Cash number.',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></svg>,
    },
    cash: {
      t: ar ? 'ادفع في المكان' : 'Pay at the villa',
      d: ar ? 'احجز مكانك الآن وادفع كاش عند الحضور.' : 'Reserve your place now and pay cash when you arrive.',
      icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><circle cx="12" cy="12" r="2.5" /></svg>,
    },
  };

  return (
    <form action={bookEventAction} onSubmit={handleSubmit} className="evb">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="quantity" value={Math.min(qty, maxQty)} />
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hp" />

      <fieldset className="evb-step">
        <legend><span className="evb-n">1</span>{ar ? 'اختر اليوم' : 'Choose a date'}</legend>
        <div className="evb-dates" role="radiogroup" aria-label={ar ? 'اليوم' : 'Date'}>
          {(showAll ? dates : dates.slice(0, 6)).map((d) => {
            const full = d.left === 0;
            const on = d.date === date;
            return (
              <button
                type="button" key={d.date} role="radio" aria-checked={on} disabled={full}
                className={`evb-date ${on ? 'on' : ''}`} onClick={() => { setDate(d.date); setQty((q) => Math.min(q, Math.max(1, d.left ?? 20))); }}
              >
                <span className="evb-radio" aria-hidden />
                <span className="evb-date-t"><b>{d.label}</b><small>{d.sub}</small></span>
                <span className={`evb-date-s ${full ? 'full' : d.left != null && d.left <= 5 ? 'few' : ''}`}>
                  {full ? (ar ? 'مكتمل' : 'Full') : d.left != null && d.left <= 5 ? (ar ? `باقي ${d.left} أماكن` : `${d.left} left`) : (ar ? 'متاح' : 'Available')}
                </span>
              </button>
            );
          })}
        </div>
        {dates.length > 6 && (
          <button type="button" className="evb-more" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
            {showAll ? (ar ? 'أيام أقل' : 'Fewer dates') : (ar ? `أيام أكثر (${dates.length - 6})` : `More dates (${dates.length - 6})`)}
          </button>
        )}
      </fieldset>

      <fieldset className="evb-step">
        <legend><span className="evb-n">2</span>{ar ? 'عدد التذاكر' : 'Tickets'}</legend>
        <div className="evb-qty">
          <span>{ar ? 'عدد الأشخاص' : 'People'}</span>
          <div className="evb-stepper">
            <button type="button" aria-label={ar ? 'أقل' : 'Fewer'} onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}>−</button>
            <output aria-live="polite" className="num">{Math.min(qty, maxQty)}</output>
            <button type="button" aria-label={ar ? 'أكثر' : 'More'} onClick={() => setQty((q) => Math.min(maxQty, q + 1))} disabled={qty >= maxQty}>+</button>
          </div>
        </div>
        {options.length > 0 && !hasBreakfastPair && (
          <div className="evb-opts" role="radiogroup" aria-label={ar ? 'النوع' : 'Option'}>
            {options.filter((o) => optOff(o.key) !== 'hidden').map((o) => {
              const na = optOff(o.key) === 'unavailable';
              return (
                <label key={o.key} className={`evb-opt ${option === o.key && !na ? 'on' : ''} ${na ? 'na' : ''}`}>
                  <input type="radio" name="option" value={o.key} checked={option === o.key && !na} disabled={na} onChange={() => pickOption(o.key)} required />
                  <span>{o.label}{na && <small className="evb-na">{ar ? 'مش متاح اليوم ده' : 'Not available this day'}</small>}</span>
                </label>
              );
            })}
          </div>
        )}
        {hasBreakfastPair && (
          <input type="hidden" name="option" value={option} />
        )}
        {!hasBreakfastPair && options.some((o) => isMealOption(o.label)) && !(dinnerCents != null && dinnerCents > 0) && <MealLink ar={ar} meal={dayMeal} day={dayName} onOpen={() => setMealOpen(true)} />}
        {guestMode !== 'none' && (
        <label className="evb-check">
          <input
            type="checkbox"
            name="hotelGuest"
            checked={hotelGuest}
            onChange={(e) => {
              setHotelGuest(e.target.checked);
              if (e.target.checked) setCommunityGuest(false);
            }}
          />
          <span>{guestMode === 'free'
            ? (ar ? 'أنا نازل في فيلا ليلى · مجاني للنزلاء' : 'I’m staying at Villa Layla · free for guests')
            : guestMode === 'percent'
            ? (ar ? `أنا نازل في فيلا ليلى · خصم ${props.guestPct}% للنزلاء: ${show(Number(props.guestPriceCents))} للفرد` : `I’m staying at Villa Layla · ${props.guestPct}% off for guests: ${show(Number(props.guestPriceCents))} per person`)
            : guestMode === 'fixed'
            ? (ar ? `أنا نازل في فيلا ليلى · سعر النزلاء ${show(Number(props.guestPriceCents))} للفرد` : `I’m staying at Villa Layla · guest price ${show(Number(props.guestPriceCents))} per person`)
            : (ar ? 'أنا نازل في فيلا ليلى · ادفع اللي تحبه' : 'I’m staying at Villa Layla · pay what you want')}</span>
        </label>
        )}
        {communityMode !== 'none' && communityName && (
        <label className="evb-check">
          <input
            type="checkbox"
            name="communityGuest"
            checked={communityGuest}
            onChange={(e) => {
              setCommunityGuest(e.target.checked);
              if (e.target.checked) setHotelGuest(false);
            }}
          />
          <span>{communityMode === 'free'
            ? (ar ? `أنا مع ${communityName} · مجاني` : `I’m with ${communityName} · free`)
            : communityMode === 'percent'
            ? (ar ? `أنا مع ${communityName} · خصم ${props.communityPct}%: ${show(Number(props.communityPriceCents))} للفرد` : `I’m with ${communityName} · ${props.communityPct}% off: ${show(Number(props.communityPriceCents))} per person`)
            : communityMode === 'fixed'
            ? (ar ? `أنا مع ${communityName} · السعر ${show(Number(props.communityPriceCents))} للفرد` : `I’m with ${communityName} · price ${show(Number(props.communityPriceCents))} per person`)
            : (ar ? `أنا مع ${communityName} · ادفع اللي تحبه` : `I’m with ${communityName} · pay what you want`)}</span>
        </label>
        )}
        {pwywMode && (
          <div className="evb-pwyw">
            <p className="evb-pwyw-msg">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.1 5.2 3 1.6-1.9 3.1-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" /></svg>
              <span>{ar
                ? <>استمتع بالإيفنت، ولو عجبك ادعمنا باللي تحس إنه مناسب.<br />مساهمتك بتساعدنا نفضل نعمل لحظات حلوة زي دي.</>
                : <>Enjoy the event, and if you love it, support us with whatever feels right.<br />Your contribution helps us keep creating more moments like this!</>}</span>
            </p>
            <label htmlFor="evb-pwyw">{ar ? `حابب تدفع كام للتذاكر؟ (${n === 1 ? 'لفرد واحد' : `عددكم ${n}`})` : `How much would you like to pay for the tickets? (${n} ${n === 1 ? 'person' : 'people'})`}</label>
            <div className="evb-pwyw-in">
              <input id="evb-pwyw" name="pwyw" required inputMode="numeric" pattern="[0-9٠-٩,\s]{1,9}" maxLength={9} dir="ltr" placeholder="0" value={pwywStr} onChange={(e) => setPwywStr(e.target.value)} />
              <span>{ar ? (currency === 'EGP' ? 'ج.م' : currency) : currency}</span>
            </div>
            <p className="evb-fine">{hotelGuest
              ? (ar ? 'المبلغ للتذاكر كلها وبتدفعه في الفيلا. بنتأكد إنك نازل عندنا بالاسم والرقم، والعشاء بسعره العادي.' : 'It covers all the tickets and is paid at the villa. We check your stay by name and phone; dinner is at its normal price.')
              : (ar ? `المبلغ للتذاكر كلها وبتدفعه في الفيلا. بنتأكد إنك تابع لـ ${communityName || 'الكوميونيتي'}، والعشاء بسعره العادي.` : `It covers all the tickets and is paid at the villa. We verify your affiliation with ${communityName || 'community'}; dinner is at its normal price.`)}</p>
          </div>
        )}
        {dinnerCents != null && dinnerCents > 0 && dinnerOff === 'unavailable' && (
          <div className="evb-addon off" aria-disabled="true">
            <input type="checkbox" disabled aria-label={ar ? 'العشا' : 'Dinner'} />
            <span className="evb-addon-t"><b>{ar ? 'العشا' : 'Dinner'}</b><small>{ar ? 'مش متاح في اليوم ده' : 'Not available on this day'}</small></span>
          </div>
        )}
        {dinnerCents != null && dinnerCents > 0 && !dinnerOff && (
          <label className={`evb-addon ${dinner ? 'on' : ''}`}>
            <input type="checkbox" name="dinner" checked={dinner} onChange={(e) => toggleDinner(e.target.checked)} />
            <span className="evb-addon-t">
              <b>{dayMeal ? (ar ? `أضف عشاء اليوم: ${dayMeal.title.ar || dayMeal.title.en}` : `Add tonight’s dinner: ${dayMeal.title.en || dayMeal.title.ar}`) : (ar ? 'أضف العشاء' : 'Add dinner')}</b>
            </span>
            <span className="evb-addon-p num" dir="ltr">+{show(dinnerCents)}</span>
          </label>
        )}
        {/* Linked events that don't happen on the chosen day (or are full): shown greyed with their own days. */}
        {addons.filter((a) => !dayAddons.includes(a) && a.id !== pairAddonId).map((a) => (
          <div key={a.id} className="evb-addon off" aria-disabled="true">
            <input type="checkbox" disabled aria-label={a.title} />
            <span className="evb-addon-t"><b>{ar ? `${a.title}` : a.title}</b>
              <small>{!date ? (ar ? 'اختار اليوم الأول' : 'Pick a day first') : date in a.left ? (ar ? 'كامل العدد في اليوم ده' : 'Full on this day') : (ar ? `مش في اليوم ده · ${a.when ?? ''}` : `Not on this day · ${a.when ?? ''}`)}{a.next && !(date in a.left) ? (ar ? ` · أقرب ميعاد ${a.next}` : ` · next ${a.next}`) : ''}</small></span>
            {a.href && <a className="evb-addon-link" href={a.href} target="_blank" rel="noopener noreferrer">{ar ? 'التفاصيل والصور ↗' : 'Details & photos ↗'}</a>}
          </div>
        ))}
        {/* The breakfast picked with the picture cards: a short line here (with how to change it) and the form fields. */}
        {pairAddonId && (() => {
          const a = addons.find((x) => x.id === pairAddonId);
          if (!a) return null;
          const on = addonId === a.id && dayAddons.includes(a);
          const optLabel = (a as any).options?.find((o: any) => o.key === addonOpt)?.label as string | undefined;
          const each = hotelGuest && a.guestMode !== 'none' && a.guestPriceCents != null ? a.guestPriceCents : a.priceCents;
          return (
            <div className={`evb-addon ${on ? 'on' : ''} ${dayAddons.includes(a) ? '' : 'off'}`}>
              {on && <input type="hidden" name="addon" value={a.id} />}
              {on && addonOpt && <input type="hidden" name="addonOption" value={addonOpt} />}
              <span className="evb-addon-t">
                <b>{on ? (ar ? `+ ${optLabel ?? a.title} نفس اليوم` : `+ ${optLabel ?? a.title} the same day`) : (ar ? `فطار نفس اليوم: اختاره من الصور فوق` : `Breakfast the same day: pick it from the photos above`)}</b>
                {!dayAddons.includes(a) && date ? <small>{ar ? 'مش متاح في اليوم ده' : 'Not available on this day'}</small> : on ? <small>{ar ? 'اضغط على الصورة تاني عشان تشيله' : 'Click its photo again to remove it'}</small> : null}
              </span>
              {on
                ? <span className="evb-addon-p num" dir="ltr">{hotelGuest && a.guestMode === 'pwyw' ? (ar ? 'ادفع اللي تحبه' : 'pay what you want') : `+${show(each)}`}</span>
                : <a className="evb-addon-link" href="#bfpH" onClick={(e) => { e.preventDefault(); document.getElementById('bfpH')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>{ar ? 'شوف الفطار ↑' : 'See breakfasts ↑'}</a>}
            </div>
          );
        })()}
        {dayAddons.filter((a) => a.id !== pairAddonId).map((a) => (
          <div key={a.id} className={`evb-addon ${addonId === a.id ? 'on' : ''}`}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0, cursor: 'pointer' }}>
              <input type="checkbox" name="addon" value={a.id} checked={addonId === a.id} onChange={(e) => { setAddonId(e.target.checked ? a.id : ''); setAddonOpt((e.target.checked && (a as any).options?.[0]?.key) || ''); }} />
              <span className="evb-addon-t">
                <b>{ar ? `أضف ${a.title} نفس اليوم` : `Add ${a.title} the same day`}</b>
                {a.summary && <small style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.summary}</small>}
                {a.time && <small>{a.time}</small>}
              </span>
            </label>
            {addonId === a.id && (a as any).options && (a as any).options.length > 0 && (
              <div style={{ width: '100%', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                <span style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px', color: 'var(--color-primary-dark)' }}>
                  {ar ? 'اختار نوع الفطار / الاختيار:' : 'Choose option:'}
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {(a as any).options.map((opt: any) => (
                    <label
                      key={opt.key}
                      className={`evb-opt ${addonOpt === opt.key ? 'on' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '13px', cursor: 'pointer' }}
                    >
                      <input
                        type="radio"
                        name="addonOption"
                        value={opt.key}
                        checked={addonOpt === opt.key}
                        onChange={() => setAddonOpt(opt.key)}
                        style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <span className="evb-addon-p num" dir="ltr">{hotelGuest && a.guestMode === 'pwyw' ? (ar ? 'ادفع اللي تحبه' : 'pay what you want') : `+${show(hotelGuest && a.guestMode !== 'none' && a.guestPriceCents != null ? a.guestPriceCents : a.priceCents)}`}</span>
            {a.href && (
              <a
                className="evb-addon-link"
                href={a.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                {ar ? 'التفاصيل والصور ↗' : 'Details & photos ↗'}
              </a>
            )}
          </div>
        ))}
        {mealOpen && <MealModal ar={ar} meal={dayMeal} day={dayName} priceLabel={dinnerCents ? show(dinnerCents) : null} onClose={closeMeal} />}
      </fieldset>

      <fieldset className="evb-step">
        <legend><span className="evb-n">3</span>{ar ? 'بياناتك' : 'Your details'}</legend>
        <div className="evb-field"><label htmlFor="evb-name">{ar ? 'الاسم بالكامل' : 'Full name'}</label><input id="evb-name" name="fullName" required minLength={2} maxLength={80} autoComplete="name" /></div>
        <div className="evb-field"><label htmlFor="evb-email">{ar ? 'البريد الإلكتروني' : 'Email'}</label><input id="evb-email" name="email" type="email" required autoComplete="email" dir="ltr" /></div>
        <div className="evb-field"><label htmlFor="evb-phone">{ar ? 'رقم الموبايل / واتساب' : 'Mobile / WhatsApp'}</label><input id="evb-phone" name="phone" type="tel" required autoComplete="tel" dir="ltr" placeholder="+20 1xx xxx xxxx" /></div>
        {questions.map((qn) => qn.type === 'text' ? (
          <div className="evb-field" key={qn.id}><label htmlFor={'evq-' + qn.id}>{qn.label}{!qn.required && (ar ? ' (اختياري)' : ' (optional)')}</label>
            <input id={'evq-' + qn.id} name={'a_' + qn.id} required={qn.required} maxLength={500} /></div>
        ) : (
          <fieldset className="cbx-q evb-q" key={qn.id}>
            <legend>{qn.label}{!qn.required && (ar ? ' (اختياري)' : ' (optional)')}{qn.type === 'multi' && <small>{ar ? ' · اختار أكتر من واحد' : ' · choose any'}</small>}</legend>
            {qn.options.map((o, k) => (
              <label key={k} className="cbx-opt"><input type={qn.type === 'multi' ? 'checkbox' : 'radio'} name={'a_' + qn.id} value={o.value} required={qn.type === 'choice' && qn.required} /> <span>{o.label}</span></label>
            ))}
          </fieldset>
        ))}
        {n > 1 && (
          <div className="evb-people">
            <p className="evb-fine"><b>{ar ? 'باقي الأفراد' : 'The other people'}</b> · {ar ? 'اكتب اسم ورقم كل واحد جاي معاك.' : 'Write the name and phone of each person coming with you.'}</p>
            {Array.from({ length: n - 1 }, (_, i) => (
              <div key={i} className="evb-person">
                <span className="evb-person-n">{i + 2}</span>
                <input name={`att_name_${i + 1}`} required minLength={2} maxLength={80} autoComplete="off" placeholder={ar ? 'الاسم' : 'Name'} aria-label={(ar ? 'اسم الفرد ' : 'Name of person ') + (i + 2)} />
                <input name={`att_phone_${i + 1}`} type="tel" required minLength={6} maxLength={30} autoComplete="off" dir="ltr" placeholder={ar ? 'رقم الموبايل' : 'Phone'} aria-label={(ar ? 'رقم الفرد ' : 'Phone of person ') + (i + 2)} />
              </div>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="evb-step">
        <legend><span className="evb-n">4</span>{ar ? 'الدفع' : 'Payment'}</legend>
        {depositCents != null && depositCents > 0 && (shownMethods.includes('instapay') || shownMethods.includes('vodafone_cash')) && (
          <p className="evb-fine">{ar ? `مع InstaPay تدفع عربون ${show(depositCents)} للتذكرة الآن، والباقي في الفيلا يوم الإيفنت.` : `With InstaPay you send a deposit of ${show(depositCents)} per ticket now, and pay the rest at the villa on the day.`}</p>
        )}
        {shownMethods.length === 0 && <p className="evb-fine">{ar ? 'الدفع أونلاين مش متاح دلوقتي. لو نازل في الفيلا علّم «أنا نازل في فيلا ليلى»، أو كلمنا على واتساب.' : 'Online payment isn’t available right now. If you are staying at the villa, tick “I’m staying at Villa Layla”, or message us on WhatsApp.'}</p>}
        <div className="evb-pay" role="radiogroup">
          {shownMethods.map((m) => (
            <label key={m} className={`evb-method ${method === m ? 'on' : ''}`}>
              <input type="radio" name="payMethod" value={m} checked={method === m} onChange={() => setMethod(m)} />
              <span className="ic">{M[m].icon}</span>
              <span><b>{M[m].t}</b><small>{M[m].d}</small></span>
            </label>
          ))}
        </div>
        {(method === 'instapay' || method === 'vodafone_cash') && (
          <div className="evb-wallet">
            {deposit != null && deposit < total && <p className="evb-fine"><b>{ar ? 'عربون فقط' : 'Deposit only'}</b>: {show(deposit)} · {ar ? 'الباقي' : 'the rest'} {show(total - deposit)} {ar ? 'تدفعه في الفيلا' : 'is paid at the villa'}.</p>}
            {(() => {
              // The booking waits for the money (visitor at a fixed price): the account, the amount and the receipt.
              // Villa / community guests and free / pay-what-you-want bookings pay at the villa, so only the account is shown.
              const awaits = !hotelGuest && !communityAtVilla && visitorMode === 'fixed' && total > 0;
              const w = props.wallets?.instapay;
              return (
                <InstapayCard ar={ar} amount={fmt(deposit ?? (total + (pwyw ?? 0)), currency, ar)}
                  address={w?.address ?? ''} phone={w?.phone ?? ''} name={w?.name ?? ''} link={w?.link ?? ''} to={props.instapayTo ?? undefined} upload={awaits} uploadRequired={awaits} />
              );
            })()}
          </div>
        )}
      </fieldset>

      <div className="evb-sum">
        <div>
          {/* Line by line: tickets, dinner, total (the server computes the same: (ticket + dinner) × people). */}
          {chosen && <small>{chosen.label} · {n} {ar ? (n === 1 ? 'فرد' : 'أفراد') : n === 1 ? 'person' : 'people'}</small>}
          <ul className="evb-lines">
            <li>
              <span>
                {ar ? 'التذاكر' : 'Tickets'}
                {option && options.find((o) => o.key === option) ? <small className="evb-opt-tag"> ({options.find((o) => o.key === option)?.label})</small> : null}
                {!pwywMode && <small> {ar ? `(${n} ${n === 1 ? 'فرد' : 'أفراد'})` : `${n} × ${show(unit)}`}</small>}
              </span>
              <b className={pwywMode && pwyw == null ? '' : 'num'} dir={(pwywMode && pwyw == null) || ar ? undefined : 'ltr'}>{pwywMode ? (pwyw != null ? show(pwyw) : (ar ? 'ادفع اللي تحبه' : 'Pay what you want')) : show(unit * n)}</b>
            </li>
            {addon && (
              <li>
                <span>{addon.title}{addonEach > 0 && <small> {ar ? `(${n} ${n === 1 ? 'فرد' : 'أفراد'})` : `${n} × ${show(addonEach)}`}</small>}</span>
                {addonEach > 0 ? <b className="num" dir={ar ? undefined : 'ltr'}>{show(addonEach * n)}</b> : <b>{ar ? 'ادفع اللي تحبه' : 'Pay what you want'}</b>}
              </li>
            )}
            {dinnerEach > 0 && (
              <li>
                <span>{ar ? 'العشاء' : 'Dinner'}<small> {ar ? `(${n} ${n === 1 ? 'فرد' : 'أفراد'})` : `${n} × ${show(dinnerEach)}`}</small></span>
                <b className="num" dir={ar ? undefined : 'ltr'}>{show(dinnerEach * n)}</b>
              </li>
            )}
          </ul>
          <div className="evb-total">
            <span>{ar ? 'الإجمالي' : 'Total'}</span>
            {pwywMode && pwyw == null
              ? <b>{dinnerEach > 0 ? <><span className="num" dir={ar ? undefined : 'ltr'}>{show(total)}</span> {ar ? '+ اللي تحبه' : '+ what you want'}</> : (ar ? 'ادفع اللي تحبه' : 'Pay what you want')}</b>
              : <b className="num" dir={ar ? undefined : 'ltr'}>{show(grand)}</b>}
          </div>
          {foreign && !(pwywMode && pwyw == null) && <small className="evb-egp">{ar ? `بيتدفع بالجنيه المصري: ${fmt(grand, currency, ar)}` : `Charged in Egyptian pounds: ${fmt(grand, currency, ar)}`}</small>}
          {deposit != null && deposit < total && <small>{ar ? `الآن ${show(deposit)} · في الفيلا ${show(total - deposit)}` : `Now ${show(deposit)} · at the villa ${show(total - deposit)}`}</small>}
        </div>
        {formErr && <p role="alert" className="form-msg evb-err">{formErr}</p>}
        <Submit
          label={!shownMethods.length ? (ar ? 'احجز عن طريق واتساب' : 'Book on WhatsApp')
            : method === 'paymob' ? (ar ? 'ادفع واحصل على التذكرة' : 'Pay & get ticket')
            : method === 'instapay' ? (ar ? 'احجز وابعت الإيصال' : 'Book & send the receipt')
            : (ar ? 'أكّد الحجز' : 'Confirm booking')}
          busy={!shownMethods.length ? (ar ? 'جارٍ تحويلك لواتساب…' : 'Opening WhatsApp…') : (ar ? 'بنسجّل حجزك…' : 'Booking…')}
          loading={submitting}
        />
      </div>
      {/* What happens next: the ticket with its QR opens right away (WhatsApp only when no payment can be offered). */}
      <p className="evb-fine evb-wa-note">
        {!shownMethods.length
          ? (ar ? 'هتتحول لواتساب الفيلا والرسالة جاهزة ببياناتك، اضغط إرسال فقط.' : 'You are taken to the villa’s WhatsApp with a ready message: just press send.')
          : method === 'instapay'
            ? (ar ? 'بعد الحجز تفتحلك تذكرتك بالكيو آر على طول، وبنأكدها أول ما نراجع الإيصال.' : 'Your ticket with its QR opens right after booking; we confirm it as soon as the receipt is checked.')
            : (ar ? 'بعد الحجز تفتحلك تذكرتك بالكيو آر على طول، اعرضها على الباب.' : 'Your ticket with its QR opens right after booking: show it at the door.')}
      </p>
      <p className="evb-fine">{ar ? 'بالحجز توافق على سياسات فيلا ليلى. لو عندك سؤال كلمنا على واتساب ' : 'By booking you agree to Villa Layla’s policies. Questions? WhatsApp us on '}<bdi dir="ltr">+20 104 055 1515</bdi>.</p>
    </form>
  );
}
