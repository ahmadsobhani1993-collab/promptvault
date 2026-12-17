import AudioTranscribeClient from '@/components/transcribe/AudioTranscribeClient'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'تبدیل فایل صوتی به متن فارسی و خلاصه جلسه | PromptsFA',
  description: 'تبدیل صدا و فایل صوتی به متن فارسی، تفکیک گویندگان جلسه، ساخت خلاصه و استخراج تسک‌ها و تصمیم‌ها با پردازش امن صوت.',
  keywords: [
    'تبدیل صدا به متن',
    'تبدیل فایل صوتی به متن',
    'رونویسی فارسی',
    'متن جلسه',
    'خلاصه جلسه',
    'تفکیک گویندگان',
    'استخراج تسک از جلسه',
  ],
  alternates: {
    canonical: 'https://promptsfa.ir/transcribe',
    languages: {
      'fa-IR': 'https://promptsfa.ir/transcribe',
      'en-US': 'https://promptsfa.ir/en/transcribe',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'fa_IR',
    url: 'https://promptsfa.ir/transcribe',
    siteName: 'PromptsFA',
    title: 'تبدیل فایل صوتی به متن فارسی و خلاصه جلسه',
    description: 'رونویسی فارسی، تفکیک گوینده‌ها و استخراج خلاصه و تسک‌های جلسه.',
  },
  robots: { index: true, follow: true },
}

export default function Page() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'تبدیل فایل صوتی به متن و همراه جلسه PromptsFA',
    url: 'https://promptsfa.ir/transcribe',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Web',
    inLanguage: 'fa-IR',
    description: 'رونویسی فایل صوتی فارسی، تفکیک گویندگان، خلاصه‌سازی جلسه و استخراج تسک‌ها و تصمیم‌ها.',
    featureList: [
      'تبدیل فایل صوتی به متن فارسی',
      'تفکیک گویندگان و نمایش دیالوگ زمان‌بندی‌شده',
      'خلاصه جلسه و استخراج تسک‌ها و تصمیم‌ها',
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <section className="mx-auto max-w-5xl px-4 pb-4 pt-7 lg:px-6" dir="rtl">
        <h1 className="text-2xl font-extrabold leading-relaxed text-amber-300 lg:text-3xl">
          تبدیل فایل صوتی به متن فارسی و خلاصه‌سازی جلسه
        </h1>
        <p className="mt-3 max-w-4xl text-sm leading-8 text-white/70">
          فایل صوتی جلسه را به متن فارسی تبدیل کنید، گویندگان را در قالب دیالوگ بازبینی کنید و پس از اصلاح نام‌ها، خلاصه، تصمیم‌ها و تسک‌های جلسه را بسازید. پردازش صوت در مرورگر انجام می‌شود و برای امکانات جلسه، فایل مستقیماً به Worker امن ارسال می‌شود.
        </p>
        <p className="mt-2 text-xs leading-6 text-white/45">
          از خروجی تبدیل صدا به متن، تفکیک گوینده‌ها، پخش بخش‌های زمان‌بندی‌شده و دانلود گزارش Word استفاده کنید. برای پردازش صوت جلسه، شرکت‌کنندگان باید از ضبط و پردازش مطلع باشند.
        </p>
      </section>
      <AudioTranscribeClient />
    </>
  )
}
