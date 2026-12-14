export const VENEZUELA_BANKS = [
  "0102 - Banco de Venezuela",
  "0134 - Banesco",
  "0105 - Mercantil",
  "0108 - Provincial",
  "0172 - Bancamiga",
  "0191 - BNC",
  "0114 - Bancaribe",
  "0115 - Exterior",
  "0175 - Bicentenario",
  "0163 - Tesoro",
  "0151 - BFC",
  "0174 - Banplus",
  "0138 - Banco Plaza",
  "0156 - 100% Banco",
  "0177 - Banfanb",
  "0168 - Bancrecer",
  "0169 - Mi Banco",
] as const;

/** Limpia un número de teléfono Pago Móvil a solo dígitos (máx. 11). */
export function sanitizePagoMovilPhone(value: string | null | undefined): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("58") && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  return digits.slice(0, 11);
}

/** Valida que el teléfono Pago Móvil tenga 11 dígitos venezolanos válidos (0412/0414/0416/0424/0426/etc.). */
export function isValidPagoMovilPhone(value: string | null | undefined): boolean {
  const clean = sanitizePagoMovilPhone(value);
  return /^04(12|14|16|22|24|26)\d{7}$/.test(clean) || /^0\d{10}$/.test(clean);
}

/** Normaliza Cédula o RIF en mayúsculas sin espacios extra. */
export function normalizePagoMovilId(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

/** Extrae el código interbancario de 4 dígitos si existe (ej. "0102 - Banco de Venezuela" -> "0102"). */
export function extractBankCode(bank: string | null | undefined): string {
  const match = String(bank ?? "").trim().match(/^(\d{4})/);
  return match ? match[1] : String(bank ?? "").trim();
}
