'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { savePhoto, type Upload } from '@/services/collabs';
import { saveTour, deleteTour, getTour, importReview, setReviewHidden, setTourBooking } from '@/services/tours';

const go = (path: string, key: 'ok' | 'err', msg: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(msg)}`);
const isRedirect = (e: unknown) => String((e as any)?.digest ?? '').startsWith('NEXT_REDIRECT');
const fileOf = async (v: FormDataEntryValue | null): Promise<Upload | null> => {
  if (!v || typeof v === 'string' || !(v as File).size) return null;
  const f = v as File;
  return { bytes: Buffer.from(await f.arrayBuffer()), mime: f.type || 'application/octet-stream', name: f.name };
};

export async function tourSaveAction(f: FormData) {
  const u = await requireUser('events.manage');
  let id = String(f.get('id') || '');
  const back = `/dashboard/site-tours/${id || 'new'}`;
  try {
    const raw = JSON.parse(String(f.get('tourJson') || '{}'));
    raw.id = id || null;
    raw.description = { en: String(f.get('descEn') ?? ''), ar: String(f.get('descAr') ?? '') };
    const old = id ? await getTour(id) : null;
    // Photos: a new cover replaces the old one; the gallery keeps the ticked photos and adds new ones.
    const cover = await fileOf(f.get('cover'));
    const keep = f.getAll('keepPhoto').map(String).filter((p) => (old?.gallery ?? []).includes(p));
    const added: string[] = [];
    for (const x of f.getAll('photos')) { const up = await fileOf(x); if (up) added.push(await savePhoto(up)); }
    const gallery = [...keep, ...added];
    const coverUrl = cover ? await savePhoto(cover) : f.get('removeCover') === 'on' ? null : old?.cover ?? gallery[0] ?? null;
    id = await saveTour(raw, { cover: coverUrl, gallery }, u.email);
  } catch (e) {
    if (isRedirect(e)) throw e;
    go(back, 'err', (e as Error).message || 'Could not save');
  }
  revalidatePath('/dashboard/site-tours');
  go(`/dashboard/site-tours/${id}`, 'ok', 'Saved');
}

export async function tourDeleteAction(f: FormData) {
  const u = await requireUser('events.manage');
  const r = await deleteTour(String(f.get('id')), u.email);
  revalidatePath('/dashboard/site-tours');
  go('/dashboard/site-tours', 'ok', r === 'hidden' ? 'The tour has bookings, so it was hidden instead of deleted' : 'Deleted');
}

export async function tourReviewAction(f: FormData) {
  const u = await requireUser('events.manage');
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
  const u = await requireUser('events.bookings');
  const back = String(f.get('back') || '/dashboard/site-tours/bookings');
  try { await setTourBooking(String(f.get('id')), String(f.get('op')) as any, u.email); }
  catch (e) { if (isRedirect(e)) throw e; go(back, 'err', (e as Error).message === 'BAD_STATE' ? 'That booking can’t change that way now' : (e as Error).message); }
  revalidatePath('/dashboard/site-tours/bookings');
  go(back, 'ok', 'Updated');
}
