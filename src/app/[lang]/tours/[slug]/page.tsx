import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import React from 'react';
import { isSiteLang } from '@/i18n/site';
import { ClaudeHeader, ClaudeFooter, ClaudeFabs } from '@/components/claude-shell';
import { getTourBySlug, tourSlots, fromPrice, durationLabel, reviewStats, listReviews, t, tl, BADGES, LANGS, type Tour } from '@/services/tours';
import { paymobEnabled } from '@/services/paymob';
import { showPrice } from '@/lib/display-currency';
import { visitorPriceView } from '@/services/visitor-currency';
import { ogImages } from '@/lib/og';
import { aboutParts, rich } from '@/app/[lang]/events/[slug]/event-about';
import { TourGallery } from './tour-gallery';
import { TourBooker } from './tour-booker';
import { ReadMore } from './read-more';
import { I } from './icons';
import '../tours.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const { lang, slug } = await params;
  const tour = await getTourBySlug(slug).catch(() => null);
  if (!tour) return { title: 'Tour' };
  return { title: t(tour.title, lang), description: t(tour.summary, lang), openGraph: { title: t(tour.title, lang), description: t(tour.summary, lang), type: 'website', images: ogImages(tour.cover ?? undefined) } };
}

const VILLA = { lat: 30.0306, lng: 31.2383, text: { en: 'Villa Layla Hostel, 20 Safiya Zaghloul St, El Sayeda Zeinab, Cairo', ar: 'فيلا ليلى، ٢٠ شارع صفية زغلول، السيدة زينب، القاهرة' } };
const fmtStars = (n: number) => Math.round(n * 10) / 10;

function Stars({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="tr-stars" style={{ ['--v' as string]: `${(value / 5) * 100}%`, fontSize: size }} aria-hidden>
      <span>★★★★★</span><span className="tr-stars-on">★★★★★</span>
    </span>
  );
}

/** One tour, in GetYourGuide's order (gallery, about, highlights, description, itinerary, includes, meeting point, info, reviews, FAQ) and the villa's look. */
export default async function TourPage({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang, slug } = await params;
  if (!isSiteLang(lang)) notFound();
  const tour = await getTourBySlug(slug);
  if (!tour) notFound();
  const ar = lang === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const [st, reviews, view] = await Promise.all([reviewStats(tour.id), listReviews(tour.id, { limit: 30 }), visitorPriceView().catch(() => null)]);
  const from = fromPrice(tour);
  const price = (c: number) => (view ? showPrice(c, tour.currency, view, lang) : `${tour.currency} ${(c / 100).toLocaleString('en-US')}`);
  const photos = Array.from(new Set([tour.cover, ...tour.gallery].filter(Boolean) as string[]));
  const dur = durationLabel(tour, lang);
  const langs = (a: string[]) => a.map((k) => t(LANGS[k], lang)).filter(Boolean).join(ar ? '، ' : ', ');
  const highlights = tl(tour.highlights, lang);
  const desc = t(tour.description, lang);
  const inc = tl(tour.includes, lang), exc = tl(tour.excludes, lang);
  const info = ([
    ['not_suitable', L('Not suitable for', 'غير مناسب لـ'), 'no'],
    ['bring', L('What to bring', 'هات معاك'), 'bag'],
    ['not_allowed', L('Not allowed', 'ممنوع'), 'ban'],
    ['know_before', L('Know before you go', 'اعرف قبل ما تروح'), 'info'],
  ] as const).map(([k, h, icon]) => ({ h, icon, items: tl(tour[k], lang) })).filter((x) => x.items.length);
  const lat = tour.meeting_lat ?? null, lng = tour.meeting_lng ?? null;
  const meetText = t(tour.meeting_text, lang) || (ar ? VILLA.text.ar : VILLA.text.en);
  const mapQ = lat != null && lng != null ? `${lat},${lng}` : tour.meeting_text?.en || tour.meeting_text?.ar ? meetText : `${VILLA.lat},${VILLA.lng}`;
  const mapLink = tour.meeting_map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQ)}`;
  const cancelText = t(tour.free_cancel_text, lang) || L(`Cancel up to ${tour.free_cancel_hours} hours in advance for a full refund`, `الغِ قبلها بـ ${tour.free_cancel_hours} ساعة على الأقل وفلوسك ترجع كاملة`);
  const about: { icon: string; h: string; p?: string }[] = [
    ...(tour.free_cancel ? [{ icon: 'cal-check', h: L('Free cancellation', 'إلغاء مجاني'), p: cancelText }] : []),
    ...(tour.reserve_later ? [{ icon: 'wallet', h: L('Reserve now & pay later', 'احجز دلوقتي وادفع بعدين'), p: L('Keep your travel plans flexible: book your spot and pay nothing today.', 'خلّي خطتك مرنة: احجز مكانك ومتدفعش حاجة النهارده.') }] : []),
    ...(dur ? [{ icon: 'clock', h: L(`Duration ${dur}`, `المدة ${dur}`), p: tour.options.some((o) => o.times?.length) ? L('Check availability to see starting times', 'شوف المواعيد المتاحة عشان تعرف وقت البداية') : undefined }] : []),
    ...(tour.guide_langs.length ? [{ icon: 'guide', h: L('Live tour guide', 'مرشد سياحي معاك'), p: langs(tour.guide_langs) }] : []),
    ...(tour.audio_langs.length ? [{ icon: 'audio', h: L('Audio guide', 'دليل صوتي'), p: langs(tour.audio_langs) }] : []),
    ...(tour.pickup ? [{ icon: 'car', h: L('Pickup included', 'التوصيل من المكان متضمّن'), p: t(tour.pickup_text, lang) || undefined }] : []),
    ...(tour.wheelchair ? [{ icon: 'wheelchair', h: L('Wheelchair accessible', 'مناسب للكراسي المتحركة') }] : []),
    ...(tour.group_type === 'private' ? [{ icon: 'users', h: L('Private group', 'جروب خاص'), p: L('Only your group will take part', 'جروبك بس هو اللي هيشارك') }]
      : tour.group_type === 'small' ? [{ icon: 'users', h: L('Small group', 'جروب صغير'), p: L(`Limited to ${tour.group_max} participants`, `بحد أقصى ${tour.group_max} أفراد`) }] : []),
  ];
  const slots = await tourSlots(tour, 90);
  const methods = tour.pay_methods.filter((m) => m !== 'paymob' || paymobEnabled(tour.currency));
  const sub = [['guide', L('Guide', 'المرشد')], ['organization', L('Organization', 'التنظيم')], ['value', L('Value for money', 'القيمة مقابل السعر')], ['service', L('Service', 'الخدمة')]] as const;

  return (
    <div className="vl-page min-h-screen flex flex-col">
      <ClaudeHeader lang={lang} />
      <main id="main" className="flex-1 tr">
        <div className="wrap">
          <nav className="tr-crumbs" aria-label={L('Breadcrumb', 'مسار الصفحة')}>
            <a href={`/${lang}`}>{L('Home', 'الرئيسية')}</a><span aria-hidden>›</span><a href={`/${lang}/tours`}>{L('Tours', 'الجولات')}</a><span aria-hidden>›</span><span>{t(tour.title, lang)}</span>
          </nav>
          <header className="tr-head">
            {tour.badges.length > 0 && <div className="tr-badges">{tour.badges.map((b) => <span key={b} className={`tr-badge tr-badge-${b}`}>{t(BADGES[b], lang)}</span>)}</div>}
            {t(tour.category, lang) && <p className="tr-cat">{t(tour.category, lang)}</p>}
            <h1>{t(tour.title, lang)}</h1>
            <div className="tr-meta">
              {st.count > 0 ? <a href="#reviews" className="tr-rate"><Stars value={st.avg!} /> <b>{fmtStars(st.avg!)}</b> <span>({st.count} {L(st.count === 1 ? 'review' : 'reviews', 'تقييم')})</span></a> : <span className="tr-new">{L('New on Villa Layla', 'جديد في فيلا ليلى')}</span>}
              {tour.provider && <span>{L('Activity provider:', 'مقدّم النشاط:')} <b>{tour.provider}</b></span>}
            </div>
          </header>
          <TourGallery photos={photos} title={t(tour.title, lang)} ar={ar} />

          <div className="tr-grid">
            <div className="tr-main">
              {t(tour.summary, lang) && <p className="tr-lead">{t(tour.summary, lang)}</p>}

              {about.length > 0 && (
                <section className="tr-sec" aria-labelledby="h-about">
                  <h2 id="h-about">{L('About this activity', 'عن النشاط ده')}</h2>
                  <ul className="tr-about">{about.map((a) => <li key={a.h}><I name={a.icon} /><div><b>{a.h}</b>{a.p && <span>{a.p}</span>}</div></li>)}</ul>
                </section>
              )}

              {highlights.length > 0 && (
                <section className="tr-sec" aria-labelledby="h-hl">
                  <h2 id="h-hl">{L('Highlights', 'أهم حاجات')}</h2>
                  <ul className="tr-dots">{highlights.map((h) => <li key={h}>{h}</li>)}</ul>
                </section>
              )}

              {desc && (
                <section className="tr-sec" aria-labelledby="h-desc">
                  <h2 id="h-desc">{L('Full description', 'الوصف الكامل')}</h2>
                  <ReadMore more={L('Read more', 'اقرا أكتر')} less={L('Show less', 'اعرض أقل')}>
                    {aboutParts(desc).map((p, i) => p.kind === 'ul' ? <ul key={i} className="tr-dots">{p.items.map((x, k) => <li key={k}>{rich(x.text)}</li>)}</ul>
                      : p.kind === 'h' ? <h3 key={i}>{rich(p.text)}</h3> : p.kind === 'big' ? <p key={i} className="tr-big">{rich(p.text)}</p> : p.kind === 'p' ? <p key={i}>{rich(p.text)}</p> : null)}
                  </ReadMore>
                </section>
              )}

              {(inc.length > 0 || exc.length > 0) && (
                <section className="tr-sec" aria-labelledby="h-inc">
                  <h2 id="h-inc">{L('Includes', 'السعر بيشمل')}</h2>
                  <ul className="tr-inc">
                    {inc.map((x) => <li key={'i' + x} className="yes"><I name="check" /><span>{x}</span></li>)}
                    {exc.map((x) => <li key={'e' + x} className="no"><I name="x" /><span>{x}</span></li>)}
                  </ul>
                </section>
              )}

              {tour.itinerary.length > 0 && (
                <section className="tr-sec" aria-labelledby="h-it">
                  <h2 id="h-it">{L('Itinerary', 'خط السير')}</h2>
                  <ol className="tr-itin">
                    {tour.itinerary.map((s, i) => (
                      <li key={i} className={`k-${s.kind}`}>
                        <span className="tr-itin-dot" aria-hidden>{s.kind === 'stop' ? i + (tour.itinerary[0]?.kind === 'start' ? 0 : 1) : <I name={s.kind === 'start' ? 'pin' : 'flag'} />}</span>
                        <details open={i < 3}>
                          <summary>
                            <small>{s.kind === 'start' ? L('Starting location', 'نقطة البداية') : s.kind === 'end' ? L('End location', 'نقطة النهاية') : L('Stop', 'محطة')}</small>
                            <b>{t(s.name, lang)}</b>
                            {s.kind === 'stop' && (s.minutes || s.admission) ? <span className="tr-itin-meta">{s.minutes ? (s.minutes >= 60 ? L(`${fmtStars(s.minutes / 60)} hours`, `${fmtStars(s.minutes / 60)} ساعة`) : L(`${s.minutes} minutes`, `${s.minutes} دقيقة`)) : ''}{s.minutes && s.admission ? ' · ' : ''}{s.admission === 'included' ? L('Admission ticket included', 'تذكرة الدخول متضمّنة') : s.admission === 'free' ? L('Admission ticket free', 'الدخول مجاني') : s.admission === 'extra' ? L('Admission ticket not included', 'تذكرة الدخول مش متضمّنة') : ''}</span> : null}
                          </summary>
                          {t(s.text, lang) && <p>{t(s.text, lang)}</p>}
                        </details>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              <section className="tr-sec" aria-labelledby="h-meet">
                <h2 id="h-meet">{L('Meeting point', 'مكان التجمّع')}</h2>
                <p className="tr-meet"><I name="pin" /><span>{meetText}</span></p>
                <div className="tr-map"><iframe src={`https://www.google.com/maps?q=${encodeURIComponent(mapQ)}&z=15&output=embed`} title={L('Map', 'الخريطة')} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /></div>
                <a className="tr-link" href={mapLink} target="_blank" rel="noopener noreferrer">{L('Open in Google Maps', 'افتح على خرائط جوجل')} ↗</a>
              </section>

              {info.length > 0 && (
                <section className="tr-sec" aria-labelledby="h-info">
                  <h2 id="h-info">{L('Important information', 'معلومات مهمة')}</h2>
                  <div className="tr-info">{info.map((g) => (
                    <div key={g.h}><h3><I name={g.icon} />{g.h}</h3><ul className="tr-dots">{g.items.map((x) => <li key={x}>{x}</li>)}</ul></div>))}</div>
                </section>
              )}

              <section className="tr-sec" id="reviews" aria-labelledby="h-rev">
                <h2 id="h-rev">{L('Customer reviews', 'تقييمات الضيوف')}</h2>
                {st.count === 0 ? <p className="tr-muted">{L('No reviews yet. Guests who take this tour can review it from their booking.', 'لسه مفيش تقييمات. اللي بيحجز الجولة بيقدر يقيّمها من صفحة حجزه بعد ما يروحها.')}</p> : (
                  <>
                    <div className="tr-rev-top">
                      <div className="tr-rev-score"><b>{fmtStars(st.avg!)}</b><span>/5</span><Stars value={st.avg!} size={18} /><small>{st.count} {L(st.count === 1 ? 'review' : 'reviews', 'تقييم')}</small></div>
                      <div className="tr-rev-bars">{[5, 4, 3, 2, 1].map((n) => (
                        <div key={n}><span>{n} ★</span><i><em style={{ width: `${(st.stars[n] / st.count) * 100}%` }} /></i><span>{st.stars[n]}</span></div>))}</div>
                      <div className="tr-rev-sub">{sub.filter(([k]) => st[k] != null).map(([k, h]) => (
                        <div key={k}><span>{h}</span><i><em style={{ width: `${(Number(st[k]) / 5) * 100}%` }} /></i><b>{fmtStars(Number(st[k]))}</b></div>))}</div>
                    </div>
                    <ul className="tr-revs">{reviews.map((r: any) => (
                      <li key={r.id}>
                        <div className="tr-rev-h"><span className="tr-av" aria-hidden>{String(r.author).slice(0, 1).toUpperCase()}</span>
                          <div><b>{r.author}</b>{r.country ? <span> · {r.country}</span> : null}<small>{new Date(r.visited_on || r.created_at).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' })}{r.source === 'guest' ? ` · ${L('Verified booking', 'حجز مؤكَّد')}` : ''}</small></div>
                          <Stars value={r.rating} size={14} /></div>
                        {r.body && <p>{r.body}</p>}
                        {r.source === 'imported' && <a className="tr-src" href={r.source_url} target="_blank" rel="noopener noreferrer nofollow">{L(`Review from ${r.source_name}`, `تقييم من ${r.source_name}`)} ↗</a>}
                      </li>))}</ul>
                  </>
                )}
              </section>

              {tour.faqs.length > 0 && (
                <section className="tr-sec" aria-labelledby="h-faq">
                  <h2 id="h-faq">{L('Frequently asked questions', 'أسئلة بتتكرر')}</h2>
                  <div className="tr-faq">{tour.faqs.map((f, i) => <details key={i}><summary>{t(f.q, lang)}</summary><p>{t(f.a, lang)}</p></details>)}</div>
                </section>
              )}
            </div>

            <aside className="tr-side" id="book" aria-label={L('Book this tour', 'احجز الجولة')}>
              {from == null ? (
                <div className="tb">
                  <h3>{L('Book this tour', 'احجز الجولة دي')}</h3>
                  <p className="tb-fine">{L('Message us on WhatsApp with your date and how many people, and we’ll confirm the price and the time.', 'ابعتلنا على واتساب اليوم وعدد الأفراد، وهنأكدلك السعر والميعاد.')}</p>
                  <a className="btn btn-wa" href={`https://wa.me/201040551515?text=${encodeURIComponent(`${L('I’d like to book', 'عايز أحجز')}: ${t(tour.title, 'en')}`)}`} target="_blank" rel="noopener noreferrer">{L('Ask on WhatsApp', 'اسأل على واتساب')}</a>
                </div>
              ) : <TourBooker
                ar={ar} lang={lang} slug={tour.slug} currency={tour.currency}
                fromLabel={from != null ? price(from) : null}
                cats={tour.age_categories} min={tour.min_people} max={tour.max_people}
                options={tour.options.filter((o) => !o.hidden).map((o) => ({ key: o.key, name: t(o.name, lang), text: t(o.text, lang), duration: t(o.duration, lang), times: o.times ?? [], weekdays: o.weekdays, prices: o.prices }))}
                slots={slots} methods={methods} reserveLater={tour.reserve_later} freeCancel={tour.free_cancel ? cancelText : null}
              />}
            </aside>
          </div>
        </div>
      </main>
      <ClaudeFooter lang={lang} />
      <ClaudeFabs lang={lang} />
    </div>
  );
}
