import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** New event: one editor for every event. A collab event is the same event with partners added in it. */
export default async function NewEvent() {
  await requireUser('events.manage');
  redirect('/dashboard/events/edit/new');
}
