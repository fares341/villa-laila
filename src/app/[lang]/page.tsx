import { notFound } from 'next/navigation';
import { isSiteLang } from '@/i18n/site';
import { getDefaultRates } from '@/services/hostelworld-sync';
import { homeRoomPrices } from '@/services/direct-book';
import { addDays, todayLocal } from '@/lib/dates';
import { ClaudeHeader, ClaudeFooter, ClaudeFabs, ClaudeBottomBar } from '@/components/claude-shell';
import { ClaudeHome } from '@/components/claude-home';
import { communityLink } from '@/services/settings';
import { listPublicEvents } from '@/services/events';
import { toEventCard, withCollabs } from '@/services/event-view';
import { eventsBoard } from '@/services/events-board';
import { visitorPriceView } from '@/services/visitor-currency';
import { listTours, listFilms, roomPhotosByCode, listSlides } from '@/services/site-content';

export const dynamic = 'force-dynamic';

export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isSiteLang(lang)) notFound();
  const view = await visitorPriceView();

  const initialRates = await homeRoomPrices(addDays(todayLocal(), 1)).catch(() => getDefaultRates().rooms);

  const events = await withCollabs((await listPublicEvents()).map((e) => toEventCard(e, lang, view)), lang, 6);
  const board = await eventsBoard(lang).catch(() => null);
  // Website content from the dashboard (Website). Nothing set yet → the built-in defaults.
  const [tours, allFilms, roomPhotos, slides] = await Promise.all([listTours(), listFilms(true), roomPhotosByCode(), listSlides()]);
  const live = allFilms.filter((f) => f.active);
  const films = allFilms.length
    ? { main: live.filter((f) => f.kind === 'main').map((f) => ({ src: f.video, poster: f.poster ?? '' }))[0] ?? null, reels: live.filter((f) => f.kind === 'reel').map((f) => ({ src: f.video, poster: f.poster ?? '' })) }
    : null;

  return (
    <div className="vl-page min-h-screen flex flex-col bg-[#FBF7F1] text-[#2F2925]">
      <ClaudeHeader lang={lang} />
      <main id="main" className="flex-1">
        <ClaudeHome community={await communityLink()} lang={lang} view={view} initialRates={initialRates} events={events} board={board} tours={tours.length ? tours : null} films={films} roomPhotos={roomPhotos} slides={slides.length ? slides : null} />
      </main>
      <ClaudeFooter lang={lang} />
      <ClaudeFabs lang={lang} />
      <ClaudeBottomBar lang={lang} />
    </div>
  );
}
