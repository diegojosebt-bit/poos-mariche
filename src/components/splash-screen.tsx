"use client";

export function SplashScreen({ exiting = false }: { exiting?: boolean }) {
  return (
    <div
      className={`mm-splash-shell fixed inset-0 z-[300] flex items-center justify-center overflow-hidden bg-[#070B1A]${exiting ? " is-exiting" : ""}`}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(11,97,193,0.45),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/40 to-transparent" />

      <div className="relative flex flex-col items-center px-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- asset local optimizado en WebP */}
        <img
          src="/logo.webp"
          alt=""
          width={128}
          height={128}
          fetchPriority="high"
          decoding="async"
          className="mm-splash-logo h-20 w-20 sm:h-32 sm:w-32 object-contain"
          draggable={false}
        />

        <div className="mm-splash-word mt-4 sm:mt-6 text-center">
          <p className="text-xl font-black tracking-tight text-white">
            Cobranza Online
          </p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.25em] text-white/50">
            Gestión de negocio
          </p>
        </div>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        Cargando Cobranza Online
      </span>
    </div>
  );
}
