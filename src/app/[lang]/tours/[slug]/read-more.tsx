'use client';

import React, { useEffect, useRef, useState } from 'react';

/** Long text cut to a few lines with «Read more» (only when it is actually long). */
export function ReadMore({ children, more, less }: { children: React.ReactNode; more: string; less: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { const el = ref.current; if (el) setLong(el.scrollHeight > 300); }, []);
  return (
    <div className={`tr-more ${long && !open ? 'cut' : ''}`}>
      <div ref={ref} className="tr-more-in">{children}</div>
      {long && <button type="button" className="tr-link" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? less : more}</button>}
    </div>
  );
}
