import fs from 'node:fs';
import { rateLimit } from '@/lib/ratelimit';
import { q } from '@/lib/db';
import { getSetting, setSetting } from './settings';
import { BookingError } from './errors';
import { EVENT_COLS, tr, hiddenReason, eventMedia, type EventRow } from './events';
import {
  bookingDetail, bookingText, confirmEventBookingAdmin, cancelEventBookingAdmin, approveProofAdmin, rejectProofAdmin,
  updateEventBooking, ticketUrl, parseDate,
} from './event-admin';
import { addEventMedia, deleteEventMedia, setEventCover, updateEventField, setEventActive, togglePayMethod, createEventQuick, parseTime, type EventField } from './event-content';
import { walletLabel } from './wallets';
import { waLink, normalizePhone, type WaResult } from './whatsapp';
import { scheduleLabel, dateLabel, upcomingDates } from '@/lib/event-dates';
import { uploadPath } from '@/lib/uploads';

/**
 * Telegram bot for the owner (separate from the guest bot). Every new event booking and every InstaPay /
 * Vodafone Cash receipt arrives here with buttons to approve, confirm, cancel or edit it, and events can be
 * created and edited step by step. Token and allowed chat IDs: Dashboard → Events → Settings.
 */

export type AdminBotConfig = { token: string; chat_ids: string[] };
export async function getAdminBotConfig(): Promise<AdminBotConfig> {
  const s = ((await getSetting<any>('admin_bot').catch(() => null)) ?? {}) as Partial<AdminBotConfig>;
  const ids = (s.chat_ids ?? []).map(String).filter(Boolean);
  return { token: s.token || process.env.ADMIN_BOT_TOKEN || '', chat_ids: ids.length ? ids : ['5622031108', '1815637749'] };
}
export async function saveAdminBotConfig(v: AdminBotConfig) { await setSetting('admin_bot', v); }

type Btn = { text: string; data?: string; url?: string };
type Kb = Btn[][];
export type ReplyKb = { keyboard: { text: string }[][]; resize_keyboard?: boolean; is_persistent?: boolean; one_time_keyboard?: boolean };

const markup = (kb?: Kb, replyKb?: ReplyKb) => {
  if (kb && kb.length) {
    return {
      inline_keyboard: kb
        .map((r) =>
          r
            .filter((b) => b.data || (b.url && /^https:\/\//.test(b.url)))
            .map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data!.slice(0, 64) }))
        )
        .filter((r) => r.length),
    };
  }
  if (replyKb) return replyKb;
  return undefined;
};

async function call<T = any>(token: string, method: string, body: Record<string, unknown> | FormData): Promise<T> {
  const isForm = body instanceof FormData;
  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: isForm ? undefined : { 'content-type': 'application/json' },
        body: isForm ? body : JSON.stringify(body),
      });
      const j: any = await res.json().catch(() => ({}));
      if (j.ok) return j.result as T;
      if (res.status === 429 && attempt < 3) {
        const waitSec = Math.min(15, Number(j?.parameters?.retry_after) || 3);
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      throw new Error(`Telegram ${method}: ${j.description ?? res.status}`);
    } catch (e: any) {
      lastErr = e as Error;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
  throw lastErr ?? new Error(`Telegram ${method} failed`);
}

export const adminApi = {
  async send(chatId: string, text: string, kb?: Kb, replyKb?: ReplyKb) {
    const { token } = await getAdminBotConfig(); if (!token) return null;
    return call(token, 'sendMessage', { chat_id: chatId, text: text.slice(0, 4000), reply_markup: markup(kb, replyKb), disable_web_page_preview: true });
  },
  async delete(chatId: string, messageId: number) {
    const { token } = await getAdminBotConfig(); if (!token) return null;
    return call(token, 'deleteMessage', { chat_id: chatId, message_id: messageId }).catch(() => null);
  },
  async edit(chatId: string, messageId: number, text: string, kb?: Kb) {
    const { token } = await getAdminBotConfig(); if (!token) return null;
    return call(token, 'editMessageText', { chat_id: chatId, message_id: messageId, text: text.slice(0, 4000), reply_markup: markup(kb), disable_web_page_preview: true }).catch(() => adminApi.send(chatId, text, kb));
  },
  async file(chatId: string, kind: 'photo' | 'document', bytes: Buffer, mime: string, caption: string, kb?: Kb) {
    const { token } = await getAdminBotConfig(); if (!token) return null;
    const realMime = detectMime(bytes, mime);
    const ext = extForMime(realMime);
    const sendAs = async (asKind: 'photo' | 'document') => {
      const fd = new FormData();
      fd.append('chat_id', chatId); fd.append('caption', caption.slice(0, 1000));
      if (kb) fd.append('reply_markup', JSON.stringify(markup(kb)));
      fd.append(asKind, new Blob([new Uint8Array(bytes)], { type: realMime }), `receipt.${ext}`);
      return call(token, asKind === 'photo' ? 'sendPhoto' : 'sendDocument', fd);
    };
    const tryPhoto = kind === 'photo' && isTgPhotoMime(realMime);
    if (tryPhoto) {
      try { return await sendAs('photo'); }
      catch (e) { console.error('[admin bot sendPhoto fallback->doc]', (e as Error).message); }
    }
    return sendAs('document');
  },
  /** A named file (e.g. the daily Excel). */
  async document(chatId: string, bytes: Buffer, filename: string, caption: string) {
    const { token } = await getAdminBotConfig(); if (!token) return null;
    const fd = new FormData();
    fd.append('chat_id', chatId); fd.append('caption', caption.slice(0, 1000));
    fd.append('document', new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    return call(token, 'sendDocument', fd);
  },
  async answer(id: string, text?: string) {
    const { token } = await getAdminBotConfig(); if (!token) return;
    await call(token, 'answerCallbackQuery', { callback_query_id: id, text }).catch(() => {});
  },
  async download(fileId: string): Promise<Buffer> {
    const { token } = await getAdminBotConfig();
    const f = await call<{ file_path: string }>(token, 'getFile', { file_id: fileId });
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`);
    if (!res.ok) throw new Error('download failed');
    return Buffer.from(await res.arrayBuffer());
  },
};

function detectMime(bytes: Buffer, fallback = 'application/octet-stream'): string {
  if (bytes.length >= 4) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
    if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    if (bytes.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  }
  return fallback || 'application/octet-stream';
}
const isTgPhotoMime = (m: string) => m === 'image/jpeg' || m === 'image/png' || m === 'image/webp';
const extForMime = (m: string) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' } as Record<string, string>)[m] || 'bin';

export const EVENTS_ONLY_CHAT_IDS = new Set(['1815637749']);
export const EXTRA_ROOM_CHAT_IDS = ['808528101'];

/** Chat IDs for room bookings and general hostel alerts (includes 5622031108 and 808528101, strictly excludes events-only IDs like 1815637749). */
export async function getOwnerRoomChatIds(): Promise<string[]> {
  const { chat_ids } = await getAdminBotConfig();
  const base = chat_ids.filter((id) => !EVENTS_ONLY_CHAT_IDS.has(String(id).trim()));
  return [...new Set([...base, ...EXTRA_ROOM_CHAT_IDS])];
}

async function toAll(text: string, kb?: Kb) {
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) return;
  for (const id of chat_ids) await adminApi.send(id, text, kb).catch((e) => console.error('[admin bot]', e.message));
}

async function toRoomsOnly(text: string, kb?: Kb) {
  const { token } = await getAdminBotConfig();
  if (!token) return;
  const ids = await getOwnerRoomChatIds();
  for (const id of ids) await adminApi.send(id, text, kb).catch((e) => console.error('[admin bot]', e.message));
}

/* ───────── Keyboards ───────── */

export const MAIN_MENU_KEYBOARD: ReplyKb = {
  keyboard: [
    [{ text: '📊 تقرير الفعاليات' }, { text: '📅 حجوزات اليوم' }],
    [{ text: '📋 الحجوزات القادمة' }, { text: '🎪 استعراض الفعاليات' }],
    [{ text: '➕ فعالية جديدة' }, { text: 'ℹ️ المساعدة' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

export const MAIN_INLINE_KB: Kb = [
  [{ text: '📊 تقرير الفعاليات والمبالغ', data: 'cmd:report' }, { text: '📅 حجوزات اليوم', data: 'cmd:today' }],
  [{ text: '📋 الحجوزات القادمة', data: 'cmd:bookings' }, { text: '🎪 استعراض الفعاليات', data: 'cmd:events' }],
  [{ text: '🌐 فتح الداش بورد بالموقع', url: 'https://villalaylahostel.com/dashboard/events' }],
];

async function bookingKb(b: any): Promise<Kb> {
  const open = !['cancelled', 'expired'].includes(b.status);
  const phone = normalizePhone(b.phone);
  const rows: Kb = [];
  if (open && b.status === 'pending_verification' && b.proof_id) rows.push([{ text: 'تأكيد الإيصال والحجز', data: `p:ok:${b.proof_id}` }, { text: 'رفض الإيصال', data: `p:no:${b.proof_id}` }]);
  else if (open && !b.confirmed_at) rows.push([{ text: 'تأكيد الحجز', data: `b:c:${b.id}` }]);
  if (open) rows.push([{ text: 'تعديل', data: `b:e:${b.id}` }, { text: 'إلغاء الحجز', data: `b:x:${b.id}` }]);
  rows.push([{ text: 'واتساب الضيف', url: phone ? `https://wa.me/${phone}` : '' }, { text: 'التذكرة', url: await ticketUrl(b) }]);
  return rows;
}

const waNote = (wa: WaResult, what: string) => wa.sent ? `\n${what} اتبعتت للضيف على واتساب.` : wa.link ? `\nابعت ${what} للضيف من الزرار (الرسالة مكتوبة جاهزة).` : '\nالضيف مش كاتب رقم موبايل.';
const waKb = (wa: WaResult, label: string): Kb => (!wa.sent && wa.link ? [[{ text: label, url: wa.link }]] : []);

/* ───────── Notifications (called by the website and the worker) ───────── */

/** Notifies event admins of a new booking. When a receipt photo was uploaded with the booking, sends it together and returns true. */
export async function notifyNewEventBooking(bookingId: string): Promise<boolean> {
  // The e-mails chosen in the event (ours and the partner's) get every booking too.
  const { emailEventBooking } = await import('./event-admin');
  await emailEventBooking(bookingId).catch((e) => console.error('[event mail]', (e as Error).message));
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) return false;
  const b = await bookingDetail(bookingId);
  if (b.admin_notified_at) return false;
  await q(`UPDATE event_bookings SET admin_notified_at=now() WHERE id=$1`, [bookingId]);
  const kb = await bookingKb(b);
  // If a transfer receipt was already uploaded with this booking, send the receipt photo directly with the booking details.
  if (b.proof_id) {
    const op = (await q<any>(`SELECT id, provider, proof, proof_mime, amount_cents, currency FROM online_payments WHERE id=$1`, [b.proof_id]))[0];
    if (op?.proof) {
      const msg = bookingText(b, 'حجز جديد') + '\n📎 صورة إيصال التحويل مرفقة — راجع الفلوس في التطبيق وبعدها أكّد.';
      const bytes = Buffer.isBuffer(op.proof) ? op.proof : Buffer.from(op.proof);
      const mime = detectMime(bytes, String(op.proof_mime || ''));
      const kind = isTgPhotoMime(mime) ? 'photo' : 'document';
      if (msg.length <= 1000) {
        for (const id of chat_ids) {
          await adminApi.file(id, kind, bytes, mime, msg, kb).catch((e) => console.error('[admin bot booking+proof]', e.message));
        }
      } else {
        await toAll(msg, kb);
        const shortCap = `🧾 إيصال ${walletLabel(op.provider, true)} · ${b.ticket_code}\n${tr(b.title, 'ar')} · ${b.event_date} · ${b.quantity} فرد\nالمبلغ: ${(Number(op.amount_cents) / 100).toLocaleString('en-US')} ${op.currency}`;
        for (const id of chat_ids) {
          await adminApi.file(id, kind, bytes, mime, shortCap, [[{ text: 'تأكيد الإيصال والحجز', data: `p:ok:${op.id}` }, { text: 'رفض', data: `p:no:${op.id}` }]]).catch((e) => console.error('[admin bot proof]', e.message));
        }
      }
      return true;
    }
  }
  const hint = b.pay_method === 'instapay' || b.pay_method === 'vodafone_cash'
    ? (b.status === 'pending_verification' ? '\nالإيصال وصل.' : `\nاختار ${walletLabel(b.pay_method, true)} ولسه مارفعش الإيصال.`)
    : b.pay_method === 'paymob' && b.status === 'awaiting_payment' ? '\nبيدفع بالبطاقة دلوقتي (Paymob).' : '';
  await toAll(bookingText(b, 'حجز جديد') + hint, kb);
  return false;
}

export async function notifyWalletProof(onlinePaymentId: string) {
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) return;
  const op = (await q<any>(`SELECT id, event_booking_id, provider, payer_name, payer_reference, proof, proof_mime, amount_cents, currency FROM online_payments WHERE id=$1`, [onlinePaymentId]))[0];
  if (!op?.event_booking_id) return;
  const b = await bookingDetail(op.event_booking_id);
  const caption = `إيصال ${walletLabel(op.provider, true)} · ${b.ticket_code}\n${tr(b.title, 'ar')} · ${b.event_date} · ${b.quantity} فرد\nالمبلغ: ${(Number(op.amount_cents) / 100).toLocaleString('en-US')} ${op.currency}\nالمحوِّل: ${op.payer_name || '—'}${op.payer_reference ? ` · رقم العملية ${op.payer_reference}` : ''}\nراجع الفلوس في التطبيق، وبعدها أكد.`;
  const kb: Kb = [[{ text: 'تأكيد الإيصال والحجز', data: `p:ok:${op.id}` }, { text: 'رفض', data: `p:no:${op.id}` }], [{ text: 'تفاصيل الحجز', data: `b:v:${b.id}` }]];
  for (const id of chat_ids) {
    if (op.proof) await adminApi.file(id, String(op.proof_mime).startsWith('image/') && !/heic|heif/.test(op.proof_mime) ? 'photo' : 'document', op.proof, op.proof_mime, caption, kb).catch((e) => console.error('[admin bot proof]', e.message));
    else await adminApi.send(id, caption, kb).catch(() => {});
  }
}

export async function notifyAttendance(bookingId: string) {
  const b = await bookingDetail(bookingId);
  await toAll(`${b.full_name} أكد إنه جاي · ${tr(b.title, 'ar')} ${b.start_time} · ${b.quantity} فرد (${b.ticket_code})`);
}

/** New room booking from the website: confirm it, and block the beds in the channel manager. */
export async function notifyNewRoomBooking(reservationId: string) {
  const r = (await q<any>(`SELECT r.reference, r.check_in::text ci, r.check_out::text co, r.guests_count, r.total_cents, r.deposit_cents, r.currency, g.full_name, g.phone, g.nationality, t.name->>'ar' t_ar, t.name->>'en' t_en
    FROM reservations r JOIN guests g ON g.id=r.guest_id LEFT JOIN room_types t ON t.id=r.room_type_id WHERE r.id=$1`, [reservationId]))[0];
  if (!r) return;
  await toRoomsOnly([
    `🛎 حجز غرفة جديد من الموقع · ${r.reference}`,
    `الاسم: ${r.full_name}${r.nationality ? ` (${r.nationality})` : ''}`,
    `الموبايل: ${r.phone || '—'}`,
    `الغرفة: ${r.t_ar || r.t_en || '—'} · ${r.guests_count} فرد`,
    `من ${r.ci} لـ ${r.co}`,
    `الإجمالي: ${(Number(r.total_cents) / 100).toLocaleString('en-US')} ${r.currency}`,
    ...(r.deposit_cents != null ? [`العربون أونلاين: ${(Number(r.deposit_cents) / 100).toLocaleString('en-US')} · الباقي يتحصل في الفندق: ${((Number(r.total_cents) - Number(r.deposit_cents)) / 100).toLocaleString('en-US')} ${r.currency}`] : []),
    '',
    ...( (await import('./direct-book-push')).pushMode() === 'on'
      ? ['⚡ جاري حجز وتأكيد الغرفة تلقائياً على Little Hotelier (Direct-Book)... هيوصلك إشعار فوري برقم التأكيد خلال ثوانٍ.']
      : [
          '١) أكّد الحجز من الداش بورد (Reservations).',
          '٢) اقفل نفس السرير/الأوضة في الشانل مانجر (Little Hotelier) وعلّم «Done in the channel manager».'
        ]
    ),  ].join('\n'));
}

/** A website room booking was paid by Paymob: it now waits for reception to confirm it. */

/** A website room booking was successfully booked or failed on Little Hotelier direct-book */
/** Alert staff/owner when a website room booking attempt fails or didn't complete */
export async function notifyBookingFailure(details: {
  fullName?: string;
  email?: string;
  phone?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  roomTypeId?: string;
  payMethod?: string;
  error: string;
  stack?: string;
}) {
  // Guard against bot spam flooding Telegram API and causing HTTP 429 rate-limits
  const dedupeKey = `tg_fail:${(details.email || details.phone || 'anon').toLowerCase()}:${details.error.slice(0, 40)}`;
  if (!rateLimit(dedupeKey, 2, 5 * 60_000)) return;

  let roomLabel = '—';
  if (details.roomTypeId) {
    try {
      const rt = (await q<any>(`SELECT name->>'ar' ar, name->>'en' en FROM room_types WHERE id=$1`, [details.roomTypeId]))[0];
      if (rt) roomLabel = rt.ar || rt.en || details.roomTypeId;
    } catch {}
  }

  await toRoomsOnly([
    `⚠️ تنبيه عاجل: فشل حجز غرفة على الموقع (لم يكتمل الحجز)!`,
    `• النزيل: ${details.fullName || '—'}`,
    `• الموبايل: ${details.phone || '—'}`,
    `• الإيميل: ${details.email || '—'}`,
    `• الغرفة: ${roomLabel}`,
    `• الفترة: من ${details.checkIn || '—'} لـ ${details.checkOut || '—'} (${details.guests ?? 1} فرد)`,
    `• طريقة الدفع: ${details.payMethod || 'hostel'}`,
    `• سبب الفشل / الخطأ: ${details.error}`,
    ...(details.stack ? [`• تفاصيل تقنية: ${details.stack.slice(0, 200)}`] : []),
    '',
    `يرجى التواصل مع النزيل سريعاً ومساعدته في إتمام الحجز.`
  ].join('\n'));
}

export async function notifyDirectBookResult(reservationId: string, success: boolean, refOrError: string, screenshotPath?: string | null) {
  const r = (await q<any>(`SELECT r.reference, r.check_in::text ci, r.check_out::text co, r.guests_count, g.full_name, t.name->>'ar' t_ar, t.name->>'en' t_en
    FROM reservations r JOIN guests g ON g.id=r.guest_id LEFT JOIN room_types t ON t.id=r.room_type_id WHERE r.id=$1`, [reservationId]))[0];
  if (!r) return;
  if (success) {
    const confirmationText = refOrError && !/email/i.test(refOrError) ? `#${refOrError}` : 'مؤكد في الحساب';
    await toRoomsOnly([
      `✅ تم حجز وتأكيد الغرفة تلقائياً على Little Hotelier (Direct-Book)!`,
      `• كود الموقع: ${r.reference}`,
      `• رقم التأكيد في Little Hotelier: ${confirmationText}`,
      `• النزيل: ${r.full_name} (${r.guests_count} فرد)`,
      `• الغرفة: ${r.t_ar || r.t_en || '—'}`,
      `• الفترة: من ${r.ci} لـ ${r.co}`,
      `🔒 السراير اتقفلت رسمياً في Little Hotelier وكل القنوات.`
    ].join('\n'));
  } else {
    const isSoldOut = /sold out|unavailable/i.test(refOrError);
    const msg = isSoldOut ? [
      `⚠️ إلغاء تلقائي: الغرفة محجوزة بالفعل على Little Hotelier (سولد أوت)!`,
      `• كود الموقع: ${r.reference}`,
      `• النزيل: ${r.full_name} (${r.guests_count} فرد)`,
      `• الغرفة: ${r.t_ar || r.t_en || '—'}`,
      `• الفترة: من ${r.ci} لـ ${r.co}`,
      `• السبب: الغرفة ممتلئة تماماً على ليتل هوتلير في هذه التواريخ.`,
      `🛑 تم إلغاء حجز الموقع تلقائياً وتحديث الموقع لمنع أي حجز آخر.`
    ].join('\n') : [
      `⚠️ تنبيه: تعذر الحجز التلقائي على Little Hotelier!`,
      `• كود الموقع: ${r.reference}`,
      `• النزيل: ${r.full_name} (${r.guests_count} فرد)`,
      `• الغرفة: ${r.t_ar || r.t_en || '—'}`,
      `• الفترة: من ${r.ci} لـ ${r.co}`,
      `• السبب: ${refOrError}`,
      `يرجى مراجعة الحجز أو حجزه يدوياً في الشانل مانجر.`
    ].join('\n');
    await toRoomsOnly(msg);
    if (screenshotPath && fs.existsSync(screenshotPath)) {
      try {
        const bytes = fs.readFileSync(screenshotPath);
        const ids = await getOwnerRoomChatIds();
        for (const id of ids) {
          await adminApi.file(id, 'photo', bytes, 'image/png', `📸 لقطة شاشة الخطأ · ${r.reference}`).catch(() => {});
        }
      } catch {}
    }
  }
}

export async function notifyRoomPaid(reservationId: string, amountCents: number) {
  const r = (await q<any>(`SELECT r.reference, r.currency FROM reservations r WHERE r.id=$1`, [reservationId]))[0];
  if (!r) return;
  await notifyNewRoomBooking(reservationId);
  await toRoomsOnly(`💳 اتدفع أونلاين بـ Paymob: ${(amountCents / 100).toLocaleString('en-US')} ${r.currency} · ${r.reference}\nالحجز مستني تأكيد الاستقبال من الداش بورد.`);
}

/** A WhatsApp to a taxi driver that could not go out automatically: one tap for the owner to send it. */
export async function notifyDriverMessage(what: string, wa: WaResult) {
  if (wa.sent) return;
  await toRoomsOnly(what + (wa.link ? '\nاضغط الزرار وابعتها للسواق على واتساب.' : '\nرقم السواق مش مظبوط.'), waKb(wa, 'ابعت للسواق على واتساب'));
}

export async function notifyReminder(b: any, wa: WaResult) {
  if (wa.sent) return; // sent automatically; nothing for the owner to do
  await toAll(`تذكير الحضور لـ ${b.full_name} (${tr(b.title, 'ar')} ${b.start_time}).${wa.link ? ' اضغط الزرار وابعته على واتساب.' : ' الضيف مش كاتب رقم.'}`, waKb(wa, 'ابعت التذكير على واتساب'));
}

/* ───────── Conversation state ───────── */

type State = { step?: string; eventId?: string; bookingId?: string; field?: string; draft?: Record<string, any>; mediaKind?: string; added?: number };
const getState = async (chat: string): Promise<State> => ((await q<any>(`SELECT state FROM admin_bot_state WHERE chat_id=$1`, [chat]))[0]?.state ?? {}) as State;
const setState = (chat: string, s: State) => q(`INSERT INTO admin_bot_state(chat_id,state,updated_at) VALUES($1,$2,now()) ON CONFLICT (chat_id) DO UPDATE SET state=EXCLUDED.state, updated_at=now()`, [chat, JSON.stringify(s)]);
const clearState = (chat: string) => setState(chat, {});

const HELP = [
  '🌿 لوحة تحكم بوت إدارة فعاليات فيلا ليلى',
  '',
  'الأوامر السريعة بالأزرار:',
  '• 📊 تقرير الفعاليات · إجمالي الحضور والوجبات والمبالغ لكل إيفنت',
  '• 📅 حجوزات اليوم · قائمة حجوزات وتذاكر اليوم',
  '• 📋 الحجوزات القادمة · حجوزات الأيام القادمة',
  '• 🎪 استعراض الفعاليات · تعديل البيانات، الأسعار، الصور والفيديوهات',
  '• ➕ فعالية جديدة · إضافة فعالية جديدة خطوة بخطوة',
  '• ❌ إلغاء · إلغاء أي خطوة حالية',
  '',
  'كل حجز جديد وكل إيصال تحويل (InstaPay / فودافون كاش) بيوصلك هنا فوراً بأزرار التأكيد أو الإلغاء.',
].join('\n');

const EV_FIELDS: [EventField | string, string][] = [
  ['title_ar', 'الاسم عربي'], ['title_en', 'الاسم إنجليزي'], ['description_ar', 'الوصف عربي'], ['description_en', 'الوصف إنجليزي'],
  ['summary_ar', 'سطر مختصر عربي'], ['summary_en', 'سطر مختصر إنجليزي'], ['includes', 'بيشمل إيه'],
  ['date', 'التاريخ'], ['weekdays', 'أيام التكرار'], ['ends_on', 'آخر يوم للتكرار'], ['start_time', 'وقت البداية'], ['end_time', 'وقت النهاية'],
  ['price', 'السعر'], ['guest_price', 'سعر النزلاء'], ['cost', 'التكلفة للفرد'], ['capacity', 'عدد الأماكن'],
];
const FIELD_HINT: Record<string, string> = {
  date: 'اكتب التاريخ، مثلاً 2026-11-05 أو 5/11 (الفعالية هتبقى يوم واحد).',
  weekdays: 'اكتب الأيام، مثلاً: الجمعة السبت. أو اكتب: يومي.',
  ends_on: 'اكتب آخر تاريخ للتكرار، أو - لو مفيش نهاية.',
  start_time: 'اكتب الوقت، مثلاً 19:00 أو 7 م.', end_time: 'اكتب الوقت، مثلاً 22:30 أو 10:30 م.',
  price: 'اكتب السعر بالجنيه، مثلاً 350.', guest_price: 'اكتب سعر نزلاء الفندق، أو - لو نفس السعر.', cost: 'اكتب تكلفة الفرد بالجنيه.',
  capacity: 'اكتب عدد الأماكن في اليوم، أو 0 لو مفتوح.', includes: 'اكتب كل حاجة في سطر.',
};

async function eventRow(id: string) { return (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE id=$1`, [id]))[0]; }

async function eventCard(e: EventRow): Promise<{ text: string; kb: Kb }> {
  const media = await eventMedia(e.id);
  const meals = media.filter((m) => m.kind === 'meal').length, videos = media.filter((m) => m.kind === 'video').length;
  const hidden = hiddenReason(e);
  const sched = scheduleLabel(e, 'ar', (d) => dateLabel(d, 'ar', { weekday: 'long', day: 'numeric', month: 'long' }));
  const text = [
    `${tr(e.title, 'ar')}${e.title?.en && e.title.en !== e.title.ar ? ` / ${e.title.en}` : ''}`,
    `${sched} · ${e.start_time}–${e.end_time}`,
    `السعر: ${Number(e.price_cents) / 100} جنيه${e.guest_price_cents != null ? ` · النزلاء ${Number(e.guest_price_cents) / 100}` : ''} · الأماكن: ${e.capacity ?? 'مفتوح'}`,
    `الدفع: ${(e.pay_methods ?? []).map((m) => (m === 'cash' ? 'كاش في المكان' : m === 'paymob' ? 'بطاقة' : walletLabel(m, true))).join('، ') || '—'}`,
    `الصور: غلاف ${e.image ? 'موجود' : 'مفيش'} · صور وجبات ${meals} · فيديو ${videos}`,
    hidden ? `مش ظاهرة على الموقع: ${hidden}` : '🟢 ظاهرة على الموقع',
    tr(e.description, 'ar') ? `\n${tr(e.description, 'ar').slice(0, 500)}` : '',
  ].filter(Boolean).join('\n');
  const kb: Kb = [
    [{ text: '📊 تقرير وإحصائيات الحجز', data: `rpt:v:${e.id}:` }, { text: '📋 الحجوزات', data: `e:b:${e.id}` }],
    [{ text: '✏️ تعديل البيانات', data: `e:f:${e.id}` }, { text: '💳 طرق الدفع', data: `e:p:${e.id}` }],
    [{ text: '🖼️ صورة الغلاف', data: `e:m:cover:${e.id}` }, { text: '🌅 شكل صفحة الفعالية', data: `e:m:hero:${e.id}` }],
    [{ text: '🍽️ صور الوجبات', data: `e:m:meal:${e.id}` }, { text: '🎬 فيديو', data: `e:m:video:${e.id}` }],
    [{ text: '🗑️ حذف وسائط', data: `e:d:${e.id}` }],
    [{ text: e.active ? '👁️ إخفاء من الموقع' : '🟢 نشر على الموقع', data: `e:a:${e.id}` }, { text: '🌐 فتح بالموقع', url: `${(await ticketUrl({ ticket_code: '' })).replace(/\/tickets\/$/, '')}/events/${e.slug}` }],
    [{ text: '🔙 قائمة الفعاليات', data: 'cmd:events' }, { text: '🏠 الرئيسية', data: 'cmd:help' }],
  ];
  return { text, kb };
}

async function showReportMenu(chat: string, editMid?: number) {
  const today = todayCairo();
  const events = await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE active=true ORDER BY (once_date = $1::date) DESC, sort_order, slug`, [today]);
  if (!events.length) return adminApi.send(chat, 'مفيش فعاليات نشطة حالياً.');

  const todayEvent = events.find((e) => e.once_date === today || e.recurrence === 'daily');
  const buttons: Kb = [];
  if (todayEvent) {
    buttons.push([{ text: `🌟 تقرير إيفنت اليوم (${tr(todayEvent.title, 'ar') || tr(todayEvent.title, 'en')})`, data: `rpt:v:${todayEvent.id}:${today}` }]);
  }
  for (const e of events) {
    const title = tr(e.title, 'ar') || tr(e.title, 'en');
    buttons.push([{ text: `📊 ${title}${e.once_date ? ` (${e.once_date})` : ''}`, data: `rpt:v:${e.id}:` }]);
  }
  buttons.push([{ text: '🏠 القائمة الرئيسية', data: 'cmd:help' }]);

  const text = '📊 تقارير وإحصائيات الفعاليات:\nاختار الفعالية لعرض تقرير شامل بعدد الحاضرين، الوجبات، والمبالغ المالية بالتفصيل:';
  if (editMid) return adminApi.edit(chat, editMid, text, buttons).catch(() => adminApi.send(chat, text, buttons));
  return adminApi.send(chat, text, buttons);
}

async function showEventReport(chat: string, eventId: string, targetDate?: string, editMid?: number) {
  const e = await eventRow(eventId);
  if (!e) return adminApi.send(chat, 'الفعالية مش موجودة.');

  const today = todayCairo();
  let date = targetDate || '';
  if (!date) {
    if (e.once_date) {
      date = e.once_date;
    } else {
      const dRow = (await q<any>(`SELECT event_date FROM event_bookings WHERE event_id=$1 AND status NOT IN ('cancelled','expired') ORDER BY ABS(event_date - $2::date) LIMIT 1`, [eventId, today]))[0];
      date = dRow?.event_date ? new Date(dRow.event_date).toISOString().slice(0, 10) : today;
    }
  }

  const sumRows = await q<any>(`
    SELECT 
      count(*)::int as bookings_count,
      COALESCE(SUM(quantity), 0)::int as total_people,
      COALESCE(SUM(CASE WHEN dinner THEN quantity ELSE 0 END), 0)::int as total_dinners,
      COALESCE(SUM(total_cents), 0)::bigint as total_cents,
      COALESCE(SUM(CASE WHEN status='pay_on_site' THEN total_cents ELSE 0 END), 0)::bigint as onsite_cents,
      COALESCE(COUNT(CASE WHEN status='pay_on_site' THEN 1 END), 0)::int as onsite_count,
      COALESCE(SUM(CASE WHEN status='awaiting_payment' THEN total_cents ELSE 0 END), 0)::bigint as awaiting_cents,
      COALESCE(COUNT(CASE WHEN status='awaiting_payment' THEN 1 END), 0)::int as awaiting_count,
      COALESCE(SUM(CASE WHEN status='paid' THEN total_cents ELSE 0 END), 0)::bigint as paid_cents,
      COALESCE(COUNT(CASE WHEN status='paid' THEN 1 END), 0)::int as paid_count,
      COALESCE(COUNT(CASE WHEN is_hotel_guest THEN 1 END), 0)::int as hotel_guests_count
    FROM event_bookings
    WHERE event_id = $1
      AND event_date = $2
      AND status NOT IN ('cancelled', 'expired')
  `, [eventId, date]);
  const s = sumRows[0] || {};

  const bookings = await q<any>(`
    SELECT ticket_code, full_name, phone, quantity, total_cents, status, pay_method, dinner, attendees, is_hotel_guest, checked_in_at
    FROM event_bookings
    WHERE event_id = $1
      AND event_date = $2
      AND status NOT IN ('cancelled', 'expired')
    ORDER BY created_at ASC
  `, [eventId, date]);

  const dateFmt = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Africa/Cairo' }).format(new Date(date + 'T12:00:00Z'));
  const isToday = date === today;

  const lines = [
    `📊 تقرير فعالية: ${tr(e.title, 'ar') || tr(e.title, 'en')}`,
    `📅 التاريخ: ${dateFmt} ${isToday ? '🟢 (اليوم)' : ''}`,
    `⏰ الموعد: من ${e.start_time} إلى ${e.end_time}`,
    `══════════════════════`,
    `👥 الحضور والأماكن:`,
    `• إجمالي عدد الحاضرين: ${s.total_people || 0} فرد`,
    `• إجمالي الحجوزات السارية: ${s.bookings_count || 0} حجز`,
    `• عدد وجبات العشاء 🍽️: ${s.total_dinners || 0} وجبة`,
    `• السعة الاستيعابية: ${e.capacity ? `${e.capacity} فرد (المتبقي: ${Math.max(0, e.capacity - (s.total_people || 0))})` : 'مفتوحة'}`,
    s.hotel_guests_count ? `• حجوزات نزلاء الفندق 🏨: ${s.hotel_guests_count} فرد` : '',
    ``,
    `💰 المبالغ المالية:`,
    `• الإجمالي المتوقع: ${((s.total_cents || 0) / 100).toLocaleString('en-US')} جنيه`,
    `• الدفع في المكان (Pay on site): ${((s.onsite_cents || 0) / 100).toLocaleString('en-US')} جنيه (${s.onsite_count || 0} حجز)`,
    `• في انتظار التحويل (InstaPay/أخرى): ${((s.awaiting_cents || 0) / 100).toLocaleString('en-US')} جنيه (${s.awaiting_count || 0} حجز)`,
    `• مدفوع ومؤكد: ${((s.paid_cents || 0) / 100).toLocaleString('en-US')} جنيه (${s.paid_count || 0} حجز)`,
    `══════════════════════`,
  ].filter(Boolean);

  if (bookings.length > 0) {
    lines.push(`📋 كشف الحضور بالتفصيل:`);
    bookings.forEach((b: any, idx: number) => {
      const stLabel = b.status === 'paid' ? '✅ مدفوع' : b.status === 'pay_on_site' ? '💵 دفع بالمكان' : '⏳ مستني دفع';
      let extra = '';
      if (b.attendees && Array.isArray(b.attendees) && b.attendees.length) {
        extra = ' · مرافق: ' + b.attendees.map((a: any) => `${a.name} (${a.phone})`).filter(Boolean).join('، ');
      }
      const meal = b.dinner ? ' · 🍽️ عشاء' : '';
      const guest = b.is_hotel_guest ? ' · 🏨 نزيل' : '';
      lines.push(`${idx + 1}. ${b.full_name} (${b.quantity} فرد) · ${(b.total_cents / 100).toLocaleString('en-US')} ج [${stLabel}]${guest}${meal}`);
      if (b.phone) lines.push(`   📞 ${b.phone}${extra}`);
    });
  } else {
    lines.push(`لا توجد حجوزات مسجلة لهذا التاريخ.`);
  }

  const kb: Kb = [
    [{ text: '🔄 تحديث التقرير اللحظي', data: `rpt:v:${eventId}:${date}` }],
    [{ text: '📋 كروت الحجوزات', data: `e:b:${eventId}` }, { text: '🎪 باقي الفعاليات', data: 'cmd:report' }],
    [{ text: '🏠 القائمة الرئيسية', data: 'cmd:help' }],
  ];

  const fullText = lines.join('\n');
  if (editMid) return adminApi.edit(chat, editMid, fullText, kb).catch(() => adminApi.send(chat, fullText, kb));
  return adminApi.send(chat, fullText, kb);
}

async function listBookings(chat: string, from: string, to: string, eventId?: string) {
  const rows = await q<any>(`SELECT b.id FROM event_bookings b WHERE b.event_date BETWEEN $1 AND $2 AND b.status NOT IN ('cancelled','expired')
     AND NOT (b.status='awaiting_payment' AND b.hold_expires_at < now()) AND ($3::uuid IS NULL OR b.event_id=$3) ORDER BY b.event_date, b.created_at LIMIT 30`, [from, to, eventId ?? null]);
  if (!rows.length) {
    return adminApi.send(chat, `مفيش حجوزات في الفترة من ${from} لـ ${to}.`, [
      [{ text: '📅 حجوزات اليوم', data: 'cmd:today' }, { text: '📋 الحجوزات القادمة', data: 'cmd:bookings' }],
      [{ text: '🎪 استعراض الفعاليات', data: 'cmd:events' }, { text: '🏠 الرئيسية', data: 'cmd:help' }],
    ]);
  }
  await adminApi.send(chat, `📋 ${rows.length} حجز من ${from} لـ ${to}:`);
  for (const r of rows) { const b = await bookingDetail(r.id); await adminApi.send(chat, bookingText(b, 'حجز'), await bookingKb(b)); }
}

const todayCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const plusDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function sendWelcome(chat: string) {
  await adminApi.send(chat, 'أهلاً بك في بوت إدارة فعاليات فيلا ليلى 🌿\nلوحة المفاتيح السريعة مفعّلة في الأسفل ⬇️', undefined, MAIN_MENU_KEYBOARD);
  return adminApi.send(chat, HELP, MAIN_INLINE_KB);
}

/* ───────── Update handler ───────── */

export async function handleAdminUpdate(u: any) {
  const { chat_ids } = await getAdminBotConfig();
  const msg = u.message ?? u.callback_query?.message;
  const chat = String(msg?.chat?.id ?? u.callback_query?.from?.id ?? '');
  if (!chat) return;
  if (!chat_ids.includes(chat)) {
    if (u.message) await adminApi.send(chat, `البوت ده للإدارة بس. رقم المحادثة بتاعك: ${chat}`).catch(() => {});
    return;
  }
  const actor = `telegram:${chat}`;
  try {
    if (u.callback_query) return await onCallback(chat, actor, u.callback_query);
    if (u.message) return await onMessage(chat, actor, u.message);
  } catch (e: any) {
    const m = e instanceof BookingError ? (e.message && e.message !== e.code ? e.message : e.code) : 'حصل خطأ، جرب تاني.';
    if (!(e instanceof BookingError)) console.error('[admin bot]', e);
    if (u.callback_query) await adminApi.answer(u.callback_query.id, String(m).slice(0, 180));
    await adminApi.send(chat, `مقدرتش: ${m}`, undefined, MAIN_MENU_KEYBOARD).catch(() => {});
  }
}

async function onCallback(chat: string, actor: string, cq: any) {
  const data: string = cq.data ?? '';
  const mid: number = cq.message?.message_id;
  const [k, a, x, y] = data.split(':');
  await adminApi.answer(cq.id);

  if (k === 'cmd') {
    if (a === 'report') return showReportMenu(chat, mid);
    if (a === 'today') { const t = todayCairo(); return listBookings(chat, t, t); }
    if (a === 'bookings') { const t = todayCairo(); return listBookings(chat, t, plusDays(t, 14)); }
    if (a === 'events') return listEvents(chat);
    if (a === 'help') return sendWelcome(chat);
    if (a === 'cancel') {
      await clearState(chat);
      return adminApi.send(chat, 'تمام، تم الإلغاء والرجوع للقائمة.', MAIN_INLINE_KB, MAIN_MENU_KEYBOARD);
    }
  }

  if (k === 'rpt') {
    if (a === 'v') return showEventReport(chat, x, y, mid);
    if (a === 'm') return showReportMenu(chat, mid);
  }

  if (k === 'n') return startNew(chat);
  if (k === 'p') { // receipt
    if (a === 'ok') {
      const { b, wa } = await approveProofAdmin(x, actor);
      await adminApi.send(chat, `${bookingText(b, 'اتأكد الإيصال والحجز')}${waNote(wa, 'رسالة التأكيد')}`, [...waKb(wa, 'ابعت التأكيد على واتساب'), ...(await bookingKb(b))]);
    } else {
      const b = await rejectProofAdmin(x, actor);
      if (b) {
        const ar = b.language === 'ar';
        const text = ar ? `أهلاً ${b.full_name.split(/\s+/)[0]}، مش لاقيين التحويل الخاص بحجز ${b.ticket_code}. ممكن تبعت الإيصال تاني من هنا: ${await ticketUrl(b)}` : `Hi ${b.full_name.split(/\s+/)[0]}, we couldn't find your transfer for booking ${b.ticket_code}. Please send the receipt again here: ${await ticketUrl(b)}`;
        await adminApi.send(chat, `اترفض الإيصال (${b.ticket_code}). الضيف يقدر يرفعه تاني خلال 12 ساعة.`, [[{ text: 'بلّغ الضيف على واتساب', url: waLink(normalizePhone(b.phone), text) ?? '' }]]);
      }
    }
    return;
  }

  if (k === 'b') { // booking
    const id = x;
    if (a === 'v') { const b = await bookingDetail(id); return adminApi.send(chat, bookingText(b), await bookingKb(b)); }
    if (a === 'c') {
      const { b, wa } = await confirmEventBookingAdmin(id, actor);
      return adminApi.edit(chat, mid, `${bookingText(b, 'اتأكد الحجز')}${waNote(wa, 'رسالة التأكيد')}`, [...waKb(wa, 'ابعت التأكيد على واتساب'), ...(await bookingKb(b))]);
    }
    if (a === 'x') return adminApi.send(chat, 'أكيد عايز تلغي الحجز ده؟ الضيف هيتبعتله رسالة على واتساب.', [[{ text: 'أيوه، الغي', data: `b:xx:${id}` }, { text: 'إلغاء مع كتابة السبب', data: `b:xr:${id}` }], [{ text: 'لا', data: `b:v:${id}` }]]);
    if (a === 'xr') { await setState(chat, { step: 'cancel_reason', bookingId: id }); return adminApi.send(chat, 'اكتب سبب الإلغاء (هيتبعت للضيف).', [[{ text: '❌ تراجع', data: 'cmd:cancel' }]]); }
    if (a === 'xx') return doCancel(chat, actor, id, null);
    if (a === 'e') return adminApi.send(chat, 'تعدل إيه في الحجز؟', [
      [{ text: 'التاريخ', data: `bf:date:${id}` }, { text: 'العدد', data: `bf:quantity:${id}` }],
      [{ text: 'الاسم', data: `bf:full_name:${id}` }, { text: 'الموبايل', data: `bf:phone:${id}` }, { text: 'الإيميل', data: `bf:email:${id}` }],
      [{ text: '❌ إلغاء', data: `b:v:${id}` }],
    ]);
  }
  if (k === 'bf') {
    await setState(chat, { step: 'booking_field', bookingId: x, field: a });
    return adminApi.send(chat, a === 'date' ? 'اكتب التاريخ الجديد، مثلاً 2026-11-05 أو 5/11.' : a === 'quantity' ? 'اكتب العدد الجديد (السعر هيتحسب تاني).' : 'اكتب القيمة الجديدة.', [[{ text: '❌ إلغاء', data: `b:v:${x}` }]]);
  }

  if (k === 'e') { // event
    if (a === 'l') return listEvents(chat);
    if (a === 'v') { const e = await eventRow(x); const c = await eventCard(e); return adminApi.send(chat, c.text, c.kb); }
    if (a === 'f') return adminApi.send(chat, 'اختار اللي عايز تعدله:', [...chunk(EV_FIELDS.map(([f, l]) => ({ text: l, data: `ef:${f}:${x}` })), 2), [{ text: '🔙 رجوع للفعالية', data: `e:v:${x}` }]]);
    if (a === 'b') { const t = todayCairo(); return listBookings(chat, t, plusDays(t, 60), x); }
    if (a === 'a') { const e = await eventRow(x); await setEventActive(x, !e.active, actor); const c = await eventCard(await eventRow(x)); return adminApi.edit(chat, mid, c.text, c.kb); }
    if (a === 'p') return payMenu(chat, x);
    if (a === 'pt') { await togglePayMethod(y, x, actor); return payMenu(chat, y, mid); }
    if (a === 'm') { // x = cover|meal|video, y = id
      await setState(chat, { step: 'media', eventId: y, mediaKind: x, added: 0 });
      return adminApi.send(chat, x === 'cover' ? 'ابعت صورة الغلاف (اللي بتظهر في قايمة الفعاليات).' : x === 'hero' ? 'ابعت صور أو فيديو لأعلى صفحة الفعالية (مختلفين عن صورة الغلاف). لما تخلص اضغط "تم الانتهاء".' : x === 'meal' ? 'ابعت صور الوجبات (ممكن أكتر من صورة). لما تخلص اضغط "تم الانتهاء".' : 'ابعت الفيديو (من تليجرام لحد 20 ميجا، الأكبر ارفعه من الداش بورد) أو لينك يوتيوب / إنستجرام.', [
        [{ text: '✅ تم الانتهاء', data: `m:done:${y}` }, { text: '❌ إلغاء', data: `e:v:${y}` }]
      ]);
    }
    if (a === 'd') {
      const media = await eventMedia(x);
      if (!media.length) return adminApi.send(chat, 'مفيش صور وجبات أو فيديوهات على الفعالية دي.', [[{ text: '🔙 رجوع للفعالية', data: `e:v:${x}` }]]);
      return adminApi.send(chat, 'اختار اللي عايز تحذفه:', [...chunk(media.map((m, i) => ({ text: `${m.kind === 'meal' ? 'صورة وجبة' : m.kind === 'video' ? 'فيديو' : m.kind === 'hero' ? 'شكل الصفحة' : 'صورة'} ${i + 1}`, data: `md:${m.id}` })), 2), [{ text: '🔙 رجوع', data: `e:v:${x}` }]]);
    }
  }
  if (k === 'ef') {
    await setState(chat, { step: 'event_field', eventId: x, field: a });
    return adminApi.send(chat, FIELD_HINT[a] ?? 'اكتب القيمة الجديدة.', [[{ text: '❌ إلغاء', data: `e:v:${x}` }]]);
  }
  if (k === 'md') {
    const evId = await deleteEventMedia(a, actor);
    return adminApi.send(chat, 'اتحذف.', evId ? [[{ text: 'رجوع للفعالية', data: `e:v:${evId}` }]] : undefined);
  }
  if (k === 'm' && a === 'done') {
    const id = x;
    await clearState(chat);
    if (id) {
      const c = await eventCard(await eventRow(id));
      return adminApi.send(chat, 'تمام، تم حفظ الوسائط.\n\n' + c.text, c.kb);
    }
    return adminApi.send(chat, 'تمام، تم الانتهاء والرجوع للقائمة.', MAIN_INLINE_KB, MAIN_MENU_KEYBOARD);
  }
}

async function doCancel(chat: string, actor: string, id: string, reason: string | null) {
  const { b, wa } = await cancelEventBookingAdmin(id, actor, reason);
  await adminApi.send(chat, `${bookingText(b, 'اتلغى الحجز')}${waNote(wa, 'رسالة الإلغاء')}`, waKb(wa, 'ابعت الإلغاء على واتساب'));
}

async function payMenu(chat: string, id: string, mid?: number) {
  const e = await eventRow(id);
  const on = (m: string) => (e.pay_methods ?? []).includes(m as any);
  const kb: Kb = [
    [{ text: `${on('instapay') ? '[x]' : '[ ]'} إنستا باي`, data: `e:pt:instapay:${id}` }],
    [{ text: `${on('cash') ? '[x]' : '[ ]'} كاش في المكان`, data: `e:pt:cash:${id}` }, { text: `${on('paymob') ? '[x]' : '[ ]'} بطاقة`, data: `e:pt:paymob:${id}` }],
    [{ text: '🔙 رجوع للفعالية', data: `e:v:${id}` }],
  ];
  const text = 'طرق الدفع المتاحة للفعالية دي (اضغط عشان تشغل أو تقفل):';
  return mid ? adminApi.edit(chat, mid, text, kb) : adminApi.send(chat, text, kb);
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function listEvents(chat: string) {
  const rows = await q<EventRow>(`SELECT ${EVENT_COLS} FROM events ORDER BY active DESC, sort_order, slug`);
  if (!rows.length) return adminApi.send(chat, 'مفيش فعاليات لسه. ابدأ بإنشاء واحدة:', [[{ text: '➕ فعالية جديدة', data: 'n:start' }]]);
  return adminApi.send(chat, '🎪 الفعاليات المتاحة:\n(اضغط على اسم الفعالية لتعديلها أو إدارة الصور والفيديوهات)', [
    ...rows.map((e) => [{ text: `${e.active && !hiddenReason(e) ? (e.coming_soon ? '⏳ (قريبًا)' : '🟢') : '⚪ (مخفية)'} ${tr(e.title, 'ar')}`, data: `e:v:${e.id}` }]),
    [{ text: '➕ إنشاء فعالية جديدة', data: 'n:start' }],
    [{ text: '🏠 القائمة الرئيسية', data: 'cmd:help' }],
  ]);
}

const NEW_STEPS: [string, string][] = [
  ['title', 'اسم الفعالية؟'],
  ['date', 'التاريخ؟ مثلاً 2026-11-05 أو 5/11'],
  ['start', 'بتبدأ الساعة كام؟ مثلاً 19:00 أو 7 م'],
  ['end', 'بتخلص الساعة كام؟'],
  ['price', 'سعر التذكرة للفرد بالجنيه؟'],
  ['capacity', 'عدد الأماكن؟ (0 لو مفتوح)'],
  ['description', 'اكتب وصف الفعالية (الأكل، البرنامج، أي تفاصيل).'],
];

async function onMessage(chat: string, actor: string, m: any) {
  const text: string = (m.text ?? m.caption ?? '').trim();
  const st = await getState(chat);

  if (/^\/(start|help)/.test(text) || text === 'ℹ️ المساعدة' || text === 'المساعدة' || text === 'مساعدة') {
    await clearState(chat);
    return sendWelcome(chat);
  }
  if (/^\/(report|stats)/.test(text) || text === '📊 تقرير الفعاليات' || text === 'تقرير الفعاليات' || text === 'تقرير' || text === 'التقرير' || text === 'احصائيات') {
    await clearState(chat);
    return showReportMenu(chat);
  }
  if (/كاريوكي|karaoke/i.test(text)) {
    await clearState(chat);
    const karaokeEvent = (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE slug LIKE '%karaoke%' LIMIT 1`))[0];
    if (karaokeEvent) {
      return showEventReport(chat, karaokeEvent.id, karaokeEvent.once_date || todayCairo());
    }
  }
  // Sign-in code for the Little Hotelier reader: /lhcode 123456
  const lh = text.match(/^\/lhcode\s+([0-9A-Za-z]{4,10})$/);
  if (lh) {
    await setSetting('lh_otp', { code: lh[1], at: new Date().toISOString() });
    return adminApi.send(chat, 'تمام، الكود اتبعت لقارئ Little Hotelier.');
  }
  if (/^\/cancel/.test(text) || text === '❌ إلغاء' || text === 'إلغاء') {
    await clearState(chat);
    return adminApi.send(chat, 'تمام، تم الإلغاء والرجوع للقائمة.', MAIN_INLINE_KB, MAIN_MENU_KEYBOARD);
  }
  if (/^\/events/.test(text) || text === '🎪 استعراض الفعاليات' || text === '🎪 الفعاليات' || text === 'الفعاليات') {
    await clearState(chat);
    return listEvents(chat);
  }
  if (/^\/today/.test(text) || text === '📅 حجوزات اليوم' || text === 'حجوزات اليوم') {
    await clearState(chat);
    const t = todayCairo();
    return listBookings(chat, t, t);
  }
  if (/^\/bookings/.test(text) || text === '📋 الحجوزات القادمة' || text === 'الحجوزات القادمة' || text === 'الحجوزات') {
    await clearState(chat);
    const t = todayCairo();
    return listBookings(chat, t, plusDays(t, 14));
  }
  if (/^\/new/.test(text) || text === '➕ فعالية جديدة' || text === 'فعالية جديدة' || text === 'n:start') {
    return startNew(chat);
  }

  if (st.step === 'media' && st.eventId) return onMedia(chat, actor, m, st, text);
  if (st.step === 'new' && st.draft) return onNewStep(chat, actor, st, m, text);
  if (st.step === 'event_field' && st.eventId && st.field) {
    if (!text) return adminApi.send(chat, 'اكتب القيمة نص.');
    const e = await updateEventField(st.eventId, st.field as EventField, text, actor);
    await clearState(chat);
    const c = await eventCard(e);
    return adminApi.send(chat, 'اتحفظ واتحدث على الموقع.\n\n' + c.text, c.kb);
  }
  if (st.step === 'booking_field' && st.bookingId && st.field) {
    const b = await updateEventBooking(st.bookingId, st.field as any, text, actor);
    await clearState(chat);
    return adminApi.send(chat, bookingText(b, 'اتعدل الحجز'), await bookingKb(b));
  }
  if (st.step === 'cancel_reason' && st.bookingId) { await clearState(chat); return doCancel(chat, actor, st.bookingId, text.slice(0, 300)); }
  return sendWelcome(chat);
}

async function startNew(chat: string) {
  await setState(chat, { step: 'new', draft: { i: 0 } });
  return adminApi.send(chat, `➕ إنشاء فعالية جديدة (1/${NEW_STEPS.length}):\n${NEW_STEPS[0][1]}`, [[{ text: '❌ إلغاء', data: 'cmd:cancel' }]]);
}

async function onNewStep(chat: string, actor: string, st: State, m: any, text: string) {
  if (text === '❌ إلغاء' || text === 'إلغاء' || text === '/cancel') {
    await clearState(chat);
    return adminApi.send(chat, 'تم إلغاء إنشاء الفعالية.', MAIN_INLINE_KB, MAIN_MENU_KEYBOARD);
  }
  const d = st.draft!;
  const [key] = NEW_STEPS[d.i];
  const bad = (msg: string) => adminApi.send(chat, msg, [[{ text: '❌ إلغاء', data: 'cmd:cancel' }]]);
  if (key === 'title') { if (text.length < 2) return bad('اكتب اسم الفعالية.'); d.title = text; }
  if (key === 'date') { const v = parseDate(text); if (!v) return bad('مش فاهم التاريخ. اكتبه كده: 2026-11-05 أو 5/11'); d.date = v; }
  if (key === 'start' || key === 'end') { const t = parseTime(text); if (!t) return bad('اكتب الوقت كده: 19:00 أو 7 م'); d[key] = t; }
  if (key === 'price') { const n = Number(text.replace(/[^\d.]/g, '')); if (!(n >= 0) || text.replace(/[^\d.]/g, '') === '') return bad('اكتب رقم، مثلاً 350'); d.price = Math.round(n * 100); }
  if (key === 'capacity') { const n = parseInt(text.replace(/\D/g, '') || '0', 10); d.capacity = n > 0 ? n : null; }
  if (key === 'description') d.description = text;
  d.i += 1;
  if (d.i < NEW_STEPS.length) {
    await setState(chat, { step: 'new', draft: d });
    return adminApi.send(chat, `(${d.i + 1}/${NEW_STEPS.length}) ${NEW_STEPS[d.i][1]}`, [[{ text: '❌ إلغاء', data: 'cmd:cancel' }]]);
  }
  const id = await createEventQuick({ title: d.title, date: d.date, start: d.start, end: d.end, priceCents: d.price, capacity: d.capacity, description: d.description || '' }, actor);
  await setState(chat, { step: 'media', eventId: id, mediaKind: 'cover', added: 0 });
  return adminApi.send(chat, 'اتعملت الفعالية واتنشرت على الموقع. ابعت صورة الغلاف دلوقتي (أو اضغط "تم" لو هتضيفها بعدين).', [
    [{ text: '✅ تم (إضافة لاحقاً)', data: `m:done:${id}` }]
  ]);
}

async function onMedia(chat: string, actor: string, m: any, st: State, text: string) {
  const id = st.eventId!;
  const kind = st.mediaKind as 'cover' | 'meal' | 'video' | 'hero';
  const done = async () => { await clearState(chat); const c = await eventCard(await eventRow(id)); return adminApi.send(chat, (st.added ? `اتضاف ${st.added}.\n\n` : '') + c.text, c.kb); };
  if (/^(تم|خلاص|done|ok)$/i.test(text) && !m.photo && !m.video && !m.document) return done();

  const photo = m.photo?.length ? m.photo[m.photo.length - 1] : null;
  const doc = m.document && /^(image|video)\//.test(m.document.mime_type ?? '') ? m.document : null;
  const vid = m.video ?? (doc && /^video\//.test(doc.mime_type) ? doc : null);
  const img = photo ?? (doc && /^image\//.test(doc.mime_type) ? doc : null);

  if (kind === 'video' || (kind === 'hero' && vid)) {
    if (vid) {
      if (vid.file_size && vid.file_size > 20 * 1024 * 1024) return adminApi.send(chat, 'تليجرام مش بيسمح للبوتات تنزّل فيديو أكبر من 20 ميجا. ارفعه من الداش بورد (أي حجم) من صفحة الفعالية، أو ابعت لينك يوتيوب / إنستجرام.');
      const bytes = await adminApi.download(vid.file_id);
      const tall = vid.width && vid.height ? vid.height > vid.width : false;
      await addEventMedia(id, kind === 'hero' ? 'hero' : 'video', { bytes, mime: vid.mime_type || 'video/mp4' }, null, actor, null, tall ? 'portrait' : 'landscape');
    } else if (/^https?:\/\//.test(text)) await addEventMedia(id, 'video', null, text, actor);
    else return adminApi.send(chat, 'ابعت فيديو أو لينك، أو اضغط "تم الانتهاء".', [[{ text: '✅ تم الانتهاء', data: `m:done:${id}` }]]);
  } else {
    if (!img) return adminApi.send(chat, 'ابعت صورة، أو اضغط "تم الانتهاء".', [[{ text: '✅ تم الانتهاء', data: `m:done:${id}` }]]);
    const bytes = await adminApi.download(img.file_id);
    const file = { bytes, mime: img.mime_type || 'image/jpeg' };
    if (kind === 'cover') { await setEventCover(id, file, actor); st.added = (st.added ?? 0) + 1; return done(); }
    await addEventMedia(id, kind === 'hero' ? 'hero' : 'meal', file, null, actor, m.caption ?? null);
  }
  st.added = (st.added ?? 0) + 1;
  await setState(chat, st);
  return adminApi.send(chat, `اتضاف (${st.added}). ابعت كمان أو اضغط تم:`, [
    [{ text: '✅ تم الانتهاء', data: `m:done:${id}` }]
  ]);
}

/* ───────── Polling (worker) ───────── */

export async function adminPollLoop(log: (...a: unknown[]) => void) {
  let token = '';
  let offset = 0;
  for (;;) {
    const cfg = await getAdminBotConfig().catch(() => ({ token: '', chat_ids: [] }));
    if (!cfg.token) { await new Promise((r) => setTimeout(r, 60_000)); continue; }
    if (cfg.token !== token) {
      token = cfg.token;
      try { const me = await call<{ username: string }>(token, 'getMe', {}); await call(token, 'deleteWebhook', { drop_pending_updates: false }); log('Admin bot connected as @' + me.username); }
      catch (e) { log('Admin bot token not working:', (e as Error).message); await new Promise((r) => setTimeout(r, 60_000)); token = ''; continue; }
      const last = (await q<any>(`SELECT max(update_id) m FROM processed_updates WHERE channel='admin_telegram'`))[0]?.m;
      offset = last ? Number(last) + 1 : 0;
    }
    try {
      const updates = await call<any[]>(token, 'getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        const fresh = await q(`INSERT INTO processed_updates(channel, update_id) VALUES('admin_telegram',$1) ON CONFLICT DO NOTHING RETURNING 1`, [u.update_id]);
        if (fresh.length) await handleAdminUpdate(u).catch((e) => console.error('[admin update]', e));
      }
    } catch (e) {
      const msg = (e as Error).message || '';
      if (msg.includes('Conflict') || msg.includes('terminated by other getUpdates')) {
        console.warn('[admin poll] Conflict: another bot instance is polling Telegram with this token. Retrying in 30s...');
        await new Promise((r) => setTimeout(r, 30_000));
      } else {
        console.error('[admin poll]', msg);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }
}

/** Send a test message (Settings page button). */
export async function testAdminBot(): Promise<string> {
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) throw new BookingError('INVALID_INPUT', 'Paste the bot token first');
  const me = await call<{ username: string }>(token, 'getMe', {});
  for (const id of chat_ids) {
    await adminApi.send(id, `بوت إدارة فعاليات فيلا ليلى شغال (@${me.username}) 🌿\nلوحة المفاتيح مفعّلة في الأسفل:`, undefined, MAIN_MENU_KEYBOARD);
    await adminApi.send(id, 'اختر من الأزرار التالية للتحكم السريع:', MAIN_INLINE_KB);
  }
  return me.username;
}

/** Someone signed up on a collab event page (sends the uploaded receipt photo when present). */
export async function notifyCollabRsvp(
  r: { full_name: string; phone: string; people: number; note?: string | null; pay_method?: string | null; proof_url?: string | null; total_cents?: number | null; is_guest?: boolean | null; is_hotel_guest?: boolean | null; is_community_guest?: boolean | null },
  c: { id?: string; partner_name: string; partners?: { name: string }[] | null; title: { ar?: string; en?: string }; event_date: string | null; community_name?: string | null },
  updated: boolean
) {
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) return;
  const partnersList = [c.partner_name, ...(c.partners ?? []).map((p) => p.name)].filter(Boolean);
  const partnerLabel = partnersList.length <= 1 ? (partnersList[0] ?? '') : `${partnersList.slice(0, -1).join(', ')} & ${partnersList[partnersList.length - 1]}`;
  const payLine = r.pay_method === 'instapay'
    ? `📱 الدفع: إنستاباي${r.proof_url ? ' · 📎 صورة الإيصال مرفقة' : ' (لم يُرفق إيصال)'}`
    : '💵 الدفع: كاش في المكان';
  const totalLine = r.total_cents != null && Number(r.total_cents) > 0
    ? `💰 الإجمالي: ${(Number(r.total_cents) / 100).toLocaleString('en-US')} EGP`
    : '';
  const guestBadge = (r.is_hotel_guest || r.is_guest) ? ' · 🏨 نزيل بالفيلا' : r.is_community_guest ? ` · 👥 مع ${c.community_name || 'الكوميونيتي'}` : '';
  const text = [
    `${updated ? '✏️ عدّل تسجيله' : '🎟 تسجيل جديد'} · ${c.title.ar || c.title.en}${partnerLabel ? ` & ${partnerLabel}` : ''}${c.event_date ? ` (${c.event_date})` : ''}`,
    `${r.full_name} · ${r.phone} · ${r.people} فرد${guestBadge}`,
    totalLine,
    payLine,
    r.note ? `ملاحظة: ${r.note}` : '',
  ].filter(Boolean).join('\n');

  const phone = normalizePhone(r.phone);
  const kb: Kb = [[
    ...(phone ? [{ text: 'واتساب الضيف', url: `https://wa.me/${phone}` }] : []),
    ...(c.id ? [{ text: 'فتح في الداشبورد', url: `https://villalaylahostel.com/dashboard/collabs/${c.id}` }] : []),
  ]].filter((row) => row.length > 0);

  // If a receipt image/PDF was uploaded to /api/media/site/<uuid>.<ext>, read and send it directly to Telegram.
  let proofBytes: Buffer | null = null;
  let proofMime = 'application/octet-stream';
  const m = r.proof_url ? /^\/api\/media\/site\/([0-9a-f-]{36})\.([a-z0-9]{2,5})$/i.exec(r.proof_url) : null;
  if (m) {
    try {
      proofBytes = await fs.promises.readFile(uploadPath(`site/${m[1]}.${m[2].toLowerCase()}`));
      const extMap: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };
      proofMime = detectMime(proofBytes, extMap[m[2].toLowerCase()] || 'application/octet-stream');
    } catch (e) {
      console.error('[collab proof read]', (e as Error).message);
    }
  }

  for (const id of chat_ids) {
    if (proofBytes) {
      await adminApi.file(id, isTgPhotoMime(proofMime) ? 'photo' : 'document', proofBytes, proofMime, text, kb).catch((e) => console.error('[admin bot collab proof]', e.message));
    } else {
      await adminApi.send(id, text, kb).catch((e) => console.error('[admin bot collab]', e.message));
    }
  }
}

/**
 * Two hours before any event (regular event or collab), sends the headcount summary
 * to the event Telegram recipients (admin_bot.chat_ids). Uses event_headcount_alerts to send once per occurrence.
 */
export async function sendDueEventHeadcounts(): Promise<number> {
  const { token } = await getAdminBotConfig();
  if (!token) return 0;
  let sent = 0;
  const today = todayCairo();
  const tomorrow = plusDays(today, 1);

  // 1) Events table (normal, weekly, daily, and partner events)
  const events = await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE active`);
  for (const ev of events) {
    if (!ev.start_time || !/^\d{1,2}:\d{2}$/.test(ev.start_time)) continue;
    const dates = upcomingDates(ev, 3, new Date(), 2).filter((d) => d === today || d === tomorrow);
    for (const d of dates) {
      const dueRow = (await q<any>(
        `SELECT ((($1 || ' ' || $2)::timestamp AT TIME ZONE 'Africa/Cairo') BETWEEN now() + interval '15 minutes' AND now() + interval '122 minutes') AS due`,
        [d, ev.start_time]
      ))[0];
      if (!dueRow?.due) continue;

      const s = (await q<any>(`
        SELECT
          count(*)::int AS bookings_count,
          COALESCE(SUM(quantity), 0)::int AS total_people,
          COALESCE(SUM(CASE WHEN status='paid' THEN quantity ELSE 0 END), 0)::int AS paid_people,
          COUNT(CASE WHEN status='paid' THEN 1 END)::int AS paid_count,
          COALESCE(SUM(CASE WHEN status='pending_verification' THEN quantity ELSE 0 END), 0)::int AS pending_people,
          COUNT(CASE WHEN status='pending_verification' THEN 1 END)::int AS pending_count,
          COALESCE(SUM(CASE WHEN status='pay_on_site' THEN quantity ELSE 0 END), 0)::int AS onsite_people,
          COUNT(CASE WHEN status='pay_on_site' THEN 1 END)::int AS onsite_count,
          COALESCE(SUM(CASE WHEN status='awaiting_payment' THEN quantity ELSE 0 END), 0)::int AS awaiting_people,
          COUNT(CASE WHEN status='awaiting_payment' THEN 1 END)::int AS awaiting_count,
          COALESCE(SUM(CASE WHEN dinner THEN quantity ELSE 0 END), 0)::int AS total_dinners
        FROM event_bookings
        WHERE event_id = $1 AND event_date = $2
          AND status NOT IN ('cancelled', 'expired')
          AND NOT (status = 'awaiting_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at < now())
      `, [ev.id, d]))[0] || {};

      const isDaily = ev.daily ?? (ev.recurrence === 'daily' || (ev.recurrence === 'weekly' && (ev.weekdays ?? []).length >= 5));
      // For daily experiences (Pool Day / Breakfast / Dinner), only alert when at least 1 booking exists.
      if (isDaily && !(s.bookings_count > 0)) continue;

      const claimed = await q<any>(
        `INSERT INTO event_headcount_alerts(kind, ref_id, event_date) VALUES('event', $1, $2) ON CONFLICT DO NOTHING RETURNING ref_id`,
        [ev.id, d]
      );
      if (!claimed.length) continue;

      const dateFmt = dateLabel(d, 'ar', { weekday: 'long', day: 'numeric', month: 'long' });
      const lines = [
        `⏰ باقي ساعتين على الإيفنت!`,
        `🎪 ${tr(ev.title, 'ar') || tr(ev.title, 'en')}`,
        `📅 ${dateFmt} · ${ev.start_time}${ev.end_time ? ` – ${ev.end_time}` : ''}`,
        `══════════════════`,
        `👥 عدد اللي حجزوا: ${s.total_people || 0} فرد (${s.bookings_count || 0} حجز)`,
        ...(s.bookings_count > 0 ? [
          s.paid_count ? `• ✅ مدفوع ومؤكد: ${s.paid_people} فرد (${s.paid_count} حجز)` : '',
          s.pending_count ? `• 🧾 إيصال بانتظار المراجعة: ${s.pending_people} فرد (${s.pending_count} حجز)` : '',
          s.onsite_count ? `• 💵 دفع في المكان: ${s.onsite_people} فرد (${s.onsite_count} حجز)` : '',
          s.awaiting_count ? `• ⏳ لسه مارفعش الإيصال: ${s.awaiting_people} فرد (${s.awaiting_count} حجز)` : '',
          s.total_dinners ? `• 🍽️ وجبات عشاء: ${s.total_dinners} وجبة` : '',
        ] : ['مفيش حجوزات مسجلة حتى الآن.']),
        ev.capacity ? `• السعة: ${s.total_people || 0} / ${ev.capacity} فرد` : '',
      ].filter(Boolean);

      const kb: Kb = [
        [{ text: '📊 عرض كشف الحضور بالتفصيل', data: `rpt:v:${ev.id}:${d}` }],
        [{ text: '🌐 فتح في الداشبورد', url: 'https://villalaylahostel.com/dashboard/events' }],
      ];
      await toAll(lines.join('\n'), kb);
      sent++;
    }
  }

  // 2) Legacy active collabs table
  const collabs = await q<any>(`
    SELECT id, title, partner_name, partners, event_date::text event_date, start_time, end_time, capacity
    FROM collabs
    WHERE active AND cancelled_at IS NULL
      AND event_date IN ($1::date, $2::date)
      AND start_time IS NOT NULL AND start_time ~ '^[0-9]{1,2}:[0-9]{2}$'
      AND ((event_date::text || ' ' || start_time)::timestamp AT TIME ZONE 'Africa/Cairo')
          BETWEEN now() + interval '15 minutes' AND now() + interval '122 minutes'
  `, [today, tomorrow]);

  for (const c of collabs) {
    const claimed = await q<any>(
      `INSERT INTO event_headcount_alerts(kind, ref_id, event_date) VALUES('collab', $1, $2) ON CONFLICT DO NOTHING RETURNING ref_id`,
      [c.id, c.event_date]
    );
    if (!claimed.length) continue;

    const s = (await q<any>(`
      SELECT
        count(*)::int AS rsvps_count,
        COALESCE(SUM(people), 0)::int AS total_people,
        COALESCE(SUM(CASE WHEN pay_status IN ('paid','verified','approved') THEN people ELSE 0 END), 0)::int AS paid_people,
        COALESCE(SUM(CASE WHEN pay_status='submitted' THEN people ELSE 0 END), 0)::int AS submitted_people,
        COALESCE(SUM(CASE WHEN pay_method='cash' THEN people ELSE 0 END), 0)::int AS cash_people,
        COALESCE(SUM(CASE WHEN dinner THEN people ELSE 0 END), 0)::int AS total_dinners
      FROM collab_rsvps
      WHERE collab_id = $1 AND status = 'going'
    `, [c.id]))[0] || {};

    const pList = [c.partner_name, ...(Array.isArray(c.partners) ? c.partners.map((p: any) => p.name) : [])].filter(Boolean);
    const pLabel = pList.length <= 1 ? (pList[0] ?? '') : `${pList.slice(0, -1).join(', ')} & ${pList[pList.length - 1]}`;
    const dateFmt = dateLabel(c.event_date, 'ar', { weekday: 'long', day: 'numeric', month: 'long' });
    const lines = [
      `⏰ باقي ساعتين على الإيفنت!`,
      `🎪 ${c.title?.ar || c.title?.en || 'فعالية'}${pLabel ? ` & ${pLabel}` : ''}`,
      `📅 ${dateFmt} · ${c.start_time}${c.end_time ? ` – ${c.end_time}` : ''}`,
      `══════════════════`,
      `👥 عدد اللي حجزوا: ${s.total_people || 0} فرد (${s.rsvps_count || 0} حجز)`,
      ...(s.rsvps_count > 0 ? [
        s.paid_people ? `• ✅ مؤكد / مدفوع: ${s.paid_people} فرد` : '',
        s.submitted_people ? `• 🧾 إيصال مرفوع: ${s.submitted_people} فرد` : '',
        s.cash_people ? `• 💵 دفع في المكان: ${s.cash_people} فرد` : '',
        s.total_dinners ? `• 🍽️ وجبات عشاء: ${s.total_dinners} وجبة` : '',
      ] : ['مفيش حجوزات مسجلة حتى الآن.']),
      c.capacity ? `• السعة: ${s.total_people || 0} / ${c.capacity} فرد` : '',
    ].filter(Boolean);

    const kb: Kb = [[{ text: '🌐 فتح حجوزات الفعالية', url: `https://villalaylahostel.com/dashboard/collabs/${c.id}` }]];
    await toAll(lines.join('\n'), kb);
    sent++;
  }

  return sent;
}

/** A new job / volunteer application from the website ("Join the team"). */
export async function notifyApplicationText(text: string) {
  await toRoomsOnly(text);
}

/** A tour booked on the website, or its InstaPay receipt arrived (sent with the receipt photo). */
export async function notifyTourBooking(bookingId: string, what: 'new' | 'proof' = 'new') {
  const { token, chat_ids } = await getAdminBotConfig();
  if (!token) return;
  const b = (await q<any>(`SELECT b.*, t.title, t.options, t.age_categories FROM tour_web_bookings b JOIN tours t ON t.id=b.tour_id WHERE b.id=$1`, [bookingId]))[0];
  if (!b) return;
  if (what === 'new') {
    if (b.admin_notified_at) return;
    await q(`UPDATE tour_web_bookings SET admin_notified_at=now() WHERE id=$1`, [bookingId]);
  }
  const opt = (b.options ?? []).find((o: any) => o.key === b.option_key);
  const who = Object.entries(b.counts ?? {}).map(([k, n]) => `${n} ${(b.age_categories ?? []).find((a: any) => a.key === k)?.label?.ar || k}`).join(' + ');
  const pay = b.pay_method === 'cash' ? '💵 هيدفع في الفيلا' : b.pay_method === 'paymob' ? '💳 Paymob' : b.status === 'pending_verification' ? '📱 إنستاباي · الإيصال وصل (في الصورة)' : '📱 إنستاباي · لسه مارفعش الإيصال';
  const base = await import('@/lib/base-url').then((m) => m.siteBase()).catch(() => '');
  const text = [
    `${what === 'proof' ? '🧾 إيصال جولة' : '🧭 حجز جولة جديد'} · ${b.code}`,
    `${b.title?.ar || b.title?.en}${opt ? ` · ${opt.name?.ar || opt.name?.en}` : ''}`,
    `📅 ${b.tour_date}${b.start_time ? ` · ${b.start_time}` : ''} · ${who || b.people + ' فرد'}`,
    `${b.full_name} · ${b.phone}${b.email ? ` · ${b.email}` : ''}`,
    `الإجمالي: ${(Number(b.total_cents) / 100).toLocaleString('en-US')} ${b.currency}`,
    pay,
    b.note ? `ملاحظة: ${b.note}` : '',
  ].filter(Boolean).join('\n');
  const phone = String(b.phone).replace(/\D/g, '').replace(/^0/, '20');
  const kb: Kb = [[{ text: 'افتح الحجوزات', url: `${base}/dashboard/site-tours/bookings?q=${b.code}` }, { text: 'واتساب الضيف', url: `https://wa.me/${phone}` }]];
  for (const id of chat_ids) {
    if (what === 'proof' && b.proof) await adminApi.file(id, String(b.proof_mime).startsWith('image/') && !/heic|heif/.test(b.proof_mime) ? 'photo' : 'document', b.proof, b.proof_mime, text, kb).catch((e) => console.error('[admin bot tour]', e.message));
    else await adminApi.send(id, text, kb).catch((e) => console.error('[admin bot tour]', e.message));
  }
}
