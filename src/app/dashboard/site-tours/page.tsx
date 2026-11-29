import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { PageHeader, Card, Flash, Btn, Empty, Pill, SubTabs, fmt } from '@/components/dash';
import { Icon } from '@/components/icons';
import { listTours, allReviewStats, fromPrice, durationLabel, t } from '@/services/tours';
import { q } from '@/lib/db';
import { TOUR_TABS } from './tabs';

export const dynamic = 'force-dynamic';

/** Dashboard → Tours on the website: every tour page, its price, rating and upcoming bookings. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser('events.manage');
  const sp = await searchParams;
  const [tours, stats, upcoming] = await Promise.all([
    listTours(), allReviewStats(),
    q<any>(`SELECT tour_id, count(*)::int n, sum(people)::int p FROM tour_web_bookings WHERE tour_date >= CURRENT_DATE AND status IN ('awaiting_payment','pending_verification','pay_on_site','paid') GROUP BY tour_id`).catch(() => []),
  ]);
  const up = Object.fromEntries(upcoming.map((r) => [r.tour_id, r]));
  return (
    <>
      <PageHeader title="Tours on the website" sub="Each tour has its own page (photos, itinerary, what’s included, meeting point, reviews) and a booking form with ages, options and times.">
        <Link href="/dashboard/site-tours/new" className={Btn}><Icon name="plus" size={16} /> New tour</Link>
      </PageHeader>
      <SubTabs tabs={TOUR_TABS} current="/dashboard/site-tours" />
      <Flash sp={sp} />
      <Card>
        {tours.length === 0 ? <Empty>No tours yet.</Empty> : (
          <div className="divide-y divide-slate-100">
            {tours.map((x) => {
              const from = fromPrice(x), st = stats[x.id], u = up[x.id];
              return (
                <div key={x.id} className="flex flex-wrap items-center gap-4 py-3">
                  {x.cover ? <img src={x.cover} alt="" className="h-16 w-24 rounded-lg object-cover" /> : <div className="h-16 w-24 rounded-lg bg-slate-100" />}
                  <div className="min-w-0 flex-1">
                    <Link href={`/dashboard/site-tours/${x.id}`} className="font-semibold text-cocoa-800 hover:underline">{t(x.title, 'en') || t(x.title, 'ar')}</Link>
                    <div className="mt-0.5 flex flex-wrap gap-2 text-xs text-slate-500">
                      {!x.active && <Pill tone="amber">Hidden</Pill>}
                      <span>{durationLabel(x, 'en') || 'No duration'}</span>
                      <span>· {from != null ? `from ${fmt(from)}` : <b className="text-red-700">no price yet</b>}</span>
                      <span>· {x.options.filter((o) => !o.hidden).length} option(s)</span>
                      <span>· {st ? `★ ${st.avg.toFixed(1)} (${st.count})` : 'no reviews'}</span>
                      {u && <span>· <b>{u.n}</b> upcoming booking(s), {u.p} people</span>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <a href={`/en/tours/${x.slug}`} target="_blank" className="rounded-lg border border-cocoa-200 px-3 py-1.5 text-sm">Open page ↗</a>
                    <Link href={`/dashboard/site-tours/${x.id}`} className="rounded-lg bg-cocoa-800 px-3 py-1.5 text-sm font-semibold text-white">Edit</Link>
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
