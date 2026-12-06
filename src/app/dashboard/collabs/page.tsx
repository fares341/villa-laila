import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Collab events are in the one Events list now (events with partners, and the collab pages made before). */
export default async function CollabsPage() {
  await requireUser('events.bookings');
  redirect('/dashboard/events?tab=events');
}
