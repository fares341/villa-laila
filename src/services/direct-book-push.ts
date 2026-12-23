import path from 'node:path';
import fs from 'node:fs';
import { q } from '@/lib/db';
import { UPLOAD_DIR } from '@/lib/uploads';
import { audit } from './audit';
import { directBookUrl, directNameFor, refreshDirectRange } from './direct-book';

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
           WHERE direct_book_pushes.status IN ('failed','dry_ok') AND direct_book_pushes.attempts < 90`, [reservationId, why]).catch((e) => console.error('[direct push queue]', e));
}

type Step = { step: string; ok: boolean; note?: string; shot?: string };

export const LH_COUNTRIES: readonly string[] = [
  'Afghanistan', 'Aland Islands', 'Albania', 'Algeria', 'American Samoa', 'Andorra', 'Angola', 'Anguilla', 'Antarctica',
  'Antigua And Barbuda', 'Argentina', 'Armenia', 'Aruba', 'Australia', 'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain',
  'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bermuda', 'Bhutan', 'Bolivia', 'Bosnia and Herzegovina',
  'Botswana', 'Bouvet Island', 'Brazil', 'British Indian Ocean Territory', 'Brunei Darussalam', 'Bulgaria', 'Burkina Faso',
  'Burundi', 'Cambodia', 'Cameroon', 'Canada', 'Cape Verde', 'Cayman Islands', 'Central African Republic', 'Chad', 'Chile',
  'China', 'Christmas Island', 'Cocos (Keeling) Islands', 'Colombia', 'Comoros', 'Congo', 'Congo, the Democratic Republic of the',
  'Cook Islands', 'Costa Rica', "Cote d'Ivoire", 'Croatia', 'Cuba', 'Curacao', 'Cyprus', 'Czech Republic', 'Denmark',
  'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea', 'Estonia',
  'Ethiopia', 'Falkland Islands (Malvinas)', 'Faroe Islands', 'Fiji', 'Finland', 'France', 'French Guiana', 'French Polynesia',
  'French Southern Territories', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Gibraltar', 'Greece', 'Greenland',
  'Grenada', 'Guadeloupe', 'Guam', 'Guatemala', 'Guernsey', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti',
  'Heard and McDonald Islands', 'Holy See (Vatican City State)', 'Honduras', 'Hong Kong', 'Hungary', 'Iceland', 'India',
  'Indonesia', 'Iran, Islamic Republic of', 'Iraq', 'Ireland', 'Isle of Man', 'Israel', 'Italy', 'Jamaica', 'Japan',
  'Jersey', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati', "Korea, Democratic People's Republic of", 'Korea, Republic of',
  'Kuwait', 'Kyrgyzstan', "Lao People's Democratic Republic", 'Latvia', 'Lebanon', 'Lesotho', 'Liberia',
  'Libyan Arab Jamahiriya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Macao', 'Macedonia, The Former Yugoslav Republic Of',
  'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Martinique', 'Mauritania',
  'Mauritius', 'Mayotte', 'Mexico', 'Micronesia, Federated States of', 'Moldova, Republic of', 'Monaco', 'Mongolia',
  'Montenegro', 'Montserrat', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nauru', 'Nepal', 'Netherlands',
  'Netherlands Antilles', 'New Caledonia', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'Niue', 'Norfolk Island',
  'Northern Mariana Islands', 'Norway', 'Oman', 'Pakistan', 'Palau', 'Palestinian Territory, Occupied', 'Panama',
  'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Pitcairn', 'Poland', 'Portugal', 'Puerto Rico', 'Qatar',
  'Reunion', 'Romania', 'Russian Federation', 'Rwanda', 'Saint Barthelemy', 'Saint Helena', 'Saint Kitts and Nevis',
  'Saint Lucia', 'Saint Pierre and Miquelon', 'Saint Vincent and the Grenadines', 'Samoa', 'San Marino',
  'Sao Tome and Principe', 'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Sint Maarten',
  'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Georgia and the South Sandwich Islands',
  'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Svalbard and Jan Mayen', 'Swaziland', 'Sweden', 'Switzerland',
  'Syrian Arab Republic', 'Taiwan', 'Tajikistan', 'Tanzania, United Republic of', 'Thailand', 'Timor-Leste', 'Togo',
  'Tokelau', 'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Turkey', 'Turkmenistan', 'Turks and Caicos Islands', 'Tuvalu',
  'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'United States Minor Outlying Islands',
  'Uruguay', 'Uzbekistan', 'Vanuatu', 'Venezuela', 'Viet Nam', 'Virgin Islands, British', 'Virgin Islands, U.S.',
  'Wallis and Futuna', 'Western Sahara', 'Yemen', 'Zambia', 'Zimbabwe',
];

const ISO_TO_LH: Record<string, string> = {
  HK: 'Hong Kong',
  MO: 'Macao',
  TW: 'Taiwan',
  PS: 'Palestinian Territory, Occupied',
  KR: 'Korea, Republic of',
  KP: "Korea, Democratic People's Republic of",
  SY: 'Syrian Arab Republic',
  RU: 'Russian Federation',
  TZ: 'Tanzania, United Republic of',
  VN: 'Viet Nam',
  LA: "Lao People's Democratic Republic",
  CD: 'Congo, the Democratic Republic of the',
  CG: 'Congo',
  CI: "Cote d'Ivoire",
  CZ: 'Czech Republic',
  TR: 'Turkey',
  SZ: 'Swaziland',
  MM: 'Myanmar',
  IR: 'Iran, Islamic Republic of',
  VG: 'Virgin Islands, British',
  VI: 'Virgin Islands, U.S.',
  MK: 'Macedonia, The Former Yugoslav Republic Of',
  BN: 'Brunei Darussalam',
  FM: 'Micronesia, Federated States of',
  MD: 'Moldova, Republic of',
  LY: 'Libyan Arab Jamahiriya',
  FK: 'Falkland Islands (Malvinas)',
  VA: 'Holy See (Vatican City State)',
  CV: 'Cape Verde',
  RE: 'Reunion',
  BO: 'Bolivia',
  VE: 'Venezuela',
  NL: 'Netherlands',
  AN: 'Netherlands Antilles',
  CW: 'Curacao',
  SX: 'Sint Maarten',
  BL: 'Saint Barthelemy',
  SH: 'Saint Helena',
  KN: 'Saint Kitts and Nevis',
  LC: 'Saint Lucia',
  PM: 'Saint Pierre and Miquelon',
  VC: 'Saint Vincent and the Grenadines',
  ST: 'Sao Tome and Principe',
  GS: 'South Georgia and the South Sandwich Islands',
  UM: 'United States Minor Outlying Islands',
  WF: 'Wallis and Futuna',
  EH: 'Western Sahara',
  TL: 'Timor-Leste',
  TT: 'Trinidad and Tobago',
  TC: 'Turks and Caicos Islands',
};

/**
 * Maps an ISO 2-letter country code or free-text country name to the EXACT country name
 * accepted by Little Hotelier (direct-book.com) dropdown.
 */
export function lhCountryOf(c: string | null | undefined): string {
  if (!c) return 'Egypt';
  const clean = String(c).trim();
  const upper = clean.toUpperCase();
  if (ISO_TO_LH[upper]) return ISO_TO_LH[upper];

  // Direct case-insensitive match in LH_COUNTRIES
  const exact = LH_COUNTRIES.find((x) => x.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;

  let name = clean;
  if (/^[A-Za-z]{2}$/.test(clean)) {
    try {
      const d = new Intl.DisplayNames(['en'], { type: 'region' });
      name = d.of(upper) ?? clean;
    } catch {
      name = clean;
    }
  }

  // Remove common Intl suffixes like " SAR China", " (Burma)", " - Kinshasa"
  const stripped = name
    .replace(/\s+SAR\s+China/i, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*-\s*.*$/, '')
    .trim();

  const directMatch = LH_COUNTRIES.find((x) => x.toLowerCase() === stripped.toLowerCase());
  if (directMatch) return directMatch;

  const partialMatch = LH_COUNTRIES.find((x) =>
    x.toLowerCase().includes(stripped.toLowerCase()) || stripped.toLowerCase().includes(x.toLowerCase())
  );
  if (partialMatch) return partialMatch;

  return 'Egypt';
}

/**
 * Strips emojis and any non-standard characters that Little Hotelier's form validator rejects ("Invalid characters detected").
 * Preserves alphanumeric characters, spaces, newlines, and standard punctuation.
 */
export function cleanBookingText(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\u00B7\u2022]/g, ' - ')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{200D}\u{200C}\u{2300}-\u{23FF}\u{2B50}\u{2B55}]/gu, '')
    .replace(/[^\x20-\x7E\u0600-\u06FF\r\n\t]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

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

        const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const opt = page.locator('.vs__dropdown-option, [role="option"]')
          .filter({ hasText: new RegExp('^\\s*' + escaped + '\\s*$', 'i') })
          .first();

        if (await opt.count()) {
          await opt.scrollIntoViewIfNeeded().catch(() => {});
          await opt.click({ force: true });
          await page.waitForTimeout(300);
          return true;
        }

        const partialOpt = page.locator('.vs__dropdown-option, [role="option"]')
          .filter({ hasText: new RegExp(escaped, 'i') })
          .first();
        if (await partialOpt.count()) {
          await partialOpt.scrollIntoViewIfNeeded().catch(() => {});
          await partialOpt.click({ force: true });
          await page.waitForTimeout(300);
          return true;
        }

        // 3. Fallback: pick the first visible dropdown option if any matched partial query
        const firstOpt = page.locator('.vs__dropdown-option:visible, [role="option"]:visible').first();
        if (await firstOpt.count()) {
          await firstOpt.scrollIntoViewIfNeeded().catch(() => {});
          await firstOpt.click({ force: true });
          await page.waitForTimeout(300);
          return true;
        }

        // 4. Fallback for Country: clear search, type 'Egypt' and pick it
        if (/country/i.test(label.source)) {
          await searchInput.fill('');
          await searchInput.type('Egypt', { delay: 30 });
          await page.waitForTimeout(400);
          const egyptOpt = page.locator('.vs__dropdown-option, [role="option"]')
            .filter({ hasText: /^\s*Egypt\s*$/i })
            .first();
          if (await egyptOpt.count()) {
            await egyptOpt.scrollIntoViewIfNeeded().catch(() => {});
            await egyptOpt.click({ force: true });
            await page.waitForTimeout(300);
            return true;
          }
        }

        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);

        const selCount = await selectContainer.locator('.vs__selected').count();
        if (selCount > 0) return true;

        return false;
      }
    }

    // 2. Generic fallback
    let el = page.getByLabel(label).first();
    if (!(await el.count())) el = page.getByPlaceholder(label).first();
    if (!(await el.count())) el = page.locator('label, span, div').filter({ hasText: label }).first().locator('xpath=following::*[contains(@class, "select") or self::input or @role="combobox"][1]');
    if (!(await el.count())) return false;
    await el.click();
    await page.waitForTimeout(400);

    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const opt = page.locator('li, [role="option"]').filter({ hasText: new RegExp('^\\s*' + escaped + '\\s*$', 'i') }).first();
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
  await page.addInitScript(`
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    window.chrome = {
      runtime: {},
      loadTimes: function() {},
      csi: function() {},
      app: {}
    };
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
  `);

  const dismissOverlays = async () => {
    await page.click('[data-sm-test="cookies-accept-all"], [data-sm-test="cookies-preferences"]').catch(() => {});
    await page.evaluate(() => {
      document.querySelectorAll('.cookie-overlay, [class*="cookie"]').forEach(el => el.remove());
    }).catch(() => {});
  };

  const mode = pushMode();
  const r = (await q<any>(`SELECT r.*, g.full_name, g.email, g.phone, g.address, t.code, t.kind FROM reservations r JOIN guests g ON g.id=r.guest_id JOIN room_types t ON t.id=r.room_type_id WHERE r.id=$1`, [reservationId]))[0];
  const steps: Step[] = [];
  const dir = path.join(UPLOAD_DIR, 'direct-book', r?.reference ?? reservationId);
  fs.mkdirSync(dir, { recursive: true });
  let lastShotAbs: string | null = null;
  const shot = async (name: string) => {
    const f = path.join(dir, `${steps.length + 1}-${name}.png`);
    await page.screenshot({ path: f, fullPage: true }).catch(() => {});
    lastShotAbs = f;
    return path.relative(UPLOAD_DIR, f);
  };

  let finalButtonClicked = false;

  const finish = async (status: string, message: string, confirmation: string | null = null) => {
    // CRITICAL: If finalButtonClicked is true, NEVER auto-retry (set attempts += 99) so we never create a duplicate booking in Little Hotelier!
    const isPermanent =
      status === 'failed' &&
      (finalButtonClicked || /unavailable|sold out|not bookable|not listed|refused|fewer beds|no option for/i.test(message));
    const attemptInc = isPermanent ? 99 : 1;
    const upd = (await q<{ attempts: number }>(
      `UPDATE direct_book_pushes SET status=$2, message=$3, confirmation=COALESCE($4, confirmation), steps=$5, attempts=attempts+$6, updated_at=now() WHERE reservation_id=$1 RETURNING attempts`,
      [reservationId, status, message.slice(0, 500), confirmation, JSON.stringify(steps), attemptInc]
    ).catch(() => []))[0];
    const totalAttempts = Number(upd?.attempts ?? attemptInc);
    await audit('direct-book', 'direct_book.' + status, 'reservation', reservationId, { message: message.slice(0, 200), confirmation, attempts: totalAttempts });
    log(`push ${r?.reference ?? reservationId}: ${status} (attempts=${totalAttempts}) · ${message}`);

    // Authoritative single-point Telegram notification (with screenshot on failure):
    if (status === 'booked') {
      try {
        const { notifyDirectBookResult } = await import('./admin-bot');
        await notifyDirectBookResult(reservationId, true, confirmation || 'مؤكد في الحساب', lastShotAbs);
      } catch (e: any) {
        log('Telegram notify error: ' + e?.message);
      }
    } else if (status === 'failed' && totalAttempts >= 3) {
      try {
        const { notifyDirectBookResult } = await import('./admin-bot');
        await notifyDirectBookResult(reservationId, false, message, lastShotAbs);
      } catch (e: any) {
        log('Telegram notify fail error: ' + e?.message);
      }
    } else if (status === 'failed') {
      log(`push ${r?.reference ?? reservationId}: transient pre-payment failure (attempt ${totalAttempts}/3), will auto-retry in 15s...`);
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

  const rawParts = String(r.full_name || 'Guest').replace(/[^\p{L}\s'-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const first = cleanBookingText((rawParts[0] || 'Guest').length >= 2 ? rawParts[0] : (rawParts[0] ? rawParts[0] + 'a' : 'Guest'));
  const lastRaw = rawParts.slice(1).join(' ') || first;
  const last = cleanBookingText(lastRaw.length >= 2 ? lastRaw : lastRaw + 'a');
  const addr = r.address ?? {};
  const safeAddr1 = cleanBookingText((addr.line1 && /[a-zA-Z0-9\u0600-\u06FF]{2,}/.test(String(addr.line1))) ? String(addr.line1) : 'Main Street');
  const safeAddr2 = cleanBookingText(addr.line2 || '');
  const safeCity = cleanBookingText((addr.city && /[a-zA-Z\u0600-\u06FF]{2,}/.test(String(addr.city))) ? String(addr.city) : 'Cairo');
  const safeState = cleanBookingText(addr.state || '');
  const safePost = cleanBookingText((addr.postcode && /[a-zA-Z0-9]{3,}/.test(String(addr.postcode))) ? String(addr.postcode) : '11511');
  const qty = r.kind === 'dorm' ? Math.max(1, Number(r.guests_count) || 1) : 1;
  const checkInStr = String(r.check_in).slice(0, 10);
  const checkOutStr = String(r.check_out).slice(0, 10);
  const rawDigits = String(r.phone || '').replace(/\D/g, '');
  const cleanPhone = rawDigits.length >= 7 && rawDigits.length <= 15
    ? (String(r.phone || '').trim().startsWith('+') ? '+' + rawDigits : rawDigits)
    : '+201000000000';
  // Flexible regex matching both hyphens and spaces (e.g. "10 bed" and "10-bed")
  const nameRe = new RegExp(name.replace(/[-\s]+/g, '[-\\s]+'), 'i');

  try {
    // 1. Availability page: open dates, locate room container, select beds/room, then "Book".
    // Note: For dorms, each bed has max occupancy = 1 adult on Little Hotelier; try guests_count first, and if dorm is hidden/filtered when qty > 1, retry with adults=1.
    const initialAdults = r.kind === 'dorm' ? 1 : (Number(r.guests_count) || 1);
    await page.goto(directBookUrl(checkInStr, checkOutStr, initialAdults), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForFunction(() => /Cost for|are unavailable|find available dates|Booking summary/i.test(document.body?.innerText || ''), null, { timeout: 30000 }).catch(() => {});

    await dismissOverlays();
    // Dismiss any cookie banners, consent modals, or overlays
    const cookieBtns = page.locator('button').filter({ hasText: /reject all|accept all|accept cookies|close|got it|agree/i });
    const cCount = await cookieBtns.count();
    for (let i = 0; i < cCount; i++) {
      const b = cookieBtns.nth(i);
      if (await b.isVisible().catch(() => false)) { await b.click({ force: true }).catch(() => {}); break; }
    }

    // Match heading or room title element
    let h = page.getByRole('heading', { name: nameRe }).first();
    if (!(await h.count()) || !(await h.isVisible().catch(() => false))) {
      h = page.locator('h1, h2, h3, h4, h5, .room-title, .room-name').filter({ hasText: nameRe }).first();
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
      await q(`UPDATE direct_prices SET available=false, units_left=0, checked_at=now() WHERE room_code=$1 AND stay_date >= $2::date AND stay_date < $3::date`,
        [r.code, checkInStr, checkOutStr]).catch(() => {});
      // Auto-cancel the pending website reservation so units are immediately released:
      await q(`UPDATE reservations SET status='cancelled', staff_notes=COALESCE(staff_notes || '; ', '') || 'Auto-cancelled: Sold out on Little Hotelier', updated_at=now() WHERE id=$1 AND status='pending'`, [reservationId]).catch(() => {});
      await q(`UPDATE reservation_units SET active=false WHERE reservation_id=$1`, [reservationId]).catch(() => {});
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
          const visibleOpt = page.locator('.dropdown-content:visible, [role="listbox"]:visible, .el-select-dropdown:visible').locator('[role="option"], div, li').filter({ hasText: new RegExp(`^\\s*${qty}\\b`, 'i') }).first();
          if (await visibleOpt.count()) {
            await visibleOpt.scrollIntoViewIfNeeded().catch(() => {});
            await visibleOpt.click({ force: true });
            optClicked = true;
          }
        }

        if (!optClicked && qty === 1) {
          // Only use keyboard fallback when qty === 1 or verify strictly afterwards so we never book fewer beds than requested
          await combo.fill('').catch(() => {});
          await combo.type(String(qty), { delay: 40 }).catch(() => {});
          await page.keyboard.press('Enter').catch(() => {});
          optClicked = true;
        }

        await page.waitForTimeout(1000);

        const val = await combo.evaluate((el: HTMLInputElement) => el.value || el.innerText || '').catch(() => '');
        if (optClicked && (qty === 1 || new RegExp(`^\\s*${qty}\\b`).test(val))) {
          selected = true;
        } else {
          const actualMax = await page.evaluate((mId: string | null) => {
            let mx = 0;
            const root = mId ? document.getElementById(mId) : null;
            const els = root
              ? Array.from(root.querySelectorAll('[role="option"], li, div'))
              : Array.from(document.querySelectorAll('.dropdown-content [role="option"], [role="listbox"] [role="option"], .el-select-dropdown li'));
            for (const o of els) {
              const m = (o.textContent || '').trim().match(/^(\d+)\s*(?:bed|room)?s?\b/i);
              if (m) { const n = parseInt(m[1], 10); if (n > 0 && n <= 40 && n > mx) mx = n; }
            }
            return mx;
          }, menuId).catch(() => 0);
          if (actualMax >= 0 && actualMax < qty) {
            await q(`UPDATE direct_prices SET units_left=$4::int, available=($4::int > 0), checked_at=now() WHERE room_code=$1 AND stay_date >= $2::date AND stay_date < $3::date`,
              [r.code, checkInStr, checkOutStr, actualMax]).catch(() => {});
          }
          steps.push({ step: 'quantity', ok: false, note: `direct-book has fewer than ${qty} beds available (max=${actualMax}, combobox value: "${val}")`, shot: await shot('quantity') });
          await q(`UPDATE reservations SET status='cancelled', staff_notes=COALESCE(staff_notes || '; ', '') || 'Auto-cancelled: Fewer beds available on Little Hotelier', updated_at=now() WHERE id=$1 AND status='pending'`, [reservationId]).catch(() => {});
          await q(`UPDATE reservation_units SET active=false WHERE reservation_id=$1`, [reservationId]).catch(() => {});
          return finish('failed', `direct-book offers no option for "${qty}" beds in ${name} (fewer beds available on Little Hotelier)`);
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

    // Wait for the bottom summary "Book" button to become enabled and transition to guest form (/book)
    log('Waiting for bottom Book button to become enabled...');
    await page.waitForFunction(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.filter(el => /^\s*book(\s*now)?\s*$/i.test((el.innerText || '').trim())).pop();
      return b && !b.disabled;
    }, null, { timeout: 15000 }).catch(() => {});

    for (let attempt = 1; attempt <= 3; attempt++) {
      const clicked = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const b = btns.filter(el => /^\s*book(\s*now)?\s*$/i.test((el.innerText || '').trim())).pop();
        if (b && !b.disabled) {
          b.scrollIntoView();
          b.click();
          return true;
        }
        return false;
      });
      if (!clicked) {
        let bookBottomBtn = page.getByRole('button', { name: /^book(\s*now)?$/i }).last();
        if (!(await bookBottomBtn.count()) || !(await bookBottomBtn.isVisible().catch(() => false))) {
          bookBottomBtn = page.locator('button:visible').filter({ hasText: /book/i }).last();
        }
        await bookBottomBtn.scrollIntoViewIfNeeded().catch(() => {});
        await bookBottomBtn.click({ force: true }).catch(() => {});
      }

      log(`Waiting for navigation to booking form (/book) [attempt ${attempt}/3]...`);
      await page.waitForURL(/\/book\b/, { timeout: 12000, waitUntil: 'domcontentloaded' }).catch(() => {});
      const onDetails = await page.evaluate(() => /your details|guest details|first name/i.test(document.body?.innerText || '')).catch(() => false);
      if (onDetails || /\/book\b/.test(page.url())) break;
      await page.waitForTimeout(1000);
    }
    await page.waitForTimeout(2000);

    // 2. Your details.
    const guestCountry = lhCountryOf(addr.country);
    const rawReqParts = [
      cleanBookingText(r.guest_notes),
      r.phone ? `Guest Phone: ${cleanPhone}` : null,
      r.arrival_time ? `Expected arrival: ${cleanBookingText(r.arrival_time)}` : null,
      `Villa Layla website booking ${r.reference}`,
    ].filter(Boolean);
    const safeRequests = cleanBookingText(rawReqParts.join(' - '));

    const got = {
      first: await fill(page, /^first name/i, first),
      last: await fill(page, /^last name/i, last),
      email: await fill(page, /^e-?mail/i, r.email),
      confirm: await fill(page, /confirm e-?mail/i, r.email),
      phone: await fill(page, /^phone/i, cleanPhone),
      address: await fill(page, /^address/i, safeAddr1),
      address2: await fill(page, /additional line/i, safeAddr2),
      city: await fill(page, /^city/i, safeCity),
      state: await fill(page, /^state/i, safeState),
      postcode: await fill(page, /^post ?code/i, safePost),
      country: await choose(page, /country/i, guestCountry),
      arrival: r.arrival_time ? await choose(page, /arrival/i, cleanBookingText(r.arrival_time)) : true,
      requests: await fill(page, /personal requests/i, safeRequests),
    };
    // arrival, address2, state are optional and must never block booking
    const missing = Object.entries(got).filter(([k, v]) => !v && k !== 'arrival' && k !== 'address2' && k !== 'state').map(([k]) => k);
    steps.push({ step: 'details', ok: !missing.length, note: missing.length ? `could not fill: ${missing.join(', ')}` : 'all filled', shot: await shot('details') });

    await dismissOverlays();
    for (let step2Attempt = 1; step2Attempt <= 3; step2Attempt++) {
      const contBtn = page.locator('button.continue-button:visible, button.continue-button').first();
      if (await contBtn.count() && await contBtn.isVisible().catch(() => false)) {
        await contBtn.scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(400);
        await contBtn.click({ force: true }).catch(() => {});
      }
      await page.waitForFunction(() => {
        const u = window.location.href;
        const txt = document.body?.innerText || '';
        return /step2|step3/i.test(u) || /extras|proceed to payment/i.test(txt) || document.querySelectorAll('[aria-invalid="true"]').length > 0;
      }, null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const advanced = await page.evaluate(() => {
        const u = window.location.href;
        const txt = document.body?.innerText || '';
        return /step2|step3/i.test(u) || /extras|proceed to payment/i.test(txt) || document.querySelectorAll('[aria-invalid="true"]').length > 0;
      }).catch(() => false);
      if (advanced) break;
    }

    const invalid = await page.locator('[aria-invalid="true"]').count();
    const formErrors = await page.evaluate(() => {
      const errNodes = Array.from(document.querySelectorAll('.el-form-item__error, .is-error, [aria-invalid="true"], .invalid-feedback, .error-message'));
      return errNodes.map((el: any) => (el.innerText || el.textContent || '').trim()).filter(Boolean);
    }).catch(() => []);

    if (invalid || formErrors.length) {
      const errStr = formErrors.join(' | ') || `${invalid} field(s) refused`;
      steps.push({ step: 'details-check', ok: false, note: errStr, shot: await shot('refused') });
      return finish('failed', `direct-book form validation refused fields in "Your details": ${errStr}`);
    }

    const onLaterStep = await page.evaluate(() => {
      const u = window.location.href;
      const t = document.body?.innerText || '';
      return /step2|step3/i.test(u) || /extras|proceed to payment|continue to payment/i.test(t);
    }).catch(() => false);

    if (!onLaterStep) {
      steps.push({ step: 'details-check', ok: false, note: 'did not advance past details step', shot: await shot('refused') });
      return finish('failed', 'direct-book did not advance past "Your details" step');
    }

    // 3. Extras: click visible Continue button inside Extras section to advance to Step 3 (Review)
    for (let step3Attempt = 1; step3Attempt <= 3; step3Attempt++) {
      const onReviewAlready = await page.evaluate(() => /proceed to payment|continue to payment/i.test(document.body?.innerText || '')).catch(() => false);
      if (onReviewAlready) break;
      const extrasContBtn = page.locator('button.continue-button:visible, .button-row button.continue-button').first();
      if (await extrasContBtn.count() && await extrasContBtn.isVisible().catch(() => false)) {
        log(`Advancing Extras step via Continue button [attempt ${step3Attempt}/3]...`);
        await extrasContBtn.scrollIntoViewIfNeeded().catch(() => {});
        await extrasContBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(2500);
      } else {
        break;
      }
    }
    steps.push({ step: 'extras', ok: true, shot: await shot('extras') });

    // 4. Review: check terms checkbox (only if unchecked), then click "Proceed to payment" (up to 3 attempts)
    for (let step4Attempt = 1; step4Attempt <= 3; step4Attempt++) {
      if (/payment\.direct-book\.com/i.test(page.url())) break;
      await page.evaluate(() => {
        const uncheckedLabel = document.querySelector('.el-checkbox:not(.is-checked), label.el-checkbox:not(.is-checked)') as HTMLElement | null;
        if (uncheckedLabel) {
          uncheckedLabel.scrollIntoView();
          uncheckedLabel.click();
          return;
        }
        const uncheckedInput = document.querySelector('input[type="checkbox"]:not(:checked)') as HTMLInputElement | null;
        if (uncheckedInput) {
          uncheckedInput.scrollIntoView();
          uncheckedInput.click();
        }
      }).catch(() => {});
      await page.waitForTimeout(800);

      const proceedBtn = page.locator('button:visible').filter({ hasText: /proceed to payment|continue to payment/i }).first();
      if (await proceedBtn.count()) {
        log(`Clicking Proceed to payment button [attempt ${step4Attempt}/3]...`);
        await proceedBtn.scrollIntoViewIfNeeded().catch(() => {});
        await proceedBtn.click({ force: true }).catch(() => {});
        await page.waitForURL(/payment\.direct-book\.com/, { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(2500);
      }
      if (/payment\.direct-book\.com/i.test(page.url())) break;
    }

    // Wait up to 15s for card inputs on payment page, then fill hotel card
    log('Waiting for card payment inputs on payment.direct-book.com...');
    for (let w = 0; w < 15; w++) {
      const hasInputs = await page.evaluate(() => {
        const frames = [document, ...Array.from(document.querySelectorAll('iframe')).map((f) => (f as HTMLIFrameElement).contentDocument).filter(Boolean)];
        return frames.some((f) => f && f.querySelectorAll('input').length > 0);
      }).catch(() => false);
      if (hasInputs) break;
      await page.waitForTimeout(1000);
    }

    let filled = cardSet() ? await fillCard(page) : [];
    if (cardSet() && (!filled.includes('number') || !filled.includes('cvc'))) {
      await page.waitForTimeout(2000);
      const retryFill = await fillCard(page);
      filled = [...new Set([...filled, ...retryFill])];
    }
    log(`Card fields filled: ${filled.join(', ') || 'none'}`);

    const fields = await fieldsOf(page);
    steps.push({ step: 'review', ok: true, note: `card fields filled: ${filled.join(', ') || 'none'} · page fields: ${fields.join(' | ').slice(0, 900)}`, shot: await shot('review') });

    if (mode === 'dry') return finish('dry_ok', `test run reached the last step (${filled.length ? 'card filled' : 'card not filled'}); nothing was booked`);

    // CRITICAL SAFETY GUARD: Never click final Book button or lock out auto-retry if card fields were not filled!
    if (!filled.includes('number') || !filled.includes('cvc')) {
      return finish('failed', 'payment page or card inputs did not finish loading (card was not submitted; safe to auto-retry)');
    }

    // 5. Book: find the real visible button on the payment form and click it ONCE (never double-click!)
    log('Waiting for Vue card validation and Book button to appear...');
    await page.waitForTimeout(2500);

    let bookBtn = page.locator('button:visible').filter({ hasText: /^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i }).first();
    if (!(await bookBtn.count())) {
      log('Waiting up to 10s for visible Book button...');
      await page.waitForSelector('button:has-text("Book"):visible', { timeout: 10000 }).catch(() => {});
      bookBtn = page.locator('button:visible').filter({ hasText: /^(book(\s*now)?|confirm\s*booking|complete\s*booking)$/i }).first();
    }

    finalButtonClicked = true;
    if (await bookBtn.count()) {
      log('Clicking visible Book button (single click)...');
      await bookBtn.scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(500);
      await bookBtn.click({ timeout: 10000 });
    } else {
      log('Clicking Book button via single evaluate fallback...');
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

    // Wait up to 90s for the confirmation screen
    log('Waiting for confirmation screen (up to 90s)...');
    try {
      await page.waitForFunction(() => {
        const t = document.body?.innerText || '';
        const u = window.location.href || '';
        return /thank you/i.test(t) || /reservation has been confirmed/i.test(t) || /\bBBE\d+\b/i.test(t) || /\bBBE\d+\b/i.test(u);
      }, null, { timeout: 90000 });
    } catch {
      log('Confirmation wait timed out after 90s');
    }

    await page.waitForTimeout(2500);
    const text: string = await page.evaluate(() => document.body.innerText || '');
    const currentUrl = page.url();
    const bbeMatch = text.match(/\b(BBE\d+)\b/i) || currentUrl.match(/\b(BBE\d+)\b/i) || text.match(/#([A-Z0-9]{8,})/i);
    const ref = bbeMatch?.[1] ?? null;
    const okPage = /thank you/i.test(text) || /reservation has been confirmed/i.test(text) || !!ref;

    steps.push({ step: 'done', ok: okPage, note: ref ? `reference ${ref}` : okPage ? 'confirmed' : 'no confirmation', shot: await shot('done') });
    if (!okPage) {
      return finish('failed', 'pressed the final button but no confirmation appeared within 90s (auto-retry disabled to prevent duplicate booking; check Little Hotelier & screenshot)');
    }

    // The beds are now closed in Little Hotelier: confirm reservation and mark channel manager done
    await q(`UPDATE reservations SET status='confirmed', cm_done_at=COALESCE(cm_done_at, now()), cm_done_by=COALESCE(cm_done_by, 'direct-book'), channel_ref=COALESCE($2, channel_ref), updated_at=now() WHERE id=$1 AND status='pending'`, [reservationId, ref]).catch(() => {});
    await q(`UPDATE reservations SET cm_done_at=COALESCE(cm_done_at, now()), cm_done_by=COALESCE(cm_done_by, 'direct-book'), channel_ref=COALESCE($2, channel_ref) WHERE id=$1`, [reservationId, ref]);

    const resStatus = await finish('booked', ref ? `booked on direct-book, reference ${ref}` : 'booked on direct-book', ref);

    // Immediately re-scrape the booked dates on direct-book so direct_prices reflects the newly reduced inventory within seconds
    await refreshDirectRange(page, checkInStr, checkOutStr, log).catch(() => {});

    return resStatus;
  } catch (e) {
    steps.push({ step: 'error', ok: false, note: (e as Error).message.slice(0, 300), shot: await shot('error') });
    return finish('failed', (e as Error).message.slice(0, 300));
  }
}

/** Works through the queue (max `max` per pass). Safe pre-payment failures are retried up to 3 times, 15 seconds apart. */
export async function pushQueue(page: any, log: (m: string) => void, max = 3) {
  if (pushMode() === 'off') return 0;
  // Atomically select and lock rows so concurrent processes never conflict
  const rows = await q<{ reservation_id: string }>(`
    UPDATE direct_book_pushes
    SET status='running', updated_at=now()
    WHERE reservation_id IN (
      SELECT reservation_id FROM direct_book_pushes
      WHERE status='queued'
         OR (status='running' AND updated_at < now() - interval '10 minutes')
         OR (status='failed' AND attempts < 3 AND updated_at < now() - interval '15 seconds')
      ORDER BY created_at LIMIT $1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING reservation_id`, [max]).catch(() => []);
  for (const x of rows) await pushOne(page, x.reservation_id, log);
  return rows.length;
}
