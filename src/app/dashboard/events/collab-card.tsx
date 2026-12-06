import Link from 'next/link';
import { BtnGhost, Btn, Pill } from '@/components/dash';
import { CopyButton } from '@/components/copy-button';
import type { Collab } from '@/services/collabs';
import { partnerNames } from '@/services/collabs';

/** A collab page made before events had partners (its own /c/… link and ticket list), shown in the same Events list. */
export function CollabCard({ c, base, canEdit, today }: { c: Collab & { going: number; people: number }; base: string; canEdit: boolean; today: string }) {
  const past = c.event_date != null && c.event_date < today;
  const shown = c.active && !past && !c.cancelled_at;
  const photo = c.cover || c.inner_cover || c.photos?.[0] || null;
  return (
    <article className={`flex flex-col overflow-hidden rounded-2xl border bg-white ${shown ? 'border-violet-200' : 'border-slate-200 opacity-80'}`}>
      <div className="relative aspect-[16/9] bg-cocoa-50">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo ? <img src={photo} alt="" className="h-full w-full object-cover" loading="lazy" />
          : <div className="flex h-full items-center justify-center gap-4" style={{ background: `linear-gradient(135deg, #2F2925, ${c.accent})` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/logo-240.webp" alt="" className="h-12 w-auto rounded bg-white/95 p-1" /><span className="text-xl text-white/80">&amp;</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.partner_logo ? <img src={c.partner_logo} alt="" className="h-12 w-12 rounded bg-white/95 object-contain p-1" /> : <span className="grid h-12 w-12 place-items-center rounded bg-white/90 text-sm font-bold">{c.partner_name.slice(0, 2)}</span>}
          </div>}
        <span className="absolute start-3 top-3 rounded-full bg-violet-700 px-2.5 py-1 text-xs font-semibold text-white shadow">✦ Collab</span>
        <span className={`absolute end-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold shadow ${shown ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-900'}`}>{shown ? 'On the website' : c.cancelled_at ? 'Cancelled' : past ? 'Done' : 'Hidden'}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="text-base font-semibold leading-snug text-cocoa-900">{c.title.en || c.title.ar}</h3>
        <p className="text-xs text-slate-500">with <b>{partnerNames(c)}</b>{c.event_date ? ` · ${c.event_date}` : ''}{c.start_time ? ` · ${c.start_time}` : ''}</p>
        <p className="text-sm"><b className="text-lg tabular-nums text-cocoa-800">{c.people}</b> people booked{c.capacity ? ` of ${c.capacity}` : ''} <span className="text-xs text-slate-500">({c.going} tickets)</span></p>
        {!shown && !c.cancelled_at && <p className="text-xs text-slate-500">{past ? 'Its date has passed' : 'Hidden: tick «Page is live» in it to show it'}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          {!past && <Pill tone="slate">/c/{c.slug}</Pill>}
          <CopyButton text={`${base}/c/${c.slug}`} label="Copy link" done="Copied" className={BtnGhost} />
          <a href={`/c/${c.slug}`} target="_blank" rel="noopener" className={BtnGhost}>View</a>
          <Link href={`/dashboard/collabs/${c.id}`} className={Btn + ' ms-auto'}>{canEdit ? 'Edit & tickets' : 'Tickets'}</Link>
        </div>
      </div>
    </article>
  );
}
