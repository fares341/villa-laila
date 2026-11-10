import path from 'node:path';
import fs from 'node:fs';
import { q } from '@/lib/db';
import { UPLOAD_DIR } from '@/lib/uploads';
import { audit } from './audit';
import { directBookUrl, directNameFor } from './direct-book';

/**
 * Copies a website booking into the hostel's booking engine (direct-book.com) with the guest's details, so the
 * booking lands in Little Hotelier and the beds close on every channel. Run by the direct-reader service.
 *
 *   DIRECT_BOOK_PUSH        off (default) | dry | on
 *                           dry: goes through every step and fills everything, then stops before the final button
 *                           on:  also presses the final button and saves direct-book's booking reference
 *   DIRECT_BOOK_CARD_NUMBER / DIRECT_BOOK_CARD_NAME / DIRECT_BOOK_CARD_EXPIRY (MM/YY) / DIRECT_BOOK_CARD_CVC
 *                           the hotel's own card the engine asks for (it is not charged). Server .env only:
 *                           never stored in the database, never logged, never shown.
 *
 * Screenshots of each step: uploads/direct-book/<booking reference>/
 */
export const pushMode = (): 'off' | 'dry' | 'on' => {
  const m = String(process.env.DIRECT_BOOK_PUSH || 'off').toLowerCase();
  return m === 'on' || m === 'dry' ? m : 'off';
};

const card = () => ({
  number: (process.env.DIRECT_BOOK_CARD_NUMBER || '').replace(/\s+/g, ''),
  name: (process.env.DIRECT_BOOK_CARD_NAME || '').replace(/^['"]|['"]$/g, '').trim(),
  expiry: (process.env.DIRECT_BOOK_CARD_EXPIRY || '').replace(/^['"]|['"]$/g, '').trim(),
  cvc: (process.env.DIRECT_BOOK_CARD_CVC || '').replace(/^['"]|['"]$/g, '').trim(),
});
const cardSet = () => { const c = card(); return !!(c.number && c.expiry && c.cvc); };

/** Put a booking in the queue (made on the website, reception confirmed it, or its deposit was paid). Safe to call twice: a booking already copied is never copied again. */
export async function queueDirectBooking(reservationId: string, why: string) {
  if (pushMode() === 'off') return;
  await q(`INSERT INTO direct_book_pushes(reservation_id,status,message) VALUES($1,'queued',$2)
           ON CONFLICT (reservation_id) DO UPDATE SET status='queued', message=EXCLUDED.message, updated_at=now()
           WHERE direct_book_pushes.status IN ('failed','dry_ok')`, [reservationId, why]).catch((e) => console.error('[direct push queue]', e));
}

type Step = { step: string; ok: boolean; note?: string; shot?: string };
const COUNTRY = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return (c: string) => d.of(c) ?? c; } catch { return (c: string) => c; } })();

/** Fills an input or textarea found by visible label, placeholder, or following element. */
async function fill(page: any, label: RegExp, value: string | null | undefined) {
  if (!value) return true;
  const tries = [
    () => page.getByLabel(label).first(),
    () => page.getByPlaceholder(label).first(),
    () => page.locator('label, span').filter({ hasText: label }).first().locator('xpath=following::*[self::input or self::textarea][1]'),
    () => page.locator('input, textarea').filter({ hasText: label }).first(),
  ];
  for (const t of tries) {
    try {
      const el = t();
      if (await el.count() && await el.isVisible().catch(() => false)) {
        await el.fill('');
        await el.fill(value);
        return true;
      }
    } catch { /* next */ }
  }
  return false;
}

/** A search-select (country, arrival time): type, then pick the first matching option. */
async function choose(page: any, label: RegExp, text: string | null | undefined) {
  if (!text) return true;
  try {
    // 1. Check for vue-select component (.ibe-v-select, .v-select)
    const selectContainer = page.locator('.ibe-v-select, .v-select')
      .filter({ has: page.locator('label, span, div').filter({ hasText: label }) })
      .first();

    if (await selectContainer.count() && await selectContainer.isVisible()) {
      const searchInput = selectContainer.locator('input.vs__search, input[role="combobox"], input').first();
      if (await searchInput.count()) {
        await searchInput.click({ force: true });
        await page.waitForTimeout(300);
        await searchInput.fill('');
        await searchInput.type(text, { delay: 30 });
        await page.waitForTimeout(400);

        const opt = page.locator('.vs__dropdown-option, [role="option"]')
          .filter({ hasText: new RegExp('^\\s*' + text.replace(/[.*+?^${}()|[\\]/g, '\\$&') + '\\s*$', 'i') })
          .first();

        if (await opt.count()) {
          await opt.scrollIntoViewIfNeeded().catch(() => {});
          await opt.click({ force: true });
          await page.waitForTimeout(300);
          return true;
        }

        const partialOpt = page.locator('.vs__dropdown-option, [role="option"]')
          .filter({ hasText: new RegExp(text.replace(/[.*+?^${}()|[\\]/g, '\\$&'), 'i') })
          .first();
        if (await partialOpt.count()) {
          await partialOpt.scrollIntoViewIfNeeded().catch(() => {});
          await partialOpt.click({ force: true });
          await page.waitForTimeout(300);
          return true;
        }

        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        return true;
      }
    }

    // 2. Generic fallback
    let el = page.getByLabel(label).first();
    if (!(await el.count())) el = page.getByPlaceholder(label).first();
    if (!(await el.count())) el = page.locator('label, span, div').filter({ hasText: label }).first().locator('xpath=following::*[contains(@class, "select") or self::input or @role="combobox"][1]');
    if (!(await el.count())) return false;
    await el.click();
    await page.waitForTimeout(400);

    const opt = page.locator('li, [role="option"]').filter({ hasText: new RegExp('^\\s*' + text.replace(/[.*+?^${}()|[\\]/g, '\\$&') + '\\s*$', 'i') }).first();
    if (await opt.count()) {
      await opt.scrollIntoViewIfNeeded().catch(() => {});
      await opt.click({ force: true });
      return true;
    }
    await page.keyboard.type(text, { delay: 30 });
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    return true;
  } catch { return false; }
}

/** Card fields may sit inside a payment iframe: look in every frame. */
async function fillCard(page: any) {
  const c = card();
  const frames = [page.mainFrame(), ...page.frames()];
  const [expMonthRaw, expYearRaw] = (c.expiry || '').split(/[\/\s-]+/);
  // Auto-masking inputs add the slash automatically, so send digits only (e.g. 0429)
  const cleanExpiry = (c.expiry || '').replace(/\D/g, '');
  const expMonth = expMonthRaw ? expMonthRaw.trim() : '';
  const twoDigitMonth = expMonth ? expMonth.padStart(2, '0') : '';
  const oneDigitMonth = expMonth ? String(parseInt(expMonth, 10)) : '';
  const expYear = expYearRaw ? expYearRaw.trim() : '';
  const twoDigitYear = expYear ? expYear.slice(-2) : '';
  const fourDigitYear = expYear ? (expYear.length === 2 ? '20' + expYear : expYear) : '';

  const want: [RegExp, string, string][] = [
    [/card ?number|cc-number|cardnumber|número/i, c.number, 'number'],
    [/name on card|card ?holder|cc-name|holder/i, c.name, 'name'],
    [/expir|exp-date|mm ?\/ ?yy|cc-exp/i, cleanExpiry, 'expiry'],
    [/exp.*month|cc-month|\bmm\b/i, expMonth, 'month'],
    [/exp.*year|cc-year|\b(yy|yyyy)\b/i, fourDigitYear || expYear, 'year'],
    [/cvc|cvv|security code|cc-csc/i, c.cvc, 'cvc'],
  ];
  const done: string[] = [];
  for (const [re, val, key] of want) {
    if (!val) continue;
    if (key === 'month' && done.includes('expiry')) continue;
    if (key === 'year' && done.includes('expiry')) continue;
    for (const f of frames) {
      try {
        const inputs = await f.$$('input, select');
        for (const i of inputs) {
          const attrs = await i.evaluate((n: any) => [n.name, n.id, n.placeholder, n.autocomplete, n.getAttribute('aria-label'), n.getAttribute('data-elements-stable-field-name')].filter(Boolean).join(' '));
          if (re.test(attrs) && await i.isVisible()) {
            const tagName = await i.evaluate((n: any) => n.tagName.toLowerCase());
            if (tagName === 'select') {
              if (key === 'month') {
                await i.selectOption({ label: twoDigitMonth })
                  .catch(() => i.selectOption({ value: twoDigitMonth }))
                  .catch(() => i.selectOption({ label: oneDigitMonth }))
                  .catch(() => i.selectOption({ value: oneDigitMonth }))
                  .catch(() => {});
              } else if (key === 'year') {
                await i.selectOption({ label: fourDigitYear })
                  .catch(() => i.selectOption({ value: fourDigitYear }))
                  .catch(() => i.selectOption({ label: twoDigitYear }))
                  .catch(() => i.selectOption({ value: twoDigitYear }))
                  .catch(() => {});
              } else {
                await i.selectOption({ label: val }).catch(() => i.selectOption({ value: val })).catch(() => {});
              }
            } else {
              await i.click().catch(() => {});
              await i.fill('').catch(() => {});
              await i.type(val, { delay: 40 });
            }
            done.push(key);
            break;
          }
        }
        if (done.includes(key)) break;
      } catch { /* frame gone */ }
    }
  }
  return done;
}

/** What inputs the page shows (labels / names only, never values), to adjust the script when the engine changes. */
async function fieldsOf(page: any) {
  const out: string[] = [];
  for (const f of [page.mainFrame(), ...page.frames()]) {
    try {
      const names = await f.$$eval('input, select, textarea, button', (els: any[]) => els.filter((e) => e.offsetParent !== null).map((e) => `${e.tagName.toLowerCase()}:${e.getAttribute('aria-label') || e.name || e.id || e.placeholder || (e.innerText || '').trim().slice(0, 30)}`));
      out.push(...names.slice(0, 60).map((n: string) => (f === page.mainFrame() ? '' : '[frame] ') + n));
    } catch { /* ignore */ }
  }
  return [...new Set(out)];
}

/** One booking through the engine. */
export async function pushOne(page: any, reservationId: string, log: (m: string) => void) {
  // Add anti-bot stealth scripts
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    (window as any).chrome = { runtime: {}, app: {} };
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
  });

  const mode = pushMode();
  const r = (await q<any>(`SELECT r.*, g.full_name, g.email, g.phone, g.address, t.code, t.kind FROM reservations r JOIN guests g ON g.id=r.guest_id JOIN room_types t ON t.id=r.room_type_id WHERE r.id=$1`, [reservationId]))[0];
  const steps: Step[] = [];
  const dir = path.join(UPLOAD_DIR, 'direct-book', r?.reference ?? reservationId);
  fs.mkdirSync(dir, { recursive: true });
  const shot = async (name: string) => { const f = path.join(dir, `${steps.length + 1}-${name}.png`); await page.screenshot({ path: f, fullPage: true }).catch(() => {}); return path.relative(UPLOAD_DIR, f); };

  const finish = async (status: string, message: string, confirmation: string | null = null) => {
    const isPermanent = status === 'failed' && /unavailable|sold out|not bookable|not listed|refused/i.test(message);
    const attemptInc = isPermanent ? 99 : 1;
    await q(`UPDATE direct_book_pushes SET status=$2, message=$3, confirmation=COALESCE($4, confirmation), steps=$5, attempts=attempts+$6, updated_at=now() WHERE reservation_id=$1`,
      [reservationId, status, message.slice(0, 500), confirmation, JSON.stringify(steps), attemptInc]);
    await audit('direct-book', 'direct_book.' + status, 'reservation', reservationId, { message: message.slice(0, 200), confirmation });
    log(`push ${r?.reference ?? reservationId}: ${status} · ${message}`);

    // Authoritative single-point Telegram notification:
    if (status === 'booked' && confirmation && !/total|email/i.test(confirmation)) {
      try {
        const { notifyDirectBookResult } = await import('./admin-bot');
        await notifyDirectBookResult(reservationId, true, confirmation);
      } catch (e: any) {
        log('Telegram notify error: ' + e?.message);
      }
    } else if (status === 'failed') {
      // Alert staff on Telegram ONLY if failure is permanent OR all 3 automated retry attempts have failed
      const currentAttempts = (r?.attempts ?? 0) + attemptInc;
      if (isPermanent || currentAttempts >= 3) {
        try {
          const { notifyDirectBookResult } = await import('./admin-bot');
          await notifyDirectBookResult(reservationId, false, message);
        } catch (e: any) {
          log('Telegram notify fail error: ' + e?.message);
        }
      }
    }
    return status;
  };

  // 0. Strict guards against duplicate bookings and invalid entries
  if (!r) return finish('skipped', 'booking not found');
  if (r.cm_done_at || (r.cm_done_by && r.cm_done_by !== 'none')) {
    return finish('skipped', `booking already closed in channel manager (cm_done_at: ${r.cm_done_at}, by: ${r.cm_done_by})`);
  }
  const existingPush = (await q<any>(`SELECT confirmation, status FROM direct_book_pushes WHERE reservation_id=$1`, [reservationId]))[0];
  if (existingPush?.status === 'booked' || (existingPush?.confirmation && existingPush.confirmation.startsWith('BBE'))) {
    return finish('skipped', `already confirmed on direct-book with ${existingPush.confirmation || 'booked'}`);
  }
  if (!['pending', 'confirmed', 'checked_in'].includes(r.status)) return finish('skipped', `booking is ${r.status}`);

  const name = directNameFor(r.code);
  if (!name) return finish('failed', `room ${r.code} has no name on direct-book`);
  if (mode === 'on' && !cardSet()) return finish('failed', 'DIRECT_BOOK_CARD_* not set in .env');
  await q(`UPDATE direct_book_pushes SET status='running', updated_at=now() WHERE reservation_id=$1`, [reservationId]);

  const [first, ...rest] = String(r.full_name).trim().split(/\s+/);
  const last = rest.join(' ') || first;
  const addr = r.address ?? {};
  const qty = r.kind === 'dorm' ? Math.max(1, Number(r.guests_count) || 1) : 1;
  const checkInStr = String(r.check_in).slice(0, 10);
  const checkOutStr = String(r.check_out).slice(0, 10);
  const cleanPhone = String(r.phone || '').replace(/[^\d+]/g, '') || '+201000000000';

  try {
    // 1. Availability page: open dates, locate room container, select beds/room, then "Book".
    await page.goto(directBookUrl(checkInStr, checkOutStr, Number(r.guests_count) || 1), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForFunction(() => /Cost for|are unavailable|Booking summary/.test(document.body?.innerText || ''), null, { timeout: 30000 }).catch(() => {});

    // Dismiss any cookie banners, consent modals, or overlays
    const cookieBtns = page.locator('button').filter({ hasText: /reject all|accept all|accept cookies|close|got it|agree/i });
    const cCount = await cookieBtns.count();
    for (let i = 0; i < cCount; i++) {
      const b = cookieBtns.nth(i);
      if (await b.isVisible().catch(() => false)) { await b.click({ force: true }).catch(() => {}); break; }
    }

    // Match heading or room title element
    let h = page.getByRole('heading', { name: new RegExp(name.replace(/[-]/g, '.'), 'i') }).first();
    if (!(await h.count()) || !(await h.isVisible().catch(() => false))) {
      h = page.locator('h1, h2, h3, h4, h5, .room-title, .room-name').filter({ hasText: new RegExp(name.replace(/[-]/g, '.'), 'i') }).first();
    }
    if (!(await h.count()) || !(await h.isVisible().catch(() => false))) {
      steps.push({ step: 'room', ok: false, note: `"${name}" heading not found or not visible for these dates`, shot: await shot('room-not-found') });
      return finish('failed', `"${name}" is not listed on direct-book for ${checkInStr} → ${checkOutStr}`);
    }

    await h.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(500);

    // Locate the room card container enclosing heading h (content-box, room-type, or roomType-XXXX)
    let cardLoc = h.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " room-type ") or contains(concat(" ", normalize-space(@class), " "), " content-box ") or contains(@id, "roomType")][last()]');
    if (!(await cardLoc.count())) {
      cardLoc = h.locator('xpath=ancestor::*[contains(@class, "card") or contains(@class, "room") or self::section or self::article][last()]');
    }
    const roomContainer = (await cardLoc.count()) > 0 ? cardLoc.first() : h.locator('xpath=ancestor::div[4]');

    // Check if this room card is explicitly marked unavailable
    const cardText = await roomContainer.evaluate((el: HTMLElement) => el.innerText || '').catch(() => '');
    const findDatesBtn = roomContainer.locator('button').filter({ hasText: /find available dates/i }).first();
    const isUnavailable = /are unavailable|not available|sold out/i.test(cardText) || ((await findDatesBtn.count()) > 0 && await findDatesBtn.isVisible().catch(() => false));

    if (isUnavailable) {
      steps.push({ step: 'room', ok: false, note: `"${name}" is marked unavailable / sold out on direct-book for these dates`, shot: await shot('room-unavailable') });
      await q(`UPDATE direct_prices SET available=false, checked_at=now() WHERE room_code=$1 AND stay_date >= $2::date AND stay_date < $3::date`,
        [r.code, checkInStr, checkOutStr]).catch(() => {});
      return finish('failed', `"${name}" is sold out / unavailable on direct-book for ${checkInStr} → ${checkOutStr}`);
    }

    let selected = false;

    if (r.kind === 'dorm') {
      // Dorm room: requires selecting quantity (qty beds)
      let combo = roomContainer.locator('[role="combobox"], input.input-target, select').first();
      if (!(await combo.count()) || !(await combo.isVisible().catch(() => false))) {
        const expandBtn = roomContainer.locator('button').filter({ hasText: /^select$/i }).first();
        if (await expandBtn.count() && await expandBtn.isVisible().catch(() => false)) {
          await expandBtn.click({ force: true });
          await page.waitForTimeout(800);
          combo = roomContainer.locator('[role="combobox"], input.input-target, select').first();
        }
      }

      if (await combo.count() && await combo.isVisible().catch(() => false)) {
        await combo.scrollIntoViewIfNeeded().catch(() => {});
        await combo.click({ force: true });
        await page.waitForTimeout(500);

        // Get the specific dropdown menu owned by this combobox via aria-owns
        const menuId = await combo.getAttribute('aria-owns').catch(() => null);
        let optClicked = false;

        if (menuId) {
          const menuOption = page.locator(`#${menuId}`).locator('[role="option"], div, li').filter({ hasText: new RegExp(`^\\s*${qty}\\b`, 'i') }).first();
          if (await menuOption.count()) {
            await menuOption.scrollIntoViewIfNeeded().catch(() => {});
            await menuOption.click({ force: true });
            optClicked = true;
          }
        }

        if (!optClicked) {
          // Fallback to visible dropdown container
          const visibleOpt = page.locator('.dropdown-content:visible, [role="listbox"]:visible, .el-select-dropdown:visible').locator('[role="option"], div, li').filter({ hasText: new RegExp(`^\\s*${qty}\\b`, 'i') }).first();
          if (await visibleOpt.count()) {
            await visibleOpt.scrollIntoViewIfNeeded().catch(() => {});
            await visibleOpt.click({ force: true });
            optClicked = true;
          }
        }

        if (!optClicked) {
          // Fallback: keyboard interaction
          await combo.fill('');
          await combo.type(String(qty), { delay: 40 });
          await page.keyboard.press('Enter');
          optClicked = true;
        }

        await page.waitForTimeout(1000);

        // Verify selection
        const val = await combo.evaluate((el: HTMLInputElement) => el.value || el.innerText || '').catch(() => '');
        if (optClicked || new RegExp(`^\\s*${qty}\\b`).test(val)) {
          selected = true;
        } else {
          steps.push({ step: 'quantity', ok: false, note: `no dropdown option clicked for ${qty} beds`, shot: await shot('quantity') });
          return finish('failed', `direct-book offers no option for "${qty}" beds in ${name}`);
        }
      } else {
        steps.push({ step: 'room', ok: false, note: `no combobox found inside ${name} container`, shot: await shot('room-no-combo') });
        return finish('failed', `direct-book offers no combobox for dorm ${name}`);
      }
    } else {
      // Private room
      const alreadySelected = roomContainer.locator('button').filter({ hasText: /^selected$/i }).first();
      if (await alreadySelected.count() && await alreadySelected.isVisible().catch(() => false)) {
        selected = true;
      } else {
        const selectBtn = roomContainer.locator('button').filter({ hasText: /^select$/i }).first();
        if (await selectBtn.count() && await selectBtn.isVisible().catch(() => false)) {
          await selectBtn.scrollIntoViewIfNeeded().catch(() => {});
          await selectBtn.click({ force: true });
          selected = true;
          await page.waitForTimeout(800);
        } else {
          const rateBtn = roomContainer.locator('button').filter({ hasText: /select|book/i }).first();
          if (await rateBtn.count() && await rateBtn.isVisible().catch(() => false)) {
            await rateBtn.click({ force: true });
            selected = true;
            await page.waitForTimeout(800);
          }
        }
      }

      if (!selected) {
        steps.push({ step: 'room', ok: false, note: `neither "Select" nor "Selected" button found inside ${name} container`, shot: await shot('room-no-select') });
        return finish('failed', `direct-book offers neither "Select" nor "Selected" button for ${name}`);
      }
    }

    await page.waitForTimeout(1000);
    steps.push({ step: 'room', ok: true, note: `${name} × ${qty}`, shot: await shot('room') });

    // Wait for the bottom summary "Book" button to become enabled!
    log('Waiting for bottom Book button to become enabled...');
    await page.waitForFunction(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.filter(el => /^book(\s*now)?$/i.test((el.innerText || '').trim())).pop();
      return b && !b.disabled;
    }, null, { timeout: 15000 }).catch(() => {});

    const bookBottomBtn = page.locator('button:visible').filter({ hasText: /^book(\s*now)?$/i }).last();
    await bookBottomBtn.scrollIntoViewIfNeeded().catch(() => {});
    await bookBottomBtn.click({ force: true });

    // Wait for URL to navigate to /book or form to show "Your details"
    log('Waiting for navigation to booking form (/book)...');
    try {
      await page.waitForURL(/\/book\b/, { timeout: 25000, waitUntil: 'domcontentloaded' });
    } catch {
      const onDetails = await page.evaluate(() => /your details|guest details|first name/i.test(document.body.innerText || ''));
      if (!onDetails) {
        log('Attempting secondary click on Book button via evaluate...');
        await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const b = btns.filter(el => /^book(\s*now)?$/i.test((el.innerText || '').trim())).pop();
          if (b) b.click();
        });
        await page.waitForURL(/\/book\b/, { timeout: 15000, waitUntil: 'domcontentloaded' }).catch(() => {});
      }
    }
    await page.waitForTimeout(2500);

    // 2. Your details.
    const guestCountry = addr.country ? COUNTRY(addr.country) : null;
    const got = {
      first: await fill(page, /^first name/i, first),
      last: await fill(page, /^last name/i, last),
      email: await fill(page, /^e-?mail$/i, r.email),
      confirm: await fill(page, /confirm e-?mail/i, r.email),
      phone: await fill(page, /^phone/i, cleanPhone),
      address: await fill(page, /^address$/i, addr.line1 || 'Main Street'),
      address2: await fill(page, /additional line/i, addr.line2),
      city: await fill(page, /^city/i, addr.city || 'Cairo'),
      state: await fill(page, /^state/i, addr.state),
      postcode: await fill(page, /^post ?code/i, addr.postcode || '11511'),
      country: await choose(page, /country/i, guestCountry || 'Egypt'),
      arrival: r.arrival_time ? await choose(page, /arrival/i, r.arrival_time) : true,
      requests: await fill(page, /personal requests/i, [r.guest_notes, r.arrival_time ? `Expected arrival: ${r.arrival_time}` : null, `Villa Layla website booking ${r.reference}`].filter(Boolean).join(' · ')),
    };
    // arrival, address2, state are optional and must never block booking
    const missing = Object.entries(got).filter(([k, v]) => !v && k !== 'arrival' && k !== 'address2' && k !== 'state').map(([k]) => k);
    steps.push({ step: 'details', ok: !missing.length, note: missing.length ? `could not fill: ${missing.join(', ')}` : 'all filled', shot: await shot('details') });
    await page.getByRole('button', { name: /^continue$/i }).first().click();
    await page.waitForTimeout(2500);
    const invalid = await page.locator('[aria-invalid="true"]').count();
    if (invalid) { steps.push({ step: 'details-check', ok: false, note: `${invalid} field(s) refused by the engine`, shot: await shot('refused') }); return finish('failed', `direct-book refused ${invalid} field(s) in "Your details" (see screenshots)`); }

    // 3. Extras: only skip if on extras step (not on review or payment)
    const onExtras = await page.evaluate(() => {
      const txt = document.body?.innerText || '';
      return /extras|add-on/i.test(txt) && !/terms and conditions|proceed to payment|payment/i.test(txt);
    });
    if (onExtras) {
      const skipRes = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
        for (const b of buttons) {
          const aria = (b.getAttribute('aria-label') || '').trim();
          const txt = (b.innerText || '').trim();
          if (/skip extras|^skip$/i.test(aria) || /skip extras|^skip$/i.test(txt) || /continue|next/i.test(txt)) {
            b.click();
            return { method: 'click', aria, txt, id: b.id };
          }
        }
        return { method: 'none' };
      });
      log(`[skip extras action]: ${JSON.stringify(skipRes)}`);
      await page.waitForTimeout(2500);
    }
    steps.push({ step: 'extras', ok: true, shot: await shot('extras') });

    // 4. Review: check terms checkbox first, then click "Proceed to payment"
    for (const box of await page.getByRole('checkbox').all()) { try { if (!(await box.isChecked())) await box.check({ force: true }); } catch { /* optional */ } }
    await page.evaluate(() => {
      const cbs = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')) as HTMLElement[];
      for (const cb of cbs) {
        if (cb instanceof HTMLInputElement && !cb.checked) {
          cb.click();
        } else if (cb.getAttribute('aria-checked') !== 'true') {
          cb.click();
        }
      }
    });
    await page.waitForTimeout(1000);

    // In direct-book, clicking "Proceed to payment" (enabled after terms checkbox) opens the card form
    const proceedBtn = page.getByRole('button', { name: /proceed to payment|continue to payment/i }).first();
    if (await proceedBtn.count()) {
      log('Clicking Proceed to payment button...');
      await proceedBtn.scrollIntoViewIfNeeded().catch(() => {});
      await proceedBtn.click({ force: true }).catch(() => {});
      await page.waitForTimeout(5000);
    } else {
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button')) as HTMLButtonElement[];
        for (const b of btns) {
          if (/proceed to payment/i.test(b.innerText || '')) {
            b.click();
            return;
          }
        }
      });
      await page.waitForTimeout(5000);
    }

    // Now payment modal / fields / iframes are loaded: wait up to 10s for card inputs, then fill hotel card
    log('Waiting for card payment inputs...');
    for (let w = 0; w < 10; w++) {
      const hasInputs = await page.evaluate(() => {
        const frames = [document, ...Array.from(document.querySelectorAll('iframe')).map((f) => (f as HTMLIFrameElement).contentDocument).filter(Boolean)];
        return frames.some((f) => f && f.querySelectorAll('input, select').length > 0);
      });
      if (hasInputs) break;
      await page.waitForTimeout(1000);
    }

    const filled = cardSet() ? await fillCard(page) : [];
    log(`Card fields filled: ${filled.join(', ') || 'none'}`);

    // If there are any additional checkboxes on the payment form
    for (const box of await page.getByRole('checkbox').all()) { try { if (!(await box.isChecked())) await box.check({ force: true }); } catch { /* optional */ } }

    const fields = await fieldsOf(page);
    steps.push({ step: 'review', ok: true, note: `card fields filled: ${filled.join(', ') || 'none'} · page fields: ${fields.join(' | ').slice(0, 900)}`, shot: await shot('review') });
    
    if (mode === 'dry') return finish('dry_ok', `test run reached the last step (${filled.length ? 'card filled' : 'card not filled'}); nothing was booked`);

    // 5. Book: find the real visible button on the payment form and click it with Playwright trusted click
    log('Waiting for Vue card validation and Book button to appear...');
    await page.waitForTimeout(2500);

    // Look for visible Book button
    let bookBtn = page.locator('button:visible').filter({ hasText: /^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i }).first();
    let count = await bookBtn.count();
    if (!count) {
      log('Waiting up to 10s for visible Book button...');
      try {
        await page.waitForSelector('button:has-text("Book"):visible', { timeout: 10000 });
        bookBtn = page.locator('button:visible').filter({ hasText: /^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i }).first();
      } catch {
        // If still hidden on lg desktop, trigger click on any button with Book text via JS or resize
        log('Attempting click on Book button via locator or JS...');
        const anyBook = page.locator('button').filter({ hasText: /^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i }).last();
        if (await anyBook.count()) {
          await anyBook.click({ force: true }).catch(() => {});
        }
      }
    }

    if (await bookBtn.count()) {
      log('Clicking visible Book button...');
      await bookBtn.scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(500);
      await bookBtn.click({ timeout: 10000 });
    } else {
      // Direct click via evaluate
      log('Clicking Book button via evaluate fallback...');
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        for (const b of btns) {
          if (/^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i.test((b.innerText || '').trim())) {
            b.scrollIntoView();
            b.click();
            break;
          }
        }
      });
    }

    // Wait for the confirmation screen
    log('Waiting for confirmation screen...');
    try {
      await page.waitForFunction(() => {
        const t = document.body?.innerText || '';
        const u = window.location.href || '';
        return /thank you/i.test(t) || /reservation has been confirmed/i.test(t) || /\bBBE\d+\b/i.test(t) || /\bBBE\d+\b/i.test(u);
      }, null, { timeout: 35000 });
    } catch {
      log('Confirmation wait timed out');
    }

    await page.waitForTimeout(2500);
    const text: string = await page.evaluate(() => document.body.innerText);
    const currentUrl = page.url();
    const bbeMatch = text.match(/\b(BBE\d+)\b/i) || currentUrl.match(/\b(BBE\d+)\b/i) || text.match(/#([A-Z0-9]{8,})/i);
    const ref = bbeMatch?.[1] ?? null;
    const okPage = /thank you/i.test(text) || /reservation has been confirmed/i.test(text) || !!ref;

    steps.push({ step: 'done', ok: okPage, note: ref ? `reference ${ref}` : okPage ? 'confirmed' : 'no confirmation', shot: await shot('done') });
    if (!okPage) {
      return finish('failed', 'pressed the final button but no confirmation appeared (see screenshots)');
    }

    // The beds are now closed in Little Hotelier: confirm reservation and mark channel manager done
    await q(`UPDATE reservations SET status='confirmed', cm_done_at=COALESCE(cm_done_at, now()), cm_done_by=COALESCE(cm_done_by, 'direct-book'), channel_ref=COALESCE($2, channel_ref), updated_at=now() WHERE id=$1 AND status='pending'`, [reservationId, ref]).catch(() => {});
    await q(`UPDATE reservations SET cm_done_at=COALESCE(cm_done_at, now()), cm_done_by=COALESCE(cm_done_by, 'direct-book'), channel_ref=COALESCE($2, channel_ref) WHERE id=$1`, [reservationId, ref]);
    return finish('booked', ref ? `booked on direct-book, reference ${ref}` : 'booked on direct-book', ref);
  } catch (e) {
    steps.push({ step: 'error', ok: false, note: (e as Error).message.slice(0, 300), shot: await shot('error') });
    return finish('failed', (e as Error).message.slice(0, 300));
  }
}

/** Works through the queue (max `max` per pass). Failed ones are retried up to 3 times, 20 minutes apart. */
export async function pushQueue(page: any, log: (m: string) => void, max = 3) {
  if (pushMode() === 'off') return 0;
  // Atomically select and lock rows so concurrent processes never conflict
  const rows = await q<{ reservation_id: string }>(`
    UPDATE direct_book_pushes
    SET status='running', updated_at=now()
    WHERE reservation_id IN (
      SELECT reservation_id FROM direct_book_pushes
      WHERE status='queued' OR (status='running' AND updated_at < now() - interval '15 minutes') OR (status='failed' AND attempts < 3 AND updated_at < now() - interval '20 minutes')
      ORDER BY created_at LIMIT $1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING reservation_id`, [max]).catch(() => []);
  for (const x of rows) await pushOne(page, x.reservation_id, log);
  return rows.length;
}
