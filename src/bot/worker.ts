// Background worker: Telegram long-polling + scheduled follow-ups + hold expiry. Run with `npm run worker`.
// State is in Postgres, so it can be restarted at any time without losing conversations or follow-ups.
import { env } from '@/lib/env';
import { tx, q } from '@/lib/db';
import type { Q } from '@/lib/db';
import { tg } from './telegram';
import { handleTelegramUpdate } from './flow';
import { sweepExpired } from '@/services/reservations';
import { sweepMovedOutRooms } from '@/services/pms/frontdesk';
import { syncRuns } from '@/services/pms/tasks';
import { refreshRates } from '@/services/pms/fx';
import { scanAndSchedule, runDue, schedule } from '@/services/followups';
import { botSend, notifyStaff } from '@/services/conversations';
import { syncHostelworldData } from '@/services/hostelworld-sync';
import { adminPollLoop, notifyNewEventBooking, getAdminBotConfig, sendDueEventHeadcounts } from '@/services/admin-bot';
import { sendDueReminders } from '@/services/event-admin';
import { sendDailyCardPayersReport } from '@/services/pms/card-payers';
import { sendDueDriverReminders } from '@/services/pms/taxi';

const log = (...a: unknown[]) => console.log(new Date().toISOString(), '[worker]', ...a);

async function tick() {
  try {
    const expired = await tx((c) => sweepExpired(c as unknown as Q));
    for (const id of expired) {
      const r = (await q<any>('SELECT guest_id FROM reservations WHERE id=$1', [id]))[0];
      await schedule('expiry_notice', new Date(), `expiry:${id}`, { reservationId: id, guestId: r?.guest_id });
    }
    const moved = await sweepMovedOutRooms();
    if (moved) log('rooms vacated by a room move marked dirty:', moved);
    await syncRuns().catch((e) => console.error('[tasks]', e));
    await refreshRates().catch(() => {});
    // Event bookings: reminder an hour before (WhatsApp + attendance link), and owner alerts the website could not send.
    const rem = await sendDueReminders().catch((e) => { console.error('[event reminders]', e); return 0; });
    if (rem) log('event reminders sent:', rem);
    // 2 hours before each event: send booked headcount summary to event admins on Telegram.
    const hc = await sendDueEventHeadcounts().catch((e) => { console.error('[event headcount]', e); return 0; });
    if (hc) log('event 2h headcount alerts sent:', hc);
    // Airport taxi: remind the driver 30 minutes before the trip.
    const drv = await sendDueDriverReminders().catch((e) => { console.error('[taxi reminders]', e); return 0; });
    if (drv) log('taxi driver reminders:', drv);
    if ((await getAdminBotConfig()).token) {
      const missed = await q<any>(`SELECT id FROM event_bookings WHERE admin_notified_at IS NULL AND created_at < now() - interval '1 minute' AND created_at > now() - interval '2 days' AND status NOT IN ('expired') LIMIT 20`);
      for (const r of missed) await notifyNewEventBooking(r.id).catch((e) => console.error('[admin bot]', e.message));
    }
    // Midnight: yesterday's Excel of foreign guests who paid by card on the venue machine (owner's Telegram).
    if (await sendDailyCardPayersReport().catch((e) => { console.error('[card report]', e); return false; })) log('foreign card payments report sent');
    await scanAndSchedule();
    const n = await runDue(async (conv, text, kb) => botSend(conv, text, kb), notifyStaff);
    if (n) log('processed follow-ups:', n);
  } catch (e) { console.error('[tick]', e); }
}

async function pollLoop() {
  if (!env.botToken) { log('TELEGRAM_BOT_TOKEN not set — bot polling disabled (follow-up scheduler still runs).'); return; }
  try { const me = await tg.getMe(); log('Telegram bot connected as @' + me.username); await tg.deleteWebhook(); } catch (e) { log('Cannot reach Telegram:', (e as Error).message); }
  let offset = 0;
  const last = (await q<any>(`SELECT max(update_id) m FROM processed_updates WHERE channel='telegram'`))[0]?.m;
  if (last) offset = Number(last) + 1;
  for (;;) {
    try {
      const updates = await tg.getUpdates(offset, 25);
      for (const u of updates) {
        offset = u.update_id + 1;
        try { await handleTelegramUpdate(u); } catch (e) { console.error('[update]', u.update_id, e); }
      }
    } catch (e) { console.error('[poll]', (e as Error).message); await new Promise((r) => setTimeout(r, 5000)); }
  }
}

async function main() {
  if (!env.databaseUrl) throw new Error('DATABASE_URL not set');
  log('starting');
  setInterval(tick, 30_000);
  void tick();

  // Periodic Hostelworld rates and availability sync (every 30 mins)
  setInterval(() => {
    syncHostelworldData({ force: true })
      .then((res) => log('Hostelworld sync completed:', Object.keys(res.rooms).length, 'rooms updated'))
      .catch((e) => console.error('[worker-hw-sync]', e));
  }, 30 * 60 * 1000);
  void syncHostelworldData().catch(() => {});

  void adminPollLoop(log); // owner's Telegram bot (token from Dashboard → Events → Settings)
  await pollLoop();
  // if polling is disabled, keep the process alive for the scheduler
  await new Promise(() => {});
}
main().catch((e) => { console.error(e); process.exit(1); });
