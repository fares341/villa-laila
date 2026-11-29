// Booking-engine price reader & instant push worker. Run with `npm run direct:sync`; docker-compose runs it as the "direct-reader" service.
// Polls for new website booking pushes every 4 seconds (and interrupts ongoing scrape passes immediately when a booking arrives),
// while keeping 550 days of room prices and availability fresh in direct_prices.
import { env } from '@/lib/env';
import { q } from '@/lib/db';
import { lhEnv } from '@/services/lh-reader/browser';
import { readDirectBook } from '@/services/direct-book';
import { pushQueue, pushMode } from '@/services/direct-book-push';
import { setSetting } from '@/services/settings';

const log = (...a: unknown[]) => console.log(new Date().toISOString(), '[direct-reader]', ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function countWaitingPushes(): Promise<number> {
  if (pushMode() === 'off') return 0;
  const rows = await q<{ n: number }>(`
    SELECT count(*)::int n FROM direct_book_pushes
    WHERE status='queued'
       OR (status='running' AND updated_at < now() - interval '10 minutes')
       OR (status='failed' AND attempts < 3 AND updated_at < now() - interval '15 seconds')
  `).catch(() => [{ n: 0 }]);
  return Number(rows[0]?.n ?? 0);
}

async function main() {
  if (!env.databaseUrl) throw new Error('DATABASE_URL not set');
  if (process.env.DIRECT_BOOK_OFF === '1') {
    log('DIRECT_BOOK_OFF=1: not reading');
    for (;;) await sleep(3600_000);
  }
  const every = Math.max(3, Number(process.env.DIRECT_BOOK_EVERY_MIN || 5)) * 60_000;
  const { chromium } = await import('playwright-core');
  log(`starting, prices every ${every / 60_000} min, booking copies ${pushMode()}, chrome at ${lhEnv.chromium}`);
  let lastPrices = 0;

  for (;;) {
    let browser: any = null;
    try {
      const waiting = await countWaitingPushes();
      const pricesDue = Date.now() - lastPrices >= every;

      if (waiting > 0 || pricesDue) {
        const proxyServer = (process.env.DIRECT_BOOK_PROXY || 'socks5://172.18.0.1:40001').replace('host.docker.internal', '172.18.0.1');
        browser = await chromium.launch({
          executablePath: lhEnv.chromium,
          headless: true,
          args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled'],
          ...(proxyServer ? { proxy: { server: proxyServer } } : {}),
        });
        const ctx = await browser.newContext({
          userAgent: UA,
          locale: 'en-US',
          timezoneId: 'Africa/Cairo',
          viewport: { width: 1366, height: 900 },
        });

        // 1. Always execute pending booking pushes FIRST
        if (waiting > 0) {
          const p = await ctx.newPage();
          await pushQueue(p, log);
          await p.close().catch(() => {});
        }

        // 2. Run scheduled price/availability scrape, yielding immediately if a new booking arrives mid-scrape
        if (pricesDue) {
          lastPrices = Date.now();
          const page = await ctx.newPage();
          const r = await readDirectBook(
            page,
            log,
            Number(process.env.DIRECT_BOOK_PER_RUN || 30),
            async () => (await countWaitingPushes()) > 0
          );
          if (!r.read && r.errors.length) log('nothing read:', r.errors.slice(0, 3).join(' | '));
          await page.close().catch(() => {});

          // If we yielded because a new booking arrived during the scrape pass, process it right now before closing browser!
          if ((await countWaitingPushes()) > 0) {
            const p2 = await ctx.newPage();
            await pushQueue(p2, log);
            await p2.close().catch(() => {});
          }
        }
      }
    } catch (e) {
      log('failed:', (e as Error).message);
      await setSetting('direct_book_status', {
        at: new Date().toISOString(),
        read: 0,
        errors: [(e as Error).message.slice(0, 300)],
      }).catch(() => {});
    } finally {
      await browser?.close().catch(() => {});
    }

    // Poll every 4 seconds so new website bookings are picked up almost instantaneously
    await sleep(4_000);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
