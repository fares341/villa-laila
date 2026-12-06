'use client';

import React, { useEffect, useRef, useState } from 'react';

/** Photos & videos as swipeable cards (story-style), with dots; a tap opens the photo/video full screen. */
export function PhotoStrip({ photos, ar }: { photos: string[]; ar: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const on = () => { const w = el.firstElementChild?.getBoundingClientRect().width ?? 1; setI(Math.round(Math.abs(el.scrollLeft) / (w + 12))); };
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);

  useEffect(() => {
    if (open === null) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  // A video by its file type only: photos are uploaded to /api/media/site/ too (….jpg), and were shown as empty videos.
  const isVideo = (src?: string | null) => !!src && /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(src);

  return (
    <>
      <div className="cb-strip" ref={ref}>
        {photos.map((p, k) => {
          const vid = isVideo(p);
          return (
            <button key={p} type="button" onClick={() => setOpen(k)} aria-label={(ar ? (vid ? 'شاهد الفيديو ' : 'افتح الصورة ') : (vid ? 'Watch video ' : 'Open photo ')) + (k + 1)} className="relative overflow-hidden rounded-xl">
              {vid ? (
                <div className="relative h-full w-full bg-black flex items-center justify-center">
                  <video src={p + '#t=0.5'} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                  <span className="absolute inset-0 grid place-items-center bg-black/30">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-white/90 text-cocoa-900 shadow-lg">
                      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    </span>
                  </span>
                </div>
              ) : (
                <img src={p} alt="" loading={k < 2 ? 'eager' : 'lazy'} />
              )}
            </button>
          );
        })}
      </div>
      {photos.length > 1 && <div className="cb-dots" aria-hidden>{photos.map((_, k) => <span key={k} className={k === i ? 'on' : ''} />)}</div>}
      {open !== null && (
        <div className="cb-lb" role="dialog" aria-modal="true" onClick={() => setOpen(null)}>
          {isVideo(photos[open]) ? (
            <div className="relative max-h-[85vh] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
              <video src={photos[open]} controls autoPlay playsInline className="max-h-[85vh] max-w-[90vw] rounded-xl shadow-2xl bg-black" />
            </div>
          ) : (
            <img src={photos[open]} alt="" />
          )}
          <button type="button" aria-label={ar ? 'إغلاق' : 'Close'} onClick={() => setOpen(null)}>×</button>
        </div>
      )}
    </>
  );
}