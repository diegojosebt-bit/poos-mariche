export type NormalizedWhatsAppPhone = {
  valid: boolean;
  digits: string;
  display: string;
  reason?: string;
};

const VENEZUELA_COUNTRY_CODE = "58";
const MAX_INPUT_LENGTH = 32;

function invalidPhone(reason: string): NormalizedWhatsAppPhone {
  return { valid: false, digits: "", display: "", reason };
}

function buildVenezuelanDisplay(digits: string): string {
  const localDigits = `0${digits.slice(2)}`;
  if (localDigits.length !== 11) return localDigits;
  return `${localDigits.slice(0, 4)}-${localDigits.slice(4)}`;
}

function normalizeVenezuelanDigits(digits: string): NormalizedWhatsAppPhone | null {
  if (digits.length !== 12 || !digits.startsWith(VENEZUELA_COUNTRY_CODE)) {
    return null;
  }

  return {
    valid: true,
    digits,
    display: buildVenezuelanDisplay(digits),
  };
}

/**
 * Limpia el valor mientras el usuario escribe. Conserva únicamente dígitos,
 * un "+" inicial, espacios y guiones. Los separadores de varios números se
 * transforman en espacio para que la validación posterior pueda rechazarlos.
 */
export function sanitizePhoneInput(raw: string): string {
  const input = String(raw ?? "");
  const withSeparators = input.replace(/[/;,]/g, " ");
  const withoutUnsupported = withSeparators.replace(/[^\d+\s-]/g, "");
  const trimmedStart = withoutUnsupported.replace(/^\s+/, "");
  const hasLeadingPlus = trimmedStart.startsWith("+");
  const withoutPlus = trimmedStart.replace(/\+/g, "");
  const cleaned = `${hasLeadingPlus ? "+" : ""}${withoutPlus}`
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_INPUT_LENGTH);

  return cleaned;
}

/**
 * Normaliza teléfonos venezolanos y números internacionales explícitos.
 * El valor canónico para WhatsApp es el que devuelve `digits`.
 */
export function normalizeWhatsAppPhone(raw: unknown): NormalizedWhatsAppPhone {
  const original = String(raw ?? "").trim();
  if (!original) {
    return invalidPhone("Ingresa un número de teléfono.");
  }

  if (/\s{2,}/.test(original)) {
    return invalidPhone("Ingresa un solo número de teléfono.");
  }

  if (original.includes("@")) {
    const afterAt = original.slice(original.indexOf("@") + 1);
    const looksLikeEmail =
      /[A-Za-z]/.test(afterAt) ||
      /\.[A-Za-z]{2,}/.test(afterAt) ||
      afterAt.includes("@");
    if (looksLikeEmail) {
      return invalidPhone("No es un número de teléfono: parece un correo o un usuario.");
    }
  }

  if (/[/;,]/.test(original)) {
    return invalidPhone("Ingresa un solo número de teléfono, sin varios separados por /.");
  }

  const digitGroups = original
    .split(/\s+/)
    .map((group) => group.replace(/\D/g, ""))
    .filter((group) => group.length >= 7);

  if (digitGroups.length > 1) {
    return invalidPhone("Ingresa un solo número de teléfono.");
  }

  const digits = original.replace(/\D/g, "");
  if (!digits) {
    return invalidPhone("El teléfono no contiene dígitos válidos.");
  }

  if (/^(\d)\1{6,}$/.test(digits)) {
    return invalidPhone("El teléfono no puede ser una secuencia de dígitos repetidos.");
  }

  const hasExplicitPlus = /^\s*\+/.test(original);
  const hasInternationalZeroZero = /^\s*00/.test(original);

  const venezuelan = normalizeVenezuelanDigits(digits);
  if (venezuelan) return venezuelan;

  if (digits.startsWith("0") && digits.length === 11) {
    return normalizeVenezuelanDigits(`${VENEZUELA_COUNTRY_CODE}${digits.slice(1)}`) ??
      invalidPhone("El teléfono venezolano no tiene una longitud válida.");
  }

  if (digits.startsWith("4") && digits.length === 10) {
    return normalizeVenezuelanDigits(`${VENEZUELA_COUNTRY_CODE}${digits}`) ??
      invalidPhone("El teléfono venezolano no tiene una longitud válida.");
  }

  if (hasExplicitPlus || hasInternationalZeroZero) {
    const internationalDigits = hasInternationalZeroZero ? digits.slice(2) : digits;
    if (internationalDigits.length >= 11 && internationalDigits.length <= 15) {
      const internationalVenezuelan = normalizeVenezuelanDigits(internationalDigits);
      if (internationalVenezuelan) return internationalVenezuelan;

      return {
        valid: true,
        digits: internationalDigits,
        display: `+${internationalDigits}`,
      };
    }

    return invalidPhone("El número internacional debe tener entre 11 y 15 dígitos.");
  }

  return invalidPhone("Usa un número venezolano (0412..., 412...) o un número internacional con +.");
}

/** Formato legible para tickets, tablas y exportaciones. */
export function formatPhoneDisplay(raw: unknown): string {
  const cleaned = String(raw ?? "")
    .replace(/@/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const normalized = normalizeWhatsAppPhone(cleaned);
  return normalized.valid ? normalized.display : cleaned;
}

/** Construye la URL de WhatsApp sólo cuando el teléfono es válido. */
export function buildWhatsAppUrl(phone: unknown, message?: string): string | null {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized.valid) return null;

  const text = typeof message === "string" && message.length > 0
    ? `?text=${encodeURIComponent(message)}`
    : "";

  return `https://wa.me/${normalized.digits}${text}`;
}
