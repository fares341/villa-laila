'use client';

import { useRef, useState } from 'react';
import { shrink } from '@/components/image-input';

/**
 * How to pay by InstaPay, on the booking form and the ticket page: the amount, the account (with copy buttons),
 * «Open InstaPay», and the receipt screenshot (name="proof"; it goes to Payments to check, staff confirm the ticket).
 */
export function InstapayCard({ ar, amount, address, phone, name, link, upload, uploadRequired }: {
  ar: boolean; amount: string; address: string; phone: string; name: string; link: string;
  /** Show the receipt field (only when the booking waits for the money). */
  upload?: boolean; uploadRequired?: boolean;
}) {
  const [copied, setCopied] = useState('');
  const [file, setFile] = useState<{ name: string; url: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const L = (en: string, a: string) => (ar ? a : en);
  const copy = async (v: string) => {
    try { await navigator.clipboard.writeText(v); } catch { window.prompt(L('Copy', 'انسخ'), v); return; }
    setCopied(v); setTimeout(() => setCopied(''), 1800);
  };
  const pick = async () => {
    const el = ref.current; const f = el?.files?.[0];
    if (!el || !f) { setFile(null); return; }
    setBusy(true);
    // A big phone screenshot is made lighter (the limit is 5 MB); a PDF stays as it is.
    if (/^image\//.test(f.type) && f.size > 1.5 * 1024 * 1024) {
      try { const s = await shrink(f, 1800); const dt = new DataTransfer(); dt.items.add(s); el.files = dt.files; } catch { /* sent as it is */ }
    }
    const g = el.files?.[0] ?? f;
    setFile({ name: g.name, url: /^image\//.test(g.type) ? URL.createObjectURL(g) : null });
    setBusy(false);
  };
  const Row = ({ k, v, mono }: { k: string; v: string; mono?: boolean }) => (
    <div className="ipc-row">
      <span className="ipc-k">{k}</span>
      <b className={mono ? 'ipc-v num' : 'ipc-v'} dir={mono ? 'ltr' : undefined}>{v}</b>
      {mono && <button type="button" className={`ipc-copy ${copied === v ? 'on' : ''}`} onClick={() => { void copy(v); }}>{copied === v ? L('Copied ✓', 'اتنسخ ✓') : L('Copy', 'نسخ')}</button>}
    </div>
  );
  return (
    <div className="ipc">
      <div className="ipc-head">
        <span className="ipc-logo" aria-hidden><svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg></span>
        <div><small>{L('Transfer by InstaPay', 'حوّل بإنستاباي')}</small><b className="num" dir={ar ? undefined : 'ltr'}>{amount}</b></div>
      </div>
      {(address || phone) ? (
        <div className="ipc-acct">
          {address && <Row k={L('InstaPay address', 'عنوان إنستاباي')} v={address} mono />}
          {phone && <Row k={L('Mobile number', 'رقم الموبايل')} v={phone} mono />}
          {name && <Row k={L('Account name', 'اسم الحساب')} v={name} />}
        </div>
      ) : <p className="ipc-fine">{L('Reception will send you the InstaPay account on WhatsApp.', 'الاستقبال هيبعتلك حساب إنستاباي على واتساب.')}</p>}
      {link && /^https:\/\//i.test(link) && <a className="btn btn-line ipc-open" href={link} target="_blank" rel="noopener noreferrer">{L('Open InstaPay', 'افتح إنستاباي')} ↗</a>}
      {upload && (
        <>
          <ol className="ipc-steps">
            <li>{L(`Send ${amount} to the account above.`, `حوّل ${amount} على الحساب اللي فوق.`)}</li>
            <li>{L('Take a screenshot of the transfer.', 'خد سكرين شوت للتحويل.')}</li>
            <li>{L('Attach it here. We check it and confirm your ticket on WhatsApp.', 'ارفعها هنا، وهنراجعها ونأكدلك التذكرة على واتساب.')}</li>
          </ol>
          <label className={`ipc-drop ${file ? 'has' : ''}`}>
            <input ref={ref} type="file" name="proof" accept="image/*,application/pdf" required={uploadRequired} onChange={() => { void pick(); }} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {file?.url ? <img src={file.url} alt="" /> : <span className="ipc-drop-ic" aria-hidden>⇪</span>}
            <span>{busy ? L('Preparing…', 'بنجهز الصورة…') : file ? <><b>{L('Receipt attached ✓', 'الإيصال اترفع ✓')}</b><small>{file.name} · {L('tap to change', 'دوس للتغيير')}</small></>
              : <><b>{L('Attach the transfer screenshot', 'ارفع صورة التحويل')}</b><small>{uploadRequired ? L('Photo or PDF', 'صورة أو PDF') : L('Optional now: you can also send it later from your ticket page', 'اختياري دلوقتي: ممكن تبعته بعدين من صفحة التذكرة')}</small></>}</span>
          </label>
        </>
      )}
    </div>
  );
}
