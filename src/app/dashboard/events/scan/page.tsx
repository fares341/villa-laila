import { requireUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { PageHeader, SubTabs } from '@/components/dash';
import { eventTabs } from '../tabs';
import { doorToday } from '@/services/qr-scan';
import { tr } from '@/services/events';
import { QrScanner } from './scanner';

export const dynamic = 'force-dynamic';

/** QR for Events: scan a guest's ticket QR (or type the code) at the door — paid or not, and let them in. */
export default async function ScanPage() {
  const u = await requireUser('events.bookings');
  const canEdit = can(u.role, 'events.manage');
  const today = await doorToday();
  return (
    <div className="mx-auto max-w-3xl">
      <SubTabs tabs={eventTabs(canEdit)} current="/dashboard/events/scan" />
      <PageHeader title="QR for Events" sub="Scan the QR on the guest’s ticket (or type the code). You see straight away if it’s paid, for which event and day, how many people, and if they are already inside. Paid → Check in." />
      {today.length > 0 && (
        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          {today.map((t: any) => (
            <div key={tr(t.title, 'en') + t.d} className="rounded-xl border border-cocoa-200 bg-white px-4 py-3 text-sm">
              <p className="font-semibold text-cocoa-900">Today · {tr(t.title, 'en')}</p>
              <p className="mt-1 text-slate-600"><b className="tabular-nums text-emerald-700">{t.inside ?? 0}</b> inside · <b className="tabular-nums">{t.paid ?? 0}</b> paid · <b className="tabular-nums">{t.booked ?? 0}</b> booked</p>
            </div>
          ))}
        </div>
      )}
      <QrScanner />
    </div>
  );
}
