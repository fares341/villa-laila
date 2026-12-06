import { q } from '@/lib/db';
import { audit } from './audit';
import { BookingError } from './errors';

/**
 * Weekly dinner menu: one meal per weekday (0 = Sunday … 6 = Saturday) — one photo of the plate, its name and the
 * dishes on it. An event on a Monday shows Monday's meal on its booking page (dinner add-on); the kitchen sees the
 * meal on the booking (Telegram / dashboard).
 */
export type Loc = { ar?: string; en?: string };
export type Meal = 'dinner' | 'breakfast';
export const mealOf = (x: unknown): Meal => (x === 'breakfast' ? 'breakfast' : 'dinner');
export type DayMenu = { weekday: number; title: Loc; dishes: Loc[]; description: Loc; img: string | null; mealId?: string | null };

export type LibraryMeal = {
  id: string;
  meal: Meal;
  title: Loc;
  dishes: Loc[];
  description: Loc;
  img: string | null;
  assignedWeekdays: number[];
  updatedAt: string;
};

export const WEEKDAYS: { d: number; en: string; ar: string }[] = [
  { d: 6, en: 'Saturday', ar: 'السبت' }, { d: 0, en: 'Sunday', ar: 'الأحد' }, { d: 1, en: 'Monday', ar: 'الاثنين' },
  { d: 2, en: 'Tuesday', ar: 'الثلاثاء' }, { d: 3, en: 'Wednesday', ar: 'الأربعاء' }, { d: 4, en: 'Thursday', ar: 'الخميس' }, { d: 5, en: 'Friday', ar: 'الجمعة' },
];

/**
 * Breakfast is not a weekly menu: the villa serves the same two breakfasts every day (owner, Nov 2026).
 * They are kept in the breakfast rows 0 and 1 (other breakfast rows from the old weekly version are not shown).
 */
export const BREAKFAST_SLOTS: { d: number; en: string; ar: string }[] = [
  { d: 0, en: 'Breakfast 1', ar: 'الفطار الأول' }, { d: 1, en: 'Breakfast 2', ar: 'الفطار التاني' },
];
export async function breakfastPair(): Promise<DayMenu[]> {
  const m = await weeklyMenu('breakfast');
  const ok = (x: DayMenu | null | undefined): x is DayMenu => !!x && !!(x.title.ar || x.title.en || x.img);
  const pair = BREAKFAST_SLOTS.map((s) => m[s.d]).filter(ok);
  // Breakfasts saved per weekday in the old version: fill up to two from the other days (different meals only),
  // so every breakfast event shows both breakfasts whatever day they were saved on.
  const key = (x: DayMenu) => (x.title.en || x.title.ar || x.img || '').trim().toLowerCase();
  for (const d of [2, 3, 4, 5, 6]) {
    if (pair.length >= 2) break;
    const x = m[d];
    if (ok(x) && !pair.some((y) => key(y) === key(x))) pair.push(x);
  }
  return pair.slice(0, 2);
}

/** Weekday of a YYYY-MM-DD date (calendar day, no time zone shift). */
export const weekdayOf = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();

const MAX_PHOTO = 8 * 1024 * 1024;
const clean = (s: unknown, max: number) => String(s ?? '').trim().slice(0, max);
/** The meal's description: up to 6 short points, one per line. */
const points = (s: unknown) => String(s ?? '').split(/\r?\n/).map((x) => x.trim().replace(/^[-•*·]\s*/, '').slice(0, 160)).filter(Boolean).slice(0, 6).join('\n');
const lines = (s: unknown) => String(s ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 12);

const toDay = (r: any): DayMenu => {
  const v = new Date(r.updated_at).getTime();
  let img = r.has_photo ? `/api/media/menu/${r.weekday}?meal=${r.meal ?? 'dinner'}&v=${v}` : r.image_url ?? null;
  if (img && !img.includes('?')) {
    img = `${img}?v=${v}`;
  }
  return {
    weekday: r.weekday,
    title: r.title ?? {},
    dishes: Array.isArray(r.dishes) ? r.dishes : [],
    description: r.description ?? {},
    img,
    mealId: r.meal_id ?? null,
  };
};

/** The meal of each weekday (null = nothing set for that day). */
export async function weeklyMenu(meal: Meal = 'dinner'): Promise<Record<number, DayMenu | null>> {
  const rows = await q<any>(`SELECT meal, weekday, title, dishes, description, image_url, (photo IS NOT NULL) has_photo, updated_at, meal_id FROM weekly_menu WHERE meal=$1`, [meal]).catch(() => []);
  const out: Record<number, DayMenu | null> = { 0: null, 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
  for (const r of rows) out[r.weekday] = toDay(r);
  return out;
}

export async function menuForDate(date: string, meal: Meal = 'dinner'): Promise<DayMenu | null> {
  return (await weeklyMenu(meal))[weekdayOf(date)] ?? null;
}

/** One line for the kitchen: "طاجن لحمة بالبصل: أرز بالشعرية، شوربة، سلطة". */
export function menuLine(m: DayMenu | null, lang: 'ar' | 'en' = 'ar'): string | null {
  if (!m) return null;
  const t = (x: Loc) => (lang === 'ar' ? x.ar || x.en : x.en || x.ar) || '';
  const title = t(m.title);
  const dishes = m.dishes.map(t).filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
  return [title, dishes].filter(Boolean).join(': ') || null;
}

function checkPhoto(photo: { bytes: Buffer; mime: string } | null | undefined) {
  if (!photo || !photo.bytes.length) return null;
  if (!/^image\//.test(photo.mime)) throw new BookingError('INVALID_INPUT', 'Upload a JPG, PNG or WebP photo');
  if (photo.bytes.length > MAX_PHOTO) throw new BookingError('INVALID_INPUT', 'Photo must be under 8 MB');
  return photo;
}

/* ───────── Meals Library (Catalog of all recipes / dishes) ───────── */

export async function listMealsLibrary(meal: Meal = 'dinner'): Promise<LibraryMeal[]> {
  const rows = await q<any>(`
    SELECT l.id, l.meal, l.title, l.dishes, l.description, l.image_url, 
           (l.photo IS NOT NULL) as has_photo, l.updated_at,
           COALESCE(array_agg(w.weekday) FILTER (WHERE w.weekday IS NOT NULL), '{}') as assigned_weekdays
    FROM meals_library l
    LEFT JOIN weekly_menu w ON w.meal_id = l.id AND w.meal = l.meal
    WHERE l.meal = $1
    GROUP BY l.id, l.meal, l.title, l.dishes, l.description, l.image_url, l.photo, l.updated_at
    ORDER BY l.updated_at DESC
  `, [meal]).catch(() => []);

  return rows.map((r) => {
    const v = new Date(r.updated_at).getTime();
    let img = r.has_photo ? `/api/media/menu/${r.id}?v=${v}` : r.image_url ?? null;
    if (img && !img.includes('?')) img = `${img}?v=${v}`;
    return {
      id: r.id,
      meal: r.meal,
      title: r.title ?? {},
      dishes: Array.isArray(r.dishes) ? r.dishes : [],
      description: r.description ?? {},
      img,
      assignedWeekdays: (r.assigned_weekdays || []).map(Number).sort(),
      updatedAt: r.updated_at,
    };
  });
}

export async function getLibraryMeal(id: string): Promise<LibraryMeal | null> {
  const rows = await q<any>(`
    SELECT l.id, l.meal, l.title, l.dishes, l.description, l.image_url, 
           (l.photo IS NOT NULL) as has_photo, l.updated_at,
           COALESCE(array_agg(w.weekday) FILTER (WHERE w.weekday IS NOT NULL), '{}') as assigned_weekdays
    FROM meals_library l
    LEFT JOIN weekly_menu w ON w.meal_id = l.id AND w.meal = l.meal
    WHERE l.id = $1
    GROUP BY l.id, l.meal, l.title, l.dishes, l.description, l.image_url, l.photo, l.updated_at
  `, [id]).catch(() => []);

  const r = rows[0];
  if (!r) return null;
  const v = new Date(r.updated_at).getTime();
  let img = r.has_photo ? `/api/media/menu/${r.id}?v=${v}` : r.image_url ?? null;
  if (img && !img.includes('?')) img = `${img}?v=${v}`;
  return {
    id: r.id,
    meal: r.meal,
    title: r.title ?? {},
    dishes: Array.isArray(r.dishes) ? r.dishes : [],
    description: r.description ?? {},
    img,
    assignedWeekdays: (r.assigned_weekdays || []).map(Number).sort(),
    updatedAt: r.updated_at,
  };
}

export async function assignMealToDay(weekday: number, mealId: string, actor: string, meal: Meal = 'dinner') {
  if (weekday < 0 || weekday > 6) throw new BookingError('INVALID_INPUT', 'Invalid weekday');
  const lib = (await q<any>(`SELECT * FROM meals_library WHERE id = $1 AND meal = $2`, [mealId, meal]))[0];
  if (!lib) throw new BookingError('NOT_FOUND', 'Meal not found in library');

  await q(`
    INSERT INTO weekly_menu(weekday, title, dishes, description, photo, photo_mime, image_url, updated_at, meal, meal_id)
    VALUES($1::smallint, $2::jsonb, $3::jsonb, $4::jsonb, $5::bytea, $6::text, $7::text, now(), $8::text, $9::uuid)
    ON CONFLICT (meal, weekday) DO UPDATE SET
      title = EXCLUDED.title,
      dishes = EXCLUDED.dishes,
      description = EXCLUDED.description,
      photo = EXCLUDED.photo,
      photo_mime = EXCLUDED.photo_mime,
      image_url = EXCLUDED.image_url,
      meal_id = EXCLUDED.meal_id,
      updated_at = now()
  `, [
    weekday,
    JSON.stringify(lib.title ?? {}),
    JSON.stringify(lib.dishes ?? []),
    JSON.stringify(lib.description ?? {}),
    lib.photo ?? null,
    lib.photo_mime ?? null,
    lib.image_url ?? null,
    meal,
    lib.id,
  ]);

  await audit(actor, 'menu.assign_meal', 'weekly_menu', null, { weekday, mealId, title: lib.title, meal });
}

export async function saveLibraryMeal(
  mealId: string | null,
  input: DayInput & { assignWeekday?: number | null },
  actor: string,
  meal: Meal = 'dinner'
): Promise<string> {
  const titleAr = clean(input.titleAr, 80);
  const titleEn = clean(input.titleEn, 80);
  const title: Loc = { ar: titleAr || undefined, en: titleEn || undefined };

  const dAr = lines(input.dishesAr);
  const dEn = lines(input.dishesEn);
  const dishes: Loc[] = [];
  const maxD = Math.max(dAr.length, dEn.length);
  for (let i = 0; i < maxD; i++) {
    const a = dAr[i] || '', e = dEn[i] || '';
    if (a || e) dishes.push({ ar: a || undefined, en: e || undefined });
  }

  const descAr = points(input.descAr);
  const descEn = points(input.descEn);

  if (!titleAr && !titleEn && !dishes.length) {
    throw new BookingError('INVALID_INPUT', 'Write the meal name or its dishes');
  }

  const photo = checkPhoto(input.photo);
  const url = input.imageUrl && /^(https?:\/\/|\/)/.test(input.imageUrl.trim()) ? input.imageUrl.trim().slice(0, 400) : null;

  let targetId = mealId;

  if (targetId) {
    await q(`
      UPDATE meals_library
      SET title = $1::jsonb, dishes = $2::jsonb, description = $3::jsonb,
          photo = COALESCE($4::bytea, CASE WHEN $6::text IS NOT NULL THEN NULL ELSE photo END),
          photo_mime = COALESCE($5::text, CASE WHEN $6::text IS NOT NULL THEN NULL ELSE photo_mime END),
          image_url = COALESCE($6::text, CASE WHEN $4::bytea IS NOT NULL THEN NULL ELSE image_url END),
          updated_at = now()
      WHERE id = $7::uuid AND meal = $8::text
    `, [
      JSON.stringify(title),
      JSON.stringify(dishes),
      JSON.stringify({ ar: descAr, en: descEn }),
      photo?.bytes ?? null,
      photo?.mime ?? null,
      url,
      targetId,
      meal,
    ]);

    // Also update any day in weekly_menu currently referencing this meal
    await q(`
      UPDATE weekly_menu
      SET title = l.title, dishes = l.dishes, description = l.description,
          photo = l.photo, photo_mime = l.photo_mime, image_url = l.image_url,
          updated_at = now()
      FROM meals_library l
      WHERE weekly_menu.meal_id = l.id AND l.id = $1::uuid AND weekly_menu.meal = $2::text
    `, [targetId, meal]);

    await audit(actor, 'menu.update_library_meal', 'meals_library', targetId, { title, meal });
  } else {
    const res = await q<any>(`
      INSERT INTO meals_library(meal, title, dishes, description, photo, photo_mime, image_url, created_at, updated_at)
      VALUES($1::text, $2::jsonb, $3::jsonb, $4::jsonb, $5::bytea, $6::text, $7::text, now(), now())
      RETURNING id
    `, [
      meal,
      JSON.stringify(title),
      JSON.stringify(dishes),
      JSON.stringify({ ar: descAr, en: descEn }),
      photo?.bytes ?? null,
      photo?.mime ?? null,
      url,
    ]);
    targetId = res[0].id;
    await audit(actor, 'menu.create_library_meal', 'meals_library', targetId, { title, meal });
  }

  // If assignWeekday is specified, assign it to that day!
  if (input.assignWeekday !== undefined && input.assignWeekday !== null && input.assignWeekday >= 0 && input.assignWeekday <= 6) {
    await assignMealToDay(input.assignWeekday, targetId!, actor, meal);
  }

  return targetId!;
}

export async function deleteLibraryMeal(mealId: string, actor: string) {
  await q(`DELETE FROM meals_library WHERE id = $1`, [mealId]);
  await audit(actor, 'menu.delete_library_meal', 'meals_library', mealId, {});
}

/* ───────── Save / Edit Day directly ───────── */

export type DayInput = {
  titleAr?: string; titleEn?: string;
  dishesAr?: string; dishesEn?: string;
  descAr?: string; descEn?: string;
  photo?: { bytes: Buffer; mime: string } | null;
  imageUrl?: string | null;
  mealId?: string | null;
};

/** Save the meal of one weekday directly. Also creates or updates the meal in the library. */
export async function saveDay(weekday: number, input: DayInput, actor: string, meal: Meal = 'dinner') {
  if (weekday < 0 || weekday > 6) throw new BookingError('INVALID_INPUT', 'Invalid weekday');
  const titleAr = clean(input.titleAr, 80);
  const titleEn = clean(input.titleEn, 80);
  const title: Loc = { ar: titleAr || undefined, en: titleEn || undefined };

  const dAr = lines(input.dishesAr);
  const dEn = lines(input.dishesEn);
  const dishes: Loc[] = [];
  const maxD = Math.max(dAr.length, dEn.length);
  for (let i = 0; i < maxD; i++) {
    const a = dAr[i] || '', e = dEn[i] || '';
    if (a || e) dishes.push({ ar: a || undefined, en: e || undefined });
  }

  const descAr = points(input.descAr);
  const descEn = points(input.descEn);

  if (!titleAr && !titleEn && !dishes.length) {
    throw new BookingError('INVALID_INPUT', 'Write the meal name or its dishes');
  }

  const photo = checkPhoto(input.photo);
  const url = input.imageUrl && /^(https?:\/\/|\/)/.test(input.imageUrl.trim()) ? input.imageUrl.trim().slice(0, 400) : null;

  // Also maintain library record
  let libId = input.mealId || null;
  if (!libId) {
    // Check if matching meal already exists in library
    const exist = (await q<any>(`
      SELECT id FROM meals_library 
      WHERE meal = $1 
        AND lower(coalesce(title->>'ar', '')) = lower($2) 
        AND lower(coalesce(title->>'en', '')) = lower($3)
      LIMIT 1
    `, [meal, titleAr, titleEn]))[0];
    if (exist) {
      libId = exist.id;
    }
  }

  if (libId) {
    await q(`
      UPDATE meals_library
      SET title = $1::jsonb, dishes = $2::jsonb, description = $3::jsonb,
          photo = COALESCE($4::bytea, CASE WHEN $6::text IS NOT NULL THEN NULL ELSE photo END),
          photo_mime = COALESCE($5::text, CASE WHEN $6::text IS NOT NULL THEN NULL ELSE photo_mime END),
          image_url = COALESCE($6::text, CASE WHEN $4::bytea IS NOT NULL THEN NULL ELSE image_url END),
          updated_at = now()
      WHERE id = $7::uuid AND meal = $8::text
    `, [
      JSON.stringify(title),
      JSON.stringify(dishes),
      JSON.stringify({ ar: descAr, en: descEn }),
      photo?.bytes ?? null,
      photo?.mime ?? null,
      url,
      libId,
      meal,
    ]);
  } else {
    const ins = await q<any>(`
      INSERT INTO meals_library(meal, title, dishes, description, photo, photo_mime, image_url, created_at, updated_at)
      VALUES($1::text, $2::jsonb, $3::jsonb, $4::jsonb, $5::bytea, $6::text, $7::text, now(), now())
      RETURNING id
    `, [
      meal,
      JSON.stringify(title),
      JSON.stringify(dishes),
      JSON.stringify({ ar: descAr, en: descEn }),
      photo?.bytes ?? null,
      photo?.mime ?? null,
      url,
    ]);
    libId = ins[0]?.id ?? null;
  }

  await q(`
    INSERT INTO weekly_menu(weekday, title, dishes, description, photo, photo_mime, image_url, updated_at, meal, meal_id)
    VALUES($1::smallint, $2::jsonb, $3::jsonb, $4::jsonb, $5::bytea, $6::text, $7::text, now(), $8::text, $9::uuid)
    ON CONFLICT (meal, weekday) DO UPDATE SET 
      title = EXCLUDED.title, 
      dishes = EXCLUDED.dishes, 
      description = EXCLUDED.description,
      photo = COALESCE(EXCLUDED.photo, CASE WHEN EXCLUDED.image_url IS NOT NULL THEN NULL ELSE weekly_menu.photo END),
      photo_mime = COALESCE(EXCLUDED.photo_mime, CASE WHEN EXCLUDED.image_url IS NOT NULL THEN NULL ELSE weekly_menu.photo_mime END),
      image_url = COALESCE(EXCLUDED.image_url, CASE WHEN EXCLUDED.photo IS NOT NULL THEN NULL ELSE weekly_menu.image_url END),
      meal_id = EXCLUDED.meal_id,
      updated_at = now()
  `, [
    weekday,
    JSON.stringify(title),
    JSON.stringify(dishes),
    JSON.stringify({ ar: descAr, en: descEn }),
    photo?.bytes ?? null,
    photo?.mime ?? null,
    url,
    meal,
    libId,
  ]);

  await audit(actor, 'menu.save_day', 'weekly_menu', null, { weekday, title, meal, mealId: libId });
}

export async function clearDay(weekday: number, actor: string, meal: Meal = 'dinner') {
  await q(`DELETE FROM weekly_menu WHERE weekday=$1 AND meal=$2`, [weekday, meal]);
  await audit(actor, 'menu.clear_day', 'weekly_menu', null, { weekday, meal });
}

/** Copy one day's meal to other days (replaces theirs). */
export async function copyDay(from: number, to: number[], actor: string, meal: Meal = 'dinner') {
  const days = to.filter((d) => Number.isInteger(d) && d !== from && d >= 0 && d <= 6);
  for (const d of days) {
    await q(`INSERT INTO weekly_menu(weekday, title, dishes, description, photo, photo_mime, image_url, updated_at, meal, meal_id)
             SELECT $2, title, dishes, description, photo, photo_mime, image_url, now(), meal, meal_id FROM weekly_menu WHERE weekday=$1 AND meal=$3
             ON CONFLICT (meal, weekday) DO UPDATE SET 
               title=EXCLUDED.title, dishes=EXCLUDED.dishes, description=EXCLUDED.description,
               photo=EXCLUDED.photo, photo_mime=EXCLUDED.photo_mime, image_url=EXCLUDED.image_url, 
               meal_id=EXCLUDED.meal_id, updated_at=now()`, [from, d, meal]);
  }
  await audit(actor, 'menu.copy_day', 'weekly_menu', null, { from, to: days });
}

/* ───────── Import (JSON) ───────── */

const DAY_NAMES: Record<string, number> = {
  sunday: 0, sun: 0, 'الأحد': 0, 'الاحد': 0, monday: 1, mon: 1, 'الاثنين': 1, 'الإثنين': 1, 'الاتنين': 1,
  tuesday: 2, tue: 2, 'الثلاثاء': 2, 'التلات': 2, wednesday: 3, wed: 3, 'الأربعاء': 3, 'الاربعاء': 3,
  thursday: 4, thu: 4, 'الخميس': 4, friday: 5, fri: 5, 'الجمعة': 5, saturday: 6, sat: 6, 'السبت': 6,
};

export type MenuImportDay = { day: string | number; title_ar?: string; title_en?: string; dishes?: { ar?: string; en?: string }[]; desc_ar?: string; desc_en?: string; image?: string };

/**
 * Set the meals of the days in the file (other days are left as they are). `day` is a weekday name (English or
 * Arabic), 0–6 (0 = Sunday), or a date YYYY-MM-DD (its weekday). `image` is a link (downloaded and stored) or a
 * path in /public.
 */
export async function importMenu(days: MenuImportDay[], actor: string, meal: Meal = 'dinner'): Promise<{ days: number; imageErrors: string[] }> {
  if (!Array.isArray(days) || !days.length) throw new BookingError('INVALID_INPUT', 'The file has no days');
  const imageErrors: string[] = [];
  let n = 0;
  for (const d of days) {
    const key = String(d.day ?? '').trim().toLowerCase();
    const wd = /^\d{4}-\d{2}-\d{2}$/.test(key) ? weekdayOf(key) : /^[0-6]$/.test(key) ? Number(key) : DAY_NAMES[key];
    if (wd === undefined) throw new BookingError('INVALID_INPUT', `Unknown day "${d.day}"`);
    let photo: { bytes: Buffer; mime: string } | null = null;
    let imageUrl: string | null = null;
    const img = String(d.image ?? '').trim();
    if (/^https?:\/\//.test(img)) {
      try {
        const r = await fetch(img, { signal: AbortSignal.timeout(20000) });
        const mime = (r.headers.get('content-type') || '').split(';')[0];
        const bytes = Buffer.from(await r.arrayBuffer());
        if (!r.ok || !/^image\//.test(mime) || bytes.length > MAX_PHOTO) throw new Error(`${r.status} ${mime}`);
        photo = { bytes, mime };
      } catch (e) { imageErrors.push(`${d.day}: ${(e as Error).message}`); imageUrl = img; }
    } else if (img.startsWith('/')) imageUrl = img;
    await saveDay(wd, {
      titleAr: d.title_ar ?? '', titleEn: d.title_en ?? '',
      dishesAr: (d.dishes ?? []).map((x) => x.ar ?? '').join('\n'), dishesEn: (d.dishes ?? []).map((x) => x.en ?? '').join('\n'),
      descAr: d.desc_ar, descEn: d.desc_en, photo, imageUrl,
    }, actor, meal);
    n++;
  }
  return { days: n, imageErrors };
}

/* ───────── A meal on a specific date: hidden or «not available» ───────── */

export type DayStatus = 'hidden' | 'unavailable';
/** The photo shown in place of a meal that is not available on a date. */
export const EMPTY_PLATE = '/photos/empty-plate.jpg';
/** Key: `${date}|${meal}|${slot}` (slot 0 for dinner; 0 / 1 for Breakfast 1 / 2). Missing = available. */
export type DayStatusMap = Record<string, DayStatus>;
export const dayKey = (date: string, meal: Meal, slot = 0) => `${date}|${meal}|${slot}`;

export async function mealDayStatus(from: string, to: string): Promise<DayStatusMap> {
  const rows = await q<{ d: string; meal: Meal; slot: number; status: DayStatus }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS d, meal, slot, status FROM meal_day_status WHERE day BETWEEN $1::date AND $2::date`, [from, to]).catch(() => []);
  // Only «available» (no row) or «not available» now; an old «hidden» row counts as not available.
  return Object.fromEntries(rows.map((r) => [dayKey(r.d, r.meal, r.slot), 'unavailable' as DayStatus]));
}

/** Saves the status of every (date, meal, slot) sent; 'available' removes the row. */
export async function saveMealDayStatus(items: { day: string; meal: Meal; slot: number; status: DayStatus | 'available' }[], actor: string) {
  for (const it of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.day) || !['dinner', 'breakfast'].includes(it.meal) || !(it.slot >= 0 && it.slot <= 1)) continue;
    if (it.status === 'available') await q(`DELETE FROM meal_day_status WHERE day=$1 AND meal=$2 AND slot=$3`, [it.day, it.meal, it.slot]);
    else if (it.status === 'hidden' || it.status === 'unavailable') // «hidden» is saved as not available
      await q(`INSERT INTO meal_day_status(day, meal, slot, status, updated_by) VALUES($1,$2,$3,$4,$5)
               ON CONFLICT (day, meal, slot) DO UPDATE SET status=EXCLUDED.status, updated_at=now(), updated_by=EXCLUDED.updated_by`, [it.day, it.meal, it.slot, 'unavailable', actor]);
  }
  await audit(actor, 'menu.day_status', 'meal_day_status', null, { changed: items.length });
}

/** Every meal of the weekly menus, to pick as a «meal of the night» in the event / collab editor. */
export async function menuChoices(): Promise<{ key: string; group: string; label: string; titleAr: string; titleEn: string; points: string; img: string | null }[]> {
  const out = [];
  for (const meal of ['dinner', 'breakfast'] as const) {
    const wk = await weeklyMenu(meal);
    for (const d of meal === 'breakfast' ? BREAKFAST_SLOTS : WEEKDAYS) {
      const m = wk[d.d];
      if (!m || !(m.title.en || m.title.ar)) continue;
      out.push({ key: `${meal}:${d.d}`, group: meal === 'dinner' ? 'Dinner menu' : 'Breakfast menu', label: `${d.en} · ${m.title.en || m.title.ar}`,
        titleAr: m.title.ar ?? '', titleEn: m.title.en ?? '', points: (m.description.en || m.description.ar || m.dishes.map((x) => x.en || x.ar).filter(Boolean).join('\n')) ?? '', img: m.img });
    }
  }
  return out;
}
