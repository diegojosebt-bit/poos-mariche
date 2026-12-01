"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Search, ShieldCheck, Wrench } from "lucide-react";
import { AppLogo } from "@/components/icons";
import { normalizeTrackingCode } from "@/lib/repair-tracking";

export default function PublicTrackingIndexPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [isOpening, setIsOpening] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeTrackingCode(code);

    if (!normalized) {
      setError("Ingresa el código que aparece en tu nota de entrega.");
      return;
    }

    setError("");
    setIsOpening(true);
    router.push(`/seguimiento/${encodeURIComponent(normalized)}`);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-md px-4 py-6">
        <header className="mb-5 flex items-center gap-2.5">
          <AppLogo className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600">
              Cobranza Online
            </p>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Seguimiento de reparación
            </h1>
          </div>
        </header>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-600">
            <Wrench className="h-5 w-5" />
          </div>
          <h2 className="mt-3 text-base font-semibold tracking-tight text-slate-900">
            Consulta el estado de tu equipo
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-500">
            Ingresa el código que aparece en tu nota de entrega. Lo encontrarás
            debajo de “ORDEN DE REPARACIÓN”.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 space-y-2">
            <label
              htmlFor="tracking-code"
              className="block text-xs font-medium text-slate-700"
            >
              Código de orden
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="tracking-code"
                type="text"
                inputMode="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={64}
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  if (error) setError("");
                }}
                placeholder="Ej. R-260101-1234"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm font-medium uppercase tracking-wide text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            {error && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={isOpening}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-all duration-150 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isOpening ? "Abriendo..." : "Consultar estado"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 text-[11px] leading-relaxed text-slate-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <p>
              La consulta es pública y solo muestra el estado del equipo. No
              expone teléfonos, documentos ni datos internos del cliente.
            </p>
          </div>
        </section>

        <p className="mt-5 text-center text-[10px] font-medium text-slate-400">
          Seguimiento impulsado por Cobranza Online
        </p>
      </main>
    </div>
  );
}
