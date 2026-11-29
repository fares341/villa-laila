'use client';

import React, { useState } from 'react';
import { Card, Input, Lbl } from '@/components/dash-ui';

type Loc = { ar?: string; en?: string };
type LocList = { ar?: string[]; en?: string[] };
type Cat = { key: string; label: Loc; min: number; max: number };
type Opt = { key?: string; name: Loc; text?: Loc; duration?: Loc; times: string[] | string; weekdays: number[]; prices: Record<string, string | number>; capacity?: number | string | null; hidden?: boolean };
type Stop = { kind: 'start' | 'stop' | 'end'; name: Loc; minutes?: number | string | null; text?: Loc; admission?: string | null };
type Faq = { q: Loc; a: Loc };
export type TourDraft = Record<string, any> & { age_categories: Cat[]; options: Opt[]; itinerary: Stop[]; faqs: Faq[] };

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const area = Input + ' min-h-[88px]';

/** Two boxes, English and Arabic, for one text. */
function Pair({ label, v, on, rows, max }: { label: string; v: Loc | undefined; on: (x: Loc) => void; rows?: number; max?: number }) {
  const one = (lang: 'en' | 'ar') => rows
    ? <textarea rows={rows} maxLength={max} dir={lang === 'ar' ? 'rtl' : 'ltr'} value={v?.[lang] ?? ''} onChange={(e) => on({ ...v, [lang]: e.target.value })} className={Input} placeholder={lang === 'ar' ? 'بالعربي' : 'In English'} />
    : <input maxLength={max} dir={lang === 'ar' ? 'rtl' : 'ltr'} value={v?.[lang] ?? ''} onChange={(e) => on({ ...v, [lang]: e.target.value })} className={Input} placeholder={lang === 'ar' ? 'بالعربي' : 'In English'} />;
  return <div><Lbl>{label}</Lbl><div className="grid gap-2 sm:grid-cols-2">{one('en')}{one('ar')}</div></div>;
}
/** A list, one item per line, in English and Arabic. */
function Lines({ label, v, on, hint }: { label: string; v: LocList | undefined; on: (x: LocList) => void; hint?: string }) {
  const [raw, setRaw] = useState({ en: (v?.en ?? []).join('\n'), ar: (v?.ar ?? []).join('\n') });
  const set = (lang: 'en' | 'ar', s: string) => { setRaw((r) => ({ ...r, [lang]: s })); on({ ...v, [lang]: s.split('\n').map((x) => x.trim()).filter(Boolean) }); };
  return (
    <div><Lbl>{label}</Lbl>
      <div className="grid gap-2 sm:grid-cols-2">
        <textarea className={area} value={raw.en} onChange={(e) => set('en', e.target.value)} placeholder="In English, one per line" />
        <textarea className={area} dir="rtl" value={raw.ar} onChange={(e) => set('ar', e.target.value)} placeholder="بالعربي، سطر لكل بند" />
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
function Check({ label, v, on, hint }: { label: React.ReactNode; v: boolean; on: (b: boolean) => void; hint?: string }) {
  return <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={!!v} onChange={(e) => on(e.target.checked)} /><span>{label}{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span></label>;
}
const RowBtns = ({ i, n, move, del }: { i: number; n: number; move: (i: number, d: number) => void; del: (i: number) => void }) => (
  <div className="flex gap-1">
    <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-30" aria-label="Move up">↑</button>
    <button type="button" disabled={i === n - 1} onClick={() => move(i, 1)} className="rounded px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-30" aria-label="Move down">↓</button>
    <button type="button" onClick={() => del(i)} className="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50">Remove</button>
  </div>
);

export function TourEditor({ initial, badges, langs, presets }: { initial: TourDraft; badges: Record<string, Loc>; langs: Record<string, Loc>; presets: Cat[] }) {
  const [d, setD] = useState<TourDraft>(initial);
  const set = (k: string, v: unknown) => setD((x) => ({ ...x, [k]: v }));
  const arr = <T,>(k: 'options' | 'itinerary' | 'faqs' | 'age_categories') => ({
    put: (i: number, p: Partial<T>) => setD((x) => ({ ...x, [k]: (x[k] as T[]).map((r, j) => (j === i ? { ...r, ...p } : r)) })),
    del: (i: number) => setD((x) => ({ ...x, [k]: (x[k] as T[]).filter((_, j) => j !== i) })),
    move: (i: number, dir: number) => setD((x) => { const a = [...(x[k] as T[])]; const j = i + dir; if (j < 0 || j >= a.length) return x; [a[i], a[j]] = [a[j], a[i]]; return { ...x, [k]: a }; }),
    add: (r: T) => setD((x) => ({ ...x, [k]: [...(x[k] as T[]), r] })),
  });
  const opts = arr<Opt>('options'), stops = arr<Stop>('itinerary'), faqs = arr<Faq>('faqs'), cats = arr<Cat>('age_categories');
  const toggle = (k: string, v: string) => set(k, (d[k] ?? []).includes(v) ? d[k].filter((x: string) => x !== v) : [...(d[k] ?? []), v]);
  // Prices travel as EGP text; the server turns them into piasters.
  const json = JSON.stringify({ ...d, options: d.options.map((o) => ({ ...o, times: Array.isArray(o.times) ? o.times : String(o.times).split(/[\s,]+/).filter(Boolean) })) });

  return (
    <>
      <input type="hidden" name="tourJson" value={json} />

      <Card title="1 · Title & header">
        <div className="grid gap-3">
          <Pair label="Title *" v={d.title} on={(v) => set('title', v)} max={140} />
          <Pair label="Category (small line above the title, e.g. Day trip from Cairo)" v={d.category} on={(v) => set('category', v)} max={60} />
          <Pair label="Short summary (under the title and on the card)" v={d.summary} on={(v) => set('summary', v)} rows={2} max={300} />
          <div><Lbl>Activity provider</Lbl><input className={Input} value={d.provider ?? ''} onChange={(e) => set('provider', e.target.value)} placeholder="e.g. Villa Layla Tours" maxLength={100} /></div>
          <div><Lbl>Badges</Lbl><div className="flex flex-wrap gap-3">{Object.entries(badges).map(([k, b]) => <Check key={k} label={b.en} v={(d.badges ?? []).includes(k)} on={() => toggle('badges', k)} />)}</div>
            <p className="mt-1 text-xs text-slate-500">Only tick what is true (e.g. «Top rated» once the real reviews show it).</p></div>
          <div className="flex flex-wrap items-end gap-4">
            <Check label={<b>Page is live</b>} v={d.active} on={(b) => set('active', b)} />
            <div className="w-32"><Lbl>Order</Lbl><input type="number" className={Input} value={d.sort_order ?? 0} onChange={(e) => set('sort_order', e.target.value)} /></div>
          </div>
        </div>
      </Card>

      <Card title="2 · About this activity">
        <div className="grid gap-4">
          <div className="rounded-lg border border-cocoa-200 p-3">
            <Check label={<b>Free cancellation</b>} v={d.free_cancel} on={(b) => set('free_cancel', b)} />
            {d.free_cancel && <div className="mt-2 grid gap-2">
              <div className="w-48"><Lbl>Up to how many hours before</Lbl><input type="number" min={0} className={Input} value={d.free_cancel_hours ?? 24} onChange={(e) => set('free_cancel_hours', e.target.value)} /></div>
              <Pair label="Text (optional, else «Cancel up to 24 hours in advance for a full refund»)" v={d.free_cancel_text} on={(v) => set('free_cancel_text', v)} max={300} />
            </div>}
          </div>
          <div className="rounded-lg border border-cocoa-200 p-3">
            <Check label={<b>Reserve now & pay later</b>} v={d.reserve_later} on={(b) => set('reserve_later', b)} hint="Guests can book without paying now and pay at the villa (adds «Pay at the villa»)." />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Lbl>Duration</Lbl><input type="number" step="0.5" min={0} className={Input} value={d.duration_value ?? ''} onChange={(e) => set('duration_value', e.target.value)} placeholder="e.g. 8" /></div>
            <div><Lbl>Unit</Lbl><select className={Input} value={d.duration_unit ?? 'hours'} onChange={(e) => set('duration_unit', e.target.value)}><option value="minutes">Minutes</option><option value="hours">Hours</option><option value="days">Days</option></select></div>
          </div>
          <Pair label="Or a duration in words (used when the number is empty, e.g. 2 days / 1 night)" v={d.duration_text} on={(v) => set('duration_text', v)} max={60} />
          <div><Lbl>Live tour guide languages</Lbl><div className="flex flex-wrap gap-3">{Object.entries(langs).map(([k, l]) => <Check key={k} label={l.en} v={(d.guide_langs ?? []).includes(k)} on={() => toggle('guide_langs', k)} />)}</div></div>
          <div><Lbl>Audio guide languages</Lbl><div className="flex flex-wrap gap-3">{Object.entries(langs).map(([k, l]) => <Check key={k} label={l.en} v={(d.audio_langs ?? []).includes(k)} on={() => toggle('audio_langs', k)} />)}</div></div>
          <Check label="Wheelchair accessible" v={d.wheelchair} on={(b) => set('wheelchair', b)} />
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="sm:col-span-2"><Lbl>Group</Lbl><select className={Input} value={d.group_type ?? 'public'} onChange={(e) => set('group_type', e.target.value)}>
              <option value="public">Shared group</option><option value="small">Small group (limited)</option><option value="private">Private (only your group)</option></select></div>
            {d.group_type === 'small' && <div><Lbl>Max people in the group</Lbl><input type="number" min={2} className={Input} value={d.group_max ?? 10} onChange={(e) => set('group_max', e.target.value)} /></div>}
          </div>
          <Check label="Pickup included" v={d.pickup} on={(b) => set('pickup', b)} />
          {d.pickup && <Pair label="Pickup details" v={d.pickup_text} on={(v) => set('pickup_text', v)} rows={2} max={300} />}
        </div>
      </Card>

      <Card title="3 · Highlights">
        <Lines label="Highlights (3–6 short lines)" v={d.highlights} on={(v) => set('highlights', v)} />
      </Card>

      <Card title="4 · Itinerary">
        <div className="grid gap-3">
          {d.itinerary.length === 0 && <p className="text-sm text-slate-500">No stops yet. Add the start, the stops in order, and the end.</p>}
          {d.itinerary.map((s, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-cocoa-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select className={Input + ' w-40'} value={s.kind} onChange={(e) => stops.put(i, { kind: e.target.value as Stop['kind'] })}><option value="start">Starting point</option><option value="stop">Stop</option><option value="end">End point</option></select>
                <RowBtns i={i} n={d.itinerary.length} move={stops.move} del={stops.del} />
              </div>
              <Pair label="Name" v={s.name} on={(v) => stops.put(i, { name: v })} max={120} />
              {s.kind === 'stop' && <div className="grid gap-2 sm:grid-cols-2">
                <div><Lbl>Time there (minutes)</Lbl><input type="number" min={0} className={Input} value={s.minutes ?? ''} onChange={(e) => stops.put(i, { minutes: e.target.value })} /></div>
                <div><Lbl>Admission ticket</Lbl><select className={Input} value={s.admission ?? ''} onChange={(e) => stops.put(i, { admission: e.target.value || null })}><option value="">Don’t show</option><option value="included">Admission ticket included</option><option value="free">Admission ticket free</option><option value="extra">Admission ticket not included</option></select></div>
              </div>}
              <Pair label="Short description" v={s.text} on={(v) => stops.put(i, { text: v })} rows={2} max={600} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm" onClick={() => stops.add({ kind: d.itinerary.length ? 'stop' : 'start', name: {}, text: {} })}>+ Add a stop</button>
            {!d.itinerary.some((s) => s.kind === 'end') && d.itinerary.length > 0 && <button type="button" className="rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm" onClick={() => stops.add({ kind: 'end', name: { en: 'Villa Layla', ar: 'فيلا ليلى' }, text: {} })}>+ Add the end point</button>}
          </div>
        </div>
      </Card>

      <Card title="5 · Includes & excludes">
        <div className="grid gap-3">
          <Lines label="Includes (shown with a green ✓)" v={d.includes} on={(v) => set('includes', v)} />
          <Lines label="Not included (shown with a red ✕)" v={d.excludes} on={(v) => set('excludes', v)} />
        </div>
      </Card>

      <Card title="6 · Meeting point">
        <div className="grid gap-3">
          <Pair label="Where to meet" v={d.meeting_text} on={(v) => set('meeting_text', v)} rows={2} max={500} />
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Lbl>Latitude</Lbl><input className={Input} inputMode="decimal" dir="ltr" value={d.meeting_lat ?? ''} onChange={(e) => set('meeting_lat', e.target.value)} placeholder="30.0330" /></div>
            <div><Lbl>Longitude</Lbl><input className={Input} inputMode="decimal" dir="ltr" value={d.meeting_lng ?? ''} onChange={(e) => set('meeting_lng', e.target.value)} placeholder="31.2400" /></div>
            <div><Lbl>Or a Google Maps link</Lbl><input className={Input} dir="ltr" value={d.meeting_map_url ?? ''} onChange={(e) => set('meeting_map_url', e.target.value)} placeholder="https://maps.app.goo.gl/…" /></div>
          </div>
          <p className="text-xs text-slate-500">Empty = the villa. The map on the page uses the point, else the link, else the text.</p>
        </div>
      </Card>

      <Card title="7 · Important information">
        <div className="grid gap-3">
          <Lines label="Not suitable for" v={d.not_suitable} on={(v) => set('not_suitable', v)} />
          <Lines label="What to bring" v={d.bring} on={(v) => set('bring', v)} />
          <Lines label="Not allowed" v={d.not_allowed} on={(v) => set('not_allowed', v)} />
          <Lines label="Know before you go" v={d.know_before} on={(v) => set('know_before', v)} />
        </div>
      </Card>

      <Card title="8 · Ages & prices">
        <div className="grid gap-3 text-sm">
          <p className="text-xs text-slate-500">Who can book and their ages. The first one is the main price («From EGP …»). Children and infants need someone from an adult category with them.</p>
          {d.age_categories.map((c, i) => (
            <div key={c.key} className="grid items-end gap-2 rounded-lg border border-cocoa-200 p-2.5 sm:grid-cols-[1fr_1fr_90px_90px_auto]">
              <div><Lbl>Name (EN)</Lbl><input className={Input} value={c.label.en ?? ''} onChange={(e) => cats.put(i, { label: { ...c.label, en: e.target.value } })} /></div>
              <div><Lbl>الاسم</Lbl><input className={Input} dir="rtl" value={c.label.ar ?? ''} onChange={(e) => cats.put(i, { label: { ...c.label, ar: e.target.value } })} /></div>
              <div><Lbl>From age</Lbl><input type="number" min={0} className={Input} value={c.min} onChange={(e) => cats.put(i, { min: Number(e.target.value) })} /></div>
              <div><Lbl>To age</Lbl><input type="number" min={0} className={Input} value={c.max} onChange={(e) => cats.put(i, { max: Number(e.target.value) })} /></div>
              <RowBtns i={i} n={d.age_categories.length} move={cats.move} del={cats.del} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">{presets.filter((p) => !d.age_categories.some((c) => c.key === p.key)).map((p) => (
            <button key={p.key} type="button" className="rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm" onClick={() => cats.add({ ...p })}>+ {p.label.en} ({p.min}–{p.max})</button>))}</div>
        </div>
      </Card>

      <Card title="9 · Tour options (what the guest picks)">
        <div className="grid gap-3">
          {d.options.length === 0 && <p className="text-sm text-slate-500">Add at least one option (e.g. «Shared tour» and «Private tour with pickup»).</p>}
          {d.options.map((o, i) => (
            <div key={i} className={`grid gap-3 rounded-lg border p-3 ${o.hidden ? 'border-dashed border-slate-300 bg-slate-50' : 'border-cocoa-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Check label={o.hidden ? 'Hidden on the website' : 'Shown on the website'} v={!o.hidden} on={(b) => opts.put(i, { hidden: !b })} />
                <RowBtns i={i} n={d.options.length} move={opts.move} del={opts.del} />
              </div>
              <Pair label="Option name" v={o.name} on={(v) => opts.put(i, { name: v })} max={100} />
              <Pair label="What this option includes (short)" v={o.text} on={(v) => opts.put(i, { text: v })} rows={2} max={400} />
              <Pair label="Duration of this option (optional)" v={o.duration} on={(v) => opts.put(i, { duration: v })} max={60} />
              <div><Lbl>Days it runs</Lbl><div className="flex flex-wrap gap-1.5">{WD.map((w, k) => (
                <label key={k} className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-semibold ${o.weekdays.includes(k) ? 'border-cocoa-800 bg-cocoa-800 text-white' : 'border-cocoa-200'}`}>
                  <input type="checkbox" className="sr-only" checked={o.weekdays.includes(k)} onChange={() => opts.put(i, { weekdays: o.weekdays.includes(k) ? o.weekdays.filter((x) => x !== k) : [...o.weekdays, k] })} />{w}</label>))}</div></div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Lbl>Start times (24h, comma between, empty = no time choice)</Lbl><input className={Input} dir="ltr" value={Array.isArray(o.times) ? o.times.join(', ') : o.times} onChange={(e) => opts.put(i, { times: e.target.value })} placeholder="08:30, 13:00" /></div>
                <div><Lbl>Places per start (empty = no limit)</Lbl><input type="number" min={1} className={Input} value={o.capacity ?? ''} onChange={(e) => opts.put(i, { capacity: e.target.value })} /></div>
              </div>
              <div><Lbl>Price per person (EGP)</Lbl><div className="grid gap-2 sm:grid-cols-3">{d.age_categories.map((c) => (
                <label key={c.key} className="text-xs text-slate-600">{c.label.en} ({c.min}–{c.max})
                  <input type="number" min={0} step="0.01" className={Input} value={o.prices?.[c.key] ?? ''} onChange={(e) => opts.put(i, { prices: { ...o.prices, [c.key]: e.target.value } })} placeholder={c.key === d.age_categories[0]?.key ? 'required' : 'empty = can’t book'} /></label>))}</div>
                <p className="mt-1 text-xs text-slate-500">0 = free for that age. Empty = that age can’t book this option.</p></div>
            </div>
          ))}
          <button type="button" className="justify-self-start rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm" onClick={() => opts.add({ name: {}, text: {}, duration: {}, times: '08:30', weekdays: [0, 1, 2, 3, 4, 5, 6], prices: {} })}>+ Add an option</button>
        </div>
      </Card>

      <Card title="10 · Booking & payment">
        <div className="grid gap-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Lbl>Fewest people per booking</Lbl><input type="number" min={1} className={Input} value={d.min_people ?? 1} onChange={(e) => set('min_people', e.target.value)} /></div>
            <div><Lbl>Most people per booking</Lbl><input type="number" min={1} className={Input} value={d.max_people ?? 15} onChange={(e) => set('max_people', e.target.value)} /></div>
            <div><Lbl>Book at least … hours before</Lbl><input type="number" min={0} className={Input} value={d.book_ahead_hours ?? 12} onChange={(e) => set('book_ahead_hours', e.target.value)} /></div>
          </div>
          <div><Lbl>Ways to pay on the website</Lbl><div className="flex flex-wrap gap-4">
            <Check label="InstaPay (guest uploads the receipt)" v={(d.pay_methods ?? []).includes('instapay')} on={() => toggle('pay_methods', 'instapay')} />
            <Check label="Card (Paymob, when it is set up)" v={(d.pay_methods ?? []).includes('paymob')} on={() => toggle('pay_methods', 'paymob')} />
          </div><p className="mt-1 text-xs text-slate-500">«Pay at the villa» is added by «Reserve now & pay later» above.</p></div>
        </div>
      </Card>

      <Card title="11 · FAQ">
        <div className="grid gap-3">
          {d.faqs.map((f, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-cocoa-200 p-3">
              <div className="flex justify-end"><RowBtns i={i} n={d.faqs.length} move={faqs.move} del={faqs.del} /></div>
              <Pair label="Question" v={f.q} on={(v) => faqs.put(i, { q: v })} max={200} />
              <Pair label="Answer" v={f.a} on={(v) => faqs.put(i, { a: v })} rows={3} max={1200} />
            </div>
          ))}
          <button type="button" className="justify-self-start rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm" onClick={() => faqs.add({ q: {}, a: {} })}>+ Add a question</button>
        </div>
      </Card>
    </>
  );
}
