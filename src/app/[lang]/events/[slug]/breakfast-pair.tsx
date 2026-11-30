'use client';

import React, { useState, useEffect } from 'react';
import type { DayMenu } from '@/services/weekly-menu';

const t = (x: { ar?: string; en?: string } | undefined, ar: boolean) => (ar ? x?.ar || x?.en : x?.en || x?.ar) || '';

/**
 * The villa's two breakfasts (the same every day), side by side in the gold menu frame: each photo shown whole,
 * its name and a few points about it. Clicking either breakfast selects it in the booking form!
 */
export function BreakfastPair({ ar, meals, priceLabel, guestPriceLabel }: { ar: boolean; meals: DayMenu[]; priceLabel?: string | null; guestPriceLabel?: string | null }) {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.index != null) setSelectedIdx(e.detail.index);
    };
    window.addEventListener('vl:option-changed', handler);
    return () => window.removeEventListener('vl:option-changed', handler);
  }, []);

  const selectMeal = (i: number) => {
    setSelectedIdx(i);
    window.dispatchEvent(new CustomEvent('vl:choose-option', { detail: { index: i } }));
  };

  if (!meals.length) return null;
  return (
    <section className="evmeal bfp" aria-labelledby="bfpH" dir={ar ? 'rtl' : 'ltr'}>
      <p className="evmeal-k bfp-k" id="bfpH">
        {ar ? (meals.length > 1 ? 'اختار فطارك (اضغط على الفطار لتحديده)' : 'الفطار') : meals.length > 1 ? 'Choose your breakfast (click to select)' : 'Breakfast'}
      </p>
      <div className={`bfp-grid n${meals.length}`}>
        {meals.map((m, i) => {
          const title = t(m.title, ar);
          const pts = t(m.description, ar).split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
          const dishes = m.dishes.map((x) => t(x, ar)).filter(Boolean);
          const isSelected = selectedIdx === i;
          return (
            <figure
              key={i}
              onClick={() => selectMeal(i)}
              className={`bfp-item transition ${isSelected ? 'bfp-selected ring-2 ring-amber-600 shadow-md' : 'hover:opacity-95'}`}
              style={{ cursor: 'pointer' }}
              title={ar ? `اختر ${title}` : `Select ${title}`}
            >
              <div className="bfp-photo" style={m.img ? ({ ['--bg' as string]: `url("${m.img}")` } as React.CSSProperties) : undefined}>
                {m.img ? <img src={m.img} alt={title} loading="lazy" decoding="async" /> : <span aria-hidden />}
              </div>
              <figcaption>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <h3>{title}</h3>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${isSelected ? 'bg-amber-600 text-white' : 'bg-cocoa-100 text-cocoa-700'}`}>
                    {isSelected ? (ar ? '✓ محدد' : '✓ Selected') : (ar ? 'اختر' : 'Select')}
                  </span>
                </div>
                {pts.length > 0
                  ? <ul className="evmeal-pts">{pts.map((x, k) => <li key={k}>{x}</li>)}</ul>
                  : dishes.length > 0 && <p className="evmeal-desc">{dishes.join(' · ')}</p>}
                {priceLabel && (
                  <p className="evmeal-price" style={{ marginTop: '8px', fontSize: '13px', fontWeight: 600 }}>
                    <span>{priceLabel}</span>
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
