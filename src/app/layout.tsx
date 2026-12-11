import 'vazirmatn/misc/Farsi-Digits/Vazirmatn-FD-font-face.css';
import { Suspense } from 'react'
import type { Metadata } from 'next'
import './globals.css'
import { getCategories } from '@/lib/data'
import HeaderShell from '@/components/layout/header-shell'
import Footer from '@/components/layout/footer'
import Analytics from '@/components/analytics'
import ClientProviders from '@/components/client-providers'
import LocaleDocument from '@/components/locale-document'
import SkyCanvas from '@/components/sky-canvas'
import CursorFX from '@/components/cursor-fx'

export const revalidate = 86400

export const metadata: Metadata = {
  icons: { icon: '/favicon.svg', apple: '/icon.svg' },
  title: 'PromptsFA | هزاران پرامپت حرفه‌ای هوش مصنوعی',
  description: 'هزاران پرامپت حرفه‌ای هوش مصنوعی برای تصویر، ویدیو، متن و استودیو زیرنویس',
}

const localeScript = `(function(){try{var p=location.pathname;if(p==='/en'||p.indexOf('/en/')===0){var h=document.documentElement;h.lang='en';h.dir='ltr';document.body.classList.remove('font-sans')}}catch(e){}})();`

async function loadHeaderCategories() {
  try {
    const cats = await getCategories()
    return cats.map((c) => ({
      id: c.id,
      slug: c.slug,
      icon: c.icon,
      nameFa: c.nameFa,
      nameEn: c.nameEn,
    }))
  } catch {
    return []
  }
}

async function HeaderWithCategories() {
  const categories = await loadHeaderCategories()
  return <HeaderShell categories={categories} />
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body suppressHydrationWarning className="relative isolate min-h-screen bg-base text-ink antialiased font-sans">
        <script dangerouslySetInnerHTML={{ __html: localeScript }} />
        <LocaleDocument />
        <div aria-hidden="true" className="site-atmosphere">
          <SkyCanvas />
          <svg className="site-grain absolute inset-0 h-full w-full" aria-hidden="true">
            <filter id="site-grain-filter">
              <feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" stitchTiles="stitch" />
              <feColorMatrix type="saturate" values="0" />
            </filter>
            <rect width="100%" height="100%" filter="url(#site-grain-filter)" />
          </svg>
          <div className="site-vignette absolute inset-0" />
        </div>
        <div className="relative z-10 flex min-h-screen flex-col">
          <Suspense fallback={<HeaderShell categories={[]} />}>
            <HeaderWithCategories />
          </Suspense>
          <main className="flex-1">{children}</main>
          <Footer />
        </div>
        <Analytics />
        <ClientProviders />
        <CursorFX />
      </body>
    </html>
  )
}