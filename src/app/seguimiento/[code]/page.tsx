"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Copy,
  Loader2,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  Wrench,
} from "lucide-react";
import { AppLogo } from "@/components/icons";
import { useFirebase } from "@/firebase";
import { cn } from "@/lib/utils";
import type { PublicBusinessPayment, RepairStatus } from "@/lib/types";
import {
  fetchPublicRepairTracking,
  normalizeTrackingCode,
  subscribePublicBusinessPayment,
  subscribePublicRepairTracking,
  type PublicRepairTracking,
} from "@/lib/repair-tracking";
import { extractBankCode } from "@/lib/pago-movil";
import { buildWhatsAppUrl } from "@/lib/phone";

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

function getActiveStep(status: RepairStatus): number {
  if (status === "Pendiente") return 0;
  if (status === "En reparación" || status === "Pagado" || status === "Garantía") return 1;
  if (status === "Listo") return 2;
  return 3;
}

function DeviceTrackingCard({
  item,
  index,
  isBatch,
}: {
  item: PublicRepairTracking;
  index: number;
  isBatch: boolean;
}) {
  const statusMeta = STATUS_META[item.status];
  const activeStep = getActiveStep(item.status);
  const paidInFull = item.balanceDue <= 0.009;
  const isReady = item.status === "Listo";

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            {isBatch ? `Equipo #${index + 1}` : "Orden de reparación"}
          </p>
          <p className="mt-1 break-all font-mono text-lg sm:text-xl font-semibold tabular-nums tracking-tight text-slate-900">
            {item.code}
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

      <dl className={cn("mt-4 grid gap-3", isBatch ? "grid-cols-1" : "grid-cols-2")}>
        <div className="min-w-0">
          <dt className="text-[11px] font-medium text-slate-500">Equipo</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold leading-snug text-slate-900">
            {item.deviceLabel}
          </dd>
        </div>
        {!isBatch && (
          <div className="min-w-0">
            <dt className="text-[11px] font-medium text-slate-500">Cliente</dt>
            <dd className="mt-0.5 break-words text-sm font-semibold leading-snug text-slate-900">
              {item.customerLabel}
            </dd>
          </div>
        )}
      </dl>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <ol className="flex items-start">
          {STEPS.map((step, stepIndex) => {
            const done = stepIndex < activeStep || item.status === "Completado";
            const active = stepIndex === activeStep && item.status !== "Completado";
            const lineDone = stepIndex < activeStep || item.status === "Completado";

            return (
              <li
                key={step.label}
                className="relative flex flex-1 flex-col items-center"
              >
                {stepIndex < STEPS.length - 1 && (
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
                  {done ? <Check className="h-3.5 w-3.5" /> : stepIndex + 1}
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

        {paidInFull && item.totalAmount > 0 && (
          <div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Pago confirmado
          </div>
        )}
      </div>

      {isBatch && item.totalAmount > 0 && (
        <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs tabular-nums">
          <span className="text-slate-500">
            Total <strong className="font-semibold text-slate-800">${money(item.totalAmount)}</strong>
            {item.paidAmount > 0 && (
              <> · Abonado <strong className="font-semibold text-emerald-700">${money(item.paidAmount)}</strong></>
            )}
          </span>
          <span
            className={cn(
              "font-semibold whitespace-nowrap",
              item.balanceDue > 0.009 ? "text-amber-700" : "text-emerald-700"
            )}
          >
            {item.balanceDue > 0.009 ? `Saldo $${money(item.balanceDue)}` : "Al día"}
          </span>
        </div>
      )}

      {item.status === "Listo" && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-emerald-900">
              {isBatch ? "¡Este equipo está listo!" : "¡Tu equipo está listo!"}
            </p>
            <p className="text-[11px] leading-relaxed text-emerald-800">
              Puedes pasar a retirarlo en tienda.
            </p>
          </div>
        </div>
      )}

      {item.status === "Garantía" && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-3 text-[11px] leading-relaxed text-indigo-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <p>
            Tu equipo se encuentra en revisión por garantía. El taller
            se comunicará contigo para coordinar los siguientes pasos.
          </p>
        </div>
      )}
    </section>
  );
}

export default function PublicTrackingDetailPage() {
  const params = useParams<{ code: string | string[] }>();
  const rawCode = Array.isArray(params?.code) ? params.code[0] : params?.code;
  const code = normalizeTrackingCode(rawCode || "");
  const { firestore } = useFirebase();

  const [tracking, setTracking] = useState<PublicRepairTracking | null>(null);
  const [siblingMap, setSiblingMap] = useState<Record<string, PublicRepairTracking | null>>({});
  const [businessPayment, setBusinessPayment] = useState<PublicBusinessPayment | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const siblingCodesKey = useMemo(() => {
    if (!tracking?.siblingCodes || tracking.siblingCodes.length < 2) return "";
    return tracking.siblingCodes.join("|");
  }, [tracking?.siblingCodes]);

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
          if (data.siblingCodes && data.siblingCodes.length > 1) {
            const otherCodes = data.siblingCodes.filter((c) => c !== data.code);
            const results = await Promise.all(
              otherCodes.map(async (c) => [c, await fetchPublicRepairTracking(firestore, c).catch(() => null)] as const)
            );
            setSiblingMap((prev) => {
              const next = { ...prev };
              for (const [c, item] of results) {
                next[c] = item;
              }
              return next;
            });
          }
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
    setSiblingMap({});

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

  // Suscripción puntual por ID exacto a los demás equipos del lote (sin listar la colección).
  useEffect(() => {
    if (!firestore || !tracking || !siblingCodesKey) {
      setSiblingMap({});
      return;
    }

    const otherCodes = siblingCodesKey
      .split("|")
      .filter((c) => c && c !== tracking.code);

    if (otherCodes.length === 0) {
      setSiblingMap({});
      return;
    }

    const unsubscribers = otherCodes.map((siblingCode) =>
      subscribePublicRepairTracking(
        firestore,
        siblingCode,
        (siblingData) => {
          setSiblingMap((prev) => ({ ...prev, [siblingCode]: siblingData }));
        },
        () => {
          // Si un hermano falla o fue eliminado, no interrumpe el resto del lote.
          setSiblingMap((prev) => ({ ...prev, [siblingCode]: null }));
        }
      )
    );

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [firestore, tracking?.code, siblingCodesKey]);

  useEffect(() => {
    if (!firestore || !tracking?.ownerUid) {
      setBusinessPayment(null);
      return;
    }

    const unsubscribe = subscribePublicBusinessPayment(
      firestore,
      tracking.ownerUid,
      (payment) => setBusinessPayment(payment),
      () => {
        // Si falla la lectura de la ficha de negocio, se usa el fallback de la orden.
      }
    );

    return unsubscribe;
  }, [firestore, tracking?.ownerUid]);

  const handleCopyText = useCallback(async (key: string, value: string) => {
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const area = document.createElement("textarea");
        area.value = value;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopiedField(key);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Sin permisos de portapapeles.
    }
  }, []);

  const batchItems = useMemo(() => {
    if (!tracking) return [] as PublicRepairTracking[];
    if (!tracking.siblingCodes || tracking.siblingCodes.length < 2) {
      return [tracking];
    }

    const list: PublicRepairTracking[] = [];
    const seen = new Set<string>();
    for (const siblingCode of tracking.siblingCodes) {
      if (seen.has(siblingCode)) continue;
      seen.add(siblingCode);
      const item = siblingCode === tracking.code ? tracking : siblingMap[siblingCode];
      if (item) list.push(item);
    }
    if (!list.some((item) => item.code === tracking.code)) {
      list.unshift(tracking);
    }
    return list;
  }, [tracking, siblingMap]);

  const isBatch = batchItems.length > 1;

  useEffect(() => {
    document.title = tracking
      ? isBatch
        ? `${batchItems.length} equipos · ${tracking.businessName}`
        : `${tracking.code} · ${tracking.businessName}`
      : "Seguimiento de reparación · Cobranza Online";
  }, [tracking, isBatch, batchItems.length]);

  const statusMeta = tracking ? STATUS_META[tracking.status] : null;
  const readyCount = batchItems.filter((item) => item.status === "Listo").length;
  const deliveredCount = batchItems.filter((item) => item.status === "Completado").length;

  const totalAmount = batchItems.reduce((sum, item) => sum + item.totalAmount, 0);
  const paidAmount = batchItems.reduce((sum, item) => sum + item.paidAmount, 0);
  const balanceDue = batchItems.reduce((sum, item) => sum + item.balanceDue, 0);

  const effectivePagoMovil = businessPayment
    ? {
        showPagoMovil: businessPayment.showPagoMovil,
        bank: businessPayment.pagoMovilBank,
        idNumber: businessPayment.pagoMovilId,
        phone: businessPayment.pagoMovilPhone,
      }
    : tracking?.pagoMovil
      ? {
          showPagoMovil: tracking.pagoMovil.showPagoMovil,
          bank: tracking.pagoMovil.bank,
          idNumber: tracking.pagoMovil.idNumber,
          phone: tracking.pagoMovil.phone,
        }
      : null;

  const getItemRate = (item: PublicRepairTracking): number | undefined =>
    item.isPromo
      ? (businessPayment?.parallelRate || businessPayment?.bcvRate || item.exchangeRate)
      : (businessPayment?.bcvRate || item.exchangeRate);

  const appliedRate = tracking ? getItemRate(tracking) : undefined;

  const balanceBs = useMemo(() => {
    if (balanceDue <= 0.009) return null;
    let sumBs = 0;
    let hasAllRates = true;
    for (const item of batchItems) {
      if (item.balanceDue <= 0.009) continue;
      const rate = getItemRate(item);
      if (!rate || rate <= 0) {
        hasAllRates = false;
        break;
      }
      sumBs += item.balanceDue * rate;
    }
    return hasAllRates && sumBs > 0 ? sumBs : null;
  }, [batchItems, balanceDue, businessPayment]);

  const showPagoMovilCard = Boolean(
    tracking &&
    balanceDue > 0.009 &&
    effectivePagoMovil?.showPagoMovil &&
    effectivePagoMovil.bank &&
    effectivePagoMovil.idNumber &&
    effectivePagoMovil.phone
  );

  const pagoMovilBankCode = effectivePagoMovil?.bank
    ? extractBankCode(effectivePagoMovil.bank)
    : "";

  const unpaidCodes = batchItems
    .filter((item) => item.balanceDue > 0.009)
    .map((item) => item.code);

  const copyAllPagoMovilText = showPagoMovilCard && effectivePagoMovil
    ? [
        `Pago Móvil - ${tracking?.businessName || "Cobranza Online"}`,
        `Banco: ${effectivePagoMovil.bank}`,
        `Cédula/RIF: ${effectivePagoMovil.idNumber}`,
        `Teléfono: ${effectivePagoMovil.phone}`,
        balanceBs !== null ? `Monto: Bs ${money(balanceBs)}` : `Saldo: $${money(balanceDue)}`,
        unpaidCodes.length > 1
          ? `Órdenes: ${unpaidCodes.join(", ")}`
          : tracking?.code
            ? `Orden: ${tracking.code}`
            : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const whatsappHref = tracking?.businessPhone
    ? buildWhatsAppUrl(
        tracking.businessPhone,
        isBatch
          ? `Hola ${tracking.businessName}, consulto por mi orden de ${batchItems.length} equipos (${batchItems.map((i) => i.code).join(", ")}).`
          : `Hola ${tracking.businessName}, consulto por la orden ${tracking.code}.`,
      ) || ""
    : "";

  const latestUpdatedAt = batchItems.reduce(
    (latest, item) => (item.updatedAt > latest ? item.updatedAt : latest),
    tracking?.updatedAt || ""
  );
  const updatedLabel = latestUpdatedAt ? formatTrackingDate(latestUpdatedAt) : "";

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
            {isBatch && (
              <section className="rounded-2xl border border-blue-200/80 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-600">
                      Orden grupal · {batchItems.length} equipos
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                      {tracking.customerLabel}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 tabular-nums">
                    {deliveredCount === batchItems.length
                      ? "Todos entregados"
                      : readyCount === batchItems.length
                        ? "Todos listos"
                        : readyCount > 0
                          ? `${readyCount} de ${batchItems.length} listo${readyCount === 1 ? "" : "s"}`
                          : `${batchItems.length} en seguimiento`}
                  </span>
                </div>
              </section>
            )}

            {batchItems.map((item, idx) => (
              <DeviceTrackingCard
                key={item.code}
                item={item}
                index={idx}
                isBatch={isBatch}
              />
            ))}

            {totalAmount > 0 && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-blue-600" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {isBatch ? `Resumen de pago (${batchItems.length} equipos)` : "Resumen de pago"}
                    </h2>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2">
                  <div>
                    <dt className="text-[10px] font-medium text-slate-500">Total</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                      ${money(totalAmount)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-medium text-slate-500">Abonado</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700">
                      ${money(paidAmount)}
                    </dd>
                  </div>
                  <div className="text-right">
                    <dt className="text-[10px] font-medium text-slate-500">Saldo</dt>
                    <dd
                      className={cn(
                        "mt-0.5 text-sm font-semibold tabular-nums",
                        balanceDue > 0.009
                          ? "text-amber-700"
                          : "text-emerald-700"
                      )}
                    >
                      ${money(balanceDue)}
                    </dd>
                    {balanceBs !== null && (
                      <p className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-500">
                        Bs {money(balanceBs)}
                      </p>
                    )}
                  </div>
                </dl>
              </section>
            )}

            {showPagoMovilCard && effectivePagoMovil && (
              <section className="rounded-2xl border border-blue-200/80 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                      <Smartphone className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Pago Móvil
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Toca cualquier dato para copiarlo
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Saldo pendiente
                  </span>
                </div>

                {balanceBs !== null && (
                  <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                        Monto a transferir (Bs)
                      </p>
                      <p className="mt-0.5 text-lg font-bold tabular-nums leading-none text-emerald-900">
                        Bs {money(balanceBs)}
                      </p>
                      {appliedRate && appliedRate > 0 && (
                        <p className="mt-1 text-[10px] tabular-nums text-emerald-700/90">
                          Tasa ref: {money(appliedRate)} Bs/$
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText("amount", balanceBs.toFixed(2))}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 text-xs font-semibold text-emerald-800 shadow-2xs transition-all duration-150 hover:bg-emerald-50 active:scale-[0.98]"
                      aria-label="Copiar monto en Bolívares"
                    >
                      {copiedField === "amount" ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Copiar Bs</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50">
                  <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium text-slate-500">Banco</p>
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {effectivePagoMovil.bank}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText("bank", pagoMovilBankCode)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-95"
                      aria-label="Copiar código de banco"
                    >
                      {copiedField === "bank" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3 text-slate-400" />
                          <span>{pagoMovilBankCode}</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium text-slate-500">Cédula / RIF</p>
                      <p className="truncate font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {effectivePagoMovil.idNumber}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText("id", effectivePagoMovil.idNumber || "")}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-95"
                      aria-label="Copiar Cédula o RIF"
                    >
                      {copiedField === "id" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3 text-slate-400" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium text-slate-500">Teléfono</p>
                      <p className="truncate font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {effectivePagoMovil.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText("phone", effectivePagoMovil.phone || "")}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-95"
                      aria-label="Copiar teléfono de Pago Móvil"
                    >
                      {copiedField === "phone" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3 text-slate-400" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyText("all", copyAllPagoMovilText)}
                  className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 text-xs font-semibold text-blue-700 transition-all duration-150 hover:bg-blue-50 active:scale-[0.98]"
                >
                  {copiedField === "all" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Todos los datos copiados</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar todos los datos</span>
                    </>
                  )}
                </button>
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
