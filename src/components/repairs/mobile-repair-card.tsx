"use client";

import { useState } from "react";
import { ChevronDown, Lock } from "lucide-react";
import { format as formatDate, parseISO } from "date-fns";
import { es } from "date-fns/locale";

import type { RepairJob, RepairStatus } from "@/lib/types";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { ActionsCell, ServiceTimer } from "@/components/repairs/columns";
import { RepairQrDialog } from "@/components/repairs/repair-qr-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { isRepairPayable } from "@/lib/repair-payment-allocations";

type MobileRepairCardProps = {
  job: RepairJob;
  table: any;
};

type StatusBadge = {
  label: string;
  className: string;
};

export function MobileRepairCard({ job, table }: MobileRepairCardProps) {
  const { format, getSymbol, currency, bcvRate } = useCurrency();
  const { profile } = useDashboardStore();
  const [expanded, setExpanded] = useState(false);

  const estimated = Number(job.estimatedCost || 0);
  const amountPaid = Number(job.amountPaid || 0);
  const remaining = Math.max(0, estimated - amountPaid);
  const isDeleted = job.isDeleted === true;
  const hasDebt = !isDeleted && remaining > 0.009 && !job.isPaid;
  const isUpToDate = !hasDebt;
  const isDelivered = job.status === "Completado";
  const isReady = job.status === "Listo";
  const isInRepair = job.status === "En reparación" || job.status === "Pagado";
  const isWarranty = job.status === "Garantía";
  const isPending = job.status === "Pendiente";
  const trackingFlowEnabled = profile?.showRepairQr !== false;
  const deviceLabel =
    [job.deviceMake, job.deviceModel].filter(Boolean).join(" ") || "Sin equipo";

  const statusBadge: StatusBadge = isDeleted
    ? {
        label: "Eliminada",
        className: "bg-slate-100 text-slate-500 line-through",
      }
    : isDelivered
      ? {
          label: "Entregado",
          className: "bg-slate-100 text-slate-700",
        }
      : isWarranty
        ? {
            label: "Garantía",
            className: "bg-indigo-50 text-indigo-700",
          }
        : !trackingFlowEnabled
          ? isUpToDate
            ? {
                label: "Por entregar",
                className: "bg-blue-50 text-blue-700",
              }
            : {
                label: "Deudor",
                className: "bg-rose-50 text-rose-700",
              }
          : isReady
            ? {
                label: "Listo para retirar",
                className: "bg-emerald-50 text-emerald-700",
              }
            : isInRepair
              ? {
                  label: "En reparación",
                  className: "bg-blue-50 text-blue-700",
                }
              : isPending
                ? {
                    label: "En taller",
                    className: "bg-amber-50 text-amber-800",
                  }
                : {
                    label: "Deudor",
                    className: "bg-rose-50 text-rose-700",
                  };

  const secondaryAmount = currency === "Bs"
    ? `Bs ${format(estimated * (bcvRate || 1))}`
    : hasDebt
      ? `Saldo $${format(remaining)}`
      : "Pagado";

  const toggle = () => setExpanded((value) => !value);
  const canSelectForPay = isRepairPayable(job);
  const meta = table?.options?.meta as {
    selectedRepairIds?: string[];
    onToggleRepairSelect?: (id: string) => void;
  } | undefined;
  const isSelected = Boolean(job.id && meta?.selectedRepairIds?.includes(job.id));

  const createdDateLabel = (() => {
    if (!job.createdAt) return null;
    try {
      const parsed = parseISO(job.createdAt);
      if (Number.isNaN(parsed.getTime())) return null;
      return formatDate(parsed, "dd/MM/yy · hh:mm a", { locale: es });
    } catch {
      return null;
    }
  })();

  return (
    <article
      className={cn(
        "overflow-hidden rounded-xl border p-3 shadow-2xs space-y-2.5 transition-colors",
        hasDebt
          ? "border-rose-300 border-l-4 border-l-rose-600 bg-rose-100/70"
          : "border-slate-200/80 bg-white",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={`${job.customerName}. ${statusBadge.label}. Toca para ver el detalle`}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          }
        }}
        className="flex cursor-pointer items-start justify-between gap-3 transition-colors active:opacity-80"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {canSelectForPay && meta?.onToggleRepairSelect && job.id && (
            <div
              className="pt-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <Checkbox
                checked={isSelected}
                onCheckedChange={() => meta.onToggleRepairSelect?.(job.id!)}
                aria-label={`Seleccionar orden ${job.id} para cobro múltiple`}
                className="h-4 w-4 rounded border-slate-300 data-[state=checked]:border-blue-600 data-[state=checked]:bg-blue-600"
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">
              {job.customerName}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
              <span className="shrink-0 font-mono">{job.id || "—"}</span>
              {Array.isArray(job.batchJobIds) && job.batchJobIds.length > 1 && (
                <span className="shrink-0 rounded bg-blue-50 px-1 py-px text-[9px] font-semibold text-blue-700 border border-blue-200/70">
                  Lote · {job.batchJobIds.length}
                </span>
              )}
              <span className="truncate">{deviceLabel}</span>
            </p>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div className="flex items-center justify-end gap-1">
            <p
              className={cn(
                "whitespace-nowrap text-sm tabular-nums",
                hasDebt ? "text-rose-700 font-bold" : "text-slate-900 font-semibold",
              )}
            >
              ${format(estimated)}
            </p>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200",
                expanded && "rotate-180",
              )}
              aria-hidden
            />
          </div>
          <p
            className={cn(
              "whitespace-nowrap text-[11px] tabular-nums",
              hasDebt ? "text-rose-600 font-semibold" : "text-slate-500",
            )}
          >
            {secondaryAmount}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0",
              statusBadge.className,
            )}
            title={statusBadge.label}
          >
            {statusBadge.label}
          </span>
          {createdDateLabel && (
            <span className="truncate text-[10px] tabular-nums text-slate-400">
              {createdDateLabel}
            </span>
          )}
        </div>

        {!isDeleted && (
          <div className="flex shrink-0 items-center gap-1.5">
            <RepairQrDialog repairJob={job} />
            <ActionsCell
              repairJob={job}
              table={table}
              mobile
              showTrackingButton={false}
            />
          </div>
        )}
      </div>

      <div
        aria-hidden={!expanded}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          expanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0 pointer-events-none",
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
            {isDeleted ? (
              <div className="space-y-0.5">
                <span className="text-[11px] font-medium text-rose-600">
                  Motivo de eliminación
                </span>
                <p className="text-xs leading-snug text-slate-700">
                  {job.deletionReason || "Sin motivo registrado"}
                </p>
              </div>
            ) : (
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <dt className="text-[11px] text-slate-500">Total</dt>
                  <dd
                    className={cn(
                      "tabular-nums",
                      hasDebt ? "text-rose-700 font-bold" : "text-slate-900 font-semibold",
                    )}
                  >
                    {getSymbol()}{format(estimated)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500">Pagado</dt>
                  <dd
                    className={cn(
                      "tabular-nums",
                      amountPaid <= 0
                        ? "text-slate-400 font-medium"
                        : hasDebt
                          ? "text-amber-700 font-semibold"
                          : "text-blue-700 font-semibold",
                    )}
                  >
                    {getSymbol()}{format(amountPaid)}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-[11px] text-slate-500">Saldo</dt>
                  {hasDebt ? (
                    <dd className="inline-flex items-center justify-end gap-1 text-rose-600 font-semibold tabular-nums">
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>{getSymbol()}{format(remaining)}</span>
                    </dd>
                  ) : (
                    <dd className="mt-0.5">
                      <span className="inline-flex items-center rounded-md border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        $0.00 Al día
                      </span>
                    </dd>
                  )}
                </div>
              </dl>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
              <span className="font-mono text-[10px] text-slate-400">
                {job.id || "—"}
              </span>
              <ServiceTimer
                createdAt={job.createdAt}
                completedAt={job.completedAt}
                status={job.status as RepairStatus}
              />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
