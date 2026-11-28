import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/providers';
import { cn } from '@/lib/utils';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cobranza Online - Gestión de Negocio',
  description: 'Sistema de gestión integral para ventas, inventario, caja, reparaciones y reportes de transacciones.',
  manifest: '/manifest.json',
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
    title: 'Cobranza Online - Gestión de Negocio',
    description: 'Sistema de gestión integral para ventas, inventario, caja, reparaciones y reportes de transacciones.',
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
    { media: '(prefers-color-scheme: light)', color: '#0B61C1' },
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
