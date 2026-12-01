"use client";

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { SWRConfig } from 'swr';
import { FirebaseClientProvider, useFirebase } from '@/firebase';
import { Toaster } from '@/components/ui/toaster';
import { ReadMeterPill } from '@/components/debug/read-meter-pill';
import { SplashScreen } from '@/components/splash-screen';
import { PwaInstallProvider } from '@/contexts/pwa-install-context';

const AuthView = dynamic(
  () => import('@/components/auth-view').then((mod) => mod.AuthView),
  { ssr: false }
);

function AppContent({ children }: { children: React.ReactNode }) {
  const { user, isUserLoading } = useFirebase();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [hideSplash, setHideSplash] = useState(false);
  const [bootTimedOut, setBootTimedOut] = useState(false);

  useEffect(() => {
    setMounted(true);
    const bootTimer = setTimeout(() => setBootTimedOut(true), 4500);
    return () => {
      clearTimeout(bootTimer);
    };
  }, []);

  // El seguimiento público es accesible sin sesión y no debe quedar detrás del login.
  const isPublicTracking =
    pathname === '/seguimiento' || (pathname || '').startsWith('/seguimiento/');

  // El splash solo se muestra mientras authLoading === true (con failsafe por si Firebase no responde).
  const authLoading = isUserLoading && !bootTimedOut;
  const appReady = mounted && !authLoading;

  useEffect(() => {
    if (!appReady) return;
    const timer = setTimeout(() => setHideSplash(true), 150);
    return () => clearTimeout(timer);
  }, [appReady]);

  if (isPublicTracking) {
    return <>{children}</>;
  }

  return (
    <>
      {appReady ? (user ? <>{children}</> : <AuthView />) : null}
      {!hideSplash && <SplashScreen exiting={appReady} />}
    </>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig
      value={{
        revalidateOnFocus: false,
        revalidateOnReconnect: false,
        revalidateIfStale: false,
        dedupingInterval: 600000,
      }}
    >
      <FirebaseClientProvider>
        <PwaInstallProvider>
          <AppContent>{children}</AppContent>
          <Toaster />
          <ReadMeterPill />
        </PwaInstallProvider>
      </FirebaseClientProvider>
    </SWRConfig>
  );
}
