"use client";

import QRCode from "qrcode";
import type { Firestore } from "firebase/firestore";
import { deleteDoc, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import type { AppSettings, PublicBusinessPayment, RepairJob, RepairStatus, UserProfile } from "./types";
import { normalizeWhatsAppPhone } from "./phone";
import { normalizePagoMovilId, sanitizePagoMovilPhone } from "./pago-movil";

export const PUBLIC_REPAIR_TRACKING_COLLECTION = "public_repair_tracking";
export const PUBLIC_BUSINESS_PAYMENT_COLLECTION = "public_business_payment";

export type SyncPublicRepairTrackingResult = {
  ok: boolean;
  code?: string;
  message?: string;
};

export function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const cleaned: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      (cleaned as Record<string, unknown>)[key] = value;
    }
  }
  return cleaned;
}

export const REPAIR_STATUSES: RepairStatus[] = [
  "Pendiente",
  "En reparación",
  "Pagado",
  "Listo",
  "Completado",
  "Garantía",
];

export interface PublicRepairTrackingPagoMovil {
  showPagoMovil: boolean;
  bank?: string;
  idNumber?: string;
  phone?: string;
}

export interface PublicRepairTracking {
  code: string;
  ownerUid: string;
  businessName: string;
  businessPhone?: string;
  businessLogoUrl?: string;
  warrantyPolicy?: string;
  pickupPolicy?: string;
  customerLabel: string;
  deviceLabel: string;
  status: RepairStatus;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  isPromo?: boolean;
  exchangeRate?: number;
  pagoMovil?: PublicRepairTrackingPagoMovil;
  batchId?: string;
  siblingCodes?: string[];
  createdAt: string;
  updatedAt: string;
}

type BuildPublicTrackingArgs = {
  repairJob: RepairJob;
  profile?: UserProfile | null;
  ownerUid: string;
  now?: string;
  bcvRate?: number;
  parallelRate?: number;
};

export function normalizeTrackingCode(code: string | null | undefined): string {
  const raw = String(code ?? "").trim();
  if (!raw) return "";

  let candidate = raw;
  if (candidate.includes("/seguimiento/")) {
    candidate = candidate.split("/seguimiento/").pop() || "";
  }

  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    // Si viene mal codificado, se usa el texto original.
  }

  return candidate
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 64);
}

export function isRepairStatus(value: unknown): value is RepairStatus {
  return (
    typeof value === "string" &&
    (REPAIR_STATUSES as string[]).includes(value)
  );
}

export function isSafeBusinessLogoUrl(
  value: string | null | undefined
): value is string {
  if (typeof value !== "string" || !value) return false;
  return value.startsWith("data:image/") || value.startsWith("https://");
}

function toFiniteAmount(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function buildCustomerLabel(customerName: string | undefined): string {
  const parts = String(customerName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) return "Cliente";
  if (parts.length === 1) return parts[0];

  const firstName = parts[0];
  const lastInitial = parts[parts.length - 1]?.charAt(0).toUpperCase() || "";
  return lastInitial ? `${firstName} ${lastInitial}.` : firstName;
}

function buildDeviceLabel(repairJob: RepairJob): string {
  const brand = String(repairJob.deviceMake || "").trim();
  const model = String(repairJob.deviceModel || "").trim();
  if (!brand) return model || "Equipo";
  if (!model) return brand;
  if (model.toLowerCase().startsWith(brand.toLowerCase())) return model;
  return `${brand} ${model}`.trim();
}

/**
 * Construye únicamente la ficha pública permitida. No incluye teléfono,
 * cédula, dirección, patrón, contraseñas, IMEI, notas ni costos internos.
 */
export function buildPublicRepairTracking({
  repairJob,
  profile,
  ownerUid,
  now,
  bcvRate,
  parallelRate,
}: BuildPublicTrackingArgs): PublicRepairTracking | null {
  const code = normalizeTrackingCode(repairJob.id);
  if (!code || !ownerUid) return null;

  const totalAmount = toFiniteAmount(repairJob.estimatedCost);
  const paidAmount = toFiniteAmount(repairJob.amountPaid);
  const timestamp = now || new Date().toISOString();
  const normalizedBusinessPhone = normalizeWhatsAppPhone(profile?.businessPhone);
  const logoUrl =
    profile?.showTicketLogo && isSafeBusinessLogoUrl(profile.ticketLogoUrl)
      ? profile.ticketLogoUrl
      : undefined;

  const isPromo = Boolean(repairJob.isPromo);
  const rawRate = isPromo ? (parallelRate ?? bcvRate) : bcvRate;
  const exchangeRate =
    typeof rawRate === "number" && Number.isFinite(rawRate) && rawRate > 0
      ? rawRate
      : undefined;

  const pagoMovilBank = profile?.pagoMovilBank?.trim() || undefined;
  const pagoMovilId = normalizePagoMovilId(profile?.pagoMovilId) || undefined;
  const pagoMovilPhone = sanitizePagoMovilPhone(profile?.pagoMovilPhone) || undefined;
  const showPagoMovil = Boolean(
    profile?.showPagoMovilOnRepairTracking &&
    pagoMovilBank &&
    pagoMovilId &&
    pagoMovilPhone
  );
  const pagoMovil: PublicRepairTrackingPagoMovil | undefined = showPagoMovil
    ? {
        showPagoMovil: true,
        bank: pagoMovilBank,
        idNumber: pagoMovilId,
        phone: pagoMovilPhone,
      }
    : undefined;

  const rawBatchId = typeof repairJob.batchId === "string" ? repairJob.batchId.trim() : "";
  const siblingCodes = (() => {
    if (!Array.isArray(repairJob.batchJobIds) || repairJob.batchJobIds.length < 2) {
      return undefined;
    }
    const seen = new Set<string>();
    const list: string[] = [];
    for (const rawId of repairJob.batchJobIds) {
      const normalizedId = normalizeTrackingCode(rawId);
      if (normalizedId && !seen.has(normalizedId)) {
        seen.add(normalizedId);
        list.push(normalizedId);
      }
    }
    if (!seen.has(code)) {
      list.unshift(code);
    }
    return list.length > 1 ? list.slice(0, 20) : undefined;
  })();

  return {
    code,
    ownerUid,
    businessName: profile?.businessName?.trim() || "Cobranza Online",
    businessPhone: normalizedBusinessPhone.valid
      ? normalizedBusinessPhone.digits
      : undefined,
    businessLogoUrl: logoUrl,
    warrantyPolicy: profile?.repairWarrantyPolicy?.trim() || undefined,
    pickupPolicy: profile?.repairPickupPolicy?.trim() || undefined,
    customerLabel: buildCustomerLabel(repairJob.customerName),
    deviceLabel: buildDeviceLabel(repairJob),
    status: isRepairStatus(repairJob.status) ? repairJob.status : "Pendiente",
    totalAmount,
    paidAmount,
    balanceDue: Math.max(0, totalAmount - paidAmount),
    isPromo,
    exchangeRate,
    pagoMovil,
    batchId: rawBatchId || undefined,
    siblingCodes,
    createdAt: repairJob.createdAt || timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Sincroniza la ficha pública sin bloquear la operación principal.
 * Si falla (reglas, red, offline), sólo deja un warning.
 */
export async function syncPublicRepairTracking(args: {
  firestore: Firestore;
  ownerUid: string;
  profile?: UserProfile | null;
  repairJob: RepairJob;
  now?: string;
  requireOnline?: boolean;
  bcvRate?: number;
  parallelRate?: number;
}): Promise<SyncPublicRepairTrackingResult> {
  try {
    if (
      args.requireOnline &&
      typeof navigator !== "undefined" &&
      !navigator.onLine
    ) {
      return {
        ok: false,
        code: "unavailable",
        message: "Sin conexión a internet.",
      };
    }

    const payload = buildPublicRepairTracking(args);
    if (!payload) {
      return {
        ok: false,
        code: "invalid-argument",
        message: "La reparación no tiene un código de seguimiento válido.",
      };
    }

    const cleanPayload = stripUndefined(
      payload as unknown as Record<string, unknown>
    ) as Partial<PublicRepairTracking>;

    await setDoc(
      doc(args.firestore, PUBLIC_REPAIR_TRACKING_COLLECTION, payload.code),
      cleanPayload,
      { merge: true }
    );
    return { ok: true };
  } catch (error: any) {
    const code = typeof error?.code === "string" ? error.code : "unknown";
    const message =
      typeof error?.message === "string"
        ? error.message
        : "No se pudo sincronizar la ficha pública.";

    console.warn("[RepairTracking] No se pudo sincronizar la ficha pública:", {
      code,
      message,
      codeRepair: args.repairJob.id,
      ownerUid: args.ownerUid,
    });

    return { ok: false, code, message };
  }
}

/** Elimina la proyección pública cuando la reparación se elimina del negocio. */
export async function removePublicRepairTracking(
  firestore: Firestore,
  code: string
): Promise<boolean> {
  const normalized = normalizeTrackingCode(code);
  if (!normalized) return false;

  try {
    await deleteDoc(
      doc(firestore, PUBLIC_REPAIR_TRACKING_COLLECTION, normalized)
    );
    return true;
  } catch (error) {
    console.warn("[RepairTracking] No se pudo eliminar la ficha pública:", error);
    return false;
  }
}

/** Consulta puntual por ID exacto. Nunca usa list/getDocs. */
export async function fetchPublicRepairTracking(
  firestore: Firestore,
  code: string
): Promise<PublicRepairTracking | null> {
  const normalized = normalizeTrackingCode(code);
  if (!normalized) return null;

  const snapshot = await getDoc(
    doc(firestore, PUBLIC_REPAIR_TRACKING_COLLECTION, normalized)
  );
  if (!snapshot.exists()) return null;

  return parsePublicRepairTrackingData(normalized, snapshot.data());
}

function parsePublicRepairTrackingData(
  code: string,
  rawData: unknown
): PublicRepairTracking | null {
  const data = (rawData || {}) as Partial<PublicRepairTracking>;

  if (!isRepairStatus(data.status)) return null;

  return {
    code,
    ownerUid: typeof data.ownerUid === "string" ? data.ownerUid : "",
    businessName:
      typeof data.businessName === "string" && data.businessName.trim()
        ? data.businessName
        : "Cobranza Online",
    businessPhone:
      typeof data.businessPhone === "string" ? data.businessPhone : undefined,
    businessLogoUrl: isSafeBusinessLogoUrl(data.businessLogoUrl)
      ? data.businessLogoUrl
      : undefined,
    warrantyPolicy:
      typeof data.warrantyPolicy === "string" ? data.warrantyPolicy : undefined,
    pickupPolicy:
      typeof data.pickupPolicy === "string" ? data.pickupPolicy : undefined,
    customerLabel:
      typeof data.customerLabel === "string" && data.customerLabel.trim()
        ? data.customerLabel
        : "Cliente",
    deviceLabel:
      typeof data.deviceLabel === "string" && data.deviceLabel.trim()
        ? data.deviceLabel
        : "Equipo",
    status: data.status,
    totalAmount: toFiniteAmount(data.totalAmount),
    paidAmount: toFiniteAmount(data.paidAmount),
    balanceDue: toFiniteAmount(data.balanceDue),
    isPromo: Boolean(data.isPromo),
    exchangeRate:
      typeof data.exchangeRate === "number" &&
      Number.isFinite(data.exchangeRate) &&
      data.exchangeRate > 0
        ? data.exchangeRate
        : undefined,
    pagoMovil:
      data.pagoMovil && typeof data.pagoMovil === "object"
        ? {
            showPagoMovil: Boolean(data.pagoMovil.showPagoMovil),
            bank:
              typeof data.pagoMovil.bank === "string" && data.pagoMovil.bank.trim()
                ? data.pagoMovil.bank.trim()
                : undefined,
            idNumber:
              typeof data.pagoMovil.idNumber === "string" && data.pagoMovil.idNumber.trim()
                ? normalizePagoMovilId(data.pagoMovil.idNumber)
                : undefined,
            phone:
              typeof data.pagoMovil.phone === "string" && data.pagoMovil.phone.trim()
                ? sanitizePagoMovilPhone(data.pagoMovil.phone)
                : undefined,
          }
        : undefined,
    batchId:
      typeof data.batchId === "string" && data.batchId.trim()
        ? data.batchId.trim()
        : undefined,
    siblingCodes: Array.isArray(data.siblingCodes)
      ? (() => {
          const seen = new Set<string>();
          const list: string[] = [];
          for (const entry of data.siblingCodes) {
            const normalizedEntry = normalizeTrackingCode(
              typeof entry === "string" ? entry : ""
            );
            if (normalizedEntry && !seen.has(normalizedEntry)) {
              seen.add(normalizedEntry);
              list.push(normalizedEntry);
            }
          }
          return list.length > 1 ? list.slice(0, 20) : undefined;
        })()
      : undefined,
    createdAt:
      typeof data.createdAt === "string"
        ? data.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof data.updatedAt === "string"
        ? data.updatedAt
        : new Date().toISOString(),
  };
}

function parsePublicBusinessPaymentData(
  ownerUid: string,
  rawData: unknown
): PublicBusinessPayment | null {
  if (!rawData || typeof rawData !== "object") return null;
  const data = rawData as Partial<PublicBusinessPayment>;

  const bcvRate =
    typeof data.bcvRate === "number" && Number.isFinite(data.bcvRate) && data.bcvRate > 0
      ? data.bcvRate
      : undefined;
  const parallelRate =
    typeof data.parallelRate === "number" &&
    Number.isFinite(data.parallelRate) &&
    data.parallelRate > 0
      ? data.parallelRate
      : undefined;

  return {
    ownerUid: typeof data.ownerUid === "string" && data.ownerUid ? data.ownerUid : ownerUid,
    showPagoMovil: Boolean(data.showPagoMovil),
    pagoMovilBank:
      typeof data.pagoMovilBank === "string" && data.pagoMovilBank.trim()
        ? data.pagoMovilBank.trim()
        : undefined,
    pagoMovilId:
      typeof data.pagoMovilId === "string" && data.pagoMovilId.trim()
        ? normalizePagoMovilId(data.pagoMovilId)
        : undefined,
    pagoMovilPhone:
      typeof data.pagoMovilPhone === "string" && data.pagoMovilPhone.trim()
        ? sanitizePagoMovilPhone(data.pagoMovilPhone)
        : undefined,
    bcvRate,
    parallelRate,
    updatedAt:
      typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
  };
}

export function buildPublicBusinessPaymentPayload(args: {
  ownerUid: string;
  profile?: Partial<UserProfile> | null;
  settings?: Partial<AppSettings> | null;
  bcvRate?: number;
  parallelRate?: number;
  now?: string;
}): PublicBusinessPayment {
  const bcv = args.bcvRate ?? args.settings?.bcvRate;
  const parallel = args.parallelRate ?? args.settings?.parallelRate;

  return {
    ownerUid: args.ownerUid,
    showPagoMovil: Boolean(args.profile?.showPagoMovilOnRepairTracking),
    pagoMovilBank: args.profile?.pagoMovilBank?.trim() || "",
    pagoMovilId: normalizePagoMovilId(args.profile?.pagoMovilId) || "",
    pagoMovilPhone: sanitizePagoMovilPhone(args.profile?.pagoMovilPhone) || "",
    ...(typeof bcv === "number" && Number.isFinite(bcv) && bcv > 0
      ? { bcvRate: bcv }
      : {}),
    ...(typeof parallel === "number" && Number.isFinite(parallel) && parallel > 0
      ? { parallelRate: parallel }
      : {}),
    updatedAt: args.now || new Date().toISOString(),
  };
}

/**
 * Sincroniza la ficha pública de Pago Móvil y tasas del negocio en `public_business_payment/{ownerUid}`.
 */
export async function syncPublicBusinessPayment(args: {
  firestore: Firestore;
  ownerUid: string;
  profile?: Partial<UserProfile> | null;
  settings?: Partial<AppSettings> | null;
  bcvRate?: number;
  parallelRate?: number;
  now?: string;
}): Promise<boolean> {
  if (!args.ownerUid) return false;
  try {
    const payload = buildPublicBusinessPaymentPayload(args);
    await setDoc(
      doc(args.firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, args.ownerUid),
      stripUndefined(payload as unknown as Record<string, unknown>),
      { merge: true }
    );
    return true;
  } catch (error) {
    console.warn("[RepairTracking] No se pudo sincronizar public_business_payment:", error);
    return false;
  }
}

/** Consulta puntual por ownerUid para la vista pública de seguimiento QR. */
export async function fetchPublicBusinessPayment(
  firestore: Firestore,
  ownerUid: string
): Promise<PublicBusinessPayment | null> {
  const cleanUid = String(ownerUid || "").trim();
  if (!cleanUid) return null;

  const snapshot = await getDoc(
    doc(firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, cleanUid)
  );
  if (!snapshot.exists()) return null;

  return parsePublicBusinessPaymentData(cleanUid, snapshot.data());
}

/** Escucha en tiempo real la ficha pública de pago y tasas del negocio. */
export function subscribePublicBusinessPayment(
  firestore: Firestore,
  ownerUid: string,
  onData: (payment: PublicBusinessPayment | null) => void,
  onError?: (error: Error) => void
): () => void {
  const cleanUid = String(ownerUid || "").trim();
  if (!cleanUid) {
    onData(null);
    return () => {};
  }

  return onSnapshot(
    doc(firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, cleanUid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(parsePublicBusinessPaymentData(cleanUid, snapshot.data()));
    },
    (error) => onError?.(error)
  );
}

/**
 * Escucha sólo la ficha pública del código consultado. Se usa únicamente en
 * `/seguimiento/[code]` para que el cliente vea el cambio a "Listo" en vivo.
 */
export function subscribePublicRepairTracking(
  firestore: Firestore,
  code: string,
  onData: (tracking: PublicRepairTracking | null) => void,
  onError: (error: Error) => void
): () => void {
  const normalized = normalizeTrackingCode(code);
  if (!normalized) {
    onData(null);
    return () => {};
  }

  return onSnapshot(
    doc(firestore, PUBLIC_REPAIR_TRACKING_COLLECTION, normalized),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(parsePublicRepairTrackingData(normalized, snapshot.data()));
    },
    (error) => onError(error)
  );
}

export function buildRepairTrackingUrl(code: string): string {
  const normalized = normalizeTrackingCode(code);
  const configuredBase = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const base = configuredBase
    ? configuredBase
    : typeof window !== "undefined"
      ? window.location.origin
      : "https://cobranza.store";

  return `${base.replace(/\/$/, "")}/seguimiento/${encodeURIComponent(normalized)}`;
}

export async function buildRepairTrackingQrSvg(code: string): Promise<string> {
  const normalized = normalizeTrackingCode(code);
  if (!normalized) return "";

  try {
    return await QRCode.toString(buildRepairTrackingUrl(normalized), {
      type: "svg",
      margin: 1,
      width: 108,
      errorCorrectionLevel: "M",
    });
  } catch (error) {
    console.warn("[RepairTracking] No se pudo generar el QR:", error);
    return "";
  }
}
