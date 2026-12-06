import { q } from '@/lib/db';
import { audit } from './audit';
import { BookingError } from './errors';
import { parseEmails, optoutToken } from './collabs';
import { EVENT_COLS, tr, type EventRow } from './events';
import { upcomingDates } from '@/lib/event-dates';

export type EventContact = { email: string; name: string; from: string; last: string; times: number; invited: boolean; optedOut: boolean };

/** Everyone who left an e-mail at an earlier event or collab (newest first), and whether they were invited to this event. */
export async function eventContacts(eventId: string): Promise<EventContact[]> {
  return q<EventContact>(`
    WITH all_rows AS (
      SELECT lower(trim(r.email)) email, r.full_name name, r.created_at at, COALESCE(c.title->>'en', c.title->>'ar', 'Collab') ev
        FROM collab_rsvps r JOIN collabs c ON c.id=r.collab_id WHERE r.email ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'
      UNION ALL
      SELECT lower(trim(b.email)), b.full_name, b.created_at, COALESCE(e.title->>'en', e.title->>'ar', 'Event')
        FROM event_bookings b JOIN events e ON e.id=b.event_id WHERE b.email ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' AND b.status <> 'cancelled' AND b.event_id <> $1
    ), g AS (
      SELECT email, (array_agg(name ORDER BY at DESC))[1] name, (array_agg(ev ORDER BY at DESC))[1] "from", max(at)::date::text last, count(*)::int times FROM all_rows GROUP BY email
    )
    SELECT g.*, EXISTS(SELECT 1 FROM event_invites i WHERE i.event_id=$1 AND i.email=g.email AND i.status='sent') invited,
           EXISTS(SELECT 1 FROM email_optouts o WHERE o.email=g.email) "optedOut"
      FROM g ORDER BY last DESC, email`, [eventId]).catch(() => []);
}

export async function listEventInvites(eventId: string) {
  return q<any>(`SELECT * FROM event_invites WHERE event_id=$1 ORDER BY created_at DESC`, [eventId]).catch(() => []);
}

/** E-mails the event to the chosen people: their own e-mail each, with the message, the event, «Book your place» and a link to stop invitations. */
export async function sendEventInvites(eventId: string, emails: string[], v: { subject?: string; message?: string; lang?: 'ar' | 'en' }, base: string, actor: string) {
  const ev = (await q<EventRow>(`SELECT ${EVENT_COLS} FROM events WHERE id=$1`, [eventId]))[0];
  if (!ev) throw new BookingError('NOT_FOUND');
  const list = parseEmails(emails.join('\n'));
  if (!list.length) throw new BookingError('INVALID_INPUT', 'Pick at least one e-mail to invite');
  const opted = await q<any>(`SELECT lower(email) e FROM email_optouts WHERE lower(email) = ANY($1)`, [list]).catch(() => []);
  const out = new Set(opted.map((x) => x.e));
  const names = new Map((await eventContacts(eventId)).map((x) => [x.email.toLowerCase(), x.name]));
  const { sendMail, mailEnabled } = await import('@/lib/mailer');
  if (!mailEnabled()) throw new BookingError('INVALID_INPUT', 'SMTP is not set up on this server; invitations cannot be sent');
  const ar = v.lang === 'ar';
  const lang = ar ? 'ar' : 'en';
  const title = tr(ev.title, lang) || tr(ev.title, 'en');
  const partners = (ev.partners ?? []).map((p) => p.name).filter(Boolean).join(' & ');
  const brand = partners ? `Villa Layla & ${partners}` : 'Villa Layla';
  const next = upcomingDates(ev, 1, new Date())[0] ?? null;
  const when = next ? new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(next + 'T12:00:00Z')) : '';
  const where = (ar ? ev.address?.ar || ev.address?.en : ev.address?.en || ev.address?.ar) || (ar ? 'فيلا ليلى، السيدة زينب' : 'Villa Layla, El Sayeda Zeinab');
  const facts = [when, where].filter(Boolean).join(' · ');
  const page = `${base}/${lang}/events/${ev.slug}${next ? `?date=${next}` : ''}#book`;
  const photo = ev.image ? (ev.image.startsWith('http') ? ev.image : base + ev.image) : null;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  const subject = (v.subject || '').trim() || (ar ? `دعوة خاصة: ${title} · ${brand}` : `You're invited: ${title} · ${brand}`);
  let sent = 0, failed = 0, skipped = 0;
  for (const email of list) {
    if (out.has(email)) { skipped++; continue; }
    const name = (names.get(email) || '').split(' ')[0];
    const msg = (v.message || '').trim().slice(0, 3000).replace(/\{name\}/g, name || (ar ? 'صديقنا' : 'friend'));
    const unsub = `${base}/api/collab/optout?e=${encodeURIComponent(email)}&t=${optoutToken(email)}`;
    const text = [msg, '', `${title} — ${brand}`, facts, '', `${ar ? 'احجز مكانك' : 'Book your place'}: ${page}`, '', `${ar ? 'مش عايز دعوات تانية؟' : 'No more invitations?'} ${unsub}`].join('\n');
    const html = `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#2F2925;line-height:1.6">
${msg ? `<p style="white-space:pre-line;font-size:15px">${esc(msg)}</p>` : ''}
<div style="border:1px solid #eadfce;border-radius:16px;overflow:hidden;margin:18px 0">
${photo ? `<img src="${esc(photo)}" alt="" style="display:block;width:100%;max-height:300px;object-fit:cover">` : ''}
<div style="padding:16px 18px">
<p style="margin:0 0 4px;color:#9a7a55;font-size:12px;letter-spacing:.08em;text-transform:uppercase">${esc(brand)}</p>
<h2 style="margin:0 0 6px;font-size:21px">${esc(title)}</h2>
${facts ? `<p style="margin:0 0 14px;font-size:14px;color:#6b5d52">${esc(facts)}</p>` : ''}
<a href="${esc(page)}" style="display:inline-block;background:#4A3222;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:bold">${ar ? 'احجز مكانك' : 'Book your place'}</a>
</div></div>
<p style="font-size:11px;color:#9a8d82">Villa Layla · 20 Safiya Zaghloul St, Cairo · <a href="${esc(unsub)}" style="color:#9a8d82">${ar ? 'مش عايز دعوات تانية' : 'No more invitations'}</a></p></div>`;
    try {
      await sendMail({ to: [email], subject, text, html });
      sent++;
      await q(`INSERT INTO event_invites(event_id,email,name,status,error,sent_by) VALUES($1,$2,$3,'sent',NULL,$4)
               ON CONFLICT (event_id,email) DO UPDATE SET status='sent', error=NULL, sent_by=EXCLUDED.sent_by, created_at=now()`, [eventId, email, names.get(email) ?? null, actor]);
    } catch (e) {
      failed++;
      await q(`INSERT INTO event_invites(event_id,email,name,status,error,sent_by) VALUES($1,$2,$3,'failed',$4,$5)
               ON CONFLICT (event_id,email) DO UPDATE SET status='failed', error=EXCLUDED.error, created_at=now()`, [eventId, email, names.get(email) ?? null, (e as Error).message.slice(0, 200), actor]);
    }
  }
  await audit(actor, 'event.invite', 'event', eventId, { sent, failed, skipped });
  return { sent, failed, skipped };
}
