import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { PageHeader, Card, Flash, Btn, BtnGhost, Input, Lbl, Empty, Pill, dt } from '@/components/dash';
import { Icon } from '@/components/icons';
import { ConfirmButton } from '@/components/ConfirmButton';
import { listApplications, getHiringEmails, APP_STATUSES } from '@/services/applications';
import { ACTIVITIES, superpowerLabel, safeSocialHref } from '@/lib/volunteer-form';
import { applicationAction, hiringEmailsAction } from './actions';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; tone: 'blue' | 'amber' | 'cocoa' | 'green' | 'slate' }> = {
  new: { label: 'New', tone: 'blue' },
  contacted: { label: 'Contacted', tone: 'amber' },
  interview: { label: 'Interview', tone: 'cocoa' },
  accepted: { label: 'Accepted', tone: 'green' },
  declined: { label: 'Declined', tone: 'slate' },
};
const avail = (a: string[] | null) => (a ?? []).map((x) => (x === 'full_time' ? 'Full-time' : 'Part-time')).join(' + ');
const ageOf = (d: string | null) => {
  const t = d ? Date.parse(d) : NaN;
  return Number.isFinite(t) ? Math.floor((Date.now() - t) / (365.25 * 864e5)) : null;
};

/** Job and volunteer applications sent from «Join our team» (/join). Visible to Admin & Events manager. */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser('applications.view');
  const sp = await searchParams;
  const rows = await listApplications({ kind: sp.kind, status: sp.status });
  const canManage = can(u.role, 'staff.manage');
  const emails = canManage ? await getHiringEmails() : [];
  const qs = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ kind: sp.kind, status: sp.status, ...o })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? '?' + s : '';
  };
  const tab = (label: string, o: Record<string, string | undefined>, on: boolean) => (
    <Link href={`/dashboard/applications${qs(o)}`} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? 'bg-cocoa-800 text-white' : 'text-cocoa-800'}`}>{label}</Link>
  );

  return (
    <>
      <PageHeader title="Job & volunteer applications" sub="Sent from the website page «Join our team» (/join). Change the status and add notes as you review.">
        <a href="/en/join?as=volunteer" target="_blank" rel="noopener" className={BtnGhost}><Icon name="external-link" size={16} /> Volunteer form</a>
        <a href="/en/join?as=job" target="_blank" rel="noopener" className={BtnGhost}><Icon name="external-link" size={16} /> Job form</a>
        <a href={`/api/dashboard/applications-csv${qs({})}`} className={BtnGhost}><Icon name="download" size={16} /> Excel / CSV</a>
      </PageHeader>
      <Flash sp={sp} />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="inline-flex rounded-xl border border-cocoa-200 bg-white p-1">
          {tab('All', { kind: undefined }, !sp.kind)}
          {tab('Jobs', { kind: 'job' }, sp.kind === 'job')}
          {tab('Volunteers', { kind: 'volunteer' }, sp.kind === 'volunteer')}
        </div>
        <div className="inline-flex flex-wrap rounded-xl border border-cocoa-200 bg-white p-1">
          {tab('Any status', { status: undefined }, !sp.status)}
          {APP_STATUSES.map((s) => <span key={s}>{tab(STATUS[s].label, { status: s }, sp.status === s)}</span>)}
        </div>
      </div>

      {rows.length === 0 ? <Empty>No applications here yet. Share villalaylahostel.com/en/join (or /en/join?as=volunteer).</Empty> : (
        <div className="space-y-4">
          {rows.map((r: any) => {
            const age = ageOf(r.birth_date);
            const socialHref = safeSocialHref(r.social_link);
            const powers: string[] = Array.isArray(r.superpowers) ? r.superpowers : [];
            const fit: Record<string, string> | null = r.activity_fit && typeof r.activity_fit === 'object' ? r.activity_fit : null;
            const isNewVolFormat = r.kind === 'volunteer' && (r.origin_country || r.vol_start_date || r.social_link || fit || powers.length > 0);
            const waDigits = String(r.phone || '').replace(/\D/g, '');

            return (
              <Card key={r.id} id={`a-${r.id}`} title={`${r.full_name}${r.origin_country ? ` · ${r.origin_country}` : (age != null ? ` · ${age}` : '')}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <Pill tone={r.kind === 'volunteer' ? 'amber' : 'cocoa'}>{r.kind === 'volunteer' ? 'Volunteer' : 'Job'}</Pill>
                  <Pill tone={STATUS[r.status]?.tone ?? 'slate'}>{STATUS[r.status]?.label ?? r.status}</Pill>
                  <a className="underline" href={`https://wa.me/${waDigits}`} target="_blank" rel="noopener" dir="ltr">{r.phone}</a>
                  {r.email && <a className="underline" href={`mailto:${r.email}`} dir="ltr">{r.email}</a>}
                  {r.social_link && (
                    socialHref
                      ? <a className="underline text-cocoa-800" href={socialHref} target="_blank" rel="noopener noreferrer" dir="ltr">{r.social_link} ↗</a>
                      : <span className="text-slate-700" dir="ltr">{r.social_link}</span>
                  )}
                  <span className="ms-auto text-xs text-slate-500">{dt(r.created_at)}</span>
                </div>

                {isNewVolFormat ? (
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-semibold text-slate-500">Volunteering dates</dt>
                      <dd dir="ltr" className="font-medium">
                        {r.vol_start_date || '—'} → {r.vol_end_date || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-slate-500">From</dt>
                      <dd>{r.origin_country || '—'}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-semibold text-slate-500">Languages</dt>
                      <dd className="whitespace-pre-line">{r.languages}</dd>
                    </div>
                    {powers.length > 0 && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold text-slate-500 mb-1">Superpowers</dt>
                        <dd className="flex flex-wrap gap-1.5">
                          {powers.map((k) => (
                            <span key={k} className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-medium text-amber-950">
                              {superpowerLabel(k, 'en')}
                            </span>
                          ))}
                        </dd>
                      </div>
                    )}
                    {fit && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold text-slate-500 mb-1">Activity Fit Questionnaire</dt>
                        <dd className="grid gap-1.5 sm:grid-cols-3">
                          {ACTIVITIES.map((act) => {
                            const yes = fit[act.key] === 'yes';
                            return (
                              <div key={act.key} className={`rounded-lg border px-2.5 py-2 text-xs ${yes ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                                <div className="font-semibold">{act.shortEn}</div>
                                <div className="mt-0.5 font-bold">{yes ? 'Yes! 🚀' : 'No ☕'}</div>
                              </div>
                            );
                          })}
                        </dd>
                      </div>
                    )}
                    {r.experience && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold text-slate-500">Experience / ideas for activities</dt>
                        <dd className="whitespace-pre-line">{r.experience}</dd>
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-semibold text-slate-500">Why Cairo & Villa Layla Hostel?</dt>
                      <dd className="whitespace-pre-line">{r.why}</dd>
                    </div>
                    {r.note && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold text-slate-500">Anything else</dt>
                        <dd className="whitespace-pre-line">{r.note}</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs font-semibold text-slate-500">Date of birth</dt><dd>{r.birth_date || '—'}</dd></div>
                    <div><dt className="text-xs font-semibold text-slate-500">Available for · rotating shifts</dt><dd>{avail(r.availability)} · {r.rotating_shifts === 'yes' ? 'shifts OK' : r.rotating_shifts === 'no' ? 'no rotating shifts' : '—'}</dd></div>
                    <div><dt className="text-xs font-semibold text-slate-500">Can start</dt><dd>{r.start_when || '—'}</dd></div>
                    {r.stay_length && <div><dt className="text-xs font-semibold text-slate-500">Can volunteer for</dt><dd>{r.stay_length}</dd></div>}
                    <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Languages</dt><dd className="whitespace-pre-line">{r.languages}</dd></div>
                    {r.experience && <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Experience</dt><dd className="whitespace-pre-line">{r.experience}</dd></div>}
                    <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Why Villa Layla</dt><dd className="whitespace-pre-line">{r.why}</dd></div>
                    {r.note && <div className="sm:col-span-2"><dt className="text-xs font-semibold text-slate-500">Anything else</dt><dd className="whitespace-pre-line">{r.note}</dd></div>}
                  </dl>
                )}

                <form action={applicationAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-cocoa-100 pt-3 text-sm">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="back" value={qs({})} />
                  <div>
                    <Lbl htmlFor={`st-${r.id}`}>Status</Lbl>
                    <select id={`st-${r.id}`} name="status" defaultValue={r.status} className={Input}>
                      {APP_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                    </select>
                  </div>
                  <div className="min-w-[220px] flex-1">
                    <Lbl htmlFor={`nt-${r.id}`}>Note for the team</Lbl>
                    <input id={`nt-${r.id}`} name="staffNote" defaultValue={r.staff_note ?? ''} className={Input} />
                  </div>
                  <button className={Btn}><Icon name="check" size={16} /> Save</button>
                  {canManage && <ConfirmButton className={BtnGhost + ' text-red-700'} name="op" value="delete" message="Delete this application?">Delete</ConfirmButton>}
                </form>
              </Card>
            );
          })}
        </div>
      )}

      {canManage && (
        <Card title="Send new applications to these e-mails" className="mt-6">
          <form action={hiringEmailsAction} className="grid gap-2 text-sm">
            <textarea name="emails" rows={3} dir="ltr" defaultValue={emails.join('\n')} className={Input} placeholder={'you@villalaylahostel.com'} />
            <p className="text-xs text-slate-500">One per line. Every new application is also sent to the owner’s Telegram.</p>
            <div><button className={Btn}><Icon name="check" size={16} /> Save</button></div>
          </form>
        </Card>
      )}
    </>
  );
}
