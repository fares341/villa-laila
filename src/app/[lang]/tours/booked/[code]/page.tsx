import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isSiteLang } from '@/i18n/site';
import { ClaudeHeader, ClaudeFooter, ClaudeFabs } from '@/components/claude-shell';
import { getTourBooking, t } from '@/services/tours';
import { getWallets } from '@/services/wallets';
import { q } from '@/lib/db';
import { ProofUpload, ReviewForm, CopyLine } from './parts';
import '../../tours.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Your tour booking', robots: { index: false } };

/** The guest's tour booking: status, details, how to pay (InstaPay receipt upload), and a review once the tour is done. */
export default async function Booked({ params, searchParams }: { params: Promise<{ lang: string; code: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang, code } = await params;
  if (!isSiteLang(lang)) notFound();
  const sp = await searchParams;
  const r = await getTourBooking(code);
  if (!r) notFound();
  const { booking: b, tour } = r;
  const ar = lang === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const money = (c: number) => (ar ? `${(c / 100).toLocaleString('en-US')} ج.م` : `${b.currency} ${(c / 100).toLocaleString('en-US')}`);
  const opt = tour.options.find((o) => o.key === b.option_key);
  const who = Object.entries(b.counts ?? {}).map(([k, n]) => `${n} ${t(tour.age_categories.find((a) => a.key === k)?.label, lang) || k}`).join(ar ? '، ' : ', ');
  const day = typeof b.tour_date === 'string' ? b.tour_date : new Date(b.tour_date).toISOString().slice(0, 10);
  const dLabel = new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
  const ST: Record<string, [string, string, string]> = {
    paid: ['Confirmed · paid', 'مؤكَّد · مدفوع', 'ok'], pay_on_site: ['Confirmed · pay at the villa', 'مؤكَّد · الدفع في الفيلا', 'ok'],
    pending_verification: ['Receipt received · we’re checking it', 'الإيصال وصل · بنراجعه', 'wait'], awaiting_payment: ['Waiting for your payment', 'مستني الدفع', 'wait'],
    expired: ['Not paid in time', 'الدفع اتأخر والحجز اتلغى', 'bad'], cancelled: ['Cancelled', 'اتلغى', 'bad'],
  };
  const [sEn, sAr, tone] = ST[b.status] ?? [b.status, b.status, 'wait'];
  const wallets = await getWallets();
  const ip = wallets.instapay;
  const owns = sp.k && sp.k === b.review_token;
  const today = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).slice(0, 10);
  const canReview = owns && ['paid', 'pay_on_site'].includes(b.status) && day <= today;
  const reviewed = canReview ? !!(await q(`SELECT 1 FROM tour_reviews WHERE booking_id=$1`, [b.id]))[0] : false;
  const wa = `https://wa.me/201040551515?text=${encodeURIComponent(`${L('Hello Villa Layla, my tour booking', 'أهلًا فيلا ليلى، حجز الجولة بتاعي')} ${b.code}`)}`;

  return (
    <div className="vl-page min-h-screen flex flex-col">
      <ClaudeHeader lang={lang} />
      <main id="main" className="flex-1 tr">
        <div className="wrap trk">
          <span className={`trk-st ${tone}`}>{ar ? sAr : sEn}</span>
          <h1>{t(tour.title, lang)}</h1>
          <div className="tb">
            <dl>
              <dt>{L('Booking', 'رقم الحجز')}</dt><dd><span className="trk-code" dir="ltr">{b.code}</span></dd>
              <dt>{L('Option', 'النوع')}</dt><dd>{opt ? t(opt.name, lang) : b.option_key}</dd>
              <dt>{L('Date', 'اليوم')}</dt><dd>{dLabel}{b.start_time ? <> · <span dir="ltr">{b.start_time}</span></> : null}</dd>
              <dt>{L('Participants', 'الأفراد')}</dt><dd>{who}</dd>
              <dt>{L('Name', 'الاسم')}</dt><dd>{b.full_name}</dd>
              <dt>{L('Total', 'الإجمالي')}</dt><dd dir="ltr" style={{ textAlign: 'start' }}>{money(Number(b.total_cents))}</dd>
            </dl>
          </div>

          {b.pay_method === 'instapay' && b.status === 'awaiting_payment' && (
            <div className="tb">
              <h3>{L('Pay by InstaPay', 'ادفع بإنستاباي')}</h3>
              <p className="tb-fine">{L(`Send ${money(Number(b.total_cents))} and upload a screenshot of the receipt. Your place is held for 12 hours.`, `حوّل ${money(Number(b.total_cents))} وارفع صورة الإيصال. مكانك محجوز ١٢ ساعة.`)}</p>
              {ip?.address && <CopyLine label={L('InstaPay address', 'عنوان إنستاباي')} value={ip.address} ar={ar} />}
              {ip?.phone && <CopyLine label={L('Mobile number', 'رقم الموبايل')} value={ip.phone} ar={ar} />}
              {ip?.name && <p className="tb-fine">{L('Account name:', 'اسم الحساب:')} <b>{ip.name}</b></p>}
              {ip?.link && <a className="tr-link" href={ip.link} target="_blank" rel="noopener noreferrer">{L('Open the InstaPay link', 'افتح لينك إنستاباي')} ↗</a>}
              <ProofUpload code={b.code} ar={ar} />
            </div>
          )}
          {b.status === 'pay_on_site' && <div className="tb"><p className="tb-fine">{L('Pay at the villa reception before the tour (cash or card). Bring this booking number.', 'ادفع في ريسبشن الفيلا قبل الجولة (كاش أو كارت). خلّي رقم الحجز معاك.')}</p></div>}
          {tour.free_cancel && !['cancelled', 'expired'].includes(b.status) && <div className="tb"><p className="tb-fine"><b>{L('Free cancellation', 'إلغاء مجاني')}</b> · {t(tour.free_cancel_text, lang) || L(`Cancel up to ${tour.free_cancel_hours} hours before for a full refund. Message us on WhatsApp.`, `الغِ قبلها بـ ${tour.free_cancel_hours} ساعة وفلوسك ترجع كاملة. ابعتلنا على واتساب.`)}</p></div>}

          {canReview && (
            <div className="tb">
              <h3>{reviewed ? L('Thanks for your review! You can change it here.', 'شكرًا على تقييمك! تقدر تعدّله هنا.') : L('How was your tour?', 'الجولة كانت عاملة إزاي؟')}</h3>
              <ReviewForm code={b.code} k={sp.k!} ar={ar} />
            </div>
          )}
          {owns && !canReview && ['paid', 'pay_on_site'].includes(b.status) && <p className="tb-fine">{L('After your tour, come back to this page to leave a review.', 'بعد الجولة ارجع للصفحة دي عشان تقيّمها.')}</p>}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer">{L('Message us on WhatsApp', 'كلّمنا على واتساب')}</a>
            <a className="btn btn-line" href={`/${lang}/tours/${tour.slug}`}>{L('Back to the tour', 'ارجع للجولة')}</a>
          </div>
          {owns && <p className="tb-fine">{L('Keep this page’s link: it is your booking.', 'احتفظ بلينك الصفحة دي: ده حجزك.')}</p>}
        </div>
      </main>
      <ClaudeFooter lang={lang} />
      <ClaudeFabs lang={lang} />
    </div>
  );
}
