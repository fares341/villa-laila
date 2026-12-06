'use client';

import React, { useState, useEffect } from 'react';
import type { DayMenu } from '@/services/weekly-menu';

const t = (x: { ar?: string; en?: string } | undefined, ar: boolean) => (ar ? x?.ar || x?.en : x?.en || x?.ar) || '';

/**
 * The villa's two breakfasts (the same every day), side by side in the gold menu frame: each photo shown whole,
 * its name and a few points about it. Clicking either breakfast selects it in the booking form!
 */
export function BreakfastPair({ ar, meals, priceLabel, guestPriceLabel, optionKeys = [], addonId = null, naByDate = {}, initialDate = null }: {
  ar: boolean; meals: DayMenu[]; priceLabel?: string | null; guestPriceLabel?: string | null;
  /** The booking choice behind each card. */
  optionKeys?: string[];
  /** Date → choices not available that day (shown as an empty plate, can't be chosen). */
  naByDate?: Record<string, string[]>;
  initialDate?: string | null;
  /** Set when the breakfast is a same-day add-on of another event (e.g. Pool Day): a card adds it, a 2nd click removes it. */
  addonId?: string | null;
}) {
  const isAddon = !!addonId;
  const [day, setDay] = useState<string | null>(initialDate);
  useEffect(() => {
    const onDate = (e: any) => setDay(e.detail?.date ?? null);
    window.addEventListener('vl:date-changed', onDate);
    return () => window.removeEventListener('vl:date-changed', onDate);
  }, []);
  const offIdx = (i: number) => !!day && (naByDate[day] ?? []).includes(optionKeys[i]);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(isAddon ? null : 0);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.index != null) setSelectedIdx(e.detail.index);
    };
    const onAddon = (e: any) => {
      if (e.detail?.id !== addonId) return;
      const i = e.detail?.key ? optionKeys.indexOf(e.detail.key) : -1;
      setSelectedIdx(e.detail?.on ? (i >= 0 ? i : 0) : null);
    };
    if (isAddon) window.addEventListener('vl:addon-changed', onAddon);
    else window.addEventListener('vl:option-changed', handler);
    return () => { window.removeEventListener('vl:option-changed', handler); window.removeEventListener('vl:addon-changed', onAddon); };
  }, [isAddon, addonId, optionKeys]);

  const selectMeal = (i: number) => {
    if (offIdx(i)) return;
    if (isAddon) {
      const off = selectedIdx === i;
      setSelectedIdx(off ? null : i);
      window.dispatchEvent(new CustomEvent('vl:choose-addon', { detail: { id: addonId, key: off ? null : optionKeys[i] ?? null } }));
      document.getElementById('book')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setSelectedIdx(i);
    window.dispatchEvent(new CustomEvent('vl:choose-option', { detail: { index: i } }));
  };

  if (!meals.length) return null;
  return (
    <section className="evmeal bfp" aria-labelledby="bfpH" dir={ar ? 'rtl' : 'ltr'}>
      <p className="evmeal-k bfp-k" id="bfpH">
        {isAddon
          ? (ar ? 'ضيف فطار نفس اليوم (اضغط على الفطار تختاره، واضغط تاني تشيله)' : 'Add breakfast the same day (click one to add it, again to remove)')
          : ar ? (meals.length > 1 ? 'اختار فطارك (اضغط على الفطار لتحديده)' : 'الفطار') : meals.length > 1 ? 'Choose your breakfast (click to select)' : 'Breakfast'}
      </p>
      <div className={`bfp-grid n${meals.length}`}>
        {meals.map((m, i) => {
          const title = t(m.title, ar);
          const pts = t(m.description, ar).split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
          const dishes = m.dishes.map((x) => t(x, ar)).filter(Boolean);
          const off = offIdx(i);
          const isSelected = selectedIdx === i && !off;
          // Not available on the chosen day: an empty plate in place of the meal, and it can't be chosen.
          const img = off ? '/photos/empty-plate.jpg' : m.img;
          return (
            <figure
              key={i}
              onClick={() => selectMeal(i)}
              aria-disabled={off || undefined}
              className={`bfp-item transition ${off ? 'bfp-off' : isSelected ? 'bfp-selected ring-2 ring-amber-600 shadow-md' : 'hover:opacity-95'}`}
              style={{ cursor: off ? 'not-allowed' : 'pointer' }}
              title={off ? (ar ? 'مش متاح في اليوم ده' : 'Not available on this day') : ar ? `اختر ${title}` : `Select ${title}`}
            >
              <div className="bfp-photo" style={img ? ({ ['--bg' as string]: `url("${img}")` } as React.CSSProperties) : undefined}>
                {img ? <img src={img} alt={off ? (ar ? 'طبق فاضي' : 'Empty plate') : title} loading="lazy" decoding="async" /> : <span aria-hidden />}
                {off && <span className="bfp-na">{ar ? 'مش متاح في اليوم ده' : 'Not available on this day'}</span>}
              </div>
              <figcaption>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <h3>{title}</h3>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${off ? 'bg-slate-200 text-slate-600' : isSelected ? 'bg-amber-600 text-white' : 'bg-cocoa-100 text-cocoa-700'}`}>
                    {off ? (ar ? 'مش متاح' : 'Not available') : isSelected ? (ar ? (isAddon ? '✓ اتضاف' : '✓ محدد') : (isAddon ? '✓ Added' : '✓ Selected')) : (ar ? (isAddon ? '+ ضيف' : 'اختر') : (isAddon ? '+ Add' : 'Select'))}
                  </span>
                </div>
                {pts.length > 0
                  ? <ul className="evmeal-pts">{pts.map((x, k) => <li key={k}>{x}</li>)}</ul>
                  : dishes.length > 0 && <p className="evmeal-desc">{dishes.join(' · ')}</p>}
                {priceLabel && (
                  <p className="evmeal-price" style={{ marginTop: '8px', fontSize: '13px', fontWeight: 600 }}>
                    <span>{isAddon ? `+${priceLabel}` : priceLabel}{isAddon ? (ar ? ' للفرد' : ' per person') : ''}</span>
                    {guestPriceLabel && (
                      <span style={{ display: 'block', fontSize: '12px', fontWeight: 500, color: 'var(--color-gold-hover)' }}>
                        {ar ? `للنزلاء: ${guestPriceLabel}` : `Guests: ${guestPriceLabel}`}
                      </span>
                    )}
                  </p>
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
