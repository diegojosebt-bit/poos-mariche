"use client";

import QRCode from "qrcode";
import type { Firestore } from "firebase/firestore";
import { deleteDoc, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import type { RepairJob, RepairStatus, UserProfile } from "./types";
import { normalizeWhatsAppPhone } from "./phone";

export const PUBLIC_REPAIR_TRACKING_COLLECTION = "public_repair_tracking";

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
  createdAt: string;
  updatedAt: string;
}

type BuildPublicTrackingArgs = {
  repairJob: RepairJob;
  profile?: UserProfile | null;
  ownerUid: string;
  now?: string;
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
