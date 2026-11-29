'use client';

import React, { useState } from 'react';

export function CopyLine({ label, value, ar }: { label: string; value: string; ar: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="trk-copy"><span><small className="tb-fine">{label}</small><br /><b dir="ltr">{value}</b></span>
      <button type="button" className="btn btn-line" onClick={() => { navigator.clipboard?.writeText(value).catch(() => {}); setOk(true); setTimeout(() => setOk(false), 1800); }}>{ok ? (ar ? 'اتنسخ ✓' : 'Copied ✓') : ar ? 'انسخ' : 'Copy'}</button></div>
  );
}

const ERR: Record<string, [string, string]> = {
  'invalid_input:proof_required': ['Choose the receipt photo.', 'اختار صورة الإيصال.'],
  'invalid_input:proof_too_big': ['The photo is over 5 MB.', 'الصورة أكبر من ٥ ميجا.'],
  'invalid_input:proof_type': ['Send a photo (JPG, PNG) or a PDF.', 'ابعت صورة (JPG أو PNG) أو PDF.'],
  bad_state: ['This booking can’t take a receipt now. Message us on WhatsApp.', 'الحجز ده مينفعش يستقبل إيصال دلوقتي. كلمنا على واتساب.'],
};

export function ProofUpload({ code, ar }: { code: string; ar: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget); f.set('code', code);
    setBusy(true); setErr(null);
    const d = await fetch('/api/tours/proof', { method: 'POST', body: f }).then((r) => r.json()).catch(() => null);
    if (d?.ok) { window.location.reload(); return; }
    const m = ERR[d?.error] ?? ERR[String(d?.error ?? '').split(':')[0]];
    setErr(m ? (ar ? m[1] : m[0]) : ar ? 'حصلت مشكلة. جرّب تاني.' : 'Something went wrong. Try again.');
    setBusy(false);
  };
  return (
    <form className="evb" onSubmit={submit}>
      <div className="evb-field"><label htmlFor="trk-proof">{ar ? 'صورة الإيصال' : 'Receipt screenshot'}</label><input id="trk-proof" name="proof" type="file" accept="image/*,application/pdf" required /></div>
      {err && <p className="form-msg evb-err" role="alert">{err}</p>}
      <button className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy}>{busy ? (ar ? 'بنرفع…' : 'Uploading…') : ar ? 'ابعت الإيصال' : 'Send the receipt'}</button>
    </form>
  );
}

function StarPick({ name, label, required, ar }: { name: string; label: string; required?: boolean; ar: boolean }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="tb-lbl">{label}{!required && <small className="tb-fine"> {ar ? '(اختياري)' : '(optional)'}</small>}</legend>
      <div className="trk-stars">{[5, 4, 3, 2, 1].map((n) => (
        <React.Fragment key={n}><input type="radio" id={`${name}${n}`} name={name} value={n} required={required} /><label htmlFor={`${name}${n}`} title={String(n)} aria-label={`${n}`}>★</label></React.Fragment>))}</div>
    </fieldset>
  );
}

export function ReviewForm({ code, k, ar }: { code: string; k: string; ar: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    const d = await fetch('/api/tours/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      code, k, rating: f.get('rating'), guide: f.get('guide'), organization: f.get('organization'), value: f.get('value'), service: f.get('service'), body: f.get('body'), country: f.get('country'),
    }) }).then((r) => r.json()).catch(() => null);
    setMsg(d?.ok ? (ar ? 'شكرًا! تقييمك اتنشر.' : 'Thank you! Your review is published.') : ar ? 'حصلت مشكلة. جرّب تاني.' : 'Something went wrong. Try again.');
    setBusy(false);
  };
  return (
    <form className="evb" onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
      <StarPick name="rating" label={ar ? 'تقييمك العام' : 'Overall'} required ar={ar} />
      <div className="trk-sub">
        <StarPick name="guide" label={ar ? 'المرشد' : 'Guide'} ar={ar} />
        <StarPick name="organization" label={ar ? 'التنظيم' : 'Organization'} ar={ar} />
        <StarPick name="value" label={ar ? 'القيمة مقابل السعر' : 'Value for money'} ar={ar} />
        <StarPick name="service" label={ar ? 'الخدمة' : 'Service'} ar={ar} />
      </div>
      <div className="evb-field"><label htmlFor="rv-b">{ar ? 'احكيلنا (اختياري)' : 'Tell others about it (optional)'}</label><textarea id="rv-b" name="body" rows={4} maxLength={2000} /></div>
      <div className="evb-field"><label htmlFor="rv-c">{ar ? 'بلدك (اختياري)' : 'Your country (optional)'}</label><input id="rv-c" name="country" maxLength={40} /></div>
      {msg && <p className="form-msg" role="status">{msg}</p>}
      <button className={`btn btn-book evb-submit ${busy ? 'loading' : ''}`} disabled={busy}>{ar ? 'انشر التقييم' : 'Post my review'}</button>
    </form>
  );
}
