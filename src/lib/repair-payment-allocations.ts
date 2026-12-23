import type { RepairJob } from "@/lib/types";
import { cleanObject, safeJsonStringify } from "@/lib/json-guard";
import { getOfflineQueue } from "@/lib/offline-sync-manager";

export const POS_REPAIR_BATCH_STORAGE_KEY = "mm_pos_repair_batch";

export function getRepairRemaining(job: Pick<RepairJob, "estimatedCost" | "amountPaid" | "isPaid">): number {
  if (job.isPaid) return 0;
  return Math.max(0, Number(job.estimatedCost || 0) - Number(job.amountPaid || 0));
}

export function isRepairPayable(job: RepairJob): boolean {
  if (!job?.id || job.isDeleted) return false;
  if (job.status === "Completado" || job.status === "Garantía") return false;
  return getRepairRemaining(job) > 0.009;
}

export function hasOfflinePendingPaymentForRepair(userId: string | undefined, repairJobId: string): boolean {
  if (!userId || !repairJobId) return false;
  return getOfflineQueue(userId).some(
    (op) =>
      op.payload?.repairUpdate?.repairJobId === repairJobId ||
      Boolean(op.payload?.repairUpdates?.some((ru) => ru.repairJobId === repairJobId)),
  );
}

export function stripRepairForPosTransfer(job: RepairJob): RepairJob {
  return cleanObject({
    id: job.id,
    customerName: job.customerName,
    customerPhone: job.customerPhone,
    customerID: job.customerID,
    deviceMake: job.deviceMake,
    deviceModel: job.deviceModel,
    reportedIssue: job.reportedIssue,
    estimatedCost: job.estimatedCost,
    amountPaid: job.amountPaid,
    isPaid: job.isPaid,
    status: job.status,
    createdAt: job.createdAt,
    isPromo: job.isPromo,
    reservedParts: job.reservedParts,
    consumedParts: job.consumedParts,
    partsConsumed: job.partsConsumed,
    batchId: job.batchId,
    batchJobIds: job.batchJobIds,
  }) as RepairJob;
}

export function buildMultiRepairPosUrl(
  jobs: RepairJob[],
  userId?: string,
): { ok: true; url: string; jobs: RepairJob[] } | { ok: false; title: string; description: string } {
  const payable = jobs.filter(isRepairPayable);
  if (payable.length === 0) {
    return {
      ok: false,
      title: "Sin saldo pendiente",
      description: "Las reparaciones seleccionadas ya están pagadas o no se pueden cobrar.",
    };
  }

  for (const job of payable) {
    if (job.id && hasOfflinePendingPaymentForRepair(userId, job.id)) {
      return {
        ok: false,
        title: "Pago pendiente de sincronizar",
        description: `La orden ${job.id} tiene un pago offline en cola. Conecta a internet para validar el saldo antes de cobrar de nuevo.`,
      };
    }
  }

  const hasPromo = payable.some((j) => Boolean(j.isPromo));
  const hasNormal = payable.some((j) => !j.isPromo);
  if (hasPromo && hasNormal) {
    return {
      ok: false,
      title: "Tasas distintas en la selección",
      description: "No se pueden mezclar reparaciones en oferta (tasa reposición) con reparaciones a tasa BCV en un mismo cobro. Cóbralas por separado.",
    };
  }

  const cleanJobs = payable.map(stripRepairForPosTransfer);
  if (cleanJobs.length === 1) {
    const encoded = encodeURIComponent(safeJsonStringify(cleanJobs[0]));
    return { ok: true, url: `/dashboard/pos?repairJob=${encoded}`, jobs: cleanJobs };
  }

  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(POS_REPAIR_BATCH_STORAGE_KEY, safeJsonStringify(cleanJobs));
    } catch {
      // Si sessionStorage falla, el POS igualmente leerá los IDs de la query string.
    }
  }
  const ids = cleanJobs.map((j) => j.id).filter(Boolean).join(",");
  return {
    ok: true,
    url: `/dashboard/pos?repairBatch=1&ids=${encodeURIComponent(ids)}`,
    jobs: cleanJobs,
  };
}

export type RepairAllocationCandidate = {
  repairJobId: string;
  label: string;
  /** Saldo pendiente máximo a cubrir para esta reparación (en USD). */
  remaining: number;
};

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

/**
 * Distribuye un monto en USD entre varias reparaciones en cascada (orden FIFO):
 * cubre primero el equipo #1 hasta su saldo pendiente, el sobrante al #2, y así sucesivamente.
 */
export function computeCascadeRepairAllocations(
  candidates: RepairAllocationCandidate[],
  amountToDistribute: number,
): Record<string, number> {
  const result: Record<string, number> = {};
  let remainingPool = Math.max(0, round2(amountToDistribute));

  for (const item of candidates) {
    const cap = Math.max(0, round2(item.remaining));
    const applied = round2(Math.min(cap, remainingPool));
    result[item.repairJobId] = applied;
    remainingPool = round2(Math.max(0, remainingPool - applied));
  }

  return result;
}

export type AllocationValidationResult = {
  valid: boolean;
  sum: number;
  difference: number;
  error?: string;
};

/**
 * Valida una distribución manual/automática de abono entre múltiples reparaciones.
 */
export function validateRepairAllocations(
  candidates: RepairAllocationCandidate[],
  allocations: Record<string, number>,
  targetAmount: number,
): AllocationValidationResult {
  const expected = Math.max(0, round2(targetAmount));
  let sum = 0;

  for (const item of candidates) {
    const raw = Number(allocations[item.repairJobId] ?? 0);
    if (!Number.isFinite(raw) || raw < -0.001) {
      return {
        valid: false,
        sum: 0,
        difference: expected,
        error: `El monto asignado a ${item.repairJobId} no puede ser negativo.`,
      };
    }
    const cap = Math.max(0, round2(item.remaining));
    if (raw > cap + 0.01) {
      return {
        valid: false,
        sum: round2(sum + raw),
        difference: round2(expected - (sum + raw)),
        error: `${item.repairJobId} no puede recibir más de su saldo pendiente ($${cap.toFixed(2)}).`,
      };
    }
    sum = round2(sum + raw);
  }

  const maxCapTotal = round2(candidates.reduce((acc, c) => acc + Math.max(0, round2(c.remaining)), 0));
  const cappedExpected = Math.min(expected, maxCapTotal);
  const difference = round2(cappedExpected - sum);

  if (Math.abs(difference) > 0.02) {
    return {
      valid: false,
      sum,
      difference,
      error:
        difference > 0
          ? `Faltan $${difference.toFixed(2)} por asignar entre los equipos.`
          : `Sobran $${Math.abs(difference).toFixed(2)} en la asignación entre los equipos.`,
    };
  }

  return { valid: true, sum, difference: 0 };
}
