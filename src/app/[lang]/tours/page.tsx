import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isSiteLang } from '@/i18n/site';
import { ClaudeHeader, ClaudeFooter, ClaudeFabs } from '@/components/claude-shell';
import { listTours, allReviewStats, fromPrice, durationLabel, t, BADGES } from '@/services/tours';
import { showPrice } from '@/lib/display-currency';
import { visitorPriceView } from '@/services/visitor-currency';
import './tours.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return lang === 'ar'
    ? { title: 'جولات ورحلات يومية من القاهرة · فيلا ليلى', description: 'الأهرامات، الصحراء البيضاء، إسكندرية وأكتر، بتنظيم فيلا ليلى.' }
    : { title: 'Tours & day trips from Cairo · Villa Layla', description: 'The Pyramids, the White Desert, Alexandria and more, run by Villa Layla.' };
}

/** All tours as cards (photo, badge, category, title, duration, rating, «From» price). */
export default async function ToursPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isSiteLang(lang)) notFound();
  const ar = lang === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const [tours, stats, view] = await Promise.all([listTours({ active: true }), allReviewStats(), visitorPriceView().catch(() => null)]);
  return (
    <div className="vl-page min-h-screen flex flex-col">
      <ClaudeHeader lang={lang} />
      <main id="main" className="flex-1 tr">
        <section className="trl-hero"><div className="wrap">
          <span className="kicker">{L('From Villa Layla', 'من فيلا ليلى')}</span>
          <h1>{L('Tours & day trips', 'جولات ورحلات')}</h1>
          <p>{L('Small groups, local guides and pickup from the villa. Book online and pay by InstaPay or at reception.', 'جروبات صغيرة ومرشدين من البلد وتوصيل من الفيلا. احجز أونلاين وادفع إنستاباي أو في الريسبشن.')}</p>
        </div></section>
        <div className="wrap">
          {tours.length === 0 ? <p className="tr-muted" style={{ paddingTop: 32 }}>{L('New tours are coming soon.', 'جولات جديدة قريب.')}</p> : (
            <div className="trl-grid">
              {tours.map((x) => {
                const from = fromPrice(x), st = stats[x.id], dur = durationLabel(x, lang);
                return (
                  <a key={x.id} href={`/${lang}/tours/${x.slug}`} className="trl-card">
                    <div className="trl-img">{x.cover ? <img src={x.cover} alt="" loading="lazy" /> : null}{x.badges[0] && <span className={`tr-badge tr-badge-${x.badges[0]}`}>{t(BADGES[x.badges[0]], lang)}</span>}</div>
                    <div className="trl-body">
                      {t(x.category, lang) && <span className="tr-cat">{t(x.category, lang)}</span>}
                      <h2>{t(x.title, lang)}</h2>
                      <div className="trl-facts">{dur && <span>{dur}</span>}{x.pickup && <span>· {L('Pickup', 'توصيل')}</span>}{x.group_type === 'small' && <span>· {L('Small group', 'جروب صغير')}</span>}{x.group_type === 'private' && <span>· {L('Private', 'خاصة')}</span>}{x.free_cancel && <span>· {L('Free cancellation', 'إلغاء مجاني')}</span>}</div>
                      <div className="trl-foot">
                        {st ? <span className="tr-rate"><span className="tr-stars" style={{ ['--v' as string]: `${(st.avg / 5) * 100}%` }} aria-hidden><span>★★★★★</span><span className="tr-stars-on">★★★★★</span></span> <b>{Math.round(st.avg * 10) / 10}</b> ({st.count})</span> : <span className="tr-new">{L('New', 'جديد')}</span>}
                        {from != null && <span className="trl-price"><small>{L('From', 'تبدأ من')}</small><b dir="ltr">{view ? showPrice(from, x.currency, view, lang) : `${x.currency} ${from / 100}`}</b></span>}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <ClaudeFooter lang={lang} />
      <ClaudeFabs lang={lang} />
    </div>
  );
}
