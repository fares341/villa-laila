import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { PageHeader, Card, Flash, Btn, BtnGhost, BtnDanger, Input, Lbl, Empty, Pill, SubTabs } from '@/components/dash';
import { Icon } from '@/components/icons';
import { ConfirmButton } from '@/components/ConfirmButton';
import { RichTextarea } from '@/components/rich-textarea';
import { ImageInput, UploadGuard } from '@/components/image-input';
import { getTour, listReviews, reviewStats, BADGES, LANGS, AGE_PRESETS, type Tour } from '@/services/tours';
import { tourSaveAction, tourDeleteAction, tourReviewAction } from '../actions';
import { TourEditor, type TourDraft } from './tour-editor';
import { TOUR_TABS } from '../tabs';

export const dynamic = 'force-dynamic';

const BLANK: Partial<Tour> = {
  active: false, sort_order: 0, title: {}, category: {}, summary: {}, badges: [], gallery: [], free_cancel: true, free_cancel_hours: 24, free_cancel_text: {}, reserve_later: true,
  duration_value: null, duration_unit: 'hours', duration_text: {}, guide_langs: ['en', 'ar'], audio_langs: [], wheelchair: false, group_type: 'small', group_max: 10, pickup: true, pickup_text: {},
  highlights: {}, description: {}, itinerary: [], includes: {}, excludes: {}, meeting_text: {}, not_suitable: {}, bring: {}, not_allowed: {}, know_before: {}, faqs: [],
  age_categories: AGE_PRESETS.filter((a) => a.key === 'adult' || a.key === 'child'), options: [], min_people: 1, max_people: 15, book_ahead_hours: 12, pay_methods: ['instapay', 'cash'],
};
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

/** Dashboard → Tours → one tour: everything its page shows, in the same order, plus its reviews. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser('events.manage');
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === 'new';
  const tour = isNew ? (BLANK as Tour) : (await getTour(id)) ?? notFound();
  // Prices are kept in piasters; the editor shows pounds.
  const draft: TourDraft = { ...(tour as any), options: (tour.options ?? []).map((o) => ({ ...o, prices: Object.fromEntries(Object.entries(o.prices ?? {}).map(([k, v]) => [k, String(Number(v) / 100)])) })) };
  const [reviews, st] = isNew ? [[], null] : await Promise.all([listReviews(tour.id, { all: true }), reviewStats(tour.id)]);

  return (
    <>
      <PageHeader title={isNew ? 'New tour' : tour.title.en || tour.title.ar || 'Tour'} sub="Laid out like the tour page: header, About this activity, highlights, description, itinerary, includes, meeting point, important info, ages & options, FAQ.">
        {!isNew && <a href={`/en/tours/${tour.slug}`} target="_blank" className={BtnGhost}>Open page ↗</a>}
      </PageHeader>
      <SubTabs tabs={TOUR_TABS} current="/dashboard/site-tours" />
      <Flash sp={sp} />
      <form action={tourSaveAction} encType="multipart/form-data" className="grid gap-5">
        <input type="hidden" name="id" value={isNew ? '' : tour.id} />
        <UploadGuard />
        <Card title="Photos">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Lbl htmlFor="t-cover">Cover photo (the big first photo)</Lbl>
              {tour.cover && <img src={tour.cover} alt="" className="mb-2 h-32 w-full rounded-lg object-cover" />}
              <ImageInput id="t-cover" name="cover" />
              {tour.cover && <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" name="removeCover" /> Remove the cover (the first gallery photo is used)</label>}
            </div>
            <div>
              <Lbl htmlFor="t-ph">Gallery photos (add several)</Lbl>
              <ImageInput id="t-ph" name="photos" multiple />
              {tour.gallery.length > 0 && <div className="mt-2 grid grid-cols-4 gap-2">{tour.gallery.map((p) => (
                <label key={p} className="relative block"><img src={p} alt="" className="h-16 w-full rounded object-cover" /><span className="absolute start-1 top-1 rounded bg-white/90 px-1 text-[11px]"><input type="checkbox" name="keepPhoto" value={p} defaultChecked /> keep</span></label>))}</div>}
            </div>
          </div>
        </Card>

        <TourEditor initial={draft} badges={BADGES} langs={LANGS} presets={AGE_PRESETS} />

        <Card title="Full description">
          <p className="mb-2 text-xs text-slate-500">Shown under the highlights with «Read more». Blank line = new paragraph, «- » = list, a short line ending with «:» = sub-heading.</p>
          <div className="grid gap-3 lg:grid-cols-2">
            <div><Lbl htmlFor="t-den">English</Lbl><RichTextarea id="t-den" name="descEn" defaultValue={tour.description?.en ?? ''} rows={12} /></div>
            <div><Lbl htmlFor="t-dar">بالعربي</Lbl><RichTextarea id="t-dar" name="descAr" dir="rtl" defaultValue={tour.description?.ar ?? ''} rows={12} /></div>
          </div>
        </Card>

        <div className="sticky bottom-3 z-10 flex justify-end">
          <button className={Btn + ' px-6 py-3 text-base shadow-lg'}><Icon name="check" size={18} /> {isNew ? 'Create the tour' : 'Save changes'}</button>
        </div>
      </form>

      {!isNew && (
        <Card title={`Reviews · ${st?.count ? `★ ${st.avg!.toFixed(1)} from ${st.count}` : 'none yet'}`} className="mt-6" id="reviews">
          <p className="mb-3 text-sm text-slate-600">Only real reviews: guests write them from the link on their booking once the tour date has passed, or you copy a real public review with its source and link. You can hide a review, not edit what someone wrote.</p>
          {reviews.length === 0 ? <Empty>No reviews yet.</Empty> : (
            <div className="divide-y divide-slate-100">
              {reviews.map((r: any) => (
                <div key={r.id} className={`flex flex-wrap items-start gap-3 py-3 ${r.hidden ? 'opacity-50' : ''}`}>
                  <div className="min-w-0 flex-1 text-sm">
                    <div><span className="text-amber-600">{stars(r.rating)}</span> <b>{r.author}</b>{r.country ? `, ${r.country}` : ''} · {r.source === 'guest' ? <Pill tone="green">Verified booking</Pill> : <a href={r.source_url} target="_blank" rel="noopener noreferrer" className="underline">{r.source_name} ↗</a>} {r.hidden && <Pill tone="amber">Hidden</Pill>}</div>
                    {r.body && <p className="mt-1 whitespace-pre-line text-slate-700">{r.body}</p>}
                  </div>
                  <form action={tourReviewAction}><input type="hidden" name="tourId" value={tour.id} /><input type="hidden" name="reviewId" value={r.id} /><input type="hidden" name="op" value={r.hidden ? 'show' : 'hide'} />
                    <button className={BtnGhost}>{r.hidden ? 'Show' : 'Hide'}</button></form>
                </div>
              ))}
            </div>
          )}
          <details className="mt-4 rounded-lg border border-cocoa-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold">Copy a real review from another site</summary>
            <form action={tourReviewAction} className="mt-3 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="tourId" value={tour.id} /><input type="hidden" name="op" value="import" />
              <div><Lbl htmlFor="rv-src">Source (Google, TripAdvisor, GetYourGuide…) *</Lbl><input id="rv-src" name="sourceName" required className={Input} /></div>
              <div><Lbl htmlFor="rv-url">Link to that review *</Lbl><input id="rv-url" name="sourceUrl" type="url" required dir="ltr" className={Input} placeholder="https://…" /></div>
              <div><Lbl htmlFor="rv-au">Name as shown there *</Lbl><input id="rv-au" name="author" required className={Input} /></div>
              <div><Lbl htmlFor="rv-co">Country (if shown)</Lbl><input id="rv-co" name="country" className={Input} /></div>
              <div><Lbl htmlFor="rv-r">Overall stars *</Lbl><select id="rv-r" name="rating" required className={Input}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
              <div><Lbl htmlFor="rv-d">Visited on (if shown)</Lbl><input id="rv-d" name="visitedOn" type="date" className={Input} /></div>
              {(['r_guide', 'r_organization', 'r_value', 'r_service'] as const).map((k) => (
                <div key={k}><Lbl htmlFor={'rv-' + k}>{{ r_guide: 'Guide', r_organization: 'Organization', r_value: 'Value for money', r_service: 'Service' }[k]} (if shown)</Lbl>
                  <select id={'rv-' + k} name={k} className={Input}><option value="">—</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>))}
              <div className="sm:col-span-2"><Lbl htmlFor="rv-b">The review, as written</Lbl><textarea id="rv-b" name="body" rows={4} className={Input} /></div>
              <div className="sm:col-span-2"><button className={Btn}>Add the review</button></div>
            </form>
          </details>
        </Card>
      )}

      {!isNew && (
        <Card title="Delete this tour" className="mt-6">
          <form action={tourDeleteAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="id" value={tour.id} />
            <p className="text-sm text-slate-600">A tour that has bookings is hidden instead, so its bookings stay.</p>
            <ConfirmButton className={BtnDanger} message="Delete this tour page?">Delete</ConfirmButton>
          </form>
        </Card>
      )}
      <p className="mt-6 text-sm"><Link href="/dashboard/site-tours" className="underline">← All tours</Link></p>
    </>
  );
}
