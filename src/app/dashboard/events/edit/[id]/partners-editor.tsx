'use client';

import { useState } from 'react';
import { Input, Lbl } from '@/components/dash-ui';

type P = { name: string; logo: string | null; link: string | null };

/**
 * Partners of the event. None = a villa-only event; one or more = a collab event (their logos next to ours
 * on the page, a «Collaboration» badge on the cards and calendar). Everything else about the event stays the same.
 */
export function PartnersEditor({ initial }: { initial: P[] }) {
  const [rows, setRows] = useState<P[]>(initial);
  const [preview, setPreview] = useState<Record<number, string>>({});
  const put = (i: number, p: Partial<P>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div>
      <input type="hidden" name="partners_present" value="1" />
      <input type="hidden" name="partners_count" value={rows.length} />
      {rows.length === 0 && <p className="text-sm text-slate-500">No partners: this is a Villa Layla event. Add a partner to make it a collab event.</p>}
      <div className="grid gap-3">
        {rows.map((p, i) => (
          <div key={i} className="grid items-end gap-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3 sm:grid-cols-[64px_1fr_1fr_1fr_auto]">
            <span className="grid h-16 w-16 place-items-center overflow-hidden rounded-full border border-violet-200 bg-white text-xs text-slate-500">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview[i] || p.logo ? <img src={preview[i] || p.logo!} alt="" className="h-full w-full object-cover" /> : `Logo ${i + 1}`}
            </span>
            <input type="hidden" name={`partner_keep_${i}`} value={p.logo ?? ''} />
            <div><Lbl htmlFor={`pn${i}`}>Partner name *</Lbl><input id={`pn${i}`} name={`partner_name_${i}`} value={p.name} onChange={(e) => put(i, { name: e.target.value })} required className={Input} placeholder="e.g. Cairo Jazz Club" /></div>
            <div><Lbl htmlFor={`pl${i}`}>Instagram (optional)</Lbl><input id={`pl${i}`} name={`partner_link_${i}`} value={p.link ?? ''} onChange={(e) => put(i, { link: e.target.value })} dir="ltr" className={Input} placeholder="@partner" /></div>
            <div><Lbl htmlFor={`pg${i}`}>{p.logo ? 'Change logo' : 'Logo'}</Lbl>
              <input id={`pg${i}`} name={`partner_logo_${i}`} type="file" accept="image/png,image/jpeg,image/webp" className={Input}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) setPreview((x) => ({ ...x, [i]: URL.createObjectURL(f) })); }} /></div>
            <button type="button" className="pb-2 text-sm font-semibold text-red-700 hover:underline" onClick={() => { setRows((r) => r.filter((_, j) => j !== i)); setPreview({}); }}>Remove</button>
          </div>
        ))}
      </div>
      {rows.length < 8 && (
        <button type="button" onClick={() => setRows((r) => [...r, { name: '', logo: null, link: null }])}
          className="mt-3 inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-violet-300 px-4 py-2.5 text-sm font-bold text-violet-900 hover:bg-violet-50">
          + Add partner · إضافة شريك
        </button>
      )}
    </div>
  );
}
