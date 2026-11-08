import './globals.css';
import { headers } from 'next/headers';
import type { Metadata, Viewport } from 'next';

/**
 * metadataBase: the site's real address, so shared links get full picture addresses (https://villalaylahostel.com/…)
 * instead of http://localhost:3000/…, which WhatsApp and others cannot open.
 */
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
  const local = !host || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host);
  const base = process.env.PUBLIC_SITE_URL || (local ? process.env.PUBLIC_BASE_URL || 'https://villalaylahostel.com' : `${h.get('x-forwarded-proto')?.split(',')[0] || 'https'}://${host}`);
  let metadataBase: URL | undefined;
  try { metadataBase = new URL(base); } catch { metadataBase = new URL('https://villalaylahostel.com'); }
  return { metadataBase, title: 'Villa Layla Hostel', description: 'Villa Layla Hostel — Cairo, Egypt', openGraph: { siteName: 'Villa Layla Hostel', type: 'website' } };
}
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#201A18',
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = (await headers()).get('x-lang') ?? 'en';
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} suppressHydrationWarning>
      <head>
        {/* Older phones' browsers (Chrome < 84) have no gap in flex rows: mark them so compat.css adds the spacing. */}
        <script dangerouslySetInnerHTML={{ __html: "(function(){try{var d=document.createElement('div');d.style.display='flex';d.style.flexDirection='column';d.style.rowGap='1px';d.appendChild(document.createElement('div'));d.appendChild(document.createElement('div'));document.documentElement.appendChild(d);var ok=d.scrollHeight===1;d.parentNode.removeChild(d);if(!ok)document.documentElement.className+=' no-flexgap'}catch(e){}})()" }} />
        {/* Direct self-hosted brand fonts with immutable caching */}
        <link rel="preload" href="/fonts/almarai-arabic-400.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/almarai-arabic-700.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/plus-jakarta-sans-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        {/* Instant LCP Hero Image Preload */}
        <link rel="preload" href="/photos/gallery_and_hostel/jtfzrhhp3g0fj6vdnxjq.jpeg" as="image" fetchPriority="high" />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
