'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import type { ScanResult } from '@/services/qr-scan';

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; text: string } | { kind: 'ticket'; t: ScanResult; justIn?: boolean };

const money = (c: number, cur: string) => `${(c / 100).toLocaleString('en-US')} ${cur === 'EGP' ? 'EGP' : cur}`;
const dayLabel = (d: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const timeLabel = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso));

/** Camera QR scanner (works on iPhone and Android) + typed code, and the door result for the ticket. */
export function QrScanner() {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef<number>(0);
  const busy = useRef(false);
  const [camOn, setCamOn] = useState(false);
  const [camErr, setCamErr] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [typed, setTyped] = useState('');
  const [checking, setChecking] = useState(false);

  const stopCam = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamOn(false);
  }, []);
  useEffect(() => () => stopCam(), [stopCam]);

  const lookup = useCallback(async (text: string) => {
    if (busy.current) return;
    busy.current = true;
    setState({ kind: 'loading' });
    try {
      const r = await fetch(`/api/dashboard/qr-scan?code=${encodeURIComponent(text)}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) setState({ kind: 'error', text: 'Your session ended: log in again.' });
      else if (d.ok) { setState({ kind: 'ticket', t: d.ticket }); try { navigator.vibrate?.(d.ticket.paid && !d.ticket.checkedInAt ? 80 : [60, 60, 60]); } catch { /* no vibration */ } }
      else setState({ kind: 'error', text: d.error === 'not_ticket' ? 'This QR is not a Villa Layla ticket.' : `No ticket with the code ${d.code ?? text}.` });
    } catch { setState({ kind: 'error', text: 'No connection. Try again.' }); }
    busy.current = false;
  }, []);

  const tick = useCallback(() => {
    const v = video.current, c = canvas.current;
    if (!v || !c || !stream.current) return;
    if (v.readyState >= 2 && !busy.current) {
      const w = Math.min(v.videoWidth, 720), h = Math.round((v.videoHeight / v.videoWidth) * w) || w;
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(v, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const hit = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
        if (hit?.data) { stopCam(); void lookup(hit.data); return; }
      }
    }
    raf.current = requestAnimationFrame(tick);
  }, [lookup, stopCam]);

  const startCam = async () => {
    setCamErr(''); setState({ kind: 'idle' });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      stream.current = s;
      const v = video.current!;
      v.srcObject = s; v.setAttribute('playsinline', 'true'); await v.play();
      setCamOn(true);
      raf.current = requestAnimationFrame(tick);
    } catch (e) {
      setCamErr((e as Error).name === 'NotAllowedError' ? 'The camera was blocked. Allow the camera for this site in the browser, then press Scan again.' : 'No camera here. Type the code from the ticket instead.');
    }
  };

  const checkIn = async (id: string) => {
    setChecking(true);
    const r = await fetch('/api/dashboard/qr-scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
    const d = await r.json().catch(() => ({}));
    setChecking(false);
    if (d.ok && state.kind === 'ticket') setState({ kind: 'ticket', t: { ...state.t, checkedInAt: new Date().toISOString() }, justIn: true });
    else setState({ kind: 'error', text: d.error || 'Could not check in' });
  };

  const next = () => { setTyped(''); void startCam(); };

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-cocoa-200 bg-white">
        <div className={`relative bg-black ${camOn ? '' : 'hidden'}`}>
          <video ref={video} muted playsInline className="aspect-square w-full object-cover sm:aspect-video" />
          <div className="pointer-events-none absolute inset-0 grid place-items-center"><div className="h-56 w-56 rounded-3xl border-4 border-white/90 shadow-[0_0_0_2000px_rgba(0,0,0,.35)]" /></div>
          <button type="button" onClick={stopCam} className="absolute end-3 top-3 rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold text-white">Stop</button>
          <p className="absolute inset-x-0 bottom-3 text-center text-sm font-semibold text-white drop-shadow">Point at the QR on the ticket · وجّه الكاميرا على الكيو آر</p>
        </div>
        <canvas ref={canvas} className="hidden" />
        <div className="grid gap-3 p-4 sm:grid-cols-[auto_1fr]">
          {!camOn && <button type="button" onClick={() => { void startCam(); }} className="rounded-xl bg-cocoa-800 px-5 py-3 text-base font-bold text-white hover:bg-cocoa-900">📷 Scan QR · سكان</button>}
          <form className="grid gap-2 sm:flex" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void lookup(typed.trim()); }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="ltr" placeholder="Or type the code · EV-XXXXXX" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-3 text-base tracking-wider" aria-label="Ticket code" />
            <button className="rounded-xl border border-cocoa-300 px-4 py-3 font-semibold text-cocoa-900">Find · دوّر</button>
          </form>
        </div>
        {camErr && <p className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{camErr}</p>}
      </div>

      {state.kind === 'loading' && <p className="rounded-2xl bg-white p-6 text-center text-slate-500">Checking…</p>}
      {state.kind === 'error' && (
        <div className="rounded-2xl border-2 border-red-300 bg-red-50 p-5 text-center">
          <p className="text-lg font-bold text-red-800">✗ {state.text}</p>
          <button type="button" onClick={next} className="mt-3 rounded-xl bg-cocoa-800 px-5 py-2.5 font-semibold text-white">Scan next</button>
        </div>
      )}
      {state.kind === 'ticket' && <Door t={state.t} justIn={!!state.justIn} checking={checking} onCheckIn={checkIn} onNext={next} />}
    </div>
  );
}

function Door({ t, justIn, checking, onCheckIn, onNext }: { t: ScanResult; justIn: boolean; checking: boolean; onCheckIn: (id: string) => void; onNext: () => void }) {
  const due = Math.max(0, t.total - t.paidCents);
  const v = t.status === 'cancelled' ? { tone: 'red', head: '✗ Cancelled · التذكرة ملغية', sub: 'Do not let in on this ticket.' }
    : t.checkedInAt && !justIn ? { tone: 'amber', head: '⚠ Already inside · دخل قبل كده', sub: `Checked in at ${timeLabel(t.checkedInAt)}. The same ticket can’t enter twice.` }
    : justIn ? { tone: 'green', head: '✓ Checked in · اتسجل دخوله', sub: 'Welcome them in.' }
    : t.paid ? { tone: 'green', head: '✓ PAID · مدفوع', sub: due > 0 ? `Deposit paid. Rest at the villa: ${money(due, t.currency)} (POS).` : 'Valid ticket.' }
    : t.status === 'pending_verification' ? { tone: 'amber', head: '⏳ Receipt not checked yet · الإيصال لسه بيتراجع', sub: 'Approve the InstaPay receipt in Payments to check (if the money is in), then scan again.' }
    : { tone: 'red', head: '✗ NOT PAID · مش مدفوع', sub: `To pay: ${money(due, t.currency)}${t.status === 'pay_on_site' ? ' (pay at the villa)' : ''}. Take it on the POS, then scan again.` };
  const box = v.tone === 'green' ? 'border-emerald-400 bg-emerald-50' : v.tone === 'amber' ? 'border-amber-400 bg-amber-50' : 'border-red-400 bg-red-50';
  const head = v.tone === 'green' ? 'text-emerald-800' : v.tone === 'amber' ? 'text-amber-900' : 'text-red-800';
  return (
    <div className={`rounded-2xl border-2 p-5 ${box}`}>
      <p className={`text-2xl font-extrabold ${head}`}>{v.head}</p>
      <p className="mt-1 text-sm text-slate-700">{v.sub}</p>
      {!t.today && t.status !== 'cancelled' && <p className="mt-3 rounded-lg bg-white/80 px-3 py-2 text-sm font-bold text-red-700">⚠ This ticket is for {dayLabel(t.date)}, not today · التذكرة دي ليوم تاني</p>}
      <dl className="mt-4 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 rounded-xl bg-white/80 p-3 text-sm">
        <dt className="text-slate-500">Name</dt><dd className="font-semibold">{t.name}</dd>
        <dt className="text-slate-500">Event</dt><dd>{t.event}{t.option ? ` · ${t.option}` : ''}</dd>
        <dt className="text-slate-500">Day</dt><dd>{dayLabel(t.date)}{t.time ? ` · ${t.time}` : ''}</dd>
        <dt className="text-slate-500">People</dt><dd className="text-lg font-bold tabular-nums">{t.people}</dd>
        {t.dinner && <><dt className="text-slate-500">Dinner</dt><dd>Yes</dd></>}
        {t.addon && <><dt className="text-slate-500">Same day</dt><dd>{t.addon}</dd></>}
        {t.villaGuest && <><dt className="text-slate-500">Villa guest</dt><dd>Yes</dd></>}
        <dt className="text-slate-500">Total</dt><dd className="tabular-nums">{money(t.total, t.currency)} · paid {money(t.paidCents, t.currency)}</dd>
        <dt className="text-slate-500">Ticket</dt><dd className="font-mono">{t.code}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {t.paid && !t.checkedInAt && <button type="button" disabled={checking} onClick={() => onCheckIn(t.id)} className="flex-1 rounded-xl bg-emerald-700 px-5 py-3 text-lg font-bold text-white disabled:opacity-60">{checking ? '…' : `Check in ${t.people > 1 ? `(${t.people} people)` : ''}`}</button>}
        {!t.paid && ['pay_on_site', 'awaiting_payment', 'expired'].includes(t.status) && <a href="/pos" target="_blank" rel="noopener" className="rounded-xl bg-cocoa-800 px-5 py-3 font-bold text-white">Take payment on POS</a>}
        {t.status === 'pending_verification' && <a href="/dashboard/payments" target="_blank" rel="noopener" className="rounded-xl bg-violet-700 px-5 py-3 font-bold text-white">Payments to check</a>}
        <button type="button" onClick={onNext} className="rounded-xl border border-cocoa-300 bg-white px-5 py-3 font-semibold text-cocoa-900">Scan next</button>
      </div>
    </div>
  );
}
