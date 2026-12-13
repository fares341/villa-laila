import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { PageHeader, Card, Flash, Btn, Empty, Pill, SubTabs, fmt } from '@/components/dash';
import { Icon } from '@/components/icons';
import { listTours, allReviewStats, fromPrice, durationLabel, t } from '@/services/tours';
import { q } from '@/lib/db';
import { tourListAction } from './actions';
import { TOUR_TABS } from './tabs';

export const dynamic = 'force-dynamic';

const small = 'rounded-lg border border-cocoa-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-cocoa-800 hover:border-cocoa-600 disabled:opacity-30';

/** Dashboard → Tours on the website: every tour, whether it shows, what it is missing, and quick actions. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser('site_tours.manage');
  const sp = await searchParams;
  const [tours, stats, upcoming] = await Promise.all([
    listTours(), allReviewStats(),
    q<any>(`SELECT tour_id, count(*)::int n, sum(people)::int p FROM tour_web_bookings WHERE tour_date >= CURRENT_DATE AND status IN ('awaiting_payment','pending_verification','pay_on_site','paid') GROUP BY tour_id`).catch(() => []),
  ]);
  const up = Object.fromEntries(upcoming.map((r) => [r.tour_id, r]));
  const Op = ({ id, op, children, title, cls = small, disabled }: { id: string; op: string; children: React.ReactNode; title: string; cls?: string; disabled?: boolean }) => (
    <form action={tourListAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="op" value={op} />
      <button className={cls} title={title} aria-label={title} disabled={disabled}>{children}</button></form>
  );
  return (
    <>
      <PageHeader title="Tours on the website · الرحلات على الموقع" sub="Press Edit to change a tour (name, photos, prices, times…). Show / Hide and the arrows work right here. · اضغط تعديل لأي رحلة، والإظهار والإخفاء والترتيب من هنا على طول.">
        <Link href="/dashboard/site-tours/new" className={Btn}><Icon name="plus" size={16} /> New tour · رحلة جديدة</Link>
      </PageHeader>
      <SubTabs tabs={TOUR_TABS} current="/dashboard/site-tours" />
      <Flash sp={sp} />
      <Card>
        {tours.length === 0 ? <Empty>No tours yet · لسه مفيش رحلات</Empty> : (
          <div className="divide-y divide-slate-100">
            {tours.map((x, i) => {
              const from = fromPrice(x), st = stats[x.id], u = up[x.id];
              const missing = [from == null && 'no price · مفيش سعر', !x.cover && !x.gallery.length && 'no photo · مفيش صورة', !x.options.some((o) => !o.hidden) && 'no option shown · مفيش اختيار ظاهر'].filter(Boolean) as string[];
              const title = t(x.title, 'en') || t(x.title, 'ar') || 'Untitled';
              return (
                <div key={x.id} className="flex flex-wrap items-center gap-3 py-3 sm:gap-4">
                  <div className="flex flex-col gap-1">
                    <Op id={x.id} op="up" title="Move up · لفوق" disabled={i === 0}>↑</Op>
                    <Op id={x.id} op="down" title="Move down · لتحت" disabled={i === tours.length - 1}>↓</Op>
                  </div>
                  <Link href={`/dashboard/site-tours/${x.id}`} className="shrink-0">
                    {x.cover || x.gallery[0] ? <img src={x.cover || x.gallery[0]} alt="" className="h-16 w-24 rounded-lg object-cover" /> : <div className="grid h-16 w-24 place-items-center rounded-lg bg-slate-100 text-xs text-slate-400">No photo</div>}
                  </Link>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/dashboard/site-tours/${x.id}`} className="font-semibold text-cocoa-800 hover:underline">{title}</Link>
                      {x.active ? <Pill tone="green">🟢 Shown · ظاهرة</Pill> : <Pill tone="amber">🟡 Hidden · مخفية</Pill>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                      <span>{durationLabel(x, 'en') || 'No duration'}</span>
                      {from != null && <span>· from {fmt(from)}</span>}
                      <span>· {x.options.filter((o) => !o.hidden).length} option(s)</span>
                      <span>· {st ? `★ ${st.avg.toFixed(1)} (${st.count})` : 'no reviews'}</span>
                      {u && <span>· <b>{u.n}</b> upcoming booking(s), {u.p} people</span>}
                    </div>
                    {missing.length > 0 && <div className="mt-1 text-xs font-semibold text-red-700">⚠ {missing.join(' · ')}{x.active ? ' — guests can’t book it · العملاء مش هيقدروا يحجزوها' : ''}</div>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {x.active
                      ? <Op id={x.id} op="hide" title="Hide from the website · إخفاء">Hide · إخفاء</Op>
                      : <Op id={x.id} op="show" title="Show on the website · إظهار" cls={small + ' border-emerald-300 text-emerald-800'}>Show · إظهار</Op>}
                    <Op id={x.id} op="copy" title="Make a hidden copy · نسخة">⧉ Copy · نسخة</Op>
                    {x.active && <a href={`/en/tours/${x.slug}`} target="_blank" className={small}>Page ↗</a>}
                    <Link href={`/dashboard/site-tours/${x.id}`} className="rounded-lg bg-cocoa-800 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-cocoa-600">✎ Edit · تعديل</Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}
