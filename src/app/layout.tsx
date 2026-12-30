import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import { cn } from '@/lib/utils';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://cobranza.store'),
  title: {
    default: 'Cobranza Online - Gestión de Negocio',
    template: '%s · Cobranza Online',
  },
  description: 'Sistema de gestión integral para ventas, inventario, caja, reparaciones y reportes de transacciones.',
  applicationName: 'Cobranza Online',
  manifest: '/manifest.json',
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { url: '/icon.png', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/favicon.ico',
    apple: '/apple-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Cobranza Online',
  },
  openGraph: {
    type: 'website',
    locale: 'es_VE',
    url: 'https://cobranza.store',
    siteName: 'Cobranza Online',
    title: 'Cobranza Online - Gestión de Negocio',
    description: 'Sistema de gestión integral para ventas, inventario, caja, reparaciones y reportes de transacciones.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'Cobranza Online - POS, Inventario, Reparaciones y Cierre de Caja',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Cobranza Online - Gestión de Negocio',
    description: 'Sistema de gestión integral para ventas, inventario, caja, reparaciones y reportes de transacciones.',
    images: ['/og-image.png'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // No se bloquea el zoom: es requisito de accesibilidad.
  maximumScale: 5,
  userScalable: true,
  // Permite pintar bajo el notch y usar env(safe-area-inset-*).
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#2563EB' },
    { media: '(prefers-color-scheme: dark)', color: '#0A0F1D' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://studio-7217996896-79c3b.firebaseapp.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://apis.google.com" />
      </head>
      <body className={cn("font-sans antialiased", process.env.NODE_ENV === 'development' ? 'debug-screens' : '')}>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
