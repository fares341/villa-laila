'use client';

import React, { useEffect, useState } from 'react';

/** GetYourGuide-style gallery: one big photo and four small ones (a swipe row on phones), all photos in a viewer. */
export function TourGallery({ photos, title, ar }: { photos: string[]; title: string; ar: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (open == null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') setOpen((i) => (i == null ? i : (i + (ar ? -1 : 1) + photos.length) % photos.length));
      if (e.key === 'ArrowLeft') setOpen((i) => (i == null ? i : (i + (ar ? 1 : -1) + photos.length) % photos.length));
    };
    document.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ''; };
  }, [open, photos.length, ar]);
  if (!photos.length) return null;
  const n = photos.length;
  return (
    <>
      <div className="tr-gal-w">
      <div className={`tr-gal n${Math.min(n, 5)}`}>
        {photos.slice(0, 5).map((p, i) => (
          <button key={p} type="button" className="tr-gal-i" onClick={() => setOpen(i)} aria-label={`${title} · ${ar ? 'صورة' : 'photo'} ${i + 1}`}>
            <img src={p} alt="" loading={i ? 'lazy' : 'eager'} fetchPriority={i ? undefined : 'high'} />
          </button>
        ))}
      </div>
        {n > 1 && <button type="button" className="tr-gal-all" onClick={() => setOpen(0)}>{ar ? `كل الصور (${n})` : `All photos (${n})`}</button>}
      </div>
      {open != null && (
        <div className="tr-lb" role="dialog" aria-modal="true" aria-label={title} onClick={() => setOpen(null)}>
          <button type="button" className="tr-lb-x" aria-label={ar ? 'قفل' : 'Close'} onClick={() => setOpen(null)}>✕</button>
          <img src={photos[open]} alt="" onClick={(e) => e.stopPropagation()} />
          {n > 1 && <>
            <button type="button" className="tr-lb-p" aria-label={ar ? 'السابقة' : 'Previous'} onClick={(e) => { e.stopPropagation(); setOpen((open - 1 + n) % n); }}>‹</button>
            <button type="button" className="tr-lb-n" aria-label={ar ? 'التالية' : 'Next'} onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % n); }}>›</button>
            <span className="tr-lb-c">{open + 1} / {n}</span>
          </>}
        </div>
      )}
    </>
  );
}
