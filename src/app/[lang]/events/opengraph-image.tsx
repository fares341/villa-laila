import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { eventsBoard } from '@/services/events-board';

/**
 * The picture WhatsApp / Facebook / X show for the events link (/en/events, /ar/events): this month's calendar with
 * the event days marked, and the next events with their day and time. Drawn from the live events, so it follows them.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Villa Layla events calendar';

import type { CSSProperties } from 'react';
import sharp from 'sharp';

type Txt = { src: string; w: number; h: number } | string;

/**
 * Arabic text is drawn with sharp (pango + harfbuzz + fribidi: joined letters, right to left, real spaces) and put in
 * the picture as an image; the picture tool itself measures Arabic words unjoined and spaces them wrongly.
 * English stays plain text. Drawn at 2× for sharpness; maxW shrinks a long line to fit.
 */
async function arText(text: string, px: number, color: string, weight: 400 | 800, maxW: number): Promise<Txt> {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const { data, info } = await sharp({ text: { text: `<span foreground="${color}">${esc}</span>`, font: `Almarai ${weight === 800 ? 'Ultra-Bold ' : ''}${px * 2}`, fontfile: path.join(process.cwd(), 'src/og-fonts', weight === 800 ? 'almarai-800.ttf' : 'almarai-400.ttf'), rgba: true, dpi: 72 } })
    .png().toBuffer({ resolveWithObject: true });
  let w = Math.round(info.width / 2), h = Math.round(info.height / 2);
  if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
  return { src: `data:image/png;base64,${data.toString('base64')}`, w, h };
}
function T({ t, style }: { t: Txt; style?: CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return typeof t === 'string' ? <div style={{ display: 'flex', ...style }}>{t}</div> : <div style={{ display: 'flex', ...style }}><img src={t.src} width={t.w} height={t.h} /></div>;
}

const C = { bg: '#FBF7F1', card: '#FFFFFF', ink: '#2F2925', soft: '#76695D', brown: '#4A3222', gold: '#D29A45', goldLight: '#F3E2C3', line: '#EADFCE' };
const font = (f: string) => readFile(path.join(process.cwd(), 'src/og-fonts', f));

export default async function Image({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const ar = lang === 'ar';
  const board = await eventsBoard(ar ? 'ar' : 'en').catch(() => ({ items: [], daily: [], today: new Date().toISOString().slice(0, 10) }));
  const today = board.today;
  const [y, m] = today.split('-').map(Number);
  // This month; from the 22nd on, next month (more of what's coming fits).
  const showNext = Number(today.slice(8, 10)) >= 22;
  const year = showNext && m === 12 ? y + 1 : y, month = showNext ? (m % 12) + 1 : m;
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = first.getUTCDay(); // Sunday first, like the site's calendar
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const eventDays = new Set(board.items.filter((i) => i.date.startsWith(ym)).map((i) => Number(i.date.slice(8, 10))));
  const loc = ar ? 'ar-EG-u-nu-latn' : 'en-GB';
  const monthName = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const wd = ar ? ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const todayDay = ym === today.slice(0, 7) ? Number(today.slice(8, 10)) : -1;
  // The next events (one line each; the same event on several days shows once, with its next day).
  const seen = new Set<string>();
  const next = board.items.filter((i) => i.date >= today && !seen.has(i.title) && seen.add(i.title)).slice(0, 4);
  const dayLabel = (d: string) => new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  const row = ar ? 'row-reverse' : 'row';
  const align = ar ? 'flex-end' : 'flex-start';
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  // Every text of the picture: plain in English, drawn by sharp in Arabic.
  const tx = (text: string, px: number, color: string, weight: 400 | 800, maxW: number): Promise<Txt> => (ar ? arText(text, px, color, weight, maxW) : Promise.resolve(text));
  const [tMonth, tBrand, tTitle, tFoot, tEmpty] = await Promise.all([
    tx(monthName, 34, C.brown, 800, 330), tx(ar ? 'فيلا ليلى · القاهرة' : 'VILLA LAYLA · CAIRO', 24, C.gold, 800, 560),
    tx(ar ? 'تقويم الفعاليات' : 'Events calendar', 58, C.brown, 800, 600), tx(ar ? 'احجز من villalaylahostel.com/events' : 'Book at villalaylahostel.com/events', 22, C.soft, 400, 600),
    tx(ar ? 'فعاليات جديدة قريب' : 'New events coming soon', 28, C.soft, 400, 600),
  ]);
  const rows = await Promise.all(next.map(async (it) => ({
    day: await tx(dayLabel(it.date), 21, C.brown, 800, 230), title: await tx(cut(it.title, ar ? 34 : 30), 25, C.ink, 800, 330), time: it.time ? await tx(it.time, 19, C.soft, 400, 330) : null,
  })));
  const [a8, a4, j4, j8] = await Promise.all([font('almarai-800.ttf'), font('almarai-400.ttf'), font('jakarta-400.ttf'), font('jakarta-800.ttf')]);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: row, background: C.bg, padding: 44, gap: 36, fontFamily: 'Jakarta, Almarai' }}>
        {/* Calendar */}
        <div style={{ display: 'flex', flexDirection: 'column', width: 470, background: C.card, borderRadius: 28, border: `2px solid ${C.line}`, padding: 28 }}>
          <div style={{ display: 'flex', flexDirection: row, justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <T t={tMonth} style={{ fontSize: 34, fontWeight: 800, color: C.brown }} />
            <div style={{ display: 'flex', width: 18, height: 18, borderRadius: 9, background: C.gold }} />
          </div>
          <div style={{ display: 'flex', flexDirection: row }}>
            {wd.map((w, i) => <div key={i} style={{ display: 'flex', width: 59, justifyContent: 'center', fontSize: 20, color: C.soft, fontWeight: 800 }}>{w}</div>)}
          </div>
          {weeks.map((wk, r) => (
            <div key={r} style={{ display: 'flex', flexDirection: row, marginTop: 8 }}>
              {wk.map((d, i) => {
                const on = d != null && eventDays.has(d);
                const isToday = d === todayDay;
                return (
                  <div key={i} style={{ display: 'flex', width: 59, height: 56, alignItems: 'center', justifyContent: 'center' }}>
                    {d != null && (
                      <div style={{ display: 'flex', width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', fontSize: 23, fontWeight: 800,
                        background: on ? C.gold : 'transparent', color: on ? '#FFFFFF' : d < todayDay ? '#C9BFB4' : C.ink, border: isToday ? `3px solid ${C.brown}` : '3px solid transparent' }}>{d}</div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {/* Title + what's coming */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, alignItems: align }}>
          <T t={tBrand} style={{ fontSize: 22, letterSpacing: 3, color: C.gold, fontWeight: 800 }} />
          <T t={tTitle} style={{ fontSize: 58, fontWeight: 800, color: C.brown, marginTop: 6, lineHeight: 1.1 }} />
          <div style={{ display: 'flex', flexDirection: 'column', width: '100%', marginTop: 22, gap: 12 }}>
            {rows.length ? rows.map((it, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: row, alignItems: 'center', gap: 16, background: C.card, border: `2px solid ${C.line}`, borderRadius: 18, padding: '10px 16px' }}>
                <T t={it.day} style={{ minWidth: ar ? 205 : 150, justifyContent: 'center', background: C.goldLight, color: C.brown, borderRadius: 12, padding: '8px 10px', fontSize: 21, fontWeight: 800 }} />
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, alignItems: align }}>
                  <T t={it.title} style={{ fontSize: 25, fontWeight: 800, color: C.ink }} />
                  {it.time && <T t={it.time} style={{ fontSize: 19, color: C.soft, marginTop: ar ? 4 : 0 }} />}
                </div>
              </div>
            )) : <T t={tEmpty} style={{ fontSize: 28, color: C.soft }} />}
          </div>
          <T t={tFoot} style={{ marginTop: 'auto', fontSize: 22, color: C.soft }} />
        </div>
      </div>
    ),
    { ...size, fonts: [
      { name: 'Jakarta', data: j4, weight: 400, style: 'normal' }, { name: 'Jakarta', data: j8, weight: 800, style: 'normal' },
      { name: 'Almarai', data: a4, weight: 400, style: 'normal' }, { name: 'Almarai', data: a8, weight: 800, style: 'normal' },
    ], headers: { 'cache-control': 'public, max-age=600, s-maxage=600' } },
  );
}
