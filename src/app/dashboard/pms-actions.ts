'use server';
import { sendWhatsApp } from '@/services/whatsapp';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { q } from '@/lib/db';
import { BookingError } from '@/services/errors';
import { checkInGuest, checkOutGuest, walkIn, moveRoom, setHousekeeping } from '@/services/pms/frontdesk';
import { applyRateOverride, voidFolioEntry, addFolioCharge } from '@/services/pms/folio';
import { takeFolioPayment, openShiftRow } from '@/services/pms/pos';
import { saveStaff, setRoster, copyWeek, waiveDeduction } from '@/services/pms/staff';
import { pullRates, importRatesCsv, storeRates } from '@/services/pms/channel';
import { saveEvent } from '@/services/events';
import { audit } from '@/services/audit';
import { setSetting } from '@/services/settings';
import { redistribute, reassignTask } from '@/services/pms/tasks';
import { refreshRates, setManualRates, setOtherRate } from '@/services/pms/fx';
import { createTaxi, assignDriver, saveDriver, setDriverActive, setTaxiStatus, setTaxiConfirmed, setTaxiPrices } from '@/services/pms/taxi';

const msg = (e: unknown) => (e instanceof BookingError ? (e.message && e.message !== e.code ? e.message : e.code.replace(/_/g, ' ').toLowerCase()) : (console.error('[pms action]', e), 'Something went wrong'));
const safe = (v: FormDataEntryValue | null, fallback: string) => { const s = String(v || ''); return s.startsWith('/') && !s.startsWith('//') ? s : fallback; };
const go = (back: string, k: 'ok' | 'err', text: string): never => redirect(`${back}${back.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(text)}`);
const cents = (v: FormDataEntryValue | null) => { const s = String(v ?? '').trim(); if (s === '') return null; const n = Math.round(Number(s.replace(/,/g, '')) * 100); return Number.isFinite(n) ? n : null; };
const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();

/* ───────── Front desk ───────── */

export async function fdCheckIn(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const back = safe(fd.get('back'), '/dashboard');
  try { await checkInGuest(str(fd.get('id')), u.email, u.id); } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard'); go(back, 'ok', 'Checked in');
}

export async function fdCheckOut(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const back = safe(fd.get('back'), '/dashboard');
  const force = fd.get('force') === '1';
  if (force) await requireUser('reservation.cancel'); // owner / manager only
  try { await checkOutGuest(str(fd.get('id')), u.email, { force }); } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard'); go(back, 'ok', 'Checked out · room marked dirty');
}

export async function fdWalkIn(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const back = '/dashboard';
  let id = '';
  try {
    const unitId = str(fd.get('unitId'));
    const ut = unitId ? (await q<any>(`SELECT rm.room_type_id FROM units u JOIN rooms rm ON rm.id=u.room_id WHERE u.id=$1`, [unitId]))[0] : null;
    if (!ut) throw new BookingError('INVALID_INPUT', 'Choose a free room or bed');
    const r = await walkIn({
      fullName: str(fd.get('fullName')), phone: str(fd.get('phone')) || null, email: str(fd.get('email')) || null, nationality: str(fd.get('nationality')) || null,
      roomTypeId: ut.room_type_id, unitIds: [unitId],
      nights: parseInt(str(fd.get('nights')), 10) || 1, guests: parseInt(str(fd.get('guests')), 10) || 1, actor: u.email, userId: u.id,
    });
    id = r.id;
  } catch (e) { go('/dashboard?walkin=1', 'err', msg(e)); }
  revalidatePath('/dashboard');
  go(`/dashboard/reservations/${id}`, 'ok', 'Walk-in checked in');
}

export async function fdMoveRoom(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const id = str(fd.get('id')); const back = safe(fd.get('back'), `/dashboard/reservations/${id}`);
  try { await moveRoom({ reservationId: id, reservationUnitId: str(fd.get('ruId')) || undefined, newUnitId: str(fd.get('unitId')), effective: str(fd.get('effective')) || undefined, actor: u.email, userId: u.id }); }
  catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back); go(back, 'ok', 'Room moved · old room marked dirty');
}

export async function fdHousekeeping(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const back = safe(fd.get('back'), '/dashboard/housekeeping');
  try { await setHousekeeping(str(fd.get('roomId')), str(fd.get('status')) as any, u.email); } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back); go(back, 'ok', 'Room status updated');
}

/** Key inventory (no money is ever taken for keys): is the original / spare key of this room in its place? */
export async function fdKeys(fd: FormData) {
  const u = await requireUser('frontdesk.use'); const back = safe(fd.get('back'), '/dashboard/housekeeping?show=keys');
  const id = str(fd.get('roomId')); const which = str(fd.get('which')); const here = str(fd.get('here')) === '1';
  if (!['key_original', 'key_spare'].includes(which)) go(back, 'err', 'Unknown key');
  await q(`UPDATE rooms SET ${which}=$2, key_note=COALESCE(NULLIF($3,''), key_note), key_checked_at=now() WHERE id=$1`, [id, here, str(fd.get('note'))]);
  await audit(u.email, 'room.keys', 'room', id, { [which]: here });
  revalidatePath('/dashboard/housekeeping'); go(back, 'ok', here ? 'Key marked as here' : 'Key marked as missing');
}

/** Trip details of a tour sold on the POS (day, pick-up time, guide, driver). */
export async function tourTripSave(fd: FormData) {
  const u = await requireUser('tours.manage'); const back = '/dashboard/tours';
  const date = str(fd.get('date')); const time = str(fd.get('time'));
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) go(back, 'err', 'Day is not a date');
  await q(`UPDATE service_orders SET tour_date=NULLIF($2,'')::date, tour_time=NULLIF($3,''), guide_name=NULLIF($4,''), driver_name=NULLIF($5,''), driver_phone=NULLIF($6,'') WHERE id=$1 AND tour_id IS NOT NULL`,
    [str(fd.get('id')), date, time, str(fd.get('guide')), str(fd.get('driver')), str(fd.get('phone'))]);
  await audit(u.email, 'tour.trip', 'service_order', str(fd.get('id')), { date, time });
  revalidatePath(back); go(back, 'ok', 'Trip saved');
}

/* ───────── Folio ───────── */

/** Cash and card are only taken on the POS (so every pound is in a drawer); this old form now points there. */
export async function folioPayment(fd: FormData) {
  await requireUser('payment.record'); const id = str(fd.get('id'));
  go(`/dashboard/reservations/${id}`, 'err', 'Cash and card are taken on the POS: use "Take payment on POS".');
}

export async function folioCharge(fd: FormData) {
  const u = await requireUser('reservation.edit'); const id = str(fd.get('id')); const back = `/dashboard/reservations/${id}`;
  const unit = cents(fd.get('amount'));
  const desc = str(fd.get('description'));
  if (!unit || unit <= 0 || desc.length < 2) go(back, 'err', 'Enter a description and an amount');
  await addFolioCharge({ reservationId: id, kind: 'custom', description: desc, quantity: Math.max(1, Number(str(fd.get('qty'))) || 1), unitCents: unit!, userId: u.id });
  await audit(u.email, 'folio.charge', 'reservation', id, { desc, unit });
  revalidatePath(back); go(back, 'ok', 'Charge added');
}

export async function folioVoid(fd: FormData) {
  const u = await requireUser('rate.override'); const id = str(fd.get('id')); const back = `/dashboard/reservations/${id}`;
  try { await voidFolioEntry(str(fd.get('entryId')), str(fd.get('reason')), u.email); } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back); go(back, 'ok', 'Line voided');
}

export async function folioRateOverride(fd: FormData) {
  const u = await requireUser('rate.override'); const id = str(fd.get('id')); const back = `/dashboard/reservations/${id}`;
  try { await applyRateOverride(id, str(fd.get('from')), str(fd.get('to')), cents(fd.get('rate')) ?? -1, str(fd.get('reason')), u.id, u.email); }
  catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back); go(back, 'ok', 'Rate override applied');
}

/* ───────── Staff ───────── */

export async function staffSave(fd: FormData) {
  const u = await requireUser('staff.manage'); const back = '/dashboard/staff';
  const pin = str(fd.get('pin')) || null;
  const phone = str(fd.get('phone')) || null;
  const fullName = str(fd.get('fullName'));
  try {
    await saveStaff({
      id: str(fd.get('id')) || undefined, fullName, role: str(fd.get('role')), phone,
      pin, isManager: fd.get('isManager') === 'on', canUsePos: fd.get('canUsePos') === 'on',
      monthlyTargetHours: Number(str(fd.get('target'))) || 208, hourlyRateCents: cents(fd.get('hourly')) ?? 0, dailyRateCents: cents(fd.get('daily')) ?? 0,
      active: fd.get('active') === 'on', userId: str(fd.get('userId')) || null, canTakeCash: fd.get('canTakeCash') === 'on',
    }, u.email);
    if (pin && phone) {
      const msgText = `مرحباً ${fullName}، تم تعيين رمز الدخول (PIN) الخاص بك لنظام الـ POS في فندق فيلا ليلى: ${pin}\nرابط الـ POS: https://villalaylahostel.com/pos`;
      await sendWhatsApp(phone, msgText).catch(() => {});
    }
  } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back);
  go(back, 'ok', pin ? `Staff saved. PIN: ${pin}` : 'Staff saved');
}

export async function rosterSet(fd: FormData) {
  const u = await requireUser('staff.manage'); const back = safe(fd.get('back'), '/dashboard/staff');
  try { await setRoster(str(fd.get('staffId')), str(fd.get('date')), str(fd.get('shift')), u.id, { start: str(fd.get('start')) || null, end: str(fd.get('end')) || null }); }
  catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard/staff'); redirect(back);
}

/** Save a whole week grid at once: fields named r|<staffId>|<date> = shift code. */
export async function rosterSaveWeek(fd: FormData) {
  const u = await requireUser('staff.manage'); const back = safe(fd.get('back'), '/dashboard/staff');
  try {
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith('r|')) continue;
      const [, staffId, date] = k.split('|');
      const prev = str(fd.get(`p|${staffId}|${date}`));
      if (String(v) === prev) continue;
      await setRoster(staffId, date, String(v), u.id);
    }
    if (fd.get('copy') === '1') await copyWeek(str(fd.get('monday')), 3, u.id);
  } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard/staff'); go(back, 'ok', fd.get('copy') === '1' ? 'Roster saved and copied to the next 3 weeks' : 'Roster saved');
}

export async function attendanceWaive(fd: FormData) {
  const u = await requireUser('staff.manage'); const back = safe(fd.get('back'), '/dashboard/staff/timesheet');
  try { await waiveDeduction(str(fd.get('id')), str(fd.get('reason')), u.id, u.email); } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back); go(back, 'ok', 'Deduction waived');
}

/* ───────── Catalog ───────── */

export async function productSave(fd: FormData) {
  const u = await requireUser('catalog.manage'); const back = '/dashboard/catalog';
  const id = str(fd.get('id'));
  const vals = [str(fd.get('name')), str(fd.get('posCategory')) || 'market', cents(fd.get('price')) ?? 0, cents(fd.get('cost')) ?? 0,
    fd.get('trackStock') === 'on', parseInt(str(fd.get('threshold')), 10) || 0, str(fd.get('barcode')) || null, fd.get('public') === 'on', str(fd.get('unitLabel')) || null, fd.get('active') === 'on'];
  if (!vals[0]) go(back, 'err', 'Name is required');
  const cat = vals[1] === 'meals' ? 'meal_breakfast' : vals[1] === 'services' ? 'other' : 'snack';
  try {
    if (id) {
      await q(`UPDATE products SET name=$2, pos_category=$3, price_cents=$4, cost_cents=$5, track_stock=$6, low_stock_threshold=$7, barcode=$8, public_visible=$9, unit_label=$10, is_active=$11 WHERE id=$1`, [id, ...vals]);
      const stock = str(fd.get('stock'));
      // Apply the change the person made (counted − what the form showed) on top of the live number,
      // so a POS sale that lands while the form is open is not overwritten.
      const n = parseInt(stock, 10), was = parseInt(str(fd.get('stockWas')), 10);
      if (stock !== '' && Number.isFinite(n)) {
        const delta = Number.isFinite(was) ? n - was : null;
        const row = delta === null
          ? (await q<any>(`UPDATE products p SET stock_quantity=$2 FROM (SELECT stock_quantity old FROM products WHERE id=$1 FOR UPDATE) o WHERE p.id=$1 RETURNING o.old, p.stock_quantity new`, [id, n]))[0]
          : delta !== 0 ? (await q<any>(`UPDATE products SET stock_quantity=stock_quantity+$2 WHERE id=$1 RETURNING stock_quantity-$2 old, stock_quantity new`, [id, delta]))[0] : null;
        if (row && row.new !== row.old) await q(`INSERT INTO inventory_movements(product_id,movement_type,quantity,previous_stock,new_stock,note,created_by) VALUES($1,$2,$3,$4,$5,'Set from catalog',$6)`,
          [id, row.new > row.old ? 'purchase' : 'adjustment_audit', row.new - row.old, row.old, row.new, u.id]);
      }
    } else {
      const opening = parseInt(str(fd.get('stock')), 10) || 0;
      const np = (await q<any>(`INSERT INTO products(name,pos_category,price_cents,cost_cents,track_stock,low_stock_threshold,barcode,public_visible,unit_label,is_active,category,stock_quantity)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, [...vals, cat, opening]))[0];
      if (opening) await q(`INSERT INTO inventory_movements(product_id,movement_type,quantity,previous_stock,new_stock,note,created_by) VALUES($1,'purchase',$2,0,$2,'Opening stock',$3)`, [np.id, opening, u.id]);
    }
  } catch (e: any) { go(back, 'err', e?.code === '23505' ? 'That barcode is already used by another item' : msg(e)); }
  await audit(u.email, id ? 'product.update' : 'product.create', 'product', id || null, { name: vals[0] });
  revalidatePath(back); go(back, 'ok', 'Item saved');
}

export async function tourSave(fd: FormData) {
  const u = await requireUser('catalog.manage'); const back = '/dashboard/catalog?tab=tours';
  let id = str(fd.get('id'));
  const vals = [str(fd.get('name')), str(fd.get('organizer')) || 'Villa Layla Tours Desk', str(fd.get('duration')) || null, cents(fd.get('cost')) ?? 0, cents(fd.get('price')) ?? 0, fd.get('active') === 'on', str(fd.get('description')) || null, String(fd.get('guestMessage') ?? '').trim() || null];
  if (!vals[0]) go(back, 'err', 'Tour name is required');
  const files = fd.getAll('files').filter((f): f is File => typeof f !== 'string' && (f as File).size > 0);
  for (const f of files) {
    if (f.size > 10 * 1024 * 1024) go(back, 'err', `${f.name} is over 10 MB`);
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type)) go(back, 'err', `${f.name}: upload PDF, JPG, PNG or WebP`);
  }
  if (id) await q(`UPDATE tours_catalog SET name=$2, organizer=$3, duration=$4, cost_cents=$5, price_cents=$6, active=$7, description=$8, guest_message=$9 WHERE id=$1`, [id, ...vals]);
  else id = (await q<any>(`INSERT INTO tours_catalog(name,organizer,duration,cost_cents,price_cents,active,description,guest_message) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, vals))[0].id;
  for (const f of files) await q(`INSERT INTO tour_files(tour_id,name,mime,bytes) VALUES($1,$2,$3,$4)`, [id, f.name.slice(0, 120), f.type, Buffer.from(await f.arrayBuffer())]);
  await audit(u.email, 'tour.save', 'tour', id, { name: vals[0], files: files.length });
  revalidatePath('/dashboard/catalog'); go(`/dashboard/catalog?tab=tours&edit=${id}#form`, 'ok', 'Tour saved');
}

export async function tourFileDelete(fd: FormData) {
  const u = await requireUser('catalog.manage');
  const r = (await q<any>(`DELETE FROM tour_files WHERE id=$1 RETURNING tour_id`, [str(fd.get('fileId'))]))[0];
  await audit(u.email, 'tour.file_delete', 'tour', r?.tour_id ?? null, {});
  revalidatePath('/dashboard/catalog'); go(`/dashboard/catalog?tab=tours&edit=${r?.tour_id ?? ''}#form`, 'ok', 'File removed');
}

/* ───────── Events ───────── */

export async function eventSave(fd: FormData) {
  const u = await requireUser('events.manage');
  const id = str(fd.get('id'));
  const back = id ? `/dashboard/events/edit/${id}` : '/dashboard/events/edit/new';
  const img = fd.get('image');
  let image: { bytes: Buffer; mime: string } | null = null;
  if (img && typeof img !== 'string' && (img as File).size) {
    const f = img as File;
    if (f.size > 5 * 1024 * 1024) go(back, 'err', 'Image must be under 5 MB');
    if (!/^image\//.test(f.type)) go(back, 'err', 'Upload a JPG, PNG or WebP image');
    image = { bytes: Buffer.from(await f.arrayBuffer()), mime: f.type };
  }
  const cap = str(fd.get('capacity'));
  let savedId = '';
  try {
    savedId = await saveEvent({
      id: id || undefined, kind: str(fd.get('kind')) === 'day_use' ? 'day_use' : 'event',
      titleEn: str(fd.get('titleEn')), titleAr: str(fd.get('titleAr')), summaryEn: str(fd.get('summaryEn')), summaryAr: str(fd.get('summaryAr')),
      descriptionEn: str(fd.get('descriptionEn')), descriptionAr: str(fd.get('descriptionAr')), includesEn: str(fd.get('includes')), includesAr: str(fd.get('includesAr')),
      priceCents: cents(fd.get('price')) ?? 0, costCents: cents(fd.get('cost')) ?? 0, guestPriceCents: cents(fd.get('guestPrice')),
      capacity: cap === '' ? null : Math.max(1, parseInt(cap, 10) || 1),
      recurrence: (['daily', 'weekly', 'once'].includes(str(fd.get('recurrence'))) ? str(fd.get('recurrence')) : 'once') as any,
      weekdays: fd.getAll('weekdays').map((x) => parseInt(String(x), 10)).filter((n) => n >= 0 && n <= 6),
      onceDate: str(fd.get('onceDate')) || null, endsOn: str(fd.get('endsOn')) || null, startTime: str(fd.get('startTime')), endTime: str(fd.get('endTime')),
      payMethods: fd.getAll('payMethods').map(String) as any, active: fd.get('activeSelect') ? ['1', 'soon'].includes(String(fd.get('activeSelect'))) : fd.get('active') === 'on', image, imageUrl: str(fd.get('imageUrl')) || null,
    }, u.email);
    // Partners (a collab event): rows partner_name_i / partner_link_i / partner_logo_i (new file) / partner_keep_i (old logo).
    if (fd.get('partners_present')) {
      const { savePhoto } = await import('@/services/collabs');
      const { setEventPartners } = await import('@/services/events');
      const n = Math.min(8, parseInt(str(fd.get('partners_count')) || '0', 10) || 0);
      const list: { name: string; logo: string | null; link: string | null }[] = [];
      for (let i = 0; i < n; i++) {
        const name = str(fd.get(`partner_name_${i}`));
        if (!name) continue;
        const f = fd.get(`partner_logo_${i}`);
        const logo = f && typeof f !== 'string' && (f as File).size
          ? await savePhoto({ bytes: Buffer.from(await (f as File).arrayBuffer()), mime: (f as File).type, name: (f as File).name })
          : str(fd.get(`partner_keep_${i}`)) || null;
        list.push({ name, logo, link: str(fd.get(`partner_link_${i}`)) || null });
      }
      await setEventPartners(savedId, list, u.email);
    }
    const { setEventDeposit, setEventDinner } = await import('@/services/events');
    await setEventDeposit(savedId, cents(fd.get('deposit')) ?? null, u.email);
    await setEventDinner(savedId, fd.get('dinnerOn') === 'on' ? (cents(fd.get('dinner')) ?? null) : null, u.email);
    const { setEventExtras, setEventOptions } = await import('@/services/events');
    if (fd.has('optionsJson')) await setEventOptions(savedId, str(fd.get('optionsJson')), u.email);
    await setEventExtras(savedId, {
      guestMode: str(fd.get('guestMode')), addonEventIds: fd.getAll('addonEvents').map(String), menuKind: str(fd.get('menuKind')), daily: fd.get('daily_present') ? fd.get('daily') === 'on' : undefined,
      communityName: str(fd.get('communityName')), communityMode: str(fd.get('communityMode')), communityPrice: str(fd.get('communityPrice')), communityPct: str(fd.get('communityPct')),
      guestPct: str(fd.get('guestPct')), addressAr: str(fd.get('addressAr')), addressEn: str(fd.get('addressEn')), mapUrl: str(fd.get('mapUrl')), waGroup: str(fd.get('waGroup')),
    }, u.email);
    // Status: Publish / Coming Soon / Hide (Coming Soon = on the website as its cover + badge only).
    if (fd.get('activeSelect') != null) {
      const { setEventComingSoon } = await import('@/services/events');
      await setEventComingSoon(savedId, String(fd.get('activeSelect')) === 'soon', u.email);
    }
    const fileOf = async (v: FormDataEntryValue | null) => v && typeof v !== 'string' && (v as File).size ? { bytes: Buffer.from(await (v as File).arrayBuffer()), mime: (v as File).type || 'application/octet-stream', name: (v as File).name } : null;
    // Covers & videos (inside cover, video cover, a video under the description, photo strip), like collab pages.
    if (fd.get('covers_present')) {
      const { setEventCovers } = await import('@/services/events');
      const newPhotos = [];
      for (const p of fd.getAll('photos')) { const x = await fileOf(p); if (x) newPhotos.push(x); }
      await setEventCovers(savedId, {
        innerCover: await fileOf(fd.get('innerCover')), removeInnerCover: fd.get('removeInnerCover') === 'on',
        coverVideo: str(fd.get('coverVideo')), removeCoverVideo: fd.get('removeCoverVideo') === 'on',
        regularVideo: str(fd.get('regularVideo')), removeRegularVideo: fd.get('removeRegularVideo') === 'on',
        keepPhotos: fd.getAll('keepPhoto').map(String), newPhotos,
      }, u.email);
    }
    // Meals of the night (m{i}_… rows of the meals editor, same as collab pages).
    if (fd.get('meals_present')) {
      const { setEventMeals } = await import('@/services/events');
      const fileOf2 = async (v: FormDataEntryValue | null) => v && typeof v !== 'string' && (v as File).size ? { bytes: Buffer.from(await (v as File).arrayBuffer()), mime: (v as File).type || 'application/octet-stream', name: (v as File).name } : null;
      const rows = [];
      for (let i = 0; i < 8; i++) {
        if (fd.get(`m${i}_present`) == null) continue;
        rows.push({
          titleAr: str(fd.get(`m${i}_titleAr`)), titleEn: str(fd.get(`m${i}_titleEn`)), pointsAr: str(fd.get(`m${i}_pointsAr`)), pointsEn: str(fd.get(`m${i}_pointsEn`)),
          img: str(fd.get(`m${i}_img`)) || null, photo: await fileOf(fd.get(`m${i}_photo`)), remove: fd.get(`m${i}_remove`) === 'on',
          pick: str(fd.get(`m${i}_mode`)) === 'menu' ? str(fd.get(`m${i}_pick`)) : '', price: str(fd.get(`m${i}_price`)),
        });
      }
      await setEventMeals(savedId, rows, u.email);
    }
    // The options collab events had: price type & note, partner InstaPay, extra questions, sign-up e-mails, ticket link, page colour.
    if (fd.get('co_present')) {
      const { setEventCollabOptions } = await import('@/services/events');
      await setEventCollabOptions(savedId, {
        priceMode: str(fd.get('priceMode')), priceNoteAr: str(fd.get('priceNoteAr')), priceNoteEn: str(fd.get('priceNoteEn')),
        instapayAddress: str(fd.get('partnerInstapayAddress')), instapayName: str(fd.get('partnerInstapayName')), instapayPhone: str(fd.get('partnerInstapayPhone')), instapayLink: str(fd.get('partnerInstapayLink')),
        notifyEmails: str(fd.get('notifyEmails')), signupMode: str(fd.get('signupMode')), signupUrl: str(fd.get('signupUrl')), accent: str(fd.get('accent')),
        questions: Array.from({ length: 8 }, (_, i) => i).filter((i) => fd.get(`q${i}_present`) != null && fd.get(`q${i}_remove`) !== 'on').map((i) => ({
          id: str(fd.get(`q${i}_id`)), labelAr: str(fd.get(`q${i}_labelAr`)), labelEn: str(fd.get(`q${i}_labelEn`)), type: str(fd.get(`q${i}_type`)),
          optionsAr: String(fd.get(`q${i}_optionsAr`) ?? ''), optionsEn: String(fd.get(`q${i}_optionsEn`) ?? ''), required: fd.get(`q${i}_required`) === 'on',
        })),
      }, u.email);
    }
  } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard/events'); revalidatePath('/en'); revalidatePath('/ar');
  go(`/dashboard/events/edit/${savedId}`, 'ok', 'Saved and published on the website');
}

/** A copy of an event for another date (hidden until it is checked and switched on). */
export async function eventCloneAction(fd: FormData) {
  const u = await requireUser('events.manage');
  const id = str(fd.get('id'));
  let copy = '';
  try {
    const { cloneEvent } = await import('@/services/events');
    copy = await cloneEvent(id, str(fd.get('date')) || null, u.email);
  } catch (e) { go(`/dashboard/events/edit/${id}`, 'err', msg(e)); }
  revalidatePath('/dashboard/events');
  go(`/dashboard/events/edit/${copy}`, 'ok', 'This is the copy. It is hidden from the website: check it, then set it to shown and save.');
}

/** E-mail invitations for an event (past guests picked in the list + e-mails written). */
export async function eventInviteAction(fd: FormData) {
  const u = await requireUser('events.manage');
  const id = str(fd.get('id'));
  const back = `/dashboard/events/edit/${id}/invite`;
  const extra = str(fd.get('extra')).split(/[\s,;]+/).filter(Boolean);
  let r = { sent: 0, failed: 0, skipped: 0 };
  try {
    const { sendEventInvites } = await import('@/services/event-invites');
    const { siteBase } = await import('@/lib/base-url');
    r = await sendEventInvites(id, [...fd.getAll('to').map(String), ...extra], { subject: str(fd.get('subject')), message: String(fd.get('message') ?? ''), lang: str(fd.get('lang')) === 'en' ? 'en' : 'ar' }, await siteBase().catch(() => ''), u.email);
  } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath(back);
  go(back, r.failed ? 'err' : 'ok', `Sent ${r.sent}${r.failed ? `, failed ${r.failed}` : ''}${r.skipped ? `, skipped ${r.skipped} (asked for no invitations)` : ''}.`);
}

/* ───────── Channel manager ───────── */

export async function channelPull() {
  await requireUser('channel.manage');
  const r = await pullRates();
  revalidatePath('/dashboard/channel'); go('/dashboard/channel', r.ok ? 'ok' : 'err', r.message);
}

export async function channelImport(fd: FormData) {
  const u = await requireUser('channel.manage');
  const f = fd.get('file');
  let text = str(fd.get('csv'));
  if (f && typeof f !== 'string' && (f as File).size) text = await (f as File).text();
  if (!text) go('/dashboard/channel', 'err', 'Paste CSV rows or choose a file');
  const r = await importRatesCsv(text, u.email, fd.get('overwritePast') === 'on');
  revalidatePath('/dashboard/channel'); go('/dashboard/channel', 'ok', `${r.written} of ${r.rows} rates saved${r.bad.length ? ` · ${r.bad.length} lines skipped` : ''}`);
}

export async function channelMapping(fd: FormData) {
  const u = await requireUser('channel.manage');
  for (const [k, v] of fd.entries()) if (k.startsWith('code|')) await q(`UPDATE room_types SET channel_code=$2 WHERE id=$1`, [k.slice(5), String(v).trim() || null]);
  await audit(u.email, 'channel.mapping', 'channel', null, {});
  revalidatePath('/dashboard/channel'); go('/dashboard/channel', 'ok', 'Room type codes saved');
}

export async function channelManualRate(fd: FormData) {
  const u = await requireUser('channel.manage');
  const n = await storeRates([{ roomTypeId: str(fd.get('roomTypeId')), date: str(fd.get('date')), cents: cents(fd.get('rate')) ?? -1 }], 'manual', { overwritePast: false });
  await audit(u.email, 'channel.manual_rate', 'channel', null, { date: str(fd.get('date')) });
  revalidatePath('/dashboard/channel'); go('/dashboard/channel', n ? 'ok' : 'err', n ? 'Rate saved' : 'Not saved (past dates that already have a rate are kept as recorded)');
}

export async function latenessPolicySave(fd: FormData) {
  const u = await requireUser('staff.manage');
  const grace = Math.max(0, Math.min(60, parseInt(str(fd.get('grace')), 10) || 15));
  const mode = str(fd.get('mode')) === 'fraction' ? 'fraction' : 'fixed';
  const t1 = cents(fd.get('t1')) ?? 5000, t2 = cents(fd.get('t2')) ?? 10000;
  const policy = { grace_minutes: grace, mode, tiers: [
    { from: grace + 1, to: 30, fixed_cents: t1, day_fraction: 0.25 },
    { from: 31, to: 60, fixed_cents: t2, day_fraction: 0.5 },
    { from: 61, to: null, fixed_cents: null, day_fraction: 1, alert: true },
  ] };
  await setSetting('lateness_policy', policy);
  await audit(u.email, 'staff.lateness_policy', 'settings', null, policy);
  revalidatePath('/dashboard/staff/timesheet'); go('/dashboard/staff/timesheet', 'ok', 'Lateness policy saved');
}

/* ───────── Shift tasks ───────── */

export async function taskTemplateSave(fd: FormData) {
  const u = await requireUser('staff.manage'); const back = '/dashboard/tasks#templates';
  const id = str(fd.get('id'));
  const title = str(fd.get('title'));
  if (title.length < 2) go(back, 'err', 'Write the task name');
  const kind = ['check', 'money', 'unpaid', 'washes', 'tours', 'taxi'].includes(str(fd.get('kind'))) ? str(fd.get('kind')) : 'check';
  const items = str(fd.get('items')).split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
  const shifts = fd.getAll('shifts').map(String).filter(Boolean);
  const minutes = Math.min(480, Math.max(1, parseInt(str(fd.get('minutes')), 10) || 10));
  const phase = kind === 'money' || str(fd.get('phase')) === 'start' ? 'start' : 'last_hour';
  const vals = [title, kind, items, shifts.length ? shifts : ['MORNING', 'EVENING', 'NIGHT'], minutes, parseInt(str(fd.get('sort')), 10) || 0, fd.get('active') === 'on', phase];
  if (id) await q(`UPDATE shift_task_templates SET title=$2, kind=$3, items=$4, shift_codes=$5, minutes=$6, sort_order=$7, active=$8, phase=$9 WHERE id=$1`, [id, ...vals]);
  else await q(`INSERT INTO shift_task_templates(title,kind,items,shift_codes,minutes,sort_order,active,phase) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, vals);
  await audit(u.email, id ? 'task_template.update' : 'task_template.create', 'shift_task_template', id || null, { title });
  revalidatePath('/dashboard/tasks'); go('/dashboard/tasks', 'ok', 'Saved. Applies from the next shift.');
}

export async function taskRedistribute(fd: FormData) {
  const u = await requireUser('staff.manage');
  try { await redistribute(str(fd.get('runId')), u.email); } catch (e) { go('/dashboard/tasks', 'err', msg(e)); }
  revalidatePath('/dashboard/tasks'); go('/dashboard/tasks', 'ok', 'Open tasks shared again between everyone clocked in');
}

export async function taskReassign(fd: FormData) {
  const u = await requireUser('staff.manage');
  await reassignTask(str(fd.get('taskId')), str(fd.get('staffId')) || null, u.email);
  revalidatePath('/dashboard/tasks'); go('/dashboard/tasks', 'ok', 'Task moved');
}

export async function taskSettingsSave(fd: FormData) {
  const u = await requireUser('staff.manage');
  const m = Math.min(120, Math.max(0, parseInt(str(fd.get('after')), 10) || 0));
  await setSetting('shift_tasks', { distribute_after_minutes: m });
  await audit(u.email, 'task.settings', 'settings', null, { m });
  revalidatePath('/dashboard/tasks'); go('/dashboard/tasks', 'ok', 'Saved');
}

/* ───────── Cash: shortages, exchange rates ───────── */

export async function shortageResolve(fd: FormData) {
  const u = await requireUser('staff.manage');
  const status = str(fd.get('status'));
  if (!['paid_cash', 'salary', 'waived', 'open'].includes(status)) go('/dashboard/shift-reports?tab=shortages', 'err', 'Choose how it is settled');
  if (status === 'waived' && !str(fd.get('note'))) go('/dashboard/shift-reports?tab=shortages', 'err', 'Write why the shortage is waived');
  await q(`UPDATE cash_shortages SET status=$2, note=COALESCE(NULLIF($3,''), note), resolved_by=$4, resolved_at=CASE WHEN $2='open' THEN NULL ELSE now() END WHERE id=$1`,
    [str(fd.get('id')), status, str(fd.get('note')), u.id]);
  await audit(u.email, 'cash.shortage_' + status, 'cash_shortage', str(fd.get('id')), { note: str(fd.get('note')) });
  revalidatePath('/dashboard/shift-reports'); go('/dashboard/shift-reports?tab=shortages', 'ok', 'Saved');
}

export async function fxSave(fd: FormData) {
  const u = await requireUser('staff.manage');
  try {
    if (fd.get('refresh') === '1') { const r = await refreshRates(true); if (r.source !== 'auto') throw new BookingError('BAD_STATE', 'Could not reach the rates service. Enter the rates by hand.'); }
    else await setManualRates(Number(str(fd.get('usd'))), Number(str(fd.get('eur'))));
  } catch (e) { go('/dashboard/shift-reports', 'err', msg(e)); }
  await audit(u.email, 'fx.update', 'settings', null, {});
  revalidatePath('/dashboard/shift-reports'); go('/dashboard/shift-reports', 'ok', 'Exchange rates saved');
}

/** Rate of a rare currency (GBP, SAR…) set by hand, when the market source has none or it looks wrong. */
export async function fxOtherSave(fd: FormData) {
  const u = await requireUser('staff.manage');
  try { await setOtherRate(str(fd.get('code')), Number(str(fd.get('rate')))); } catch (e) { go('/dashboard/shift-reports', 'err', msg(e)); }
  await audit(u.email, 'fx.other', 'settings', null, { code: str(fd.get('code')), rate: str(fd.get('rate')) });
  revalidatePath('/dashboard/shift-reports'); go('/dashboard/shift-reports', 'ok', `Rate saved for ${str(fd.get('code'))}`);
}

/* ───────── Taxi ───────── */

export async function taxiCreate(fd: FormData) {
  const u = await requireUser('frontdesk.use');
  const back = safe(fd.get('back'), '/dashboard/taxi');
  let sent: boolean | null = null;
  try {
    const t = await createTaxi({
      reservationId: str(fd.get('reservationId')) || null, guestName: str(fd.get('guestName')), phone: str(fd.get('phone')) || null, room: str(fd.get('room')) || null,
      direction: str(fd.get('direction')) as any, airport: str(fd.get('airport')) as any, date: str(fd.get('date')), time: str(fd.get('time')), note: str(fd.get('note')) || null,
      userId: u.id, actor: u.email, driverId: str(fd.get('driverId')) || null,
    });
    sent = t.driverWa ? t.driverWa.sent : null;
  } catch (e) { go(back, 'err', msg(e)); }
  revalidatePath('/dashboard/taxi');
  go(back, 'ok', 'Taxi booked. A reminder to message the guest was added to the right shift.' + (sent === true ? ' The driver got the trip on WhatsApp.' : sent === false ? ' Send the trip to the driver with the green WhatsApp button.' : ''));
}

export async function taxiDriverAssign(fd: FormData) {
  const u = await requireUser('frontdesk.use');
  let sent: boolean | null = null;
  try { const wa = await assignDriver(str(fd.get('id')), str(fd.get('driverId')) || null, u.email); sent = wa ? wa.sent : null; }
  catch (e) { go('/dashboard/taxi', 'err', msg(e)); }
  revalidatePath('/dashboard/taxi');
  go('/dashboard/taxi', 'ok', sent === true ? 'Driver set · he got the trip on WhatsApp (reminder 30 min before is automatic)' : sent === false ? 'Driver set · WhatsApp isn’t connected yet: press “Send to driver” to send the trip' : 'Driver removed');
}

export async function taxiDriverSave(fd: FormData) {
  const u = await requireUser('frontdesk.use');
  try { await saveDriver({ id: str(fd.get('id')) || null, name: str(fd.get('name')), phone: str(fd.get('phone')), car: str(fd.get('car')) || null }, u.email); }
  catch (e) { go('/dashboard/taxi', 'err', msg(e)); }
  revalidatePath('/dashboard/taxi'); go('/dashboard/taxi', 'ok', 'Driver saved');
}

export async function taxiDriverActive(fd: FormData) {
  const u = await requireUser('frontdesk.use');
  await setDriverActive(str(fd.get('id')), str(fd.get('active')) === '1', u.email);
  revalidatePath('/dashboard/taxi'); go('/dashboard/taxi', 'ok', str(fd.get('active')) === '1' ? 'Driver back on the list' : 'Driver removed from the list');
}

export async function taxiTemplatesSave(fd: FormData) {
  const u = await requireUser('settings.manage');
  const { getWhatsAppConfig, saveWhatsAppConfig } = await import('@/services/whatsapp');
  const cur = await getWhatsAppConfig();
  await saveWhatsAppConfig({ ...cur, template_driver_job: str(fd.get('tplJob')), template_driver_reminder: str(fd.get('tplReminder')) });
  await audit(u.email, 'taxi.templates', 'settings', null, {});
  revalidatePath('/dashboard/taxi'); go('/dashboard/taxi', 'ok', 'Template names saved');
}

export async function taxiStatus(fd: FormData) {
  const u = await requireUser('frontdesk.use');
  const id = str(fd.get('id')); const st = str(fd.get('status'));
  if (st === 'informed' || st === 'uninformed') await setTaxiConfirmed(id, st === 'informed', null);
  else await setTaxiStatus(id, st as any, u.email);
  revalidatePath('/dashboard/taxi'); go(safe(fd.get('back'), '/dashboard/taxi'), 'ok', 'Updated');
}

export async function taxiPricesSave(fd: FormData) {
  const u = await requireUser('staff.manage');
  try { await setTaxiPrices(cents(fd.get('cairo')) ?? 0, cents(fd.get('sphinx')) ?? 0); } catch (e) { go('/dashboard/taxi', 'err', msg(e)); }
  await audit(u.email, 'taxi.prices', 'settings', null, {});
  revalidatePath('/dashboard/taxi'); go('/dashboard/taxi', 'ok', 'Prices saved');
}
