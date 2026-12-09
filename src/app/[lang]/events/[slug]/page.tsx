import React from 'react';
import { notFound } from 'next/navigation';
import { todayLocal } from '@/lib/dates';
import { WeekMenuCard } from './week-menu';
import type { Metadata } from 'next';
import { isSiteLang } from '@/i18n/site';
import { ClaudeHeader, ClaudeFooter, ClaudeFabs } from '@/components/claude-shell';
import { getPublicEvent, seatsLeft, tr, eventMedia, listPublicEvents, guestModeOf, guestUnitCents, communityModeOf, communityUnitCents } from '@/services/events';
import { guestPriceText } from '@/services/event-view';
import { getWallets } from '@/services/wallets';
import { toEmbed } from '@/content/videos';
import { PhotoStrip } from '../../../c/[slug]/photo-strip';
import { MealGallery } from './meal-gallery';
import { HeroMedia } from './hero-media';
import { whenLabel } from '@/services/event-view';
import { showPrice } from '@/lib/display-currency';
import { visitorPriceView } from '@/services/visitor-currency';
import { scheduleLabel, timeLabel, dateLabel } from '@/lib/event-dates';
import { EventBooker } from './event-booker';
import { weeklyMenu, breakfastPair, mealDayStatus, dayKey } from '@/services/weekly-menu';
import { BreakfastPair } from './breakfast-pair';
import { StoryStrip, type Story } from './story-strip';
import { EventAbout } from './event-about';
import { communityLink } from '@/services/settings';
import { WaGroup } from '@/components/wa-group';
import { ogImages, eventShareImage } from '@/lib/og';
import { visibleOptions } from '@/services/events';
import { communityPriceText } from '@/services/event-view';
import { currentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { toEventCard } from '@/services/event-view';
import { EventsSection } from '@/components/events-section';

export const dynamic = 'force-dynamic';

const MAP_URL = 'https://maps.app.goo.gl/H7YGjCVT7nshDExj9';


export async function generateMetadata({ params }: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const { lang, slug } = await params;
  const ev = await getPublicEvent(slug).catch(() => null);
  if (!ev) return { title: 'Event' };
  return { title: tr(ev.title, lang), description: tr(ev.summary, lang), openGraph: { title: tr(ev.title, lang), description: tr(ev.summary, lang), type: 'website', images: ogImages(await eventShareImage(ev), tr(ev.title, lang)) }, twitter: { card: 'summary_large_image' } };
}

const ERR: Record<string, { en: string; ar: string }> = {
  'invalid_input:attendees': { en: 'Write the name and phone of every person coming with you.', ar: 'اكتب اسم ورقم موبايل كل فرد جاي معاك.' },
  'invalid_input:pwyw': { en: 'Write how much you would like to pay for the tickets.', ar: 'اكتب المبلغ اللي حابب تدفعه للتذاكر.' },
  'invalid_input:dinner_off': { en: 'Dinner isn’t available on that day. Untick dinner or pick another day.', ar: 'العشا مش متاح في اليوم ده. شيل العشا أو اختار يوم تاني.' },
  'invalid_input:meal_off': { en: 'That meal isn’t available on that day. Pick another meal or another day.', ar: 'الوجبة دي مش متاحة في اليوم ده. اختار وجبة تانية أو يوم تاني.' },
  'invalid_input:addon_date': { en: 'The extra event isn’t on that day. Pick another day or untick it.', ar: 'الإيفنت الإضافي مش موجود في اليوم ده. اختار يوم تاني أو شيله.' },
  'no_availability:addon': { en: 'There aren’t enough places left in the extra event on that day.', ar: 'الإيفنت الإضافي مفيهوش أماكن كفاية في اليوم ده.' },
  no_availability: { en: 'Sorry, there aren’t enough places left on that date. Pick another date or fewer tickets.', ar: 'عذرًا، الأماكن المتبقية في هذا اليوم لا تكفي. اختر يومًا آخر أو عددًا أقل.' },
  invalid_dates: { en: 'That date is no longer available. Please pick another one.', ar: 'هذا اليوم لم يعد متاحًا. اختر يومًا آخر.' },
  'invalid_input:stay_reference': { en: 'We couldn’t find a stay with that booking reference on this date. Check it, or book at the regular price.', ar: 'لم نجد حجز إقامة بهذا الرقم في هذا اليوم. راجع الرقم أو احجز بالسعر العادي.' },
  'invalid_input:option': { en: 'Please choose an option.', ar: 'من فضلك اختر نوعًا.' },
  'invalid_input:pay_method': { en: 'That payment method isn’t available right now. Choose another one.', ar: 'طريقة الدفع هذه غير متاحة الآن. اختر طريقة أخرى.' },
  pwyw: { en: 'Write how much you want to pay for the tickets (a number, 0 or more).', ar: 'اكتب المبلغ اللي حابب تدفعه للتذاكر (رقم، صفر أو أكتر).' },
  invalid_input: { en: 'Please check your details and try again.', ar: 'راجع بياناتك وحاول مرة أخرى.' },
  rate_limit: { en: 'Too many attempts. Please wait a few minutes and try again.', ar: 'محاولات كثيرة. انتظر دقائق وحاول مرة أخرى.' },
  generic: { en: 'Something went wrong. Please try again or message us on WhatsApp.', ar: 'حدث خطأ. حاول مرة أخرى أو راسلنا على واتساب.' },
};

export default async function EventPage({ params, searchParams }: { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang, slug } = await params;
  if (!isSiteLang(lang)) notFound();
  const sp = await searchParams;
  // ?preview=1: staff can see an event that is hidden from the website (booking stays off until it is shown).
  const staff = sp.preview ? await currentUser() : null;
  const preview = !!staff && can(staff.role, 'events.manage');
  const ev = await getPublicEvent(slug, preview);
  if (!ev) notFound();
  const isAr = lang === 'ar';
  const groupLink = ev.whatsapp_group || (await communityLink());
  const view = await visitorPriceView();
  const hiddenPreview = preview && !ev.active;
  const vMode = ev.price_mode === 'free' || ev.price_mode === 'pwyw' ? ev.price_mode : 'fixed';
  const visitorPrice = (cents: number) => vMode === 'free' ? (isAr ? 'مجانًا' : 'Free') : vMode === 'pwyw' ? (isAr ? 'ادفع اللي تحبه' : 'Pay what you want') : showPrice(cents, ev.currency, view, lang);
  const priceNote = (isAr ? ev.price_note?.ar || ev.price_note?.en : ev.price_note?.en || ev.price_note?.ar) || '';
  const ticketLink = ev.signup_mode === 'link' && ev.signup_url ? ev.signup_url : null;
  const pi = ev.partner_instapay ?? {};
  const L = (o: { en: string; ar: string }) => (isAr ? o.ar : o.en);
  const [left, media, wallets] = await Promise.all([seatsLeft(ev), eventMedia(ev.id), getWallets()]);
  const meals = media.filter((m) => m.kind === 'meal');
  const hero = media.filter((m) => m.kind === 'hero');
  const heroVideo = hero.find((m) => m.mime?.startsWith('video/'))?.src ?? null;
  const heroPhotos = hero.filter((m) => !m.mime?.startsWith('video/')).map((m) => m.src);
  const videos = media.filter((m) => m.kind === 'video').map((m) => ({ ...m, embed: m.external ? toEmbed(m.src) : null }));
  // Stories (9:16): the event's videos; a YouTube / Instagram link plays inside the story frame. (Meal photos are not stories.)
  const stories: Story[] = [
    ...videos.flatMap((v): Story[] => !v.external || v.embed?.kind === 'mp4' ? [{ id: v.id, type: 'video', src: v.embed?.src ?? v.src }]
      : v.embed ? [{ id: v.id, type: 'embed', src: v.embed.src }] : []),
  ];
  const dates = ev.dates.slice(0, 14).map((d) => {
    const when = whenLabel(d, lang);
    const weekday = dateLabel(d, lang, { weekday: 'long' });
    const isNear = when !== dateLabel(d, lang); // Today / Tomorrow
    return { date: d, label: isNear ? when : weekday, sub: isNear ? `${weekday} · ${dateLabel(d, lang, { day: 'numeric', month: 'long' })}` : dateLabel(d, lang, { day: 'numeric', month: 'long' }), left: left[d] };
  });
  const initialDate = sp.date && dates.some((d) => d.date === sp.date && d.left !== 0) ? sp.date : dates.find((d) => d.left !== 0)?.date ?? '';
  // The weekly menu: for the dinner add-on, and for a dinner event that shows its food photos.
  // Which weekly menu: set on the event, else dinner when it has the dinner add-on or meal photos.
  const isDinnerEvent = /dinner|عشاء|dining/i.test(`${ev.slug} ${tr(ev.title, 'en')} ${tr(ev.title, 'ar')}`);
  const isBreakfastEvent = /breakfast|فطار|فطور/i.test(`${ev.slug} ${tr(ev.title, 'en')} ${tr(ev.title, 'ar')}`);
  const menuKind = ev.menu_kind ?? (ev.dinner_cents || meals.length || isDinnerEvent ? 'dinner' : isBreakfastEvent ? 'breakfast' : 'none');
  // Breakfast: the same two meals every day, shown side by side (no week view).
  // A breakfast hidden in the booking choices is not shown on the page either. With as many choices as breakfasts,
  // the 1st choice is «Breakfast 1» of the weekly menu and the 2nd is «Breakfast 2»; otherwise matched by name.
  // A breakfast event added the same day (e.g. Pool Day + Poolside Breakfast): its breakfast cards are shown here,
  // with its own prices, and clicking one adds that breakfast to the booking.
  const isBfRow = (x: { slug: string; title: any }) => /breakfast|فطار|فطور/i.test(`${x.slug} ${tr(x.title, 'en')} ${tr(x.title, 'ar')}`);
  const addonRows = (ev.addon_event_ids ?? []).length ? (await listPublicEvents()).filter((x) => (ev.addon_event_ids ?? []).includes(x.id)) : [];
  const bfAddonRow = !isBreakfastEvent ? addonRows.find(isBfRow) ?? null : null;
  const allOpts = bfAddonRow ? bfAddonRow.options ?? [] : ev.options ?? [];
  const pairAll = (bfAddonRow || menuKind === 'breakfast' || isBreakfastEvent) ? await breakfastPair() : [];
  const word = (s: string) => (s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((w) => !/^(breakfast|فطور|فطار|meal|وجبة)$/.test(w));
  const hiddenNames = allOpts.filter((o) => o.hidden).map((o) => `${o.en} ${o.ar}`.toLowerCase());
  const breakfasts = pairAll.filter((m: any, i: number) => allOpts.length === pairAll.length
    ? !allOpts[i]?.hidden
    : !hiddenNames.some((h) => word(`${m.title?.en ?? ''} ${m.title?.ar ?? ''}`).some((w) => h.includes(w))));
  const visOpts = allOpts.filter((o) => !o.hidden);
  const breakfastKeys = breakfasts.map((m: any, i: number) => {
    if (allOpts.length === pairAll.length) return allOpts[pairAll.indexOf(m)]?.key ?? visOpts[i]?.key ?? '';
    const w = word(`${m.title?.en ?? ''} ${m.title?.ar ?? ''}`);
    return visOpts.find((o) => w.some((x) => `${o.en} ${o.ar}`.toLowerCase().includes(x)))?.key ?? visOpts[i]?.key ?? '';
  });
  // For dinner (either event itself or dinner add-on): always load weeklyMenu('dinner')
  const dinnerMenu = (ev.dinner_cents || menuKind === 'dinner' || isDinnerEvent) ? await weeklyMenu('dinner') : {};
  const menu = menuKind === 'dinner' || isDinnerEvent ? dinnerMenu : (menuKind === 'none' || menuKind === 'breakfast' ? {} : await weeklyMenu(menuKind));
  // Other events that can be added the same day (only the dates they happen on, with seats left).
  const addons = await Promise.all(addonRows.map(async (a) => {
    const l = await seatsLeft(a);
    return {
      id: a.id, title: tr(a.title, lang), summary: tr(a.summary, lang), image: a.image, priceCents: Number(a.price_cents), guestMode: guestModeOf(a), guestPriceCents: guestUnitCents(a) ?? (a.guest_price_cents == null ? null : Number(a.guest_price_cents)),
      time: `${timeLabel(a.start_time, lang)} – ${timeLabel(a.end_time, lang)}`,
      options: (a.options ?? []).filter((o: any) => !o.hidden).map((o: any) => ({ key: o.key, label: isAr ? o.ar || o.en : o.en || o.ar })),
      left: Object.fromEntries(a.dates.slice(0, 30).map((d) => [d, a.capacity == null ? null : l[d] ?? 0])),
      // When it runs, so the form can say «only on Mondays» on other days.
      when: scheduleLabel(a, lang, (d) => dateLabel(d, lang)), next: a.dates[0] ? dateLabel(a.dates[0], lang) : null, href: `/${lang}/events/${a.slug}`,
    };
  }));
  const linkedCards = addonRows.map((a) => toEventCard(a, lang, view));
  // Meals switched off on a given date (Dashboard → Weekly menu → Day by day): hidden or «not available».
  const dayStatus = ev.dates.length ? await mealDayStatus(ev.dates[0], ev.dates[ev.dates.length - 1]) : {};
  const bfEvent = menuKind === 'breakfast' || isBreakfastEvent;
  const mealDays = Object.fromEntries(ev.dates.slice(0, 60).map((d) => {
    const dn = dayStatus[dayKey(d, 'dinner')];
    const opts = Object.fromEntries(bfEvent ? (ev.options ?? []).map((o, i) => [o.key, i < 2 ? dayStatus[dayKey(d, 'breakfast', i)] : undefined]).filter(([, v]) => v) : []);
    return [d, { ...(dn ? { dinner: dn } : {}), ...(Object.keys(opts).length ? { opts } : {}) }];
  }).filter(([, v]) => Object.keys(v as object).length));
  // Breakfast cards: which of their choices are not available on each date (empty plate, can't be chosen).
  const bfNa: Record<string, string[]> = Object.fromEntries(ev.dates.slice(0, 60).map((d) => [d, breakfastKeys.filter((k) => {
    const slot = allOpts.findIndex((o) => o.key === k);
    return slot >= 0 && slot < 2 && !!dayStatus[dayKey(d, 'breakfast', slot)];
  })]).filter(([, v]) => (v as string[]).length));
  const dinnerDays = Object.fromEntries(ev.dates.slice(0, 60).map((d) => [d, dayStatus[dayKey(d, 'dinner')]]).filter(([, v]) => v));
  const hasMenu = Object.values(menu).some(Boolean);
  // Meals of the night (set in the editor, like collab pages). A meal picked from the weekly menu follows the menu.
  const nightMenus = (ev.meals ?? []).some((m) => m.from) ? { dinner: await weeklyMenu('dinner'), breakfast: await weeklyMenu('breakfast') } : null;
  const tl = (o: { ar?: string; en?: string } | undefined) => (isAr ? o?.ar || o?.en : o?.en || o?.ar) || '';
  const nightMeals = (ev.meals ?? []).map((m) => {
    const pk = m.from ? /^(dinner|breakfast):([0-6])$/.exec(m.from) : null;
    const d = pk && nightMenus ? nightMenus[pk[1] as 'dinner' | 'breakfast'][Number(pk[2])] : null;
    if (!d || !(d.title.ar || d.title.en)) return m;
    const pts = (x: 'ar' | 'en') => (d.description[x] || d.dishes.map((y) => y[x] || '').filter(Boolean).join('\n')).split(/\r?\n/).map((l) => l.trim().replace(/^[-•*·]\s*/, '')).filter(Boolean).slice(0, 6).join('\n');
    return { ...m, title: d.title, points: { ar: pts('ar'), en: pts('en') }, img: d.img ?? m.img };
  }).filter((m) => tl(m.title));
  const errMsg = sp.error ? L(ERR[sp.error] ?? ERR[sp.error.split(':')[0]] ?? ERR.generic) : null;
  const schedule = scheduleLabel(ev, lang, (d) => dateLabel(d, lang, { weekday: 'long', day: 'numeric', month: 'long' }));
  const time = `${timeLabel(ev.start_time, lang)} – ${timeLabel(ev.end_time, lang)}`;
  // Price for villa guests (free / pay what you want / a % off / a fixed price), shown in the price box.
  const guestNote = guestPriceText(ev, lang, view);
  // Address and map: the event's own, else the villa's.
  const address = (isAr ? ev.address?.ar || ev.address?.en : ev.address?.en || ev.address?.ar) || (isAr ? 'فيلا ليلى، ٢٠ شارع صفية زغلول، السيدة زينب' : 'Villa Layla, 20 Safiya Zaghloul St, El Sayeda Zeinab');
  const mapUrl = ev.map_url || (ev.address?.en || ev.address?.ar ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.address?.en || ev.address?.ar || '')}` : MAP_URL);
  const coords = ev.map_url?.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ?? ev.map_url?.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  const mapQuery = coords ? `${coords[1]},${coords[2]}` : ev.address?.en || ev.address?.ar || 'Villa Layla Hostel, 20 Safiya Zaghloul St, El Sayeda Zeinab, Cairo';
  const wa = `https://wa.me/201040551515?text=${encodeURIComponent((isAr ? 'أريد حجز: ' : 'I’d like to book: ') + tr(ev.title, 'en') + ' — Villa Layla')}`;

  return (
    <div className="vl-page min-h-screen flex flex-col">
      <ClaudeHeader lang={lang} />
      <main id="main" className="flex-1" style={ev.accent ? ({ '--color-gold': ev.accent, '--color-gold-hover': ev.accent, '--color-gold-light': `color-mix(in srgb, ${ev.accent} 55%, white)` } as React.CSSProperties) : undefined}>
        {hiddenPreview && <p className="evd-preview" role="status">{isAr ? 'معاينة: الفعالية دي مخفية من الموقع ومحدش يقدر يحجزها لحد ما تظهرها من الداشبورد' : 'Preview: this event is hidden from the website. Nobody can book it until you show it in the dashboard.'}</p>}
        <section className={`evd-hero${(ev.partners ?? []).length ? ' cbx-hero' : ''}`}>
          {/* Top of the page: the video cover, else the inside cover, else the page's top photos, else the outside cover. */}
          <HeroMedia video={ev.cover_video || heroVideo} photos={ev.inner_cover ? [ev.inner_cover] : heroPhotos} cover={ev.image} />
          <div className="wrap evd-hero-in">
            <a href={`/${lang}#events`} className="evd-back">{isAr ? '→ كل الفعاليات' : '← All events'}</a>
            {!(ev.partners ?? []).length && <span className="kicker">{isAr ? 'فعالية في فيلا ليلى' : 'At Villa Layla'}</span>}
            {(ev.partners ?? []).length > 0 && (
              // An event with partners: the collab header. Each logo with its name under it, both open that side's Instagram.
              <div className={`cbx-logos ${ev.partners!.length > 1 ? 'many' : ''}`} aria-label={isAr ? 'بالتعاون مع' : 'Made with'}>
                <a className="cbx-brand" href="https://instagram.com/villalaylacairo" target="_blank" rel="noopener noreferrer" aria-label="Villa Layla — Instagram">
                  <span className="cbx-logo"><img src="/assets/logo-240.webp" alt="" /><i className="cbx-ig" aria-hidden /></span>
                  <span className="cbx-name">Villa Layla</span>
                </a>
                {ev.partners!.map((p, i) => {
                  const inner = (
                    <>
                      <span className="cbx-logo">{p.logo ? <img src={p.logo} alt="" /> : <b>{p.name.slice(0, 2)}</b>}{p.link && <i className="cbx-ig" aria-hidden />}</span>
                      <span className="cbx-name">{p.name}</span>
                    </>
                  );
                  return (
                    <React.Fragment key={i}>
                      <span className="cbx-amp" aria-hidden>&amp;</span>
                      {p.link
                        ? <a className="cbx-brand" href={p.link} target="_blank" rel="noopener noreferrer" aria-label={`${p.name} — Instagram`}>{inner}</a>
                        : <div className="cbx-brand">{inner}</div>}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
            <h1>{tr(ev.title, lang)}</h1>
            <p>{tr(ev.summary, lang)}</p>
          </div>
        </section>

        <div className="wrap evd-grid">
          <div className="evd-info">
            <dl className="evd-facts">
              <div><dt>{isAr ? 'المواعيد' : 'When'}</dt><dd>{schedule}</dd></div>
              <div><dt>{isAr ? 'الوقت' : 'Time'}</dt><dd dir="ltr">{time}</dd></div>
              <div className="evd-price"><dt>{isAr ? 'السعر' : 'Price'}</dt><dd>
                <span className="evd-pr-row"><b dir="ltr">{visitorPrice(ev.price_cents)}</b> <small>{guestNote ? (isAr ? '/ للزوار من بره' : '/ visitors') : vMode !== 'fixed' ? '' : isAr ? '/ للشخص' : '/ person'}</small></span>
                {guestNote && <span className="evd-pr-row evd-pr-guest"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 10.5 12 3l9 7.5V21H3z" /><path d="M9 21v-6h6v6" /></svg>{isAr ? 'نزلاء فيلا ليلى: ' : 'Villa Layla guests: '}<b>{guestNote}</b></span>}
                {(() => { const cm = communityPriceText(ev, lang, view); return cm ? <span className="evd-pr-row evd-pr-com"><b>{cm.price}</b> <small>/ {cm.name}</small></span> : null; })()}
                {priceNote && <span className="evd-pr-row evd-pr-note">{priceNote}</span>}
              </dd></div>
              <div className="evd-where-row"><dt>{isAr ? 'المكان' : 'Where'}</dt><dd className="evd-where">
                <span>{address}</span>
                <a className="evd-map" href={mapUrl} target="_blank" rel="noopener noreferrer" aria-label={isAr ? 'افتح المكان على خرائط جوجل' : 'Open in Google Maps'} title={isAr ? 'افتح على خرائط جوجل' : 'Open in Google Maps'}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.6" /></svg>
                  <span>{isAr ? 'الخريطة' : 'Map'}</span>
                </a>
              </dd></div>
            </dl>
            {/* The place on a map (from the event's map link when it has coordinates, else its written address). */}
            <div className="evd-mapbox"><iframe src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=16&output=embed`} title={isAr ? 'الخريطة' : 'Map'} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /></div>

            <EventAbout isAr={isAr} text={tr(ev.description, lang) ?? ''} includes={ev.includes.map((x) => tr(x, lang)).filter(Boolean) as string[]} note={tr(ev.note, lang) ?? ''} />
            {ev.regular_video && (() => {
              // A video under the description: an upload, or a YouTube / Instagram link.
              const emb = toEmbed(ev.regular_video);
              return (
                <div className="cb-video-block my-6 aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-md">
                  {emb && emb.kind === 'iframe'
                    ? <iframe src={emb.src} className="h-full w-full border-0" title={tr(ev.title, lang) ?? ''} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                    : <video src={emb ? emb.src : ev.regular_video} controls playsInline preload="metadata" className="h-full w-full object-contain" />}
                </div>
              );
            })()}
            {(ev.photos ?? []).length > 0 && (
              <section className="evd-photos" aria-labelledby="phH">
                <h2 id="phH">{isAr ? 'من أجواء الفعالية' : 'Photos'}</h2>
                <PhotoStrip photos={ev.photos!} ar={isAr} />
              </section>
            )}

            {stories.length > 0 && (
              <>
                <h2>{isAr ? 'ستوري الإيفنت' : 'Stories'}</h2>
                <StoryStrip stories={stories} ar={isAr} title={tr(ev.title, lang) ?? ''} />
              </>
            )}
          </div>

          <div className="evd-side">
          {breakfasts.length > 0 && (
            <BreakfastPair
              ar={isAr}
              meals={breakfasts}
              optionKeys={breakfastKeys}
              naByDate={bfNa}
              initialDate={initialDate}
              addonId={bfAddonRow?.id ?? null}
              priceLabel={bfAddonRow ? showPrice(Number(bfAddonRow.price_cents), bfAddonRow.currency, view, lang) : showPrice(ev.price_cents, ev.currency, view, lang)}
              guestPriceLabel={(() => {
                const src = bfAddonRow ?? ev;
                const g = guestModeOf(src) === 'none' ? null : guestUnitCents(src);
                return g == null ? null : g === 0 ? (isAr ? 'مجانًا' : 'Free') : showPrice(g, src.currency, view, lang);
              })()}
            />
          )}
          {nightMeals.length > 0 && (
            <section className="evd-night-meals" aria-labelledby="nmH">
              <h2 id="nmH">{isAr ? 'المنيو' : 'On the menu'}</h2>
              <div className="cb-meals">
                {nightMeals.map((m, i) => {
                  const pts = tl(m.points).split(/\n+/).filter(Boolean);
                  return (
                    <article key={i} className="cb-meal">
                      {m.img && <img src={m.img} alt={tl(m.title)} loading="lazy" />}
                      <div className="cb-meal-body">
                        <div className="cb-meal-head"><h3>{tl(m.title)}</h3>{m.price_cents ? <span className="cb-meal-price" dir="ltr">{showPrice(m.price_cents, ev.currency, view, lang)}</span> : null}</div>
                        {pts.length > 0 && <ul>{pts.map((p, j) => <li key={j}>{p}</li>)}</ul>}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
          {ev.dinner_cents ? (
            <WeekMenuCard ar={isAr} menu={dinnerMenu} dayStatus={dinnerDays} dates={dates} initialDate={initialDate} today={todayLocal()} priceLabel={showPrice(ev.dinner_cents, ev.currency, view, lang)} />
          ) : (hasMenu || Object.values(dinnerMenu).some(Boolean)) && dates.length ? (
            <WeekMenuCard ar={isAr} menu={dinnerMenu} dayStatus={dinnerDays} dates={dates} initialDate={initialDate} today={todayLocal()} fallback={false} />
          ) : !breakfasts.length && (
            <MealGallery lang={lang} photos={meals.map((m) => ({ id: m.id, src: m.src, caption: m.caption }))} />
          )}
          <aside className="evd-book" id="book" aria-labelledby="bookH">
            <h2 id="bookH">{isAr ? 'احجز تذكرتك' : 'Book your ticket'}</h2>
            {errMsg && <p role="alert" className="form-msg">{errMsg}</p>}
            {hiddenPreview ? (
              <div className="evd-off"><p><b>{isAr ? 'معاينة' : 'Preview'}</b> · {isAr ? 'فورم الحجز بيظهر هنا لما الفعالية تبقى ظاهرة على الموقع.' : 'The booking form shows here once the event is shown on the website.'}</p></div>
            ) : ticketLink ? (
              // Tickets are taken on another site (the partner's form or ticket page).
              <div className="evd-off evd-link">
                <p><b>{isAr ? 'التذاكر من اللينك ده' : 'Tickets are on this link'}</b></p>
                <a className="btn btn-book" href={ticketLink} target="_blank" rel="noopener noreferrer">{isAr ? 'احجز تذكرتك' : 'Get tickets'}</a>
              </div>
            ) : dates.length === 0 ? (
              // The event's dates are over (a one-off that already happened): no form with nothing to pick.
              <div className="evd-off">
                <p><b>{isAr ? 'مفيش مواعيد جاية دلوقتي' : 'No upcoming dates right now'}</b> · {isAr ? 'الفعالية دي خلصت. تابعنا أو اسألنا على واتساب عن الموعد الجاي.' : 'This event has taken place. Follow us or ask on WhatsApp about the next one.'}</p>
                <a className="btn btn-line" href={wa} target="_blank" rel="noopener noreferrer">{isAr ? 'اسأل على واتساب' : 'Ask on WhatsApp'}</a>
              </div>
            ) : dates.every((d) => d.left === 0) ? (
              <div className="evd-off">
                <p><b>{isAr ? 'نفدت التذاكر' : 'Sold out'}</b> · {isAr ? 'كل الأماكن في الأيام القادمة محجوزة. تابعنا للمواعيد الجديدة.' : 'Every place for the coming dates is taken. Follow us for the next dates.'}</p>
                <a className="btn btn-line" href={wa} target="_blank" rel="noopener noreferrer">{isAr ? 'اسأل على واتساب' : 'Ask on WhatsApp'}</a>
              </div>
            ) : ev.methods.length === 0 ? (
              <div className="evd-off">
                <p>{isAr ? 'الحجز أونلاين غير متاح لهذه الفعالية الآن. احجز مكانك على واتساب.' : 'Online booking isn’t open for this event right now. Reserve your place on WhatsApp.'}</p>
                <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer">{isAr ? 'احجز على واتساب' : 'Book on WhatsApp'}</a>
              </div>
            ) : (
              <EventBooker
                questions={(ev.questions ?? []).map((qn) => ({ id: qn.id, label: isAr ? qn.label.ar || qn.label.en : qn.label.en || qn.label.ar, type: qn.type, required: qn.required, options: qn.options.map((o) => ({ value: o.en || o.ar, label: isAr ? o.ar || o.en : o.en || o.ar })) }))}
                visitorMode={vMode}
                instapayTo={pi.address || pi.phone || pi.link ? (pi.name || (ev.partners ?? [])[0]?.name || null) : null}
                hasBreakfastPair={breakfasts.length > 0 && !bfAddonRow}
                pairAddonId={breakfasts.length > 0 && bfAddonRow ? bfAddonRow.id : null}
                pairNa={bfAddonRow ? bfNa : {}}
                mealDays={mealDays}
                lang={lang}
                slug={ev.slug}
                dates={dates}
                initialDate={initialDate}
                options={visibleOptions(ev).map((o) => ({ key: o.key, label: isAr ? o.ar : o.en }))}
                priceCents={ev.price_cents}
                guestPriceCents={guestUnitCents(ev) ?? ev.guest_price_cents}
                guestPct={ev.guest_discount_pct ?? null}
                depositCents={ev.deposit_cents ?? null}
                dinnerCents={ev.dinner_cents ?? null}
                menu={ev.dinner_cents ? dinnerMenu : menu}
                currency={ev.currency}
                view={view}
                guestMode={guestModeOf(ev)}
                communityName={ev.community_name ?? null}
                communityMode={communityModeOf(ev)}
                communityPriceCents={communityUnitCents(ev) ?? ev.community_price_cents}
                communityPct={ev.community_discount_pct ?? null}
                addons={addons}
                methods={ev.methods}
                wallets={{
                  // InstaPay goes to the partner when the event has their details.
                  instapay: pi.address || pi.phone || pi.link
                    ? { address: pi.address || '', phone: pi.phone || '', name: pi.name || '', link: pi.link || '' }
                    : { address: wallets.instapay.address, phone: wallets.instapay.phone, name: wallets.instapay.name, link: wallets.instapay.link },
                  vodafone_cash: { number: wallets.vodafone_cash.number, name: wallets.vodafone_cash.name },
                }}
              />
            )}
          </aside>
          {groupLink && <WaGroup href={groupLink} lang={lang} kind={ev.whatsapp_group ? 'event' : 'community'} />}
          </div>
        </div>
        {/* Events linked to this one in the dashboard («Add another event the same day»): always shown here with their
            own days, and offered on the booking form on the days both happen. */}
        {linkedCards.length > 0 && (
          <EventsSection lang={lang} id="combine" slider events={linkedCards}
            head={{ kicker: L({ en: 'Combine it', ar: 'كمّلها' }), title: L({ en: 'Goes well with', ar: 'يتعمل معاه' }), intro: L({ en: 'Book them together on the days both happen, or on their own day.', ar: 'احجزهم مع بعض في الأيام اللي الاتنين فيها، أو كل واحد في يومه.' }) }} />
        )}
      </main>
      <ClaudeFooter lang={lang} />
      <ClaudeFabs lang={lang} />
    </div>
  );
}
