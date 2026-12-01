"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Loader2,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Wrench,
} from "lucide-react";
import { AppLogo } from "@/components/icons";
import { useFirebase } from "@/firebase";
import { cn } from "@/lib/utils";
import type { RepairStatus } from "@/lib/types";
import {
  fetchPublicRepairTracking,
  normalizeTrackingCode,
  subscribePublicRepairTracking,
  type PublicRepairTracking,
} from "@/lib/repair-tracking";

const STATUS_META: Record<
  RepairStatus,
  { label: string; description: string; badge: string; dot: string }
> = {
  Pendiente: {
    label: "En taller",
    description: "Equipo recibido",
    badge: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-amber-500",
  },
  "En reparación": {
    label: "En reparación",
    description: "Trabajo en proceso",
    badge: "border-blue-200 bg-blue-50 text-blue-700",
    dot: "bg-blue-500",
  },
  Pagado: {
    label: "En reparación",
    description: "Pago confirmado",
    badge: "border-blue-200 bg-blue-50 text-blue-700",
    dot: "bg-blue-500",
  },
  Listo: {
    label: "Listo para retirar",
    description: "Puedes pasar a retirarlo",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dot: "bg-emerald-500",
  },
  Completado: {
    label: "Entregado",
    description: "Equipo entregado",
    badge: "border-slate-200 bg-slate-100 text-slate-700",
    dot: "bg-slate-500",
  },
  Garantía: {
    label: "Garantía",
    description: "Revisión postventa",
    badge: "border-indigo-200 bg-indigo-50 text-indigo-700",
    dot: "bg-indigo-500",
  },
};

const STEPS = [
  { label: "Recibido", hint: "En taller" },
  { label: "En reparación", hint: "En proceso" },
  { label: "Listo para retirar", hint: "Avisar al cliente" },
  { label: "Entregado", hint: "Finalizado" },
];

function money(value: number): string {
  return new Intl.NumberFormat("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

function formatTrackingDate(value: string): string {
  try {
    return format(parseISO(value), "dd/MM/yyyy · HH:mm", { locale: es });
  } catch {
    return "";
  }
}

function toWhatsAppNumber(phone: string): string {
  let digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length >= 10) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("4")) {
    digits = `58${digits}`;
  }
  return digits;
}

export default function PublicTrackingDetailPage() {
  const params = useParams<{ code: string | string[] }>();
  const rawCode = Array.isArray(params?.code) ? params.code[0] : params?.code;
  const code = normalizeTrackingCode(rawCode || "");
  const { firestore } = useFirebase();

  const [tracking, setTracking] = useState<PublicRepairTracking | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const loadTracking = useCallback(
    async (isManualRefresh = false) => {
      if (!code) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }

      if (!firestore) return;

      if (isManualRefresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError("");
      setNotFound(false);

      try {
        const data = await fetchPublicRepairTracking(firestore, code);
        if (data) {
          setTracking(data);
        } else {
          setTracking(null);
          setNotFound(true);
        }
      } catch (loadError) {
        console.warn("[PublicTracking] No se pudo consultar la orden:", loadError);
        setError("No pudimos consultar la orden en este momento. Intenta de nuevo.");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [code, firestore]
  );

  useEffect(() => {
    if (!code) {
      setNotFound(true);
      setIsLoading(false);
      return;
    }
    if (!firestore) return;

    setIsLoading(true);
    setError("");
    setNotFound(false);

    const unsubscribe = subscribePublicRepairTracking(
      firestore,
      code,
      (data) => {
        setTracking(data);
        setNotFound(!data);
        setError("");
        setIsLoading(false);
        setIsRefreshing(false);
      },
      (subscriptionError) => {
        console.warn("[PublicTracking] Error de suscripción:", subscriptionError);
        setError("No pudimos consultar la orden en este momento. Intenta de nuevo.");
        setIsLoading(false);
        setIsRefreshing(false);
      }
    );

    return unsubscribe;
  }, [code, firestore]);

  useEffect(() => {
    document.title = tracking
      ? `${tracking.code} · ${tracking.businessName}`
      : "Seguimiento de reparación · Cobranza Online";
  }, [tracking]);

  const statusMeta = tracking ? STATUS_META[tracking.status] : null;
  const activeStep =
    tracking?.status === "Pendiente"
      ? 0
      : tracking?.status === "En reparación" ||
          tracking?.status === "Pagado" ||
          tracking?.status === "Garantía"
        ? 1
        : tracking?.status === "Listo"
          ? 2
          : 3;
  const paidInFull = tracking ? tracking.balanceDue <= 0.009 : false;
  const isReady = tracking?.status === "Listo";
  const steps = STEPS;

  const whatsappHref =
    tracking?.businessPhone && tracking
      ? (() => {
          const phone = toWhatsAppNumber(tracking.businessPhone);
          if (!phone) return "";
          const message = `Hola ${tracking.businessName}, consulto por la orden ${tracking.code}.`;
          return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        })()
      : "";
  const updatedLabel = tracking ? formatTrackingDate(tracking.updatedAt) : "";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <main className="mx-auto max-w-md px-4 py-6">
        <header className="mb-5 flex items-center gap-2.5">
          {tracking?.businessLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tracking.businessLogoUrl}
              alt={`Logo de ${tracking.businessName}`}
              className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : (
            <AppLogo className="h-9 w-9 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600">
              {tracking?.businessName || "Cobranza Online"}
            </p>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Seguimiento de reparación
            </h1>
          </div>
        </header>

        {isLoading ? (
          <section className="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
            <div className="flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
              <p className="text-sm font-medium text-slate-600">
                Consultando el estado de tu equipo…
              </p>
            </div>
          </section>
        ) : error ? (
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              No pudimos cargar la orden
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">{error}</p>
            <button
              type="button"
              onClick={() => void loadTracking(true)}
              className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 text-sm font-medium text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98]"
            >
              <RefreshCw className="h-4 w-4" />
              Reintentar
            </button>
          </section>
        ) : notFound || !tracking || !statusMeta ? (
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
              <Wrench className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              No encontramos esa orden
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              Revisa que el código <span className="font-mono font-semibold text-slate-700">{code || "—"}</span> esté
              escrito igual que en tu nota de entrega. Si el problema continúa,
              contacta directamente al taller.
            </p>
            <Link
              href="/seguimiento"
              className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.98]"
            >
              <ChevronLeft className="h-4 w-4" />
              Consultar otro código
            </Link>
          </section>
        ) : (
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                    Orden de reparación
                  </p>
                  <p className="mt-1 break-all font-mono text-xl font-semibold tabular-nums tracking-tight text-slate-900">
                    {tracking.code}
                  </p>
                </div>
                <span
                  title={statusMeta.description}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                    statusMeta.badge
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", statusMeta.dot)} />
                  {statusMeta.label}
                </span>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <dt className="text-[11px] font-medium text-slate-500">Equipo</dt>
                  <dd className="mt-0.5 break-words text-sm font-semibold leading-snug text-slate-900">
                    {tracking.deviceLabel}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] font-medium text-slate-500">Cliente</dt>
                  <dd className="mt-0.5 break-words text-sm font-semibold leading-snug text-slate-900">
                    {tracking.customerLabel}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <ol className="flex items-start">
                  {steps.map((step, index) => {
                    const done =
                      index < activeStep ||
                      tracking.status === "Completado";
                    const active =
                      index === activeStep && tracking.status !== "Completado";
                    const lineDone =
                      index < activeStep ||
                      tracking.status === "Completado";

                    return (
                      <li
                        key={step.label}
                        className="relative flex flex-1 flex-col items-center"
                      >
                        {index < steps.length - 1 && (
                          <span
                            aria-hidden
                            className={cn(
                              "absolute left-1/2 top-3.5 h-0.5 w-full -translate-y-1/2",
                              lineDone ? "bg-emerald-500" : "bg-slate-200"
                            )}
                          />
                        )}
                        <span
                          className={cn(
                            "relative z-10 flex h-7 w-7 items-center justify-center rounded-full border text-[10px] font-bold",
                            done
                              ? "border-emerald-500 bg-emerald-500 text-white"
                              : active
                                ? isReady
                                  ? "border-emerald-500 bg-emerald-500 text-white ring-4 ring-emerald-100"
                                  : "border-blue-500 bg-white text-blue-600 ring-4 ring-blue-50"
                                : "border-slate-200 bg-white text-slate-400"
                          )}
                        >
                          {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                        </span>
                        <span
                          className={cn(
                            "mt-2 text-center text-[10px] font-semibold leading-tight",
                            active && isReady
                              ? "text-emerald-800"
                              : done || active
                                ? "text-slate-800"
                                : "text-slate-400"
                          )}
                        >
                          {step.label}
                        </span>
                        <span className="mt-0.5 text-center text-[9px] leading-tight text-slate-400">
                          {step.hint}
                        </span>
                      </li>
                    );
                  })}
                </ol>

                {paidInFull && tracking.totalAmount > 0 && (
                  <div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Pago confirmado
                  </div>
                )}
              </div>

              {tracking.status === "Listo" && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-emerald-900">
                      ¡Tu equipo está listo!
                    </p>
                    <p className="text-[11px] leading-relaxed text-emerald-800">
                      Puedes pasar a retirarlo en tienda.
                    </p>
                  </div>
                </div>
              )}

              {tracking.status === "Garantía" && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-3 text-[11px] leading-relaxed text-indigo-800">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <p>
                    Tu equipo se encuentra en revisión por garantía. El taller
                    se comunicará contigo para coordinar los siguientes pasos.
                  </p>
                </div>
              )}
            </section>

            {tracking.totalAmount > 0 && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-blue-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Resumen de pago
                  </h2>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2">
                  <div>
                    <dt className="text-[10px] font-medium text-slate-500">Total</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                      ${money(tracking.totalAmount)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-medium text-slate-500">Abonado</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700">
                      ${money(tracking.paidAmount)}
                    </dd>
                  </div>
                  <div className="text-right">
                    <dt className="text-[10px] font-medium text-slate-500">Saldo</dt>
                    <dd
                      className={cn(
                        "mt-0.5 text-sm font-semibold tabular-nums",
                        tracking.balanceDue > 0
                          ? "text-amber-700"
                          : "text-emerald-700"
                      )}
                    >
                      ${money(tracking.balanceDue)}
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {(tracking.warrantyPolicy || tracking.pickupPolicy) && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2">
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Políticas del taller
                  </h2>
                </div>
                <div className="mt-2 space-y-2 text-[11px] leading-relaxed text-slate-600">
                  {tracking.warrantyPolicy && (
                    <p>
                      <span className="font-semibold text-slate-800">Garantía: </span>
                      {tracking.warrantyPolicy}
                    </p>
                  )}
                  {tracking.pickupPolicy && (
                    <p>
                      <span className="font-semibold text-slate-800">Retiro: </span>
                      {tracking.pickupPolicy}
                    </p>
                  )}
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-2">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 text-sm font-medium text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Consultar por WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void loadTracking(true)}
                  disabled={isRefreshing}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
                  />
                  {isRefreshing ? "Actualizando…" : "Actualizar estado"}
                </button>
                <Link
                  href="/seguimiento"
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Consultar otro código
                </Link>
              </div>
              <p className="mt-3 text-center text-[10px] text-slate-400">
                {updatedLabel
                  ? `Última actualización: ${updatedLabel}`
                  : "Seguimiento activo"}
              </p>
            </section>
          </div>
        )}

        <p className="mt-5 text-center text-[10px] font-medium text-slate-400">
          Seguimiento impulsado por Cobranza Online
        </p>
      </main>
    </div>
  );
}
