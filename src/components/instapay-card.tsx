'use client';

import { useState } from 'react';
import { shrink } from '@/components/image-input';

/**
 * InstaPay transfer details, the same look as the collab ticket form (green box: «Transfer details for …», account
 * name, address and number with Copy, the transfer link, the receipt screenshot). Used on the booking form and the
 * ticket page; the receipt field is name="proof".
 */
export function InstapayCard({ ar, amount, address, phone, name, link, to, upload, uploadRequired }: {
  ar: boolean; amount?: string; address: string; phone: string; name: string; link: string;
  /** Who gets the money (shown in the title): the account name, else Villa Layla. */
  to?: string;
  /** Show the receipt field (only when the booking waits for the money). */
  upload?: boolean; uploadRequired?: boolean;
}) {
  const [copied, setCopied] = useState('');
  const [note, setNote] = useState('');
  const [fileName, setFileName] = useState('');
  const L = (en: string, a: string) => (ar ? a : en);
  const who = to || name || L('Villa Layla', 'فيلا ليلى');
  const copy = async (v: string, k: string) => {
    try { await navigator.clipboard.writeText(v); } catch { window.prompt(L('Copy', 'انسخ'), v); return; }
    setCopied(k); setTimeout(() => setCopied(''), 1800);
  };
  const pick = async (el: HTMLInputElement) => {
    const f = el.files?.[0];
    if (!f) { setNote(''); return; }
    // A big phone screenshot is made lighter (the limit is 5 MB).
    if (/^image\//.test(f.type) && f.size > 1.5 * 1024 * 1024) {
      setNote(L('Preparing…', 'بنجهز الصورة…'));
      try { const s = await shrink(f, 1800); const dt = new DataTransfer(); dt.items.add(s); el.files = dt.files; } catch { /* sent as it is */ }
    }
    setNote(L('Receipt attached ✓', 'الإيصال اترفع ✓'));
  };
  const Box = ({ k, label, v, cls }: { k: string; label: string; v: string; cls?: string }) => (
    <div className="ipx-box">
      <div className="ipx-box-t"><span>{label}</span><b className={cls} dir="ltr">{v}</b></div>
      <button type="button" onClick={() => { void copy(v, k); }} className="ipx-copy">{copied === k ? L('Copied ✓', 'تم النسخ ✓') : L('Copy', 'نسخ')}</button>
    </div>
  );
  return (
    <div className="ipx">
      <p className="ipx-title">{L(`Transfer details for ${who}:`, `بيانات التحويل لـ ${who}:`)}</p>
      {amount && <div className="ipx-row"><span>{L('Amount:', 'المبلغ:')}</span><b className="ipx-amount">{amount}</b></div>}
      {name && <div className="ipx-row"><span>{L('Account name:', 'اسم الحساب:')}</span><b>{name}</b></div>}
      {address && <Box k="ipa" label={L('InstaPay username / IPA:', 'عنوان إنستاباي:')} v={address} cls="ipx-ipa" />}
      {phone && <Box k="phone" label={L('Mobile number:', 'رقم الموبايل:')} v={phone} />}
      {!address && !phone && <p className="ipx-fine">{L('Reception will send you the InstaPay account on WhatsApp.', 'الاستقبال هيبعتلك حساب إنستاباي على واتساب.')}</p>}
      {link && /^https:\/\//i.test(link) && <a href={link} target="_blank" rel="noopener noreferrer" className="ipx-link">{L('Open InstaPay transfer link ↗', 'فتح رابط التحويل بإنستاباي ↗')}</a>}
      {upload && (
        <div className="ipx-proof">
          <label htmlFor="ipx-proof">{L('Transfer receipt screenshot', 'صورة إيصال التحويل')}{uploadRequired ? ' *' : ''}</label>
          {/* The browser's own file button speaks the browser's language (e.g. «Datei auswählen»): ours speaks the page's. */}
          <span className="ipx-file">
            <input id="ipx-proof" name="proof" type="file" accept="image/*,application/pdf" required={uploadRequired} onChange={(e) => { setFileName(e.currentTarget.files?.[0]?.name ?? ''); void pick(e.currentTarget); }} />
            <span className="ipx-file-btn" aria-hidden>{L('Choose photo', 'اختار الصورة')}</span>
            <span className="ipx-file-name" aria-hidden>{fileName || L('No file chosen', 'لسه ما اخترتش صورة')}</span>
          </span>
          <small>{note || (uploadRequired
            ? L('Please attach the screenshot to confirm your ticket.', 'يرجى إرفاق لقطة شاشة للإيصال لتأكيد التذكرة.')
            : L('You can also send it later from your ticket page.', 'ممكن كمان تبعته بعدين من صفحة التذكرة.'))}</small>
        </div>
      )}
    </div>
  );
}
