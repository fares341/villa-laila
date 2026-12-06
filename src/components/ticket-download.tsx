'use client';

import { useState } from 'react';

/** Saves the ticket as an image (event, day, name, people, the QR and the code) — like a Luma ticket, to keep in the phone's photos. */
export function TicketDownload({ ar, qrSvg, title, when, time, name, people, code, status, label }: {
  ar: boolean; qrSvg: string; title: string; when: string; time: string; name: string; people: string; code: string; status: string; label: string;
}) {
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const W = 1080, H = 1560, s = 2;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d')!;
      x.direction = ar ? 'rtl' : 'ltr';
      const font = (w: number, px: number) => `${w} ${px}px system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif`;
      // card
      x.fillStyle = '#F4EDE3'; x.fillRect(0, 0, W, H);
      const r = 48; const card = (yy: number, hh: number, col: string) => { x.fillStyle = col; x.beginPath(); x.roundRect(60, yy, W - 120, hh, r); x.fill(); };
      card(60, H - 120, '#FFFFFF');
      x.fillStyle = '#4A3222'; x.beginPath(); x.roundRect(60, 60, W - 120, 300, [r, r, 0, 0]); x.fill();
      const ax = ar ? W - 120 : 120; x.textAlign = ar ? 'right' : 'left';
      x.fillStyle = '#E9C27E'; x.font = font(700, 34); x.fillText('VILLA LAYLA · ' + (ar ? 'تذكرة' : 'TICKET'), ax, 150);
      x.fillStyle = '#FFFFFF'; x.font = font(800, 60);
      const words = title.split(/\s+/); let line = '', y = 235; const lines: string[] = [];
      for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > W - 240 && line) { lines.push(line); line = w; } else line = t; }
      lines.push(line); lines.slice(0, 2).forEach((l, i) => x.fillText(l, ax, y + i * 70));
      // facts
      x.fillStyle = '#76695D'; x.font = font(600, 30);
      const facts: [string, string][] = [[ar ? 'اليوم' : 'Date', when], [ar ? 'الوقت' : 'Time', time], [ar ? 'الاسم' : 'Name', name], [ar ? 'الأشخاص' : 'Guests', people]];
      facts.forEach(([k, v], i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const fx = ar ? W - 120 - col * 420 : 120 + col * 420, fy = 440 + row * 120;
        x.fillStyle = '#76695D'; x.font = font(600, 28); x.fillText(k, fx, fy);
        x.fillStyle = '#2F2925'; x.font = font(800, 38); x.fillText(v.length > 22 ? v.slice(0, 21) + '…' : v, fx, fy + 50);
      });
      // status
      x.fillStyle = status === 'paid' ? '#047857' : '#B45309'; x.font = font(800, 32); x.textAlign = 'center';
      x.fillText(label, W / 2, 720);
      // QR
      const img = new Image();
      const blob = new Blob([qrSvg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('qr')); img.src = url; });
      const q = 640; x.imageSmoothingEnabled = false; x.drawImage(img, (W - q) / 2, 760, q, q); URL.revokeObjectURL(url);
      x.fillStyle = '#2F2925'; x.font = font(800, 46); x.fillText(code, W / 2, 1460);
      void s;
      // On a phone: the share sheet («Save Image» puts it in the photos); a computer (or no share sheet): a normal download.
      const blob2: Blob | null = await new Promise((ok) => c.toBlob(ok, 'image/png'));
      const file = blob2 ? new File([blob2], `${code}.png`, { type: 'image/png' }) : null;
      const phone = typeof navigator !== 'undefined' && /iphone|ipad|android|mobile/i.test(navigator.userAgent);
      if (phone && file && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: `${title} · ${code}` }); setBusy(false); return; }
        catch (e) { if ((e as Error).name === 'AbortError') { setBusy(false); return; } }
      }
      const a = document.createElement('a'); a.download = `${code}.png`; a.href = blob2 ? URL.createObjectURL(blob2) : c.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
    } catch { alert(ar ? 'مقدرناش نجهز الصورة: خد سكرين شوت للتذكرة.' : 'Could not make the image: take a screenshot of the ticket.'); }
    setBusy(false);
  };
  return <button type="button" className="btn btn-book tk-dl" onClick={() => { void make(); }} disabled={busy}>{busy ? (ar ? 'بنجهز…' : 'Preparing…') : (ar ? '⬇ احفظ الكيو آر على التليفون' : '⬇ Save the QR to your phone')}</button>;
}
