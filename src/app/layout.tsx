import type { Metadata, Viewport } from 'next';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import ToasterProvider from '@/components/ToasterProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'LuminaRead — Offline Multi-Format E-Book Reader',
  description:
    'Aplikasi pembaca buku digital offline-first yang mendukung PDF dan EPUB dengan rak buku lokal, penyimpanan progres otomatis, serta pengalaman membaca yang bebas gangguan.',
  keywords: ['ebook reader', 'pdf reader', 'epub reader', 'offline first', 'reading app', 'pwa'],
  authors: [{ name: 'Dimas Nuryadin' }],
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'LuminaRead',
  },
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF9F6' },
    { media: '(prefers-color-scheme: dark)', color: '#0C0C0E' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="antialiased min-h-screen select-none font-sans">
        <ServiceWorkerRegister />
        <ToasterProvider />
        {children}
      </body>
    </html>
  );
}
