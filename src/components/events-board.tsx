'use client';

import React, { useMemo, useState } from 'react';
import type { EventsBoard as Board, DailyIcon } from '@/services/events-board';
import { WaGroup } from './wa-group';

const IC: Record<DailyIcon, React.ReactNode> = {
  pool: <path d="M2 8c2 0 2-1.5 4-1.5S8 8 10 8s2-1.5 4-1.5S16 8 18 8s2-1.5 4-1.5M2 13c2 0 2-1.5 4-1.5S8 13 10 13s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 18c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />,
  breakfast: <path d="M4 10h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3c-.6.8-.6 1.7 0 2.5M12 3c-.6.8-.6 1.7 0 2.5" />,
  dinner: <path d="M6 3v7a2 2 0 0 0 2 2v9M10 3v7a2 2 0 0 1-2 2M8 3v6M17 21V3c-2 1-3 3.5-3 7 0 1.5.8 2.5 3 2.5" />,
  star: <path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z" />,
};
const Arrow = () => <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

const pad = (n: number) => String(n).padStart(2, '0');
const ym = (d: string) => d.slice(0, 7);
const addMonth = (m: string, k: number) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + k, 1)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`; };

/** «Daily Experiences» (always on top) and the «Events Calendar»: a month with dots, tap a day to see its events. */
export function EventsBoard({ lang, board, heading = 'h2', id = 'events', community }: { lang: string; board: Board; heading?: 'h1' | 'h2'; id?: string; community?: string | null }) {
  const ar = lang === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const H = heading;
  const loc = ar ? 'ar-EG-u-nu-latn' : 'en-GB';
  const byDay = useMemo(() => {
    const m = new Map<string, Board['items']>();
    for (const it of board.items) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [board.items]);
  const first = board.items.find((i) => i.date >= board.today)?.date ?? board.today;
  const [sel, setSel] = useState(first);
  const [month, setMonth] = useState(ym(first));
  const minM = ym(board.today);
  const maxM = board.items.length ? ym(board.items[board.items.length - 1].date) : minM;
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc, { ...o, timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  // Weeks start on Monday in English and on Saturday in Arabic.
  const startDow = ar ? 6 : 1;
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() - startDow + 7) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`)];
  // Short day names that fit seven across on a phone.
  const AR_DAYS = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
  const heads = Array.from({ length: 7 }, (_, i) => (ar ? AR_DAYS[(startDow + i) % 7] : new Intl.DateTimeFormat(loc, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + ((startDow + i) % 7))))));
  const list = byDay.get(sel) ?? [];
  const next = board.items.find((i) => i.date > sel);
  const pick = (d: string) => { setSel(d); if (ym(d) !== month) setMonth(ym(d)); };
  const changeMonth = (k: number) => {
    const nextM = addMonth(month, k);
    setMonth(nextM);
    const inMonth = board.items.find((i) => ym(i.date) === nextM && i.date >= board.today);
    if (inMonth) setSel(inMonth.date);
    else setSel(nextM === ym(board.today) ? board.today : `${nextM}-01`);
  };

  return (
    <section className="sec eb" id={id} aria-labelledby={`${id}-daily`}>
      <div className="wrap">
        {board.daily.length > 0 && (
          <>
            <div className="eb-head"><H id={`${id}-daily`}>{L('Daily Experiences', 'تجارب كل يوم')}</H><p>{L('Relax, enjoy and be part of our community — every day.', 'استرخي واستمتع وخليك جزء من مجتمعنا — كل يوم.')}</p></div>
            <div className="eb-daily">
              {board.daily.map((d) => (
                <a key={d.slug} href={d.href} className="eb-dcard">
                  <span className="eb-dimg">{d.image && <img src={d.image} alt="" loading="lazy" />}</span>
                  <span className="eb-dbody">
                    <svg className="eb-dic" viewBox="0 0 24 24" aria-hidden>{IC[d.icon]}</svg>
                    <span className="eb-dtxt">
                      <b>{d.title}</b>
                      <small>{d.schedule} · <span dir={ar ? "rtl" : "ltr"}>{d.time}</span></small>
                      <div className="eb-dprices">
                        <span className="eb-dp-vis">
                          <small>{ar ? 'لغير النزلاء: ' : 'Visitors: '}</small>
                          <b>{d.price}</b>
                        </span>
                        <span className="eb-dp-sep">·</span>
                        <span className="eb-dp-gst">
                          <small>{ar ? 'للنزلاء: ' : 'Guests: '}</small>
                          <b>{d.guestPrice || d.price}</b>
                        </span>
                        {d.note && <><span className="eb-dp-sep">·</span><span className="eb-dp-com">{d.note}</span></>}
                      </div>
                    </span>
                    <span className="eb-go"><Arrow /></span>
                  </span>
                </a>
              ))}
            </div>
          </>
        )}

        <div className="eb-head eb-head2"><H>{L('Events Calendar', 'تقويم الفعاليات')}</H><p>{L('Discover what’s happening at Villa Layla.', 'اعرف إيه اللي بيحصل في فيلا ليلى.')}</p></div>
        <div className="eb-cal">
          <div className="eb-month">
            <div className="eb-mhead">
              <button type="button" onClick={() => changeMonth(-1)} disabled={month <= minM} aria-label={L('Previous month', 'الشهر اللي فات')}>‹</button>
              <b aria-live="polite">{new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)))}</b>
              <button type="button" onClick={() => changeMonth(1)} disabled={month >= maxM} aria-label={L('Next month', 'الشهر الجاي')}>›</button>
            </div>
            <div className="eb-grid" role="grid">
              {heads.map((h) => <span key={h} className="eb-dow">{h}</span>)}
              {cells.map((d, i) => {
                if (!d) return <span key={'e' + i} />;
                const its = byDay.get(d) ?? [];
                const kinds = Array.from(new Set(its.map((x) => x.kind)));
                const past = d < board.today;
                return (
                  <button key={d} type="button" disabled={past} aria-pressed={d === sel}
                    aria-label={`${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}${its.length ? ` · ${its.length} ${L(its.length === 1 ? 'event' : 'events', 'فعالية')}` : ''}`}
                    className={`eb-day ${d === sel ? 'on' : ''} ${d === board.today ? 'today' : ''} ${its.length ? 'has' : ''}`} onClick={() => setSel(d)}>
                    <span>{Number(d.slice(8))}</span>
                    <i>{kinds.map((k) => <em key={k} className={`k-${k}`} />)}</i>
                  </button>
                );
              })}
            </div>
            <div className="eb-legend">
              <span><em className="k-event" />{L('Events', 'فعاليات')}</span>
              <span><em className="k-weekly" />{L('Weekly', 'كل أسبوع')}</span>
              <span><em className="k-collab" />{L('Collaborations', 'تعاون')}</span>
            </div>
          </div>

          <div className="eb-dayp" aria-live="polite">
            <h3>{fmt(sel, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            {list.length === 0 ? (
              <div className="eb-none">
                <p>{L('Nothing planned on this day — the daily experiences above are on.', 'مفيش فعاليات اليوم ده — بس تجارب كل يوم اللي فوق شغّالة.')}</p>
                {next && <button type="button" className="eb-link" onClick={() => pick(next.date)}>{L('Next', 'الجاية')}: {next.title} · {fmt(next.date, { weekday: 'short', day: 'numeric', month: 'short' })} →</button>}
              </div>
            ) : (
              // The chosen day's events, as big cards like «Daily Experiences»: photo, name, time and price.
              <div className={`eb-dlist n${Math.min(list.length, 3)}`}>
                {list.map((it, i) => it.soon ? (
                  <div key={i} className="eb-dcard eb-cs" aria-label={it.title}>
                    <span className="eb-dimg">
                      {it.image && <img src={it.image} alt="" loading="lazy" />}
                      <span className="ev-cs-badge">{it.title}</span>
                    </span>
                  </div>
                ) : (
                  <a key={i} href={it.href} className={`eb-dcard ${it.soldOut ? 'sold' : ''}`}>
                    <span className="eb-dimg">
                      {it.image && <img src={it.image} alt="" loading="lazy" />}
                      {it.kind === 'collab' && <span className="eb-dtag">✦ {L('Collaboration', 'تعاون')}</span>}
                      {it.soldOut && <span className="eb-dtag sold">{L('Sold out', 'نفدت')}</span>}
                    </span>
                    <span className="eb-dbody">
                      <svg className="eb-dic" viewBox="0 0 24 24" aria-hidden>{IC[it.icon]}</svg>
                      <span className="eb-dtxt">
                        <b>{it.title}</b>
                        <small>{it.kind === 'collab' && it.partner ? it.partner : ''}{it.kind === 'collab' && it.partner && it.time ? ' · ' : ''}{it.time && <span dir={ar ? 'rtl' : 'ltr'}>{it.time}</span>}</small>
                        <span className="eb-dprices">
                          <span className="eb-dp-vis"><small>{ar ? 'لغير النزلاء: ' : 'Visitors: '}</small><b>{it.price}</b></span>
                          {it.guestPrice && <><span className="eb-dp-sep">·</span><span className="eb-dp-gst"><small>{ar ? 'للنزلاء: ' : 'Guests: '}</small><b>{it.guestPrice}</b></span></>}
                          {it.note && <><span className="eb-dp-sep">·</span><span className="eb-dp-com">{it.note}</span></>}
                        </span>
                      </span>
                      <span className="eb-go"><Arrow /></span>
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
        {community && <div className="eb-wa"><WaGroup href={community} lang={lang} variant="head" /></div>}
      </div>
    </section>
  );
}
