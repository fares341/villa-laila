import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { PageHeader, SubTabs } from '@/components/dash';
import { Icon } from '@/components/icons';
import { eventTabs } from '../tabs';

export const dynamic = 'force-dynamic';

/** New event: a normal villa event, or a collab event made with one or more partners. */
export default async function NewEvent() {
  await requireUser('events.manage');
  const card = 'group block rounded-2xl border border-cocoa-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-cocoa-800 hover:shadow-md';
  return (
    <>
      <PageHeader title="New event" sub="What kind of event is it?" />
      <SubTabs tabs={eventTabs(true)} current="/dashboard/events?tab=events" />
      <div className="grid gap-5 md:grid-cols-2">
        <Link href="/dashboard/events/edit/new" className={card}>
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-cocoa-50 text-cocoa-800"><Icon name="calendar-days" size={22} /></span>
          <h2 className="mt-4 text-lg font-bold text-cocoa-800">Normal event</h2>
          <p className="mt-1 text-sm text-slate-600">Ours only: one date or repeating days (breakfast, pool day, yoga, dinner…). Paid on the website or at the villa.</p>
          <span className="mt-4 inline-block text-sm font-semibold text-cocoa-800 underline">Make a normal event →</span>
        </Link>
        <Link href="/dashboard/collabs/new" className={card}>
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-violet-50 text-violet-800"><Icon name="users" size={22} /></span>
          <h2 className="mt-4 text-lg font-bold text-cocoa-800">Collab event</h2>
          <p className="mt-1 text-sm text-slate-600">Made with one or more partners: their logos next to ours, a page to share on Instagram, tickets paid to us or to the partner. Has every option of a normal event too.</p>
          <span className="mt-4 inline-block text-sm font-semibold text-violet-800 underline">Make a collab event →</span>
        </Link>
      </div>
    </>
  );
}
