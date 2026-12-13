'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Lbl } from '@/components/dash-ui';
import { ImageInput } from '@/components/image-input';
import { RichTextarea } from '@/components/rich-textarea';

type Loc = { ar?: string; en?: string };
type LocList = { ar?: string[]; en?: string[] };
type Cat = { key: string; label: Loc; min: number; max: number };
type Opt = { key?: string; name: Loc; text?: Loc; duration?: Loc; times: string[] | string; weekdays: number[]; prices: Record<string, string | number>; capacity?: number | string | null; hidden?: boolean };
type Stop = { kind: 'start' | 'stop' | 'end'; name: Loc; minutes?: number | string | null; text?: Loc; admission?: string | null };
type Faq = { q: Loc; a: Loc };
export type TourDraft = Record<string, any> & { age_categories: Cat[]; options: Opt[]; itinerary: Stop[]; faqs: Faq[] };

const WD = [['Sun', 'الأحد'], ['Mon', 'الاثنين'], ['Tue', 'الثلاثاء'], ['Wed', 'الأربعاء'], ['Thu', 'الخميس'], ['Fri', 'الجمعة'], ['Sat', 'السبت']];
const area = Input + ' min-h-[96px]';
const btnLine = 'rounded-lg border border-cocoa-200 bg-white px-3 py-1.5 text-sm font-semibold text-cocoa-800 hover:border-cocoa-600';
const timesOf = (o: Opt) => (Array.isArray(o.times) ? o.times : String(o.times ?? '').split(/[\s,]+/)).filter(Boolean);
const filled = (v: Loc | undefined) => !!(v?.en?.trim() || v?.ar?.trim());

/** The editor's pages. Every field stays in the form when another page is open, so one Save keeps all of them. */
const TABS = [
  { id: 'basics', en: 'Basics', ar: 'الأساسيات' },
  { id: 'photos', en: 'Photos', ar: 'الصور' },
  { id: 'prices', en: 'Prices & times', ar: 'الأسعار والمواعيد' },
  { id: 'program', en: 'Itinerary', ar: 'البرنامج' },
  { id: 'details', en: 'Details', ar: 'التفاصيل' },
  { id: 'booking', en: 'Booking & payment', ar: 'الحجز والدفع' },
  { id: 'faq', en: 'FAQ', ar: 'الأسئلة' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** A label in both languages: «English · عربي». */
const L2 = ({ en, ar, req }: { en: string; ar: string; req?: boolean }) => <>{en} · <span dir="rtl">{ar}</span>{req && <span className="text-red-600"> *</span>}</>;

function Box({ title, hint, children }: { title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-cocoa-100 bg-white p-4 sm:p-5">
      <h3 className="text-base font-bold text-cocoa-800">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      <div className="mt-3 grid min-w-0 gap-4">{children}</div>
    </section>
  );
}
/** Two boxes, English and Arabic, for one text. */
function Pair({ label, v, on, rows, max, hint }: { label: React.ReactNode; v: Loc | undefined; on: (x: Loc) => void; rows?: number; max?: number; hint?: string }) {
  const one = (lang: 'en' | 'ar') => {
    const p = { maxLength: max, dir: lang === 'ar' ? 'rtl' : 'ltr', value: v?.[lang] ?? '', className: Input, placeholder: lang === 'ar' ? 'بالعربي' : 'In English', 'aria-label': lang === 'ar' ? 'عربي' : 'English' } as const;
    return rows ? <textarea rows={rows} {...p} onChange={(e) => on({ ...v, [lang]: e.target.value })} /> : <input {...p} onChange={(e) => on({ ...v, [lang]: e.target.value })} />;
  };
  return <div className="min-w-0"><Lbl>{label}</Lbl><div className="grid gap-2 md:grid-cols-2">{one('en')}{one('ar')}</div>{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>;
}
/** A list, one item per line, in English and Arabic. */
function Lines({ label, v, on, hint }: { label: React.ReactNode; v: LocList | undefined; on: (x: LocList) => void; hint?: string }) {
  const [raw, setRaw] = useState({ en: (v?.en ?? []).join('\n'), ar: (v?.ar ?? []).join('\n') });
  const set = (lang: 'en' | 'ar', s: string) => { setRaw((r) => ({ ...r, [lang]: s })); on({ ...v, [lang]: s.split('\n').map((x) => x.trim()).filter(Boolean) }); };
  return (
    <div className="min-w-0"><Lbl>{label}</Lbl>
      <div className="grid gap-2 md:grid-cols-2">
        <textarea className={area} value={raw.en} onChange={(e) => set('en', e.target.value)} placeholder="In English, one per line" aria-label="English" />
        <textarea className={area} dir="rtl" value={raw.ar} onChange={(e) => set('ar', e.target.value)} placeholder="بالعربي، كل بند في سطر" aria-label="عربي" />
      </div>
      <p className="mt-1 text-xs text-slate-500">{hint ?? 'One item per line · كل بند في سطر لوحده'}</p>
    </div>
  );
}
function Check({ label, v, on, hint }: { label: React.ReactNode; v: boolean; on: (b: boolean) => void; hint?: React.ReactNode }) {
  return <label className="flex cursor-pointer items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-4 w-4" checked={!!v} onChange={(e) => on(e.target.checked)} /><span>{label}{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span></label>;
}
function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? 'border-cocoa-800 bg-cocoa-800 text-white' : 'border-cocoa-200 bg-white text-cocoa-800 hover:border-cocoa-600'}`}>{on ? '✓ ' : ''}{children}</button>;
}
const Num = ({ v, on, min = 0, step, suffix, ph, w = 'w-full' }: { v: any; on: (s: string) => void; min?: number; step?: string; suffix?: string; ph?: string; w?: string }) => (
  <div className={`relative ${w}`}>
    <input type="number" inputMode="decimal" min={min} step={step} className={Input + (suffix ? ' pe-14' : '')} value={v ?? ''} onChange={(e) => on(e.target.value)} placeholder={ph} dir="ltr" />
    {suffix && <span className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-xs text-slate-500">{suffix}</span>}
  </div>
);
const RowBtns = ({ i, n, move, del, what }: { i: number; n: number; move: (i: number, d: number) => void; del: (i: number) => void; what: string }) => (
  <div className="flex shrink-0 gap-1">
    <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded-lg border border-cocoa-100 px-2.5 py-1 text-sm hover:bg-slate-50 disabled:opacity-30" title="Move up · لفوق">↑</button>
    <button type="button" disabled={i === n - 1} onClick={() => move(i, 1)} className="rounded-lg border border-cocoa-100 px-2.5 py-1 text-sm hover:bg-slate-50 disabled:opacity-30" title="Move down · لتحت">↓</button>
    <button type="button" onClick={() => { if (window.confirm(`Remove this ${what}? · تمسحه؟`)) del(i); }} className="rounded-lg border border-red-100 px-2.5 py-1 text-sm text-red-700 hover:bg-red-50">✕ Remove · مسح</button>
  </div>
);

/** Start times as chips: pick a time, press Add. */
function Times({ v, on }: { v: string[]; on: (t: string[]) => void }) {
  const [t, setT] = useState('');
  const add = () => { if (/^\d{2}:\d{2}$/.test(t) && !v.includes(t)) on([...v, t].sort()); setT(''); };
  const ampm = (x: string) => { const [h, m] = x.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {v.map((x) => (
          <span key={x} className="inline-flex items-center gap-1 rounded-full bg-cocoa-50 px-3 py-1 text-sm font-semibold text-cocoa-800" dir="ltr">
            {ampm(x)}<button type="button" onClick={() => on(v.filter((y) => y !== x))} className="ms-1 text-red-700" aria-label={`Remove ${x}`}>✕</button>
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <input type="time" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} className={Input + ' w-32'} aria-label="New start time" />
          <button type="button" onClick={add} disabled={!t} className={btnLine + ' whitespace-nowrap disabled:opacity-40'}>+ Add · أضف</button>
        </span>
      </div>
      {!v.length && <p className="mt-1 text-xs text-slate-500">No times = the guest picks only the day · من غير مواعيد العميل بيختار اليوم بس</p>}
    </div>
  );
}

type Problem = { tab: TabId; msg: string };
/** The same rules the server checks, so nobody loses their typing to a refused save. */
function problemsOf(d: TourDraft, hasCover: boolean): Problem[] {
  const out: Problem[] = [];
  if (!filled(d.title)) out.push({ tab: 'basics', msg: 'Write the tour title · اكتب اسم الرحلة' });
  if (!d.age_categories.length) out.push({ tab: 'prices', msg: 'Add at least one age group (e.g. Adult) · ضيف فئة عمرية واحدة على الأقل' });
  const main = d.age_categories[0];
  const named = d.options.filter((o) => filled(o.name));
  if (!named.length) out.push({ tab: 'prices', msg: 'Add at least one option with a name and a price · ضيف اختيار واحد على الأقل باسم وسعر' });
  d.options.forEach((o, i) => {
    const n = o.name?.en || o.name?.ar || `#${i + 1}`;
    if (!filled(o.name)) { if (Object.values(o.prices ?? {}).some((p) => String(p).trim() !== '')) out.push({ tab: 'prices', msg: `Option ${i + 1}: write its name · اكتب اسم الاختيار ${i + 1}` }); return; }
    if (!o.weekdays.length) out.push({ tab: 'prices', msg: `«${n}»: pick the days it runs · اختار الأيام` });
    const p = main ? String(o.prices?.[main.key] ?? '').trim() : '';
    if (main && p === '') out.push({ tab: 'prices', msg: `«${n}»: write the ${main.label.en || 'main'} price · اكتب سعر ${main.label.ar || main.label.en}` });
    for (const [k, v] of Object.entries(o.prices ?? {})) if (String(v).trim() !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0)) out.push({ tab: 'prices', msg: `«${n}»: a price looks wrong (${k}) · سعر غلط` });
  });
  const pay = (d.pay_methods ?? []).filter((m: string) => m === 'instapay' || m === 'paymob');
  if (!pay.length && !d.reserve_later) out.push({ tab: 'booking', msg: 'Choose a way to pay (InstaPay, card, or «pay at the villa») · اختار طريقة دفع' });
  const lat = String(d.meeting_lat ?? '').trim(), lng = String(d.meeting_lng ?? '').trim();
  if ((lat && (!Number.isFinite(Number(lat)) || Math.abs(Number(lat)) > 90)) || (lng && (!Number.isFinite(Number(lng)) || Math.abs(Number(lng)) > 180))) out.push({ tab: 'details', msg: 'The map point looks wrong · نقطة الخريطة غلط' });
  if (d.meeting_map_url && !/^https:\/\/\S+$/i.test(d.meeting_map_url)) out.push({ tab: 'details', msg: 'The Google Maps link must start with https:// · لينك الخريطة لازم يبدأ بـ https://' });
  if (d.active && !hasCover) out.push({ tab: 'photos', msg: 'A live tour needs at least one photo · الرحلة الظاهرة لازم يكون ليها صورة' });
  return out;
}

export function TourEditor({ initial, badges, langs, presets, tourId, cover, gallery, description, saved, failed }: {
  initial: TourDraft; badges: Record<string, Loc>; langs: Record<string, Loc>; presets: Cat[];
  tourId: string | null; cover: string | null; gallery: string[]; description: Loc; saved?: boolean; failed?: boolean;
}) {
  const key = `vl-tour-draft:${tourId ?? 'new'}`;
  const [d, setD] = useState<TourDraft>(initial);
  const [tab, setTab] = useState<TabId>('basics');
  const [dirty, setDirty] = useState(false);
  const [restored, setRestored] = useState(false);
  const [shown, setShown] = useState<Problem[] | null>(null);
  // Photos: the gallery in its order, which ones to drop, and which one is the cover.
  const [photos, setPhotos] = useState<string[]>(gallery);
  const [dropped, setDropped] = useState<string[]>([]);
  const [coverPick, setCoverPick] = useState<string>(cover ?? '');
  const [newFiles, setNewFiles] = useState(0);
  const sending = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);

  const touch = () => setDirty(true);
  const set = (k: string, v: unknown) => { setD((x) => ({ ...x, [k]: v })); touch(); };
  const arr = <T,>(k: 'options' | 'itinerary' | 'faqs' | 'age_categories') => ({
    put: (i: number, p: Partial<T>) => { setD((x) => ({ ...x, [k]: (x[k] as T[]).map((r, j) => (j === i ? { ...r, ...p } : r)) })); touch(); },
    del: (i: number) => { setD((x) => ({ ...x, [k]: (x[k] as T[]).filter((_, j) => j !== i) })); touch(); },
    move: (i: number, dir: number) => { setD((x) => { const a = [...(x[k] as T[])]; const j = i + dir; if (j < 0 || j >= a.length) return x; [a[i], a[j]] = [a[j], a[i]]; return { ...x, [k]: a }; }); touch(); },
    add: (r: T) => { setD((x) => ({ ...x, [k]: [...(x[k] as T[]), r] })); touch(); },
  });
  const opts = arr<Opt>('options'), stops = arr<Stop>('itinerary'), faqs = arr<Faq>('faqs'), cats = arr<Cat>('age_categories');
  const toggle = (k: string, v: string) => set(k, (d[k] ?? []).includes(v) ? d[k].filter((x: string) => x !== v) : [...(d[k] ?? []), v]);

  const kept = photos.filter((p) => !dropped.includes(p));
  const hasCover = !!(coverPick && (coverPick === cover ? true : kept.includes(coverPick))) || kept.length > 0 || newFiles > 0;
  const problems = useMemo(() => problemsOf(d, hasCover), [d, hasCover]);
  const byTab = (t: TabId) => problems.filter((p) => p.tab === t).length;

  // A refused save sends the page back: put the typing back (photos must be picked again).
  useEffect(() => {
    try {
      if (saved) sessionStorage.removeItem(key);
      else if (failed) { const s = sessionStorage.getItem(key); if (s) { setD(JSON.parse(s)); setRestored(true); setDirty(true); } }
    } catch { /* storage blocked: nothing to restore */ }
  }, [key, saved, failed]);
  useEffect(() => {
    if (!dirty) return;
    try { sessionStorage.setItem(key, JSON.stringify(d)); } catch { /* full or blocked */ }
    const warn = (e: BeforeUnloadEvent) => { if (!sending.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [d, dirty, key]);
  // Check before the photo guard sees the submit (capture runs first), so a stopped save never locks the form.
  useEffect(() => {
    const form = wrap.current?.closest('form');
    if (!form) return;
    const check = (e: SubmitEvent) => {
      const p = problemsOf(dRef.current, hasCoverRef.current);
      if (p.length) { e.preventDefault(); e.stopImmediatePropagation(); setShown(p); setTab(p[0].tab); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      setShown(null); sending.current = true;
    };
    form.addEventListener('submit', check, true);
    // Any typing in the form's plain fields (description, photo pickers) counts as a change too.
    // Later, not now: re-rendering inside this native event would undo the keystroke React is about to read.
    const onInput = () => { window.setTimeout(() => setDirty(true), 0); };
    form.addEventListener('input', onInput);
    return () => { form.removeEventListener('submit', check, true); form.removeEventListener('input', onInput); };
  }, []);
  const dRef = useRef(d); dRef.current = d;
  const hasCoverRef = useRef(hasCover); hasCoverRef.current = hasCover;
  useEffect(() => { if (shown) setShown(problems.length ? problems : null); }, [problems]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prices travel as EGP text; the server turns them into piasters.
  const json = JSON.stringify({ ...d, options: d.options.map((o) => ({ ...o, times: timesOf(o) })) });
  const pane = (id: TabId) => (tab === id ? 'grid min-w-0 gap-4' : 'hidden');
  const main = d.age_categories[0];

  return (
    <div ref={wrap} className="grid min-w-0 gap-4">
      <input type="hidden" name="tourJson" value={json} />
      {kept.map((p) => <input key={p} type="hidden" name="keepPhoto" value={p} />)}
      <input type="hidden" name="coverPick" value={coverPick} />

      {/* Status: the first thing anyone wants to know or change. */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cocoa-100 bg-white p-3 sm:p-4">
        <span className="text-sm font-semibold text-cocoa-800">On the website · على الموقع</span>
        <div className="inline-flex overflow-hidden rounded-xl border border-cocoa-200" role="radiogroup" aria-label="Website status">
          <button type="button" role="radio" aria-checked={!!d.active} onClick={() => set('active', true)} className={`px-4 py-2 text-sm font-semibold ${d.active ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600'}`}>🟢 Shown · ظاهرة</button>
          <button type="button" role="radio" aria-checked={!d.active} onClick={() => set('active', false)} className={`px-4 py-2 text-sm font-semibold ${!d.active ? 'bg-amber-500 text-white' : 'bg-white text-slate-600'}`}>🟡 Hidden · مخفية</button>
        </div>
        <span className="text-xs text-slate-500">{d.active ? 'Guests can see and book it · العملاء يقدروا يشوفوها ويحجزوها' : 'Only the team sees it · الفريق بس اللي شايفها'}</span>
      </div>

      {restored && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Your changes were put back. Fix the note above and press Save again. Photos you picked must be picked again. · رجّعنالك تعديلاتك، صلّح الملاحظة واضغط حفظ تاني (الصور الجديدة اختارها تاني).</div>}
      {shown && shown.length > 0 && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">
          <b>Not saved yet, fix these first · لسه متحفظش، صلّح دول الأول:</b>
          <ul className="mt-1 list-disc ps-5">{shown.map((p, i) => <li key={i}><button type="button" className="underline" onClick={() => setTab(p.tab)}>{p.msg}</button></li>)}</ul>
        </div>
      )}

      {/* Pages */}
      <nav className="sticky top-0 z-20 -mx-1 overflow-x-auto bg-[#faf6f1]/95 px-1 py-2 backdrop-blur" aria-label="Tour editor sections">
        <div className="flex w-max gap-1.5">
          {TABS.map((x) => {
            const n = byTab(x.id);
            return (
              <button key={x.id} type="button" onClick={() => setTab(x.id)} aria-current={tab === x.id ? 'page' : undefined}
                className={`relative whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold ${tab === x.id ? 'bg-cocoa-800 text-white' : 'bg-white text-cocoa-800 ring-1 ring-cocoa-100 hover:ring-cocoa-400'}`}>
                {x.ar} <span className="opacity-70">· {x.en}</span>
                {n > 0 && <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] text-white" title={`${n} to fix`}>{n}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      {/* ── Basics ── */}
      <div className={pane('basics')}>
        <Box title={<L2 en="Name & short text" ar="الاسم والوصف القصير" />} hint="What guests see first, on the card and the top of the page · أول حاجة العميل بيشوفها">
          <Pair label={<L2 en="Tour title" ar="اسم الرحلة" req />} v={d.title} on={(v) => set('title', v)} max={140} />
          <Pair label={<L2 en="Short summary" ar="وصف قصير" />} v={d.summary} on={(v) => set('summary', v)} rows={2} max={300} hint="1–2 lines, under the title and on the card · سطر أو اتنين" />
          <Pair label={<L2 en="Category (small line above the title)" ar="التصنيف (سطر صغير فوق الاسم)" />} v={d.category} on={(v) => set('category', v)} max={60} hint="e.g. Day trip from Cairo · مثال: رحلة يوم من القاهرة" />
        </Box>
        <Box title={<L2 en="Duration & group" ar="المدة والمجموعة" />}>
          <div className="grid gap-3 sm:grid-cols-[160px_160px_1fr]">
            <div><Lbl><L2 en="Duration" ar="المدة" /></Lbl><Num v={d.duration_value} on={(s) => set('duration_value', s)} step="0.5" ph="8" /></div>
            <div><Lbl><L2 en="Unit" ar="الوحدة" /></Lbl><select className={Input} value={d.duration_unit ?? 'hours'} onChange={(e) => set('duration_unit', e.target.value)}><option value="minutes">Minutes · دقايق</option><option value="hours">Hours · ساعات</option><option value="days">Days · أيام</option></select></div>
          </div>
          <Pair label={<L2 en="Or in words (used when the number is empty)" ar="أو بالكلام (لو الرقم فاضي)" />} v={d.duration_text} on={(v) => set('duration_text', v)} max={60} hint="e.g. 2 days / 1 night · يومين وليلة" />
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <div><Lbl><L2 en="Group" ar="نوع المجموعة" /></Lbl><select className={Input} value={d.group_type ?? 'public'} onChange={(e) => set('group_type', e.target.value)}>
              <option value="public">Shared group · مجموعة مشتركة</option><option value="small">Small group · مجموعة صغيرة</option><option value="private">Private · خاصة بالعميل بس</option></select></div>
            {d.group_type === 'small' && <div><Lbl><L2 en="Max people" ar="أقصى عدد" /></Lbl><Num v={d.group_max ?? 10} on={(s) => set('group_max', s)} min={2} /></div>}
          </div>
          <div><Lbl><L2 en="Tour guide languages" ar="لغات المرشد" /></Lbl><div className="flex flex-wrap gap-2">{Object.entries(langs).map(([k, l]) => <Chip key={k} on={(d.guide_langs ?? []).includes(k)} onClick={() => toggle('guide_langs', k)}>{l.en}</Chip>)}</div></div>
          <details className="rounded-lg border border-cocoa-100 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-cocoa-800">More · أكتر (audio guide, wheelchair, provider, badges)</summary>
            <div className="mt-3 grid gap-4">
              <div><Lbl><L2 en="Audio guide languages" ar="لغات الدليل الصوتي" /></Lbl><div className="flex flex-wrap gap-2">{Object.entries(langs).map(([k, l]) => <Chip key={k} on={(d.audio_langs ?? []).includes(k)} onClick={() => toggle('audio_langs', k)}>{l.en}</Chip>)}</div></div>
              <Check label={<L2 en="Wheelchair accessible" ar="مناسبة للكراسي المتحركة" />} v={d.wheelchair} on={(b) => set('wheelchair', b)} />
              <div><Lbl><L2 en="Activity provider" ar="مقدم الرحلة" /></Lbl><input className={Input} value={d.provider ?? ''} onChange={(e) => set('provider', e.target.value)} placeholder="Villa Layla Tours" maxLength={100} /></div>
              <div><Lbl><L2 en="Badges" ar="شارات" /></Lbl><div className="flex flex-wrap gap-2">{Object.entries(badges).map(([k, b]) => <Chip key={k} on={(d.badges ?? []).includes(k)} onClick={() => toggle('badges', k)}>{b.en}</Chip>)}</div>
                <p className="mt-1 text-xs text-slate-500">Only what is true (e.g. «Top rated» once real reviews show it) · اختار اللي حقيقي بس</p></div>
            </div>
          </details>
        </Box>
      </div>

      {/* ── Photos ── */}
      <div className={pane('photos')}>
        <Box title={<L2 en="Photos" ar="الصور" />} hint="Press ★ on a photo to make it the cover (the big first photo). ✕ removes it when you save. Arrows change the order. · ★ تخلي الصورة الغلاف، ✕ تشيلها، والأسهم بتغير الترتيب">
          {photos.length === 0 && !cover && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No photos yet · لسه مفيش صور</p>}
          {cover && !photos.includes(cover) && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-cocoa-100 p-2">
              <img src={cover} alt="" className={`h-20 w-32 rounded-lg object-cover ${coverPick === cover ? 'ring-4 ring-amber-400' : 'opacity-50'}`} />
              <div className="text-sm">{coverPick === cover ? <b>★ Current cover · الغلاف الحالي</b> : <span className="text-slate-500">Old cover, not used · الغلاف القديم مش مستخدم</span>}
                <div className="mt-1 flex gap-2">
                  {coverPick === cover ? <button type="button" className={btnLine} onClick={() => { setCoverPick(''); touch(); }}>✕ Don’t use it · متستخدمهاش</button>
                    : <button type="button" className={btnLine} onClick={() => { setCoverPick(cover); touch(); }}>★ Use it again · رجّعها</button>}
                </div>
              </div>
            </div>
          )}
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {photos.map((p, i) => {
                const off = dropped.includes(p), isCover = coverPick === p;
                return (
                  <div key={p} className={`overflow-hidden rounded-xl border ${isCover ? 'border-amber-400 ring-2 ring-amber-300' : 'border-cocoa-100'} ${off ? 'opacity-40' : ''}`}>
                    <div className="relative">
                      <img src={p} alt="" className="aspect-[4/3] w-full object-cover" />
                      {isCover && !off && <span className="absolute start-2 top-2 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950">★ Cover · الغلاف</span>}
                      {off && <span className="absolute inset-0 grid place-items-center bg-white/60 text-sm font-bold text-red-700">Will be removed · هتتشال</span>}
                    </div>
                    <div className="flex items-center justify-between gap-1 p-1.5">
                      <div className="flex gap-1">
                        <button type="button" disabled={i === 0} onClick={() => { const a = [...photos]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setPhotos(a); touch(); }} className="rounded px-2 py-1 text-sm hover:bg-slate-100 disabled:opacity-30" aria-label="Move earlier">←</button>
                        <button type="button" disabled={i === photos.length - 1} onClick={() => { const a = [...photos]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; setPhotos(a); touch(); }} className="rounded px-2 py-1 text-sm hover:bg-slate-100 disabled:opacity-30" aria-label="Move later">→</button>
                      </div>
                      <div className="flex gap-1">
                        {!off && !isCover && <button type="button" onClick={() => { setCoverPick(p); touch(); }} className="rounded px-2 py-1 text-sm text-amber-700 hover:bg-amber-50" title="Make it the cover · خليها الغلاف">★</button>}
                        <button type="button" onClick={() => { setDropped(off ? dropped.filter((x) => x !== p) : [...dropped, p]); if (!off && isCover) setCoverPick(''); touch(); }} className={`rounded px-2 py-1 text-sm ${off ? 'text-emerald-700 hover:bg-emerald-50' : 'text-red-700 hover:bg-red-50'}`}>{off ? '↺ Keep · خليها' : '✕'}</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="grid min-w-0 gap-3 rounded-xl border border-dashed border-cocoa-300 bg-cocoa-50/40 p-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Lbl htmlFor="t-ph"><L2 en="Add photos" ar="ضيف صور" /></Lbl>
              <div onChange={(e) => setNewFiles(((e.target as HTMLInputElement).files?.length) ?? 0)}><ImageInput id="t-ph" name="photos" multiple className="block w-full max-w-full text-sm" /></div>
              <p className="mt-1 text-xs text-slate-500">You can pick several at once · تقدر تختار كذا صورة مرة واحدة</p>
            </div>
            <div className="min-w-0">
              <Lbl htmlFor="t-cover"><L2 en="Or upload a new cover" ar="أو ارفع غلاف جديد" /></Lbl>
              <div onChange={(e) => setNewFiles(Math.max(newFiles, ((e.target as HTMLInputElement).files?.length) ?? 0))}><ImageInput id="t-cover" name="cover" className="block w-full max-w-full text-sm" /></div>
              <p className="mt-1 text-xs text-slate-500">Replaces the ★ cover when you save · بتبقى هي الغلاف بعد الحفظ</p>
            </div>
          </div>
          {!coverPick && kept.length > 0 && <p className="text-xs text-slate-500">No ★ cover picked: the first photo is used · لو مختارتش غلاف بتتاخد أول صورة</p>}
        </Box>
      </div>

      {/* ── Prices & times ── */}
      <div className={pane('prices')}>
        <Box title={<L2 en="Who can book (age groups)" ar="مين يقدر يحجز (الفئات العمرية)" />} hint={`The first group is the main price shown as «From EGP …». Children and infants book with an adult. · أول فئة هي السعر اللي بيظهر «يبدأ من»`}>
          {d.age_categories.map((c, i) => (
            <div key={c.key} className="grid items-end gap-2 rounded-xl border border-cocoa-100 p-3 sm:grid-cols-[1fr_1fr_100px_100px_auto]">
              <div><Lbl>Name · الاسم (EN)</Lbl><input className={Input} value={c.label.en ?? ''} onChange={(e) => cats.put(i, { label: { ...c.label, en: e.target.value } })} /></div>
              <div><Lbl>الاسم بالعربي</Lbl><input className={Input} dir="rtl" value={c.label.ar ?? ''} onChange={(e) => cats.put(i, { label: { ...c.label, ar: e.target.value } })} /></div>
              <div><Lbl>From age · من</Lbl><Num v={c.min} on={(s) => cats.put(i, { min: Number(s) })} /></div>
              <div><Lbl>To age · لحد</Lbl><Num v={c.max} on={(s) => cats.put(i, { max: Number(s) })} /></div>
              <RowBtns i={i} n={d.age_categories.length} move={cats.move} del={cats.del} what="age group" />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">{presets.filter((p) => !d.age_categories.some((c) => c.key === p.key)).map((p) => (
            <button key={p.key} type="button" className={btnLine} onClick={() => cats.add({ ...p })}>+ {p.label.en} · {p.label.ar} ({p.min}–{p.max})</button>))}</div>
        </Box>

        {d.options.map((o, i) => {
          const ts = timesOf(o);
          return (
            <section key={i} className={`rounded-2xl border p-4 sm:p-5 ${o.hidden ? 'border-dashed border-slate-300 bg-slate-50' : 'border-cocoa-200 bg-white'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-cocoa-800">Option {i + 1} · اختيار {i + 1}{filled(o.name) ? `: ${o.name.en || o.name.ar}` : ''}</h3>
                <RowBtns i={i} n={d.options.length} move={opts.move} del={opts.del} what="option" />
              </div>
              <div className="mt-3 grid gap-4">
                <Check label={o.hidden ? <L2 en="Hidden on the website" ar="مخفي من الموقع" /> : <L2 en="Shown on the website" ar="ظاهر على الموقع" />} v={!o.hidden} on={(b) => opts.put(i, { hidden: !b })} />
                <Pair label={<L2 en="Option name" ar="اسم الاختيار" req />} v={o.name} on={(v) => opts.put(i, { name: v })} max={100} hint="e.g. Shared tour / Private tour with pickup · مثال: جولة مشتركة / جولة خاصة" />

                <div>
                  <Lbl><L2 en="Price per person" ar="السعر للفرد" req /></Lbl>
                  <div className="grid gap-2 sm:grid-cols-3">{d.age_categories.map((c, k) => (
                    <label key={c.key} className="text-xs text-slate-600">
                      <span className="mb-1 block font-semibold text-cocoa-800">{c.label.en} · {c.label.ar} <span className="font-normal text-slate-500">({c.min}–{c.max})</span>{k === 0 && <span className="text-red-600"> *</span>}</span>
                      <Num v={o.prices?.[c.key]} on={(s) => opts.put(i, { prices: { ...o.prices, [c.key]: s } })} step="1" suffix="EGP" ph={k === 0 ? 'Required · مطلوب' : 'Empty = can’t book'} />
                    </label>))}</div>
                  <p className="mt-1 text-xs text-slate-500">0 = free · مجاني. Empty = that age can’t book this option · فاضي = الفئة دي متقدرش تحجز</p>
                </div>

                <div>
                  <Lbl><L2 en="Days it runs" ar="الأيام" req /></Lbl>
                  <div className="flex flex-wrap gap-1.5">
                    {WD.map(([en, ar], k) => <Chip key={k} on={o.weekdays.includes(k)} onClick={() => opts.put(i, { weekdays: o.weekdays.includes(k) ? o.weekdays.filter((x) => x !== k) : [...o.weekdays, k].sort() })}>{ar} <span className="opacity-60">{en}</span></Chip>)}
                    <button type="button" className="px-2 text-sm text-cocoa-700 underline" onClick={() => opts.put(i, { weekdays: o.weekdays.length === 7 ? [] : [0, 1, 2, 3, 4, 5, 6] })}>{o.weekdays.length === 7 ? 'Clear · امسح' : 'Every day · كل يوم'}</button>
                  </div>
                </div>

                <div><Lbl><L2 en="Start times" ar="مواعيد البداية" /></Lbl><Times v={ts} on={(t) => opts.put(i, { times: t })} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><Lbl><L2 en="Places per start" ar="عدد الأماكن في كل ميعاد" /></Lbl><Num v={o.capacity} on={(s) => opts.put(i, { capacity: s })} min={1} ph="Empty = no limit · فاضي = مفتوح" /></div>
                </div>
                <details className="rounded-lg border border-cocoa-100 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-cocoa-800">What this option includes, its duration · تفاصيل الاختيار ومدته</summary>
                  <div className="mt-3 grid gap-4">
                    <Pair label={<L2 en="What this option includes (short)" ar="الاختيار ده بيشمل إيه" />} v={o.text} on={(v) => opts.put(i, { text: v })} rows={2} max={400} />
                    <Pair label={<L2 en="Duration of this option (optional)" ar="مدة الاختيار ده (اختياري)" />} v={o.duration} on={(v) => opts.put(i, { duration: v })} max={60} />
                  </div>
                </details>
              </div>
            </section>
          );
        })}
        {d.options.length === 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Add at least one option, it holds the price and the times · ضيف اختيار واحد على الأقل، هو اللي فيه السعر والمواعيد</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnLine} onClick={() => opts.add({ name: {}, text: {}, duration: {}, times: ['08:30'], weekdays: [0, 1, 2, 3, 4, 5, 6], prices: {} })}>+ Add an option · ضيف اختيار</button>
          {d.options.length > 0 && <button type="button" className={btnLine} onClick={() => { const o = d.options[d.options.length - 1]; opts.add({ ...o, key: undefined, name: { en: o.name.en ? `${o.name.en} (copy)` : '', ar: o.name.ar ? `${o.name.ar} (نسخة)` : '' }, prices: { ...o.prices }, weekdays: [...o.weekdays], times: [...timesOf(o)] }); }}>⧉ Copy the last option · انسخ آخر اختيار</button>}
        </div>
        {main && d.options.some((o) => filled(o.name) && String(o.prices?.[main.key] ?? '').trim() === '') && <p className="text-xs text-red-700">An option without the {main.label.en} price can’t be saved · الاختيار من غير سعر {main.label.ar} مش هيتحفظ</p>}
      </div>

      {/* ── Itinerary ── */}
      <div className={pane('program')}>
        <Box title={<L2 en="Itinerary" ar="برنامج الرحلة" />} hint="The start, the stops in order, and the end · نقطة البداية، المحطات بالترتيب، ونقطة النهاية">
          {d.itinerary.length === 0 && <p className="text-sm text-slate-500">No stops yet · لسه مفيش محطات</p>}
          {d.itinerary.map((s, i) => (
            <div key={i} className="grid gap-3 rounded-xl border border-cocoa-100 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-cocoa-800 text-sm font-bold text-white">{i + 1}</span>
                  <select className={Input + ' w-auto'} value={s.kind} onChange={(e) => stops.put(i, { kind: e.target.value as Stop['kind'] })}><option value="start">Start · البداية</option><option value="stop">Stop · محطة</option><option value="end">End · النهاية</option></select>
                </div>
                <RowBtns i={i} n={d.itinerary.length} move={stops.move} del={stops.del} what="stop" />
              </div>
              <Pair label={<L2 en="Place" ar="المكان" />} v={s.name} on={(v) => stops.put(i, { name: v })} max={120} />
              {s.kind === 'stop' && <div className="grid gap-3 sm:grid-cols-2">
                <div><Lbl><L2 en="Time there" ar="الوقت هناك" /></Lbl><Num v={s.minutes} on={(v) => stops.put(i, { minutes: v })} suffix="min" /></div>
                <div><Lbl><L2 en="Entry ticket" ar="تذكرة الدخول" /></Lbl><select className={Input} value={s.admission ?? ''} onChange={(e) => stops.put(i, { admission: e.target.value || null })}><option value="">Don’t show · متظهرش</option><option value="included">Included · مشمولة</option><option value="free">Free · مجانية</option><option value="extra">Not included · مش مشمولة</option></select></div>
              </div>}
              <Pair label={<L2 en="Short description" ar="وصف قصير" />} v={s.text} on={(v) => stops.put(i, { text: v })} rows={2} max={600} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnLine} onClick={() => stops.add({ kind: d.itinerary.length ? 'stop' : 'start', name: {}, text: {} })}>+ Add a stop · ضيف محطة</button>
            {!d.itinerary.some((s) => s.kind === 'end') && d.itinerary.length > 0 && <button type="button" className={btnLine} onClick={() => stops.add({ kind: 'end', name: { en: 'Villa Layla', ar: 'فيلا ليلى' }, text: {} })}>+ End at the villa · النهاية في الفيلا</button>}
          </div>
        </Box>
      </div>

      {/* ── Details ── */}
      <div className={pane('details')}>
        <Box title={<L2 en="Highlights" ar="أهم المميزات" />}><Lines label={<L2 en="3–6 short lines" ar="من ٣ لـ ٦ سطور قصيرة" />} v={d.highlights} on={(v) => set('highlights', v)} /></Box>
        <Box title={<L2 en="Full description" ar="الوصف الكامل" />} hint="Shown under the highlights with «Read more». Blank line = new paragraph, «- » = list. · سطر فاضي = فقرة جديدة، «- » = قايمة">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="min-w-0"><Lbl htmlFor="t-den">English</Lbl><RichTextarea id="t-den" name="descEn" defaultValue={description.en ?? ''} rows={12} /></div>
            <div className="min-w-0"><Lbl htmlFor="t-dar">بالعربي</Lbl><RichTextarea id="t-dar" name="descAr" dir="rtl" defaultValue={description.ar ?? ''} rows={12} /></div>
          </div>
        </Box>
        <Box title={<L2 en="Included & not included" ar="مشمول ومش مشمول" />}>
          <Lines label={<L2 en="Included (green ✓)" ar="مشمول (✓ أخضر)" />} v={d.includes} on={(v) => set('includes', v)} />
          <Lines label={<L2 en="Not included (red ✕)" ar="مش مشمول (✕ أحمر)" />} v={d.excludes} on={(v) => set('excludes', v)} />
        </Box>
        <Box title={<L2 en="Pickup & meeting point" ar="التوصيل ومكان التجمع" />} hint="Empty = the villa · لو فاضي يبقى الفيلا">
          <Check label={<L2 en="Pickup included" ar="فيه توصيل" />} v={d.pickup} on={(b) => set('pickup', b)} />
          {d.pickup && <Pair label={<L2 en="Pickup details" ar="تفاصيل التوصيل" />} v={d.pickup_text} on={(v) => set('pickup_text', v)} rows={2} max={300} />}
          <Pair label={<L2 en="Where to meet" ar="مكان التجمع" />} v={d.meeting_text} on={(v) => set('meeting_text', v)} rows={2} max={500} />
          <div><Lbl><L2 en="Google Maps link" ar="لينك جوجل ماب" /></Lbl><input className={Input} dir="ltr" value={d.meeting_map_url ?? ''} onChange={(e) => set('meeting_map_url', e.target.value)} placeholder="https://maps.app.goo.gl/…" /></div>
          <details className="rounded-lg border border-cocoa-100 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-cocoa-800">Exact map point (optional) · النقطة بالظبط (اختياري)</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><Lbl>Latitude</Lbl><input className={Input} inputMode="decimal" dir="ltr" value={d.meeting_lat ?? ''} onChange={(e) => set('meeting_lat', e.target.value)} placeholder="30.0330" /></div>
              <div><Lbl>Longitude</Lbl><input className={Input} inputMode="decimal" dir="ltr" value={d.meeting_lng ?? ''} onChange={(e) => set('meeting_lng', e.target.value)} placeholder="31.2400" /></div>
            </div>
          </details>
        </Box>
        <Box title={<L2 en="Important information" ar="معلومات مهمة" />}>
          <Lines label={<L2 en="Not suitable for" ar="مش مناسبة لـ" />} v={d.not_suitable} on={(v) => set('not_suitable', v)} />
          <Lines label={<L2 en="What to bring" ar="تجيب معاك إيه" />} v={d.bring} on={(v) => set('bring', v)} />
          <Lines label={<L2 en="Not allowed" ar="ممنوع" />} v={d.not_allowed} on={(v) => set('not_allowed', v)} />
          <Lines label={<L2 en="Know before you go" ar="اعرف قبل ما تروح" />} v={d.know_before} on={(v) => set('know_before', v)} />
        </Box>
      </div>

      {/* ── Booking & payment ── */}
      <div className={pane('booking')}>
        <Box title={<L2 en="How guests pay" ar="العميل بيدفع إزاي" />}>
          <div className="flex flex-wrap gap-2">
            <Chip on={(d.pay_methods ?? []).includes('instapay')} onClick={() => toggle('pay_methods', 'instapay')}>InstaPay · انستاباي</Chip>
            <Chip on={(d.pay_methods ?? []).includes('paymob')} onClick={() => toggle('pay_methods', 'paymob')}>Card (Paymob) · كارت</Chip>
            <Chip on={!!d.reserve_later} onClick={() => set('reserve_later', !d.reserve_later)}>Pay at the villa · الدفع في الفيلا</Chip>
          </div>
          <p className="text-xs text-slate-500">«Pay at the villa» shows «Reserve now & pay later» on the page. InstaPay: the guest uploads the receipt. · الدفع في الفيلا بيظهر «احجز دلوقتي وادفع بعدين»</p>
        </Box>
        <Box title={<L2 en="Cancellation" ar="الإلغاء" />}>
          <Check label={<b><L2 en="Free cancellation" ar="إلغاء مجاني" /></b>} v={d.free_cancel} on={(b) => set('free_cancel', b)} />
          {d.free_cancel && <>
            <div className="w-56"><Lbl><L2 en="Up to … hours before" ar="لحد كام ساعة قبلها" /></Lbl><Num v={d.free_cancel_hours ?? 24} on={(s) => set('free_cancel_hours', s)} suffix="hours" /></div>
            <Pair label={<L2 en="Own text (optional)" ar="نص خاص (اختياري)" />} v={d.free_cancel_text} on={(v) => set('free_cancel_text', v)} max={300} hint={`Empty = «Cancel up to ${d.free_cancel_hours || 24} hours in advance for a full refund»`} />
          </>}
        </Box>
        <Box title={<L2 en="Booking limits" ar="حدود الحجز" />}>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Lbl><L2 en="Fewest people" ar="أقل عدد" /></Lbl><Num v={d.min_people ?? 1} on={(s) => set('min_people', s)} min={1} /></div>
            <div><Lbl><L2 en="Most people" ar="أكبر عدد" /></Lbl><Num v={d.max_people ?? 15} on={(s) => set('max_people', s)} min={1} /></div>
            <div><Lbl><L2 en="Book at least" ar="الحجز قبلها بـ" /></Lbl><Num v={d.book_ahead_hours ?? 12} on={(s) => set('book_ahead_hours', s)} suffix="hours" /></div>
          </div>
          <div className="w-40"><Lbl><L2 en="Order on the website" ar="الترتيب" /></Lbl><Num v={d.sort_order ?? 0} on={(s) => set('sort_order', s)} min={-999} /><p className="mt-1 text-xs text-slate-500">Smaller shows first · الأصغر بيظهر الأول</p></div>
        </Box>
      </div>

      {/* ── FAQ ── */}
      <div className={pane('faq')}>
        <Box title={<L2 en="Questions & answers" ar="أسئلة وأجوبة" />}>
          {d.faqs.length === 0 && <p className="text-sm text-slate-500">No questions yet · لسه مفيش أسئلة</p>}
          {d.faqs.map((f, i) => (
            <div key={i} className="grid gap-3 rounded-xl border border-cocoa-100 p-3">
              <div className="flex items-center justify-between gap-2"><b className="text-sm text-cocoa-800">Q{i + 1}</b><RowBtns i={i} n={d.faqs.length} move={faqs.move} del={faqs.del} what="question" /></div>
              <Pair label={<L2 en="Question" ar="السؤال" />} v={f.q} on={(v) => faqs.put(i, { q: v })} max={200} />
              <Pair label={<L2 en="Answer" ar="الإجابة" />} v={f.a} on={(v) => faqs.put(i, { a: v })} rows={3} max={1200} />
            </div>
          ))}
          <button type="button" className={btnLine + ' justify-self-start'} onClick={() => faqs.add({ q: {}, a: {} })}>+ Add a question · ضيف سؤال</button>
        </Box>
      </div>

      {/* Save bar */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-end gap-3 rounded-2xl border border-cocoa-100 bg-white/95 p-2.5 shadow-lg backdrop-blur">
        <span className={`me-auto ps-2 text-sm ${problems.length ? 'text-red-700' : dirty ? 'text-amber-700' : 'text-slate-500'}`}>
          {problems.length ? `${problems.length} thing(s) to fix before saving · ${problems.length} حاجة محتاجة تتصلح` : dirty ? '● Unsaved changes · فيه تعديلات متحفظتش' : 'All saved · كله محفوظ'}
        </span>
        <button className="inline-flex items-center gap-1.5 rounded-xl bg-cocoa-800 px-6 py-3 text-base font-semibold text-white hover:bg-cocoa-600">✓ {tourId ? 'Save · حفظ' : 'Create the tour · إنشاء الرحلة'}</button>
      </div>
    </div>
  );
}
