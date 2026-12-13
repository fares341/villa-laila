'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { savePhoto, type Upload } from '@/services/collabs';
import { saveTour, deleteTour, getTour, importReview, setReviewHidden, setTourBooking, setTourActive, moveTour, cloneTour } from '@/services/tours';

const go = (path: string, key: 'ok' | 'err', msg: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);
const isRedirect = (e: unknown) => String((e as any)?.digest ?? '').startsWith('NEXT_REDIRECT');
const fileOf = async (v: FormDataEntryValue | null): Promise<Upload | null> => {
  if (!v || typeof v === 'string' || !(v as File).size) return null;
  const f = v as File;
  return { bytes: Buffer.from(await f.arrayBuffer()), mime: f.type || 'application/octet-stream', name: f.name };
};

export async function tourSaveAction(f: FormData) {
  const u = await requireUser('site_tours.manage');
  let id = String(f.get('id') || '');
  const back = `/dashboard/site-tours/${id || 'new'}`;
  try {
    const raw = JSON.parse(String(f.get('tourJson') || '{}'));
    raw.id = id || null;
    raw.description = { en: String(f.get('descEn') ?? ''), ar: String(f.get('descAr') ?? '') };
    const old = id ? await getTour(id) : null;
    // Photos: the gallery keeps the kept photos in the order sent and adds the new ones. The cover is a newly
    // uploaded cover, else the ★ photo (one of the gallery or the old cover), else the first photo.
    const cover = await fileOf(f.get('cover'));
    const keep = f.getAll('keepPhoto').map(String).filter((p) => (old?.gallery ?? []).includes(p));
    const added: string[] = [];
    for (const x of f.getAll('photos')) { const up = await fileOf(x); if (up) added.push(await savePhoto(up)); }
    const gallery = [...keep, ...added];
    const pick = f.has('coverPick') ? String(f.get('coverPick') || '') : null; // null = an older form: keep the cover
    const coverUrl = cover ? await savePhoto(cover)
      : pick == null ? (f.get('removeCover') === 'on' ? gallery[0] ?? null : old?.cover ?? gallery[0] ?? null)
      : pick && (gallery.includes(pick) || pick === old?.cover) ? pick : gallery[0] ?? null;
    id = await saveTour(raw, { cover: coverUrl, gallery }, u.email);
  } catch (e) {
    if (isRedirect(e)) throw e;
    go(back, 'err', (e as Error).message || 'Could not save');
  }
  revalidatePath('/dashboard/site-tours');
  go(`/dashboard/site-tours/${id}`, 'ok', 'Saved');
}

export async function tourDeleteAction(f: FormData) {
  const u = await requireUser('site_tours.manage');
  const r = await deleteTour(String(f.get('id')), u.email);
  revalidatePath('/dashboard/site-tours');
  go('/dashboard/site-tours', 'ok', r === 'hidden' ? 'The tour has bookings, so it was hidden instead of deleted' : 'Deleted');
}

export async function tourReviewAction(f: FormData) {
  const u = await requireUser('site_tours.manage');
  const tourId = String(f.get('tourId'));
  const back = `/dashboard/site-tours/${tourId}#reviews`;
  try {
    const op = String(f.get('op'));
    if (op === 'import') {
      await importReview(tourId, {
        author: String(f.get('author') ?? ''), country: String(f.get('country') ?? ''), rating: f.get('rating'), guide: f.get('r_guide'), organization: f.get('r_organization'),
        value: f.get('r_value'), service: f.get('r_service'), body: String(f.get('body') ?? ''), sourceName: String(f.get('sourceName') ?? ''), sourceUrl: String(f.get('sourceUrl') ?? ''),
        visitedOn: String(f.get('visitedOn') ?? ''),
      }, u.email);
    } else await setReviewHidden(String(f.get('reviewId')), op === 'hide', u.email);
  } catch (e) {
    if (isRedirect(e)) throw e;
    go(back.replace('#reviews', ''), 'err', (e as Error).message);
  }
  revalidatePath(`/dashboard/site-tours/${tourId}`);
  go(`/dashboard/site-tours/${tourId}`, 'ok', 'Reviews updated');
}

export async function tourBookingAction(f: FormData) {
  const u = await requireUser('site_tours.bookings');
  const back = String(f.get('back') || '/dashboard/site-tours/bookings');
  try { await setTourBooking(String(f.get('id')), String(f.get('op')) as any, u.email); }
  catch (e) { if (isRedirect(e)) throw e; go(back, 'err', (e as Error).message === 'BAD_STATE' ? 'That booking can’t change that way now' : (e as Error).message); }
  revalidatePath('/dashboard/site-tours/bookings');
  go(back, 'ok', 'Updated');
}

/** The tours list: show / hide, move up / down, make a copy. */
export async function tourListAction(f: FormData) {
  const u = await requireUser('site_tours.manage');
  const id = String(f.get('id') || ''), op = String(f.get('op') || '');
  let goTo = '/dashboard/site-tours', msg = 'Updated · اتعدل';
  try {
    if (op === 'show' || op === 'hide') { await setTourActive(id, op === 'show', u.email); msg = op === 'show' ? 'The tour is shown on the website · الرحلة ظاهرة' : 'The tour is hidden · الرحلة اتخفت'; }
    else if (op === 'up' || op === 'down') await moveTour(id, op === 'up' ? -1 : 1, u.email);
    else if (op === 'copy') { const nid = await cloneTour(id, u.email); goTo = `/dashboard/site-tours/${nid}`; msg = 'Copy made (hidden). Change it and show it when ready · اتعملت نسخة مخفية'; }
  } catch (e) {
    if (isRedirect(e)) throw e;
    go('/dashboard/site-tours', 'err', (e as Error).message || 'Could not update');
  }
  revalidatePath('/dashboard/site-tours');
  go(goTo, 'ok', msg);
}
