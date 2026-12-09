'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { openShiftRow } from '@/services/pms/pos';
import { markEventBookingPaid, checkInTicket, updateEventSettings, moveEvent } from '@/services/events';
import { approveProofAdmin, rejectProofAdmin, confirmEventBookingAdmin, cancelEventBookingAdmin } from '@/services/event-admin';
import { saveWallets, getWallets } from '@/services/wallets';
import { saveAdminBotConfig, getAdminBotConfig, testAdminBot } from '@/services/admin-bot';
import { saveWhatsAppConfig, getWhatsAppConfig } from '@/services/whatsapp';
import { q } from '@/lib/db';

const P = '/dashboard/events';
const done = (ok: string, back = P) => { revalidatePath(P); redirect(`${back}${back.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`); };
const fail = (e: unknown, back = P) => redirect(`${back}${back.includes('?') ? '&' : '?'}err=${encodeURIComponent((e as Error)?.message || 'Failed')}`);
const safeBack = (v: FormDataEntryValue | null) => { const s = String(v || ''); return s.startsWith('/') && !s.startsWith('//') ? s : P; };

export async function decideInstapayAction(formData: FormData) {
  const u = await requireUser('frontdesk.use');
  const id = String(formData.get('id'));
  // Which button was pressed: «verify» or «reject». Anything else changes nothing (never a silent reject).
  const decision = formData.getAll('decision').map(String);
  const ok = decision.includes('verify');
  if (!ok && !decision.includes('reject')) fail(new Error('Press Approve or Reject again'), safeBack(formData.get('back')));
  let note = '';
  try {
    if (ok) { const r = await approveProofAdmin(id, u.email, u.id); note = r.b ? (r.wa.sent ? ' · confirmation sent to the guest on WhatsApp' : ' · send the guest the confirmation (WhatsApp button in the list)') : ''; }
    else await rejectProofAdmin(id, u.email, u.id);
  } catch (e) { fail(e, safeBack(formData.get('back'))); }
  revalidatePath('/dashboard/payments');
  done(ok ? 'Receipt approved · booking confirmed and paid' + note : 'Receipt rejected · the guest can send it again for 12 hours', safeBack(formData.get('back')));
}

export async function markEventPaidAction(formData: FormData) {
  const u = await requireUser('events.bookings');
  const id = String(formData.get('id'));
  const shift = await openShiftRow();
  try { await markEventBookingPaid(id, u.email, shift ? `Paid cash at the desk · shift #${shift.shift_no}` : 'Paid at the desk', { shiftId: shift?.id ?? null }); } catch (e) { fail(e); }
  done(`Paid in cash · added to the drawer of shift #${shift?.shift_no}`);
}

export async function checkInEventAction(formData: FormData) {
  const u = await requireUser('events.bookings');
  const back = safeBack(formData.get('back'));
  try { await checkInTicket(String(formData.get('id')), u.email); } catch (e) { fail(e, back); }
  done('Guest checked in', back);
}

export async function staffCheckInTicketAction(formData: FormData) {
  return checkInEventAction(formData);
}

export async function cancelEventBookingAction(formData: FormData) {
  const u = await requireUser('events.bookings');
  let sent = false;
  try { sent = (await cancelEventBookingAdmin(String(formData.get('id')), u.email, String(formData.get('reason') || '').trim() || null)).wa.sent; } catch (e) { fail(e); }
  done(sent ? 'Booking cancelled · the guest was told on WhatsApp' : 'Booking cancelled · tell the guest (WhatsApp button)');
}

export async function confirmEventBookingAction(formData: FormData) {
  const u = await requireUser('events.bookings');
  let sent = false;
  try { sent = (await confirmEventBookingAdmin(String(formData.get('id')), u.email, u.id)).wa.sent; } catch (e) { fail(e); }
  done(sent ? 'Booking confirmed · confirmation sent on WhatsApp' : 'Booking confirmed · send the guest the confirmation (WhatsApp button)');
}

/* ───────── Settings tab ───────── */
const S = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const SET = '/dashboard/events?tab=settings';

export async function saveWalletsAction(f: FormData) {
  await requireUser('events.manage');
  try {
    // InstaPay as guests will see it: an address (name@instapay) and/or an Egyptian mobile number, the account name, an optional https link.
    let address = S(f, 'ipAddress').replace(/\s+/g, '').toLowerCase().replace(/^@/, '');
    if (address && !address.includes('@')) address += '@instapay';
    const phone = S(f, 'ipPhone').replace(/[^\d+]/g, '').replace(/^\+?20(?=1)/, '0');
    const link = S(f, 'ipLink');
    const enabled = f.get('ipOn') === 'on';
    if (address && !/^[a-z0-9._-]{2,40}@instapay$/.test(address)) throw new Error('The InstaPay address looks like name@instapay');
    if (phone && !/^01[0125]\d{8}$/.test(phone)) throw new Error('The mobile number should be an Egyptian number like 01012345678');
    if (link && !/^https:\/\/\S+$/i.test(link)) throw new Error('The payment link must start with https:// (from InstaPay → Share payment link)');
    if (enabled && !address && !phone && !link) throw new Error('To offer InstaPay, write the InstaPay address, the mobile number or the payment link');
    const cur = await getWallets();
    await saveWallets({
      instapay: { address, phone, name: S(f, 'ipName').slice(0, 80), link, enabled },
      // Vodafone Cash is no longer offered (owner, Oct 2026): its saved details are kept as they are.
      vodafone_cash: { ...cur.vodafone_cash, enabled: false },
    });
  } catch (e) { fail(e, SET); }
  revalidatePath('/en'); revalidatePath('/ar');
  done('Payment accounts saved · the website shows them now', SET);
}

export async function saveAdminBotAction(f: FormData) {
  await requireUser('settings.manage');
  const cur = await getAdminBotConfig();
  const token = S(f, 'token');
  const ids = S(f, 'chatIds').split(/[\s,]+/).filter((x) => /^-?\d{5,}$/.test(x));
  if (token && !/^\d+:[\w-]{30,}$/.test(token)) fail(new Error('That does not look like a bot token (it looks like 123456:ABC...)'), SET);
  if (token && process.env.TELEGRAM_BOT_TOKEN && token === process.env.TELEGRAM_BOT_TOKEN) fail(new Error('This is the guest bot token. Make a separate bot for the admin in @BotFather.'), SET);
  await saveAdminBotConfig({ token: token || cur.token, chat_ids: ids.length ? ids : cur.chat_ids });
  done('Admin bot saved · it starts within a minute', SET);
}

export async function testAdminBotAction() {
  await requireUser('settings.manage');
  let name = '';
  try { name = await testAdminBot(); } catch (e) { fail(e, SET); }
  done(`Test message sent by @${name}`, SET);
}

export async function saveWhatsAppAction(f: FormData) {
  await requireUser('settings.manage');
  const cur = await getWhatsAppConfig();
  await saveWhatsAppConfig({
    ...cur, // keeps the taxi-driver template names (set on the Airport taxi page)
    token: S(f, 'token') || cur.token, phone_number_id: S(f, 'phoneNumberId'), template_lang: S(f, 'templateLang') || 'ar',
    template_reminder: S(f, 'tplReminder'), template_cancel: S(f, 'tplCancel'), template_confirm: S(f, 'tplConfirm'),
  });
  done('WhatsApp settings saved', SET);
}

export async function findTicketAction(formData: FormData) {
  await requireUser('events.bookings');
  const code = String(formData.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const withPrefix = code.startsWith('EV-') ? code : 'EV-' + code;
  const b = (await q<any>('SELECT ticket_code, language FROM event_bookings WHERE ticket_code=$1', [withPrefix]))[0];
  if (!b) redirect(`${P}?err=${encodeURIComponent('No ticket ' + withPrefix)}`);
  redirect(`/${b.language || 'en'}/tickets/${b.ticket_code}`);
}

export async function updateEventAction(formData: FormData) {
  const u = await requireUser('settings.manage');
  const num = (k: string) => { const v = String(formData.get(k) ?? '').trim(); return v === '' ? null : Math.round(Number(v) * 100); };
  const cap = String(formData.get('capacity') ?? '').trim();
  const price = num('price');
  if (price == null || !Number.isFinite(price) || price < 0) fail(new Error('Enter a price'));
  try {
    await updateEventSettings(String(formData.get('id')), {
      priceCents: price!, guestPriceCents: num('guestPrice'), capacity: cap === '' ? null : Math.max(1, parseInt(cap, 10) || 1), active: formData.get('active') === 'on',
    }, u.email);
  } catch (e) { fail(e); }
  done('Event updated');
}

/* ───────── Weekly dinner menu ───────── */

const MENU = '/dashboard/events/menu';
async function photoOf(v: FormDataEntryValue | null): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!v || typeof v === 'string' || !(v as File).size) return null;
  const f = v as File;
  return { bytes: Buffer.from(await f.arrayBuffer()), mime: f.type || 'image/jpeg' };
}
const mealIn = (f: FormData) => (f.get('meal') === 'breakfast' ? 'breakfast' : 'dinner') as 'breakfast' | 'dinner';
const menuBack = (f: FormData) => (mealIn(f) === 'breakfast' ? `${MENU}?meal=breakfast` : MENU);
const menuDone = (ok: string, f?: FormData) => { revalidatePath(MENU); revalidatePath('/en'); revalidatePath('/ar'); const b = f ? menuBack(f) : MENU; redirect(`${b}${b.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}`); };

export async function menuSaveDayAction(f: FormData) {
  const u = await requireUser('events.manage');
  try {
    const { saveDay } = await import('@/services/weekly-menu');
    await saveDay(parseInt(String(f.get('weekday')), 10), {
      titleAr: String(f.get('titleAr') || ''), titleEn: String(f.get('titleEn') || ''),
      dishesAr: String(f.get('dishesAr') || ''), dishesEn: String(f.get('dishesEn') || ''),
      descAr: String(f.get('descAr') || ''), descEn: String(f.get('descEn') || ''),
      photo: await photoOf(f.get('photo')), imageUrl: String(f.get('imageUrl') || '') || null,
      mealId: String(f.get('mealId') || '') || null,
    }, u.email, mealIn(f));
  } catch (e) { fail(e, menuBack(f)); }
  menuDone('Meal saved', f);
}

export async function menuClearDayAction(f: FormData) {
  const u = await requireUser('events.manage');
  const { clearDay } = await import('@/services/weekly-menu');
  await clearDay(parseInt(String(f.get('weekday')), 10), u.email, mealIn(f));
  menuDone('Day cleared', f);
}

export async function menuCopyAction(f: FormData) {
  const u = await requireUser('events.manage');
  try {
    const { copyDay } = await import('@/services/weekly-menu');
    const to = f.getAll('to').map((x) => parseInt(String(x), 10));
    if (!to.length) throw new Error('Choose the days to copy to');
    await copyDay(parseInt(String(f.get('from')), 10), to, u.email, mealIn(f));
  } catch (e) { fail(e, menuBack(f)); }
  menuDone('Meal copied', f);
}

export async function menuAssignMealAction(f: FormData) {
  const u = await requireUser('events.manage');
  try {
    const { assignMealToDay } = await import('@/services/weekly-menu');
    const weekday = parseInt(String(f.get('weekday')), 10);
    const mealId = String(f.get('mealId') || '');
    if (!mealId) throw new Error('Choose a meal from the library');
    await assignMealToDay(weekday, mealId, u.email, mealIn(f));
  } catch (e) { fail(e, menuBack(f)); }
  menuDone('Meal assigned to weekday', f);
}

export async function menuSaveLibraryMealAction(f: FormData) {
  const u = await requireUser('events.manage');
  try {
    const { saveLibraryMeal } = await import('@/services/weekly-menu');
    const mealId = String(f.get('mealId') || '') || null;
    const assignRaw = f.get('assignWeekday');
    const assignWd = assignRaw !== null && assignRaw !== '' && assignRaw !== undefined ? parseInt(String(assignRaw), 10) : null;
    await saveLibraryMeal(mealId, {
      titleAr: String(f.get('titleAr') || ''),
      titleEn: String(f.get('titleEn') || ''),
      dishesAr: String(f.get('dishesAr') || ''),
      dishesEn: String(f.get('dishesEn') || ''),
      descAr: String(f.get('descAr') || ''),
      descEn: String(f.get('descEn') || ''),
      photo: await photoOf(f.get('photo')),
      imageUrl: String(f.get('imageUrl') || '') || null,
      assignWeekday: assignWd,
    }, u.email, mealIn(f));
  } catch (e) { fail(e, menuBack(f)); }
  menuDone('Meal saved to library', f);
}

export async function menuDeleteLibraryMealAction(f: FormData) {
  const u = await requireUser('events.manage');
  try {
    const { deleteLibraryMeal } = await import('@/services/weekly-menu');
    const mealId = String(f.get('mealId') || '');
    if (!mealId) throw new Error('Missing meal ID');
    await deleteLibraryMeal(mealId, u.email);
  } catch (e) { fail(e, menuBack(f)); }
  menuDone('Meal removed from library', f);
}

export async function menuImportAction(f: FormData) {
  const u = await requireUser('events.manage');
  let msg = '';
  try {
    const file = f.get('file');
    const text = file && typeof file !== 'string' && (file as File).size ? await (file as File).text() : String(f.get('json') || '');
    const json = JSON.parse(text);
    const { importMenu } = await import('@/services/weekly-menu');
    const r = await importMenu(Array.isArray(json) ? json : json.days, u.email, mealIn(f));
    msg = `Imported ${r.days} day(s)${r.imageErrors.length ? ` · photos not downloaded: ${r.imageErrors.join('; ')}` : ''}`;
  } catch (e) { fail(e instanceof SyntaxError ? new Error('That is not valid JSON') : e, menuBack(f)); }
  menuDone(msg, f);
}

export async function moveEventAction(f: FormData) {
  const u = await requireUser('events.manage');
  const dir = String(f.get('dir'));
  if (!['up', 'down', 'top', 'bottom'].includes(dir)) return;
  const peers = String(f.get('peers') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  await moveEvent(String(f.get('id')), dir as 'up', u.email, peers);
  revalidatePath(P); revalidatePath('/[lang]', 'layout');
  redirect(`${P}?tab=events#order`);
}

/** The villa's WhatsApp community link, shown next to «Events» on the website (empty = hidden). */
export async function saveCommunityAction(f: FormData) {
  await requireUser('events.manage');
  try {
    const { setSetting, waGroupLink } = await import('@/services/settings');
    const raw = S(f, 'community');
    const link = waGroupLink(raw);
    if (raw && !link) throw new Error('The community link must look like https://chat.whatsapp.com/…');
    await setSetting('whatsapp_community', link ?? '');
  } catch (e) { fail(e, SET); }
  revalidatePath('/en'); revalidatePath('/ar');
  done('WhatsApp community link saved', SET);
}

/** Cancel an event on one day: every booking is cancelled and the guests get the owner's message. */
export async function cancelEventDayAction(f: FormData) {
  const u = await requireUser('events.manage');
  const back = safeBack(f.get('back'));
  let r: import('@/services/event-admin').DayCancelResult;
  try {
    const { cancelEventDay } = await import('@/services/event-admin');
    r = await cancelEventDay(S(f, 'eventId'), S(f, 'date'), { en: String(f.get('msgEn') ?? ''), ar: String(f.get('msgAr') ?? '') }, u.email, f.get('keepOpen') === 'on');
  } catch (e) { return fail(e, back); }
  const parts = [`Event cancelled · ${r.bookings} booking(s), ${r.people} people`];
  if (r.waSent) parts.push(`${r.waSent} told on WhatsApp`);
  if (r.emailed) parts.push(`${r.emailed} by e-mail`);
  if (r.toTell) parts.push(`${r.toTell} still to send on WhatsApp: tap the green button next to each one, the message is ready`);
  if (r.paid) parts.push(`${r.paid} had paid: refund them`);
  if (r.addonBookings) parts.push(`${r.addonBookings} booking(s) of another event had it as an add-on: they got the message, take it off their total on the POS`);
  done(parts.join(' · '), back);
}

export async function reopenEventDayAction(f: FormData) {
  const u = await requireUser('events.manage');
  const back = safeBack(f.get('back'));
  try { const { reopenEventDay } = await import('@/services/event-admin'); await reopenEventDay(S(f, 'eventId'), S(f, 'date'), u.email); } catch (e) { return fail(e, back); }
  done('The day is open for bookings again', back);
}

export async function toggleEventActiveAction(f: FormData) {
  const u = await requireUser('events.manage');
  const id = String(f.get('id') || '');
  const back = safeBack(f.get('back') || `${P}?tab=events`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail(new Error('Invalid event ID'), back);
  const target = f.get('active') === '1' || f.get('active') === 'true';
  try {
    const { setEventActive } = await import('@/services/event-content');
    await setEventActive(id, target, u.email);
    revalidatePath(P);
    revalidatePath('/dashboard/events');
    revalidatePath('/en');
    revalidatePath('/ar');
    revalidatePath('/[lang]', 'layout');
    revalidatePath('/[lang]/events', 'layout');
  } catch (e) { fail(e, back); }
  done(target ? 'Event is now published on the website' : 'Event is now hidden from the website (draft)', back);
}

export async function deleteEventAction(f: FormData) {
  const u = await requireUser('events.manage');
  const id = String(f.get('id') || '');
  const back = safeBack(f.get('back') || `${P}?tab=events`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail(new Error('Invalid event ID'), back);
  let title = 'Event';
  try {
    const { deleteEvent } = await import('@/services/events');
    title = await deleteEvent(id, u.email);
    revalidatePath(P);
    revalidatePath('/dashboard/events');
    revalidatePath('/en');
    revalidatePath('/ar');
    revalidatePath('/[lang]', 'layout');
    revalidatePath('/[lang]/events', 'layout');
  } catch (e) { fail(e, back); }
  done(`«${title}» was permanently deleted`, `${P}?tab=events`);
}


/** Weekly menu → Day by day: each meal on each date is available, hidden, or shown as «not available». */
export async function menuDayStatusAction(f: FormData) {
  const u = await requireUser('events.manage');
  const back = `${MENU}?view=days${f.get('start') ? `&start=${String(f.get('start'))}` : ''}`;
  try {
    const items: { day: string; meal: 'dinner' | 'breakfast'; slot: number; status: 'hidden' | 'unavailable' | 'available' }[] = [];
    for (const [k, v] of f.entries()) {
      const m = /^s_(\d{4}-\d{2}-\d{2})_(dinner|breakfast)_([01])$/.exec(k);
      if (!m) continue;
      const was = String(f.get(`was_${m[1]}_${m[2]}_${m[3]}`) ?? 'available');
      if (String(v) === was) continue; // only what changed
      items.push({ day: m[1], meal: m[2] as 'dinner' | 'breakfast', slot: Number(m[3]), status: String(v) as 'hidden' | 'unavailable' | 'available' });
    }
    const { saveMealDayStatus } = await import('@/services/weekly-menu');
    await saveMealDayStatus(items, u.email);
    revalidatePath(MENU); revalidatePath('/en'); revalidatePath('/ar');
    redirect(`${back}&ok=${encodeURIComponent(items.length ? `Saved ${items.length} change(s)` : 'Nothing changed')}`);
  } catch (e) {
    if ((e as { digest?: string })?.digest?.startsWith?.('NEXT_REDIRECT')) throw e;
    fail(e, back);
  }
}

/** ChatGPT connector for events: make a new connection link (the old one stops working), or switch it off. */
export async function chatgptConnectAction() {
  const u = await requireUser('events.manage');
  const { newConnector } = await import('@/services/chatgpt-events');
  await newConnector(u.email);
  done('New ChatGPT link made: copy it into ChatGPT (the old link stopped working)', SET + '#chatgpt');
}
export async function chatgptDisconnectAction() {
  const u = await requireUser('events.manage');
  const { removeConnector } = await import('@/services/chatgpt-events');
  await removeConnector(u.email);
  done('ChatGPT is disconnected', SET + '#chatgpt');
}
