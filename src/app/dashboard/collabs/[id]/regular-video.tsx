'use client';

import { useRef, useState } from 'react';
import { upload } from '@/components/site-manager';
import { toEmbed } from '@/content/videos';

/**
 * Regular video of a collab event (not for the cover). Shows on the event page with sound and controls to showcase
 * the venue/place. Supports uploading a video (any size) or pasting a link (YouTube, Instagram, or direct video).
 */
export function RegularVideo({ current }: { current: string | null }) {
  const [url, setUrl] = useState(current ?? '');
  const [linkInput, setLinkInput] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const pick = async () => {
    const f = ref.current?.files?.[0];
    if (!f) return;
    if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm)$/i.test(f.name)) {
      setBad(true);
      setMsg('Choose a video file (MP4, MOV…)');
      return;
    }
    const form = ref.current?.form;
    form?.setAttribute('data-busy', String(Number(form.getAttribute('data-busy') || 0) + 1));
    setBad(false);
    setPct(0);
    setMsg(`Uploading ${f.name}…`);
    try {
      const u = await upload(f, 'video', (sent) => setPct(Math.round((sent / f.size) * 100)));
      setUrl(u);
      setMsg('Video uploaded ✓ Press «Save changes» to put it on the page.');
    } catch (e: any) {
      setBad(true);
      setMsg(e?.message || 'Upload failed, try again');
    } finally {
      setPct(null);
      if (ref.current) ref.current.value = '';
      form?.setAttribute('data-busy', String(Math.max(0, Number(form.getAttribute('data-busy') || 1) - 1)));
    }
  };

  const applyLink = () => {
    const raw = linkInput.trim();
    if (!raw) return;
    setUrl(raw);
    setLinkInput('');
    setMsg('Video link added ✓ Press «Save changes» to put it on the page.');
    setBad(false);
  };

  const embed = url ? (toEmbed(url) || (url.startsWith('/api/media/') ? { kind: 'mp4', src: url, source: url } : null)) : null;

  return (
    <div className="grid content-start gap-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-cocoa-800">Regular video (فيديو عادي للفعالية / المكان)</p>
        <span className="text-xs text-slate-500">With sound & controls</span>
      </div>
      {url ? (
        embed ? (
          embed.kind === 'iframe' ? (
            <div className="aspect-video w-full overflow-hidden rounded-lg border border-cocoa-200 bg-black">
              <iframe src={embed.src} className="h-full w-full border-0" allowFullScreen />
            </div>
          ) : (
            <video src={embed.src} className="aspect-video w-full rounded-lg border border-cocoa-200 bg-black object-contain" controls preload="metadata" />
          )
        ) : (
          <div className="rounded-lg border border-cocoa-200 bg-cocoa-50 p-3 text-xs text-cocoa-800 break-all">{url}</div>
        )
      ) : (
        <span className="grid aspect-video w-full place-items-center rounded-lg bg-cocoa-50 px-3 text-center text-xs text-slate-500">
          No regular video · upload a video or paste a link below to showcase the place / event
        </span>
      )}
      <input type="hidden" name="regularVideo" value={url} />
      <div className="flex flex-col gap-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Upload video file (MP4, MOV, any size):</label>
          <input ref={ref} type="file" accept="video/*" aria-label="Regular video" onChange={() => { void pick(); }} disabled={pct != null}
            className="w-full rounded-lg border border-cocoa-200 bg-white px-3 py-2 text-sm" />
        </div>
        <div className="flex gap-2">
          <input value={linkInput} onChange={(e) => setLinkInput(e.target.value)} dir="ltr" placeholder="or paste YouTube / Instagram / video link"
            className="min-w-0 flex-1 rounded-lg border border-cocoa-200 bg-white px-3 py-2 text-sm" />
          <button type="button" onClick={applyLink} disabled={!linkInput.trim()} className="rounded-lg border border-cocoa-200 bg-white px-3 py-2 text-sm font-semibold text-cocoa-800 hover:border-cocoa-600">Add link</button>
        </div>
      </div>
      {pct != null && <div className="h-2 overflow-hidden rounded-full bg-cocoa-100"><div className="h-full bg-cocoa-700 transition-all" style={{ width: `${pct}%` }} /></div>}
      {msg && <p role="status" className={`text-xs ${bad ? 'text-red-700' : 'text-emerald-700'}`}>{msg}{pct != null ? ` ${pct}%` : ''}</p>}
      <p className="text-xs text-slate-500">Unlike cover videos, this video is regular: it plays with sound and playback controls on the event page to show the place or venue.</p>
      {url && <label className="flex items-center gap-2 text-sm text-red-700"><input type="checkbox" name="removeRegularVideo" /> Remove this video</label>}
    </div>
  );
}