import { notFound } from 'next/navigation';
import { isSiteLang, dict } from '@/i18n/site';
import type { Metadata } from 'next';
import { AutoTranslate } from '@/components/auto-translate';
import { CurrencySync } from '@/components/currency-sync';
import { visitorPriceView } from '@/services/visitor-currency';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isSiteLang(lang)) return {};
  const d = dict(lang);
  return {
    title: { default: d.meta.title, template: '%s — Villa Layla' },
    description: d.meta.description,
    alternates: { languages: { en: '/en', es: '/es', fr: '/fr', ar: '/ar' } },
    openGraph: {
      title: d.meta.title,
      description: d.meta.description,
      locale: lang,
      type: 'website',
      images: [
        {
          url: 'https://villalaylahostel.com/og-image.jpg?v=20261111',
          secureUrl: 'https://villalaylahostel.com/og-image.jpg?v=20261111',
          width: 1200,
          height: 630,
          type: 'image/jpeg',
          alt: d.meta.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: d.meta.title,
      description: d.meta.description,
      images: ['https://villalaylahostel.com/og-image.jpg?v=20261111'],
    },
  };
}

export default async function LangLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isSiteLang(lang)) notFound();
  const view = await visitorPriceView();
  return (
    <div lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className={lang === 'ar' ? 'ar-font' : undefined}>
      {children}
      <AutoTranslate />
      <CurrencySync current={view.cur} />
    </div>
  );
}
