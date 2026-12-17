"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

function getChunkReloadUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set("_v", Date.now().toString());
  return url.toString();
}

export function ChunkErrorFallback({
  error,
  reset,
}: {
  error?: Error & { digest?: string };
  reset?: () => void;
}) {
  const [reloading, setReloading] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const message = String(error?.message || "");
  const isChunkError = /ChunkLoadError|Loading chunk|dynamically imported module|Failed to fetch/i.test(message);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    setIsOffline(!navigator.onLine);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    // Nunca forzar recarga automática con ?_v=... cuando no hay internet:
    // rompería la caché del Service Worker y mostraría el error del navegador.
    if (!isChunkError || isOffline) return;
    const key = "mm_chunk_reload_once";
    if (sessionStorage.getItem(key)) return;

    // Recarga una sola vez para pedir el HTML y los chunks del deploy actual.
    sessionStorage.setItem(key, "1");
    setReloading(true);
    window.location.replace(getChunkReloadUrl());
  }, [isChunkError, isOffline]);

  const handleReload = () => {
    sessionStorage.removeItem("mm_chunk_reload_once");
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsOffline(true);
      return;
    }
    setReloading(true);
    if (isOffline) {
      window.location.reload();
      return;
    }
    window.location.replace(getChunkReloadUrl());
  };

  return (
    <div className="flex min-h-app items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 border border-amber-200">
          {isOffline ? (
            <WifiOff className="h-7 w-7 text-amber-600" />
          ) : (
            <AlertTriangle className="h-7 w-7 text-amber-600" />
          )}
        </div>
        <h1 className="text-lg font-bold tracking-tight text-slate-900">
          {isOffline
            ? "Sin conexión a internet"
            : isChunkError
              ? "Actualización pendiente"
              : "Ocurrió un error"}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {isOffline
            ? "No se pudo cargar esta sección porque tu dispositivo está sin internet. Verifica tu señal y vuelve a intentarlo."
            : isChunkError
              ? "La app instalada tenía una versión anterior en caché. Vamos a cargar la versión más reciente."
              : "La aplicación encontró un problema inesperado. Puedes reintentar o actualizar."}
        </p>

        <div className="mt-6 flex flex-col gap-2">
          <Button onClick={handleReload} disabled={reloading} className="w-full font-semibold">
            {reloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {reloading ? "Cargando..." : isOffline ? "Reintentar conexión" : "Actualizar aplicación"}
          </Button>
          {reset && !isOffline && (
            <Button variant="outline" onClick={reset} disabled={reloading} className="w-full font-semibold">
              Reintentar
            </Button>
          )}
        </div>

        {!isOffline && !isChunkError && error?.message && (
          <p className="mt-4 break-words text-[10px] text-slate-400">{error.message}</p>
        )}
      </div>
    </div>
  );
}
