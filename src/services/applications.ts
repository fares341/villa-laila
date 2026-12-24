import { q } from '@/lib/db';
import { audit } from './audit';
import { BookingError } from './errors';
import { getSetting, setSetting } from './settings';
import { ACTIVITY_KEYS, SUPERPOWER_KEYS, superpowerLabel, activityShortLabel } from '@/lib/volunteer-form';

/**
 * "Join the team": job (receptionist) and volunteer applications sent from the native website page /[lang]/join.
 * Both are kept in the database and listed in the dashboard (visible to Admin & Events manager).
 */
export type AppKind = 'job' | 'volunteer';
export type AppStatus = 'new' | 'contacted' | 'interview' | 'accepted' | 'declined';
export const APP_STATUSES: AppStatus[] = ['new', 'contacted', 'interview', 'accepted', 'declined'];

export type ApplicationInput = {
  kind: string;
  fullName: string;
  birthDate?: string;
  phone: string;
  email?: string;
  languages: string;
  experience?: string;
  why: string;
  availability?: string[];
  rotatingShifts?: string;
  startWhen?: string;
  stayLength?: string;
  note?: string;
  lang?: string;
  // Native volunteer form fields (replacing the Google Form)
  originCountry?: string;
  volStartDate?: string;
  volEndDate?: string;
  superpowers?: string[];
  socialLink?: string;
  activityFit?: Record<string, string>;
};

const clean = (s: unknown, max: number) => String(s ?? '').trim().slice(0, max);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function addApplication(v: ApplicationInput) {
  const kind: AppKind = v.kind === 'volunteer' ? 'volunteer' : 'job';
  const need = (val: unknown, key: string, min = 2) => {
    if (clean(val, 4000).length < min) throw new BookingError('INVALID_INPUT', key);
  };

  need(v.fullName, 'name');
  if (clean(v.phone, 30).replace(/\D/g, '').length < 7) throw new BookingError('INVALID_INPUT', 'phone');
  const email = clean(v.email, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BookingError('INVALID_INPUT', 'email');
  need(v.languages, 'languages');
  need(v.why, 'why');

  if (kind === 'volunteer') {
    need(v.originCountry, 'origin');
    const volStart = clean(v.volStartDate, 20);
    const volEnd = clean(v.volEndDate, 20);
    if (!ISO_DATE.test(volStart)) throw new BookingError('INVALID_INPUT', 'vol_start');
    if (!ISO_DATE.test(volEnd)) throw new BookingError('INVALID_INPUT', 'vol_end');
    if (volEnd < volStart) throw new BookingError('INVALID_INPUT', 'vol_dates_order');
    need(v.socialLink, 'social');

    const rawFit = v.activityFit && typeof v.activityFit === 'object' ? v.activityFit : {};
    const activityFit: Record<string, 'yes' | 'no'> = {};
    for (const k of ACTIVITY_KEYS) {
      const val = String((rawFit as Record<string, unknown>)[k] ?? '').toLowerCase();
      if (val !== 'yes' && val !== 'no') throw new BookingError('INVALID_INPUT', 'activity_fit');
      activityFit[k] = val;
    }

    const superpowers = Array.from(
      new Set((Array.isArray(v.superpowers) ? v.superpowers : []).filter((s) => SUPERPOWER_KEYS.includes(s as any)))
    );

    const staySummary = `${volStart} → ${volEnd}`;
    return (
      await q<any>(
        `INSERT INTO job_applications(
          kind, full_name, birth_date, phone, email, languages, experience, why,
          availability, rotating_shifts, start_when, stay_length, note, lang,
          origin_country, vol_start_date, vol_end_date, superpowers, social_link, activity_fit
        ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb)
        RETURNING *`,
        [
          'volunteer',
          clean(v.fullName, 80),
          null,
          clean(v.phone, 30),
          email || null,
          clean(v.languages, 1000),
          clean(v.experience, 2000) || null,
          clean(v.why, 2000),
          [],
          null,
          volStart,
          staySummary,
          clean(v.note, 2000) || null,
          v.lang === 'ar' ? 'ar' : 'en',
          clean(v.originCountry, 120),
          volStart,
          volEnd,
          superpowers,
          clean(v.socialLink, 300),
          JSON.stringify(activityFit),
        ]
      )
    )[0];
  }

  // Receptionist job application (unchanged requirements)
  need(v.birthDate, 'birth', 4);
  need(v.experience, 'experience');
  need(v.startWhen, 'start');
  const availability = (Array.isArray(v.availability) ? v.availability : []).filter((x) => x === 'full_time' || x === 'part_time');
  if (!availability.length) throw new BookingError('INVALID_INPUT', 'availability');
  const shifts = v.rotatingShifts === 'yes' || v.rotatingShifts === 'no' ? v.rotatingShifts : '';
  if (!shifts) throw new BookingError('INVALID_INPUT', 'shifts');

  return (
    await q<any>(
      `INSERT INTO job_applications(kind, full_name, birth_date, phone, email, languages, experience, why, availability, rotating_shifts, start_when, stay_length, note, lang)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        'job',
        clean(v.fullName, 80),
        clean(v.birthDate, 30),
        clean(v.phone, 30),
        email || null,
        clean(v.languages, 1000),
        clean(v.experience, 2000),
        clean(v.why, 2000),
        availability,
        shifts,
        clean(v.startWhen, 120),
        null,
        clean(v.note, 2000) || null,
        v.lang === 'ar' ? 'ar' : 'en',
      ]
    )
  )[0];
}

export async function listApplications(f: { kind?: string; status?: string } = {}) {
  const where: string[] = []; const args: any[] = [];
  if (f.kind === 'job' || f.kind === 'volunteer') { args.push(f.kind); where.push(`kind=$${args.length}`); }
  if (APP_STATUSES.includes(f.status as AppStatus)) { args.push(f.status); where.push(`status=$${args.length}`); }
  return q<any>(`SELECT * FROM job_applications ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 500`, args).catch(() => []);
}

export async function countNewApplications() {
  return Number((await q<any>(`SELECT count(*)::int n FROM job_applications WHERE status='new'`).catch(() => [{ n: 0 }]))[0]?.n ?? 0);
}

export async function setApplication(id: string, v: { status?: string; staffNote?: string | null }, actor: string) {
  const st = APP_STATUSES.includes(v.status as AppStatus) ? v.status : null;
  await q(`UPDATE job_applications SET status=COALESCE($2, status), staff_note=COALESCE($3, staff_note), updated_at=now() WHERE id=$1`, [id, st, v.staffNote == null ? null : clean(v.staffNote, 1000)]);
  await audit(actor, 'application.update', 'job_application', id, { status: st });
}

export async function deleteApplication(id: string, actor: string) {
  await q(`DELETE FROM job_applications WHERE id=$1`, [id]);
  await audit(actor, 'application.delete', 'job_application', id, {});
}

const availText = (a: string[] | null) => (a ?? []).map((x) => (x === 'full_time' ? 'Full-time' : 'Part-time')).join(' + ');
const fitText = (fit: Record<string, string> | null | undefined) => {
  if (!fit || typeof fit !== 'object') return '';
  return Object.entries(fit).map(([k, val]) => `${activityShortLabel(k)}: ${val === 'yes' ? 'Yes' : 'No'}`).join(' | ');
};
const spText = (arr: string[] | null | undefined) => (arr ?? []).map((k) => superpowerLabel(k, 'en')).join(' | ');

export const appsCsv = (rows: any[]) => {
  const esc = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const head = [
    'Type', 'Name', 'From (Country)', 'Date of birth', 'Phone / WhatsApp', 'Email',
    'Instagram / LinkedIn', 'Languages', 'Vol. Start', 'Vol. Finish', 'Can start',
    'Can stay (volunteer)', 'Superpowers', 'Activity Fit', 'Experience / Ideas',
    'Why Cairo / Villa Layla', 'Available for', 'Rotating shifts OK', 'Anything else',
    'Status', 'Staff note', 'Sent',
  ];
  return [
    head.map(esc).join(','),
    ...rows.map((r) => [
      r.kind === 'volunteer' ? 'Volunteer' : 'Job',
      r.full_name,
      r.origin_country,
      r.birth_date,
      r.phone,
      r.email,
      r.social_link,
      r.languages,
      r.vol_start_date,
      r.vol_end_date,
      r.start_when,
      r.stay_length,
      spText(r.superpowers),
      fitText(r.activity_fit),
      r.experience,
      r.why,
      availText(r.availability),
      r.rotating_shifts === 'yes' ? 'Yes' : r.rotating_shifts === 'no' ? 'No' : '',
      r.note,
      r.status,
      r.staff_note,
      new Date(r.created_at).toISOString(),
    ].map(esc).join(',')),
  ].join('\n');
};

/** E-mails that get every new application (set in the dashboard). */
export const getHiringEmails = async (): Promise<string[]> => ((await getSetting<string[]>('hiring_emails').catch(() => null)) ?? []).filter(Boolean);
export async function setHiringEmails(raw: string) {
  const { parseEmails } = await import('./collabs');
  await setSetting('hiring_emails', parseEmails(raw));
}

/** Tells the team: Telegram (owner bot) and the hiring e-mails. */
export async function notifyApplication(r: any, base = '') {
  const isVol = r.kind === 'volunteer';
  const tgLines = isVol
    ? [
        `🌟 طلب تطوع جديد من الموقع`,
        `الاسم: ${r.full_name}${r.origin_country ? ` (${r.origin_country})` : ''}`,
        `واتساب: ${r.phone}`,
        r.vol_start_date && r.vol_end_date ? `الفترة: من ${r.vol_start_date} إلى ${r.vol_end_date}` : (r.stay_length ? `المدة: ${r.stay_length}` : ''),
        `اللغات: ${r.languages}`,
        r.social_link ? `حساب التواصل: ${r.social_link}` : '',
        Array.isArray(r.superpowers) && r.superpowers.length ? `المهارات: ${spText(r.superpowers)}` : '',
        r.activity_fit ? `الأنشطة: ${fitText(r.activity_fit)}` : '',
        base ? `${base}/dashboard/applications?kind=volunteer` : '',
      ]
    : [
        `🧑‍💼 طلب شغل جديد من الموقع`,
        `${r.full_name} · ${r.phone}${r.email ? ` · ${r.email}` : ''}`,
        `اللغات: ${r.languages}`,
        `متاح: ${(r.availability ?? []).map((a: string) => (a === 'full_time' ? 'دوام كامل' : 'دوام جزئي')).join(' + ')} · شيفتات متغيرة: ${r.rotating_shifts === 'yes' ? 'معندوش مشكلة' : 'لأ'} · يبدأ: ${r.start_when}`,
        base ? `${base}/dashboard/applications?kind=job` : '',
      ];
  await import('./admin-bot').then((m) => m.notifyApplicationText(tgLines.filter(Boolean).join('\n'))).catch((e) => console.error('[application telegram]', e));

  const to = await getHiringEmails();
  if (!to.length) return;
  const { sendMail, mailEnabled } = await import('@/lib/mailer');
  if (!mailEnabled()) return;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  const rows: [string, string][] = isVol
    ? [
        ['Type', 'Volunteer'],
        ['Name', r.full_name],
        ...(r.origin_country ? [['From', r.origin_country] as [string, string]] : []),
        ['WhatsApp', r.phone],
        ...(r.vol_start_date ? [['Start volunteering', r.vol_start_date] as [string, string]] : []),
        ...(r.vol_end_date ? [['Finish volunteering', r.vol_end_date] as [string, string]] : []),
        ['Languages', r.languages],
        ...(Array.isArray(r.superpowers) && r.superpowers.length ? [['Superpowers', spText(r.superpowers)] as [string, string]] : []),
        ...(r.social_link ? [['Instagram / LinkedIn', r.social_link] as [string, string]] : []),
        ...(r.activity_fit ? [['Activity Fit', fitText(r.activity_fit)] as [string, string]] : []),
        ...(r.experience ? [['Experience / ideas', r.experience] as [string, string]] : []),
        ['Why Cairo & Villa Layla', r.why],
        ...(r.note ? [['Anything else', r.note] as [string, string]] : []),
      ]
    : [
        ['Type', 'Job (receptionist)'], ['Name', r.full_name], ['Date of birth', r.birth_date], ['Phone / WhatsApp', r.phone], ['E-mail', r.email ?? '—'],
        ['Languages', r.languages], ['Experience', r.experience], ['Why Villa Layla', r.why], ['Available for', availText(r.availability)],
        ['Rotating shifts OK', r.rotating_shifts === 'yes' ? 'Yes' : 'No'], ['Can start', r.start_when],
        ...(r.note ? [['Anything else', r.note] as [string, string]] : []),
      ];
  await sendMail({
    to, replyTo: r.email || null,
    subject: `New ${isVol ? 'volunteer' : 'job'} application: ${r.full_name}`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n') + (base ? `\n\n${base}/dashboard/applications` : ''),
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;color:#2F2925"><h2 style="margin:0 0 12px">New ${isVol ? 'volunteer' : 'job'} application</h2>
<table style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:8px 10px;border:1px solid #eadfce;color:#7a6a5c;width:170px;vertical-align:top">${esc(k)}</td><td style="padding:8px 10px;border:1px solid #eadfce;white-space:pre-line">${esc(v)}</td></tr>`).join('')}</table>
${base ? `<p style="margin-top:12px"><a href="${esc(base)}/dashboard/applications">Open in the dashboard</a></p>` : ''}</div>`,
  }).catch((e) => console.error('[application mail]', e));
}
