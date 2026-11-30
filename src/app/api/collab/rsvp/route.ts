import { NextResponse, type NextRequest } from 'next/server';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp } from '@/lib/base-url';
import { addRsvp, emailCollabRsvp } from '@/services/collabs';
import { siteBase } from '@/lib/base-url';
import { BookingError } from '@/services/errors';
import { saveBuffer, extFor } from '@/lib/uploads';
import { randomUUID } from 'node:crypto';

export const dynamic = 'force-dynamic';

/** Sign-up from a collab event page: name, phone, how many people (and e-mail / Instagram / note / payment / receipt). */
export async function POST(req: NextRequest) {
  const ip = await clientIp();
  if (!rateLimit('collab:' + ip, 10, 10 * 60_000)) return NextResponse.json({ ok: false, error: 'rate_limit' }, { status: 429 });

  const contentType = req.headers.get('content-type') || '';
  let slug = '';
  let fullName = '';
  let phone = '';
  let email: string | null = null;
  let people = 1;
  let instagram: string | null = null;
  let note: string | null = null;
  let answers: Record<string, unknown> = {};
  let offer: unknown = undefined;
  let payMethod = 'cash';
  let extra: { optionKey: string | null; isHotelGuest: boolean; isCommunityGuest: boolean; dinner: boolean; addonEventId: string | null; addonOptionKey: string | null } = { optionKey: null, isHotelGuest: false, isCommunityGuest: false, dinner: false, addonEventId: null, addonOptionKey: null };
  let proofUrl: string | null = null;
  let isHoneypot = false;

  if (contentType.includes('multipart/form-data')) {
    const f = await req.formData().catch(() => new FormData());
    if (f.get('website')) isHoneypot = true;
    slug = String(f.get('slug') || '');
    fullName = String(f.get('fullName') || '');
    phone = String(f.get('phone') || '');
    email = f.get('email') ? String(f.get('email')) : null;
    people = Number(f.get('people') || 1);
    instagram = f.get('instagram') ? String(f.get('instagram')) : null;
    note = f.get('note') ? String(f.get('note')) : null;
    payMethod = String(f.get('payMethod') || 'cash');
    offer = f.get('offer');
    extra = { optionKey: String(f.get('optionKey') || '') || null, isHotelGuest: f.get('isHotelGuest') === '1', isCommunityGuest: f.get('isCommunityGuest') === '1', dinner: f.get('dinner') === '1', addonEventId: String(f.get('addonEventId') || '') || null, addonOptionKey: String(f.get('addonOptionKey') || '') || null };

    const rawAnswers = f.get('answers');
    if (typeof rawAnswers === 'string') {
      try { answers = JSON.parse(rawAnswers); } catch { answers = {}; }
    }

    const proofFile = f.get('proof');
    if (proofFile && typeof proofFile !== 'string' && (proofFile as File).size > 0) {
      try {
        const file = proofFile as File;
        const ext = extFor(file.type || 'image/jpeg', file.name);
        const id = randomUUID();
        await saveBuffer(`site/${id}.${ext}`, Buffer.from(await file.arrayBuffer()));
        proofUrl = `/api/media/site/${id}.${ext}`;
      } catch (err) {
        console.error('[collab rsvp proof upload]', err);
      }
    }
  } else {
    const b = await req.json().catch(() => ({} as any));
    if (b.website) isHoneypot = true;
    slug = String(b.slug || '');
    fullName = String(b.fullName || '');
    phone = String(b.phone || '');
    email = b.email ? String(b.email) : null;
    people = Number(b.people || 1);
    instagram = b.instagram ? String(b.instagram) : null;
    note = b.note ? String(b.note) : null;
    answers = b.answers && typeof b.answers === 'object' ? b.answers : {};
    offer = b.offer;
    payMethod = String(b.payMethod || 'cash');
    proofUrl = b.proofUrl ? String(b.proofUrl) : null;
    extra = { optionKey: b.optionKey ? String(b.optionKey) : null, isHotelGuest: !!b.isHotelGuest, isCommunityGuest: !!b.isCommunityGuest, dinner: !!b.dinner, addonEventId: b.addonEventId ? String(b.addonEventId) : null, addonOptionKey: b.addonOptionKey ? String(b.addonOptionKey) : null };
  }

  if (isHoneypot) return NextResponse.json({ ok: true });

  try {
    const { rsvp, collab, updated } = await addRsvp({
      slug, fullName, phone, email, people, instagram, note, answers, offer, payMethod, proofUrl, ...extra,
    });
    siteBase().catch(() => '').then((base) => emailCollabRsvp(rsvp, collab, updated, base)).catch((e) => console.error('[collab mail]', e));
    import('@/services/admin-bot').then((m) => m.notifyCollabRsvp(rsvp, collab, updated)).catch((e) => console.error('[collab notify]', e));
    return NextResponse.json({ ok: true, updated, people: rsvp.people });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ ok: false, error: `${e.code.toLowerCase()}${e.message && e.message !== e.code ? ':' + e.message : ''}` }, { status: 400 });
    console.error('[collab rsvp]', e);
    return NextResponse.json({ ok: false, error: 'generic' }, { status: 500 });
  }
}
