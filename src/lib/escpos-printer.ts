'use client';

import type { RepairJob, Sale, UserProfile, Payment } from './types';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { buildRepairTrackingUrl } from './repair-tracking';
import { formatPhoneDisplay } from './phone';

export const PRINTER_CONFIG_STORAGE_KEY = 'mm_printer_config';

export type PrinterMode = 'browser' | 'escpos';
export type PrinterConnectionType = 'serial' | 'bluetooth';
export type PrinterPaperWidth = '58mm' | '80mm';
export type PrinterFontSize = 'compact' | 'normal' | 'large';
export type SerialBaudRate = 9600 | 115200;

export interface PrinterConfig {
  mode: PrinterMode;
  connection: PrinterConnectionType;
  paperWidth: PrinterPaperWidth;
  fontSize: PrinterFontSize;
  autoCut: boolean;
  baudRate?: SerialBaudRate;
  deviceName?: string;
}

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  mode: 'browser',
  connection: 'serial',
  paperWidth: '58mm',
  fontSize: 'normal',
  autoCut: true,
  baudRate: 9600,
};

export interface EscPosTicketRow {
  left: string;
  right: string;
  bold?: boolean;
  doubleHeight?: boolean;
}

export interface EscPosTicketSection {
  title?: string;
  lines?: string[];
  rows?: EscPosTicketRow[];
  centeredLines?: string[];
  dividerAfter?: 'dashed' | 'solid' | 'none';
}

export interface EscPosTicketPayload {
  /**
   * URL o Base64 opcional del logo del negocio.
   * Reservado para futura implementación de impresión bitmap nativa (`GS v 0`).
   */
  logoUrl?: string;
  businessName: string;
  businessMeta?: string[];
  title: string;
  subtitle?: string;
  dateLine?: string;
  sections: EscPosTicketSection[];
  totals?: EscPosTicketRow[];
  footerLines?: string[];
  /** URL del seguimiento público; si existe, se imprime como QR nativo ESC/POS. */
  qrUrl?: string;
  /** Texto breve bajo el QR (la referencia de la orden ya viaja en el ticket). */
  qrCaption?: string;
  /** Permite concatenar sub-tickets con línea de corte entre sí (ej. Cliente + Interno + Etiqueta). */
  extraTickets?: Omit<EscPosTicketPayload, 'extraTickets'>[];
}

export type PrintDirectResult =
  | { ok: true; method: 'escpos' }
  | { ok: false; fallback: true; reason?: string };

// Estado singleton de conexión activa en la pestaña actual
let activeSerialPort: any = null;
let activeBluetoothDevice: any = null;
let activeBluetoothCharacteristic: any = null;
const connectionListeners = new Set<() => void>();

function notifyConnectionChange() {
  connectionListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignorar errores de listener
    }
  });
}

export function subscribePrinterConnection(listener: () => void): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

export function loadPrinterConfig(): PrinterConfig {
  if (typeof window === 'undefined') return DEFAULT_PRINTER_CONFIG;
  try {
    const raw = window.localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_PRINTER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<PrinterConfig>;
    return {
      mode: parsed.mode === 'escpos' ? 'escpos' : 'browser',
      connection: parsed.connection === 'bluetooth' ? 'bluetooth' : 'serial',
      paperWidth: parsed.paperWidth === '80mm' ? '80mm' : '58mm',
      fontSize:
        parsed.fontSize === 'compact' || parsed.fontSize === 'large'
          ? parsed.fontSize
          : 'normal',
      autoCut: typeof parsed.autoCut === 'boolean' ? parsed.autoCut : true,
      baudRate: parsed.baudRate === 115200 ? 115200 : 9600,
      deviceName: parsed.deviceName || undefined,
    };
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export function savePrinterConfig(config: PrinterConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRINTER_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignorar cuota o modo privado restringido
  }
}

export function getBrowserPrinterSupport(): {
  serial: boolean;
  bluetooth: boolean;
  anySupported: boolean;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { serial: false, bluetooth: false, anySupported: false };
  }
  const nav = navigator as any;
  const serial = Boolean(nav.serial && typeof nav.serial.requestPort === 'function');
  const bluetooth = Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
  return {
    serial,
    bluetooth,
    anySupported: serial || bluetooth,
  };
}

export function isPrinterConnected(connectionType?: PrinterConnectionType): boolean {
  const type = connectionType ?? loadPrinterConfig().connection;
  if (type === 'serial') {
    return Boolean(activeSerialPort && activeSerialPort.writable);
  }
  return Boolean(
    activeBluetoothDevice &&
      activeBluetoothDevice.gatt?.connected &&
      activeBluetoothCharacteristic
  );
}

export function getConnectedPrinterLabel(): string | null {
  const cfg = loadPrinterConfig();
  if (!isPrinterConnected(cfg.connection)) return null;
  if (cfg.connection === 'bluetooth' && activeBluetoothDevice?.name) {
    return activeBluetoothDevice.name;
  }
  return cfg.deviceName || (cfg.connection === 'serial' ? 'Impresora USB / Serial' : 'Impresora Bluetooth');
}

/**
 * Normalización segura para impresoras térmicas económicas.
 * Convierte vocales acentuadas, Ñ, diéresis y símbolos comunes a ASCII limpio
 * para evitar caracteres corruptos independientemente de la tabla de códigos del firmware.
 */
export function sanitizeThermalText(input: string): string {
  if (!input) return '';
  const map: Record<string, string> = {
    á: 'a',
    é: 'e',
    í: 'i',
    ó: 'o',
    ú: 'u',
    Á: 'A',
    É: 'E',
    Í: 'I',
    Ó: 'O',
    Ú: 'U',
    ä: 'a',
    ë: 'e',
    ï: 'i',
    ö: 'o',
    ü: 'u',
    Ä: 'A',
    Ë: 'E',
    Ï: 'I',
    Ö: 'O',
    Ü: 'U',
    à: 'a',
    è: 'e',
    ì: 'i',
    ò: 'o',
    ù: 'u',
    À: 'A',
    È: 'E',
    Ì: 'I',
    Ò: 'O',
    Ù: 'U',
    ñ: 'n',
    Ñ: 'N',
    '¡': '!',
    '¿': '?',
    '•': '*',
    '·': '-',
    '—': '-',
    '–': '-',
    '“': '"',
    '”': '"',
    '‘': "'",
    '’': "'",
    '…': '...',
  };

  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (map[ch] !== undefined) {
      out += map[ch];
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      out += ch;
    } else if (ch === '\n' || ch === '\r') {
      out += ch;
    } else {
      out += ' ';
    }
  }
  return out;
}

/**
 * Columnas disponibles según ancho de papel y tamaño de fuente nativo ESC/POS:
 * - compact (Fuente B): 42 cols en 58mm / 56 cols en 80mm
 * - normal (Fuente A): 32 cols en 58mm / 48 cols en 80mm
 * - large (Fuente A + encabezados/totales en doble alto): 32 cols en 58mm / 48 cols en 80mm
 */
export function getColumnsForConfig(
  paperWidth: PrinterPaperWidth,
  fontSize: PrinterFontSize
): number {
  if (fontSize === 'compact') {
    return paperWidth === '80mm' ? 56 : 42;
  }
  return paperWidth === '80mm' ? 48 : 32;
}

function wrapTextLines(text: string, maxCols: number): string[] {
  const clean = sanitizeThermalText(text).trim();
  if (!clean) return [''];
  if (clean.length <= maxCols) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxCols) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxCols) {
        lines.push(word.slice(i, i + maxCols));
      }
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCols) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatTwoColumnRow(left: string, right: string, maxCols: number): string[] {
  const cleanLeft = sanitizeThermalText(left).trim();
  const cleanRight = sanitizeThermalText(right).trim();

  if (!cleanRight) {
    return wrapTextLines(cleanLeft, maxCols);
  }

  const minGap = 1;
  if (cleanLeft.length + minGap + cleanRight.length <= maxCols) {
    const spaces = maxCols - cleanLeft.length - cleanRight.length;
    return [`${cleanLeft}${' '.repeat(spaces)}${cleanRight}`];
  }

  const maxLeftWidth = Math.max(10, maxCols - cleanRight.length - 1);
  const leftWrapped = wrapTextLines(cleanLeft, maxLeftWidth);
  const result: string[] = [];
  for (let i = 0; i < leftWrapped.length - 1; i++) {
    result.push(leftWrapped[i]);
  }
  const lastLeft = leftWrapped[leftWrapped.length - 1] || '';
  if (lastLeft.length + 1 + cleanRight.length <= maxCols) {
    const spaces = maxCols - lastLeft.length - cleanRight.length;
    result.push(`${lastLeft}${' '.repeat(spaces)}${cleanRight}`);
  } else {
    result.push(lastLeft);
    result.push(
      `${' '.repeat(Math.max(0, maxCols - cleanRight.length))}${cleanRight}`
    );
  }
  return result;
}

/**
 * Generador ligero de comandos ESC/POS en TypeScript puro.
 */
export class EscPosBuilder {
  private bytes: number[] = [];

  /** ESC @ — Inicializar impresora */
  init(): this {
    this.bytes.push(0x1b, 0x40);
    return this;
  }

  /** ESC a n — Alineación: 0 = izquierda, 1 = centro, 2 = derecha */
  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.bytes.push(0x1b, 0x61, n);
    return this;
  }

  /** ESC E n — Activar o desactivar negrita */
  bold(enabled: boolean): this {
    this.bytes.push(0x1b, 0x45, enabled ? 1 : 0);
    return this;
  }

  /**
   * Configura fuente base y escala:
   * - compact: Fuente B (`ESC M 1`) y escala normal (`GS ! 0x00`)
   * - normal: Fuente A (`ESC M 0`) y escala normal (`GS ! 0x00`)
   * - large: Fuente A (`ESC M 0`) con opción de doble alto (`GS ! 0x01`) o doble ancho+alto (`GS ! 0x11`)
   */
  applyBaseFont(fontSize: PrinterFontSize): this {
    if (fontSize === 'compact') {
      this.bytes.push(0x1b, 0x4d, 0x01); // Font B
      this.bytes.push(0x1d, 0x21, 0x00); // Normal 1x1
    } else {
      this.bytes.push(0x1b, 0x4d, 0x00); // Font A
      this.bytes.push(0x1d, 0x21, 0x00); // Normal 1x1
    }
    return this;
  }

  /** GS ! n — Tamaño de carácter (0x00 normal, 0x01 doble alto, 0x11 doble ancho y alto) */
  charScale(mode: 'normal' | 'doubleHeight' | 'doubleWidthHeight'): this {
    const n = mode === 'doubleWidthHeight' ? 0x11 : mode === 'doubleHeight' ? 0x01 : 0x00;
    this.bytes.push(0x1d, 0x21, n);
    return this;
  }

  /** Imprime una línea de texto normalizada seguida de salto de línea (LF) */
  line(text = ''): this {
    const clean = sanitizeThermalText(text);
    for (let i = 0; i < clean.length; i++) {
      this.bytes.push(clean.charCodeAt(i) & 0xff);
    }
    this.bytes.push(0x0a);
    return this;
  }

  /** Línea divisoria ocupando el ancho exacto de columnas */
  divider(cols: number, char: '-' | '=' = '-'): this {
    return this.line(char.repeat(cols));
  }

  /** Avance de n líneas en blanco */
  feed(lines = 1): this {
    const count = Math.max(1, Math.min(10, Math.floor(lines)));
    this.bytes.push(0x1b, 0x64, count);
    return this;
  }

  /** GS V 66 0 — Corte parcial de papel con avance seguro */
  cut(): this {
    this.bytes.push(0x1d, 0x56, 0x42, 0x00);
    return this;
  }

  /** GS v 0 — Impresión de imagen raster monocromática 1-bit.
   * `widthPx` debe ser múltiplo de 8.
   */
  rasterBitmap(widthPx: number, heightPx: number, packedBytes: Uint8Array): this {
    const xBytes = Math.floor(widthPx / 8);
    if (xBytes <= 0 || heightPx <= 0 || packedBytes.length !== xBytes * heightPx) {
      return this;
    }
    const xL = xBytes & 0xff;
    const xH = (xBytes >> 8) & 0xff;
    const yL = heightPx & 0xff;
    const yH = (heightPx >> 8) & 0xff;

    this.align('center');
    this.bytes.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);
    for (let i = 0; i < packedBytes.length; i++) {
      this.bytes.push(packedBytes[i]);
    }
    this.bytes.push(0x0a);
    return this;
  }

  /**
   * GS ( k — QR nativo Model 2, corrección de error M.
   * `moduleSize` va de 1 a 16; 4 para 58mm y 5 para 80mm.
   */
  qrCode(data: string, moduleSize: number = 4): this {
    const text = String(data || '').trim();
    if (!text) return this;

    const size = Math.max(1, Math.min(16, Math.floor(moduleSize)));
    const payload = new TextEncoder().encode(text);
    const storeLength = payload.length + 3;
    const pL = storeLength & 0xff;
    const pH = (storeLength >> 8) & 0xff;

    // Modelo 2
    this.bytes.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    // Tamaño del módulo
    this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, size);
    // Corrección de error M (0x31)
    this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    // Almacenar datos
    this.bytes.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
    for (let i = 0; i < payload.length; i++) {
      this.bytes.push(payload[i]);
    }
    // Imprimir QR
    this.bytes.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);

    return this;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

export interface RasterBitmapData {
  width: number;
  height: number;
  bytes: Uint8Array;
}

/**
 * Convierte una imagen (data URL o URL) en un mapa de bits 1-bit monocromo para `GS v 0`,
 * escalando el ancho a múltiplo de 8px (máx. 240px). Si falla, devuelve `null` silenciosamente.
 */
export async function convertLogoUrlToRasterBitmap(
  logoUrl?: string,
  maxWidthPx = 240
): Promise<RasterBitmapData | null> {
  if (!logoUrl || typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    try {
      const img = new Image();
      if (!logoUrl.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }

      const timeoutId = window.setTimeout(() => {
        resolve(null);
      }, 2500);

      img.onload = () => {
        window.clearTimeout(timeoutId);
        try {
          const naturalW = img.naturalWidth || img.width;
          const naturalH = img.naturalHeight || img.height;
          if (!naturalW || !naturalH) {
            resolve(null);
            return;
          }

          const clampedMax = Math.min(240, Math.max(64, maxWidthPx));
          const maxH = 120;
          let targetW = Math.min(naturalW, clampedMax);
          let targetH = Math.round((naturalH * targetW) / naturalW);

          if (targetH > maxH) {
            targetH = maxH;
            targetW = Math.round((naturalW * targetH) / naturalH);
          }

          // Asegurar múltiplo de 8px para el empaquetado de bytes ESC/POS
          const alignedW = Math.max(8, Math.min(240, Math.floor(targetW / 8) * 8));
          const finalH = Math.max(8, targetH);

          const canvas = document.createElement('canvas');
          canvas.width = alignedW;
          canvas.height = finalH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }

          // Fondo blanco sólido para evitar que transparencias PNG salgan negras
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, alignedW, finalH);

          const drawW = Math.min(alignedW, targetW);
          const offsetX = Math.floor((alignedW - drawW) / 2);
          ctx.drawImage(img, offsetX, 0, drawW, finalH);

          const imgData = ctx.getImageData(0, 0, alignedW, finalH).data;
          const xBytes = alignedW / 8;
          const packed = new Uint8Array(xBytes * finalH);

          for (let y = 0; y < finalH; y++) {
            for (let bx = 0; bx < xBytes; bx++) {
              let byte = 0;
              for (let bit = 0; bit < 8; bit++) {
                const x = bx * 8 + bit;
                const idx = (y * alignedW + x) * 4;
                const r = imgData[idx];
                const g = imgData[idx + 1];
                const b = imgData[idx + 2];
                const a = imgData[idx + 3];
                const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                // Punto negro si es opaco y oscuro
                if (a > 64 && lum < 155) {
                  byte |= 1 << (7 - bit);
                }
              }
              packed[y * xBytes + bx] = byte;
            }
          }

          resolve({ width: alignedW, height: finalH, bytes: packed });
        } catch {
          resolve(null);
        }
      };

      img.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(null);
      };

      img.src = logoUrl;
    } catch {
      resolve(null);
    }
  });
}

function encodeSingleTicket(
  builder: EscPosBuilder,
  payload: Omit<EscPosTicketPayload, 'extraTickets'>,
  config: PrinterConfig,
  logoBitmap?: RasterBitmapData | null
): void {
  const cols = getColumnsForConfig(config.paperWidth, config.fontSize);
  const useLargeHeaders = config.fontSize === 'large';

  builder.applyBaseFont(config.fontSize);

  // Impresión bitmap raster GS v 0 si hay logo cargado
  if (logoBitmap) {
    builder.rasterBitmap(logoBitmap.width, logoBitmap.height, logoBitmap.bytes);
  }

  // Encabezado del negocio
  builder.align('center').bold(true);
  if (useLargeHeaders) {
    builder.charScale('doubleHeight');
  }
  for (const l of wrapTextLines(payload.businessName, cols)) {
    builder.line(l);
  }
  builder.charScale('normal').bold(false);

  if (payload.businessMeta && payload.businessMeta.length > 0) {
    for (const meta of payload.businessMeta) {
      for (const l of wrapTextLines(meta, cols)) {
        builder.line(l);
      }
    }
  }

  // Título del comprobante (negrita tamaño normal para no competir con el nombre del negocio)
  builder.bold(true);
  for (const l of wrapTextLines(payload.title.toUpperCase(), cols)) {
    builder.line(l);
  }
  builder.bold(false);

  if (payload.subtitle) {
    for (const l of wrapTextLines(payload.subtitle, cols)) {
      builder.line(l);
    }
  }
  if (payload.dateLine) {
    for (const l of wrapTextLines(payload.dateLine, cols)) {
      builder.line(l);
    }
  }

  builder.align('left').divider(cols, '-');

  // Secciones del ticket
  for (const section of payload.sections) {
    if (section.title) {
      builder.align('center').bold(true);
      for (const l of wrapTextLines(section.title.toUpperCase(), cols)) {
        builder.line(l);
      }
      builder.bold(false).align('left');
    }

    if (section.centeredLines && section.centeredLines.length > 0) {
      builder.align('center');
      for (const cl of section.centeredLines) {
        for (const l of wrapTextLines(cl, cols)) {
          builder.line(l);
        }
      }
      builder.align('left');
    }

    if (section.lines && section.lines.length > 0) {
      for (const rawLine of section.lines) {
        for (const l of wrapTextLines(rawLine, cols)) {
          builder.line(l);
        }
      }
    }

    if (section.rows && section.rows.length > 0) {
      for (const row of section.rows) {
        if (row.bold) builder.bold(true);
        if (row.doubleHeight && useLargeHeaders) builder.charScale('doubleHeight');
        for (const formatted of formatTwoColumnRow(row.left, row.right, cols)) {
          builder.line(formatted);
        }
        if (row.doubleHeight && useLargeHeaders) builder.charScale('normal');
        if (row.bold) builder.bold(false);
      }
    }

    if (section.dividerAfter === 'solid') {
      builder.divider(cols, '=');
    } else if (section.dividerAfter !== 'none') {
      builder.divider(cols, '-');
    }
  }

  // Totales destacados
  if (payload.totals && payload.totals.length > 0) {
    for (const totalRow of payload.totals) {
      const isHighlight = Boolean(totalRow.bold || totalRow.doubleHeight);
      if (isHighlight) builder.bold(true);
      if (totalRow.doubleHeight && useLargeHeaders) {
        builder.charScale('doubleHeight');
      }
      for (const formatted of formatTwoColumnRow(totalRow.left, totalRow.right, cols)) {
        builder.line(formatted);
      }
      if (totalRow.doubleHeight && useLargeHeaders) {
        builder.charScale('normal');
      }
      if (isHighlight) builder.bold(false);
    }
    builder.divider(cols, '-');
  }

  // QR de seguimiento público (solo si el payload lo solicita)
  if (payload.qrUrl) {
    builder.feed(1).align('center');
    builder.qrCode(payload.qrUrl, config.paperWidth === '80mm' ? 5 : 4);
    if (payload.qrCaption) {
      for (const line of wrapTextLines(payload.qrCaption, cols)) {
        builder.line(line);
      }
    }
    builder.feed(1).align('left');
  }

  // Pie de página
  if (payload.footerLines && payload.footerLines.length > 0) {
    builder.align('center');
    for (const fl of payload.footerLines) {
      for (const l of wrapTextLines(fl, cols)) {
        builder.line(l);
      }
    }
    builder.align('left');
  }
}

export function buildEscPosBytes(
  payload: EscPosTicketPayload,
  config: PrinterConfig = loadPrinterConfig(),
  logoBitmap?: RasterBitmapData | null
): Uint8Array {
  const builder = new EscPosBuilder().init();

  encodeSingleTicket(builder, payload, config, logoBitmap);

  if (payload.extraTickets && payload.extraTickets.length > 0) {
    for (const extra of payload.extraTickets) {
      builder.feed(2);
      if (config.autoCut) {
        builder.cut();
      } else {
        const cols = getColumnsForConfig(config.paperWidth, config.fontSize);
        builder.divider(cols, '=');
      }
      encodeSingleTicket(builder, extra, config, null);
    }
  }

  builder.feed(3);
  if (config.autoCut) {
    builder.cut();
  }

  return builder.toUint8Array();
}

/**
 * Conecta con una impresora mediante WebSerial o WebBluetooth.
 * Debe invocarse desde un gesto explícito del usuario (clic en botón).
 */
export async function connectPrinter(
  config: PrinterConfig = loadPrinterConfig()
): Promise<{ ok: true; deviceName: string } | { ok: false; message: string }> {
  const support = getBrowserPrinterSupport();

  if (config.connection === 'serial') {
    if (!support.serial) {
      return {
        ok: false,
        message: 'Este navegador no soporta conexión USB/Serial directa. Usa Chrome o Edge.',
      };
    }

    try {
      const nav = navigator as any;
      const port = await nav.serial.requestPort();
      const baudRate = config.baudRate || 9600;

      if (!port.writable) {
        await port.open({ baudRate });
      }
      activeSerialPort = port;

      const info = typeof port.getInfo === 'function' ? port.getInfo() : {};
      const vendor = info?.usbVendorId ? `USB ${info.usbVendorId.toString(16).toUpperCase()}` : '';
      const deviceName = vendor ? `Impresora Serial (${vendor})` : 'Impresora USB / Serial';

      savePrinterConfig({ ...config, deviceName });
      notifyConnectionChange();
      return { ok: true, deviceName };
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('No port selected'.toLowerCase()) || err?.name === 'NotFoundError') {
        return { ok: false, message: 'No seleccionaste ningún puerto de impresora.' };
      }
      return {
        ok: false,
        message: 'No se pudo abrir el puerto de la impresora. Verifica que esté encendida y conectada.',
      };
    }
  }

  // Conexión WebBluetooth (BLE / SPP estándar de térmicas portátiles)
  if (!support.bluetooth) {
    return {
      ok: false,
      message: 'Este navegador no soporta Bluetooth directo. Usa Chrome en Android, Windows o macOS.',
    };
  }

  const THERMAL_BLE_SERVICES = [
    '000018f0-0000-1000-8000-00805f9b34fb',
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000ffe0-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb',
  ];

  try {
    const nav = navigator as any;
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: THERMAL_BLE_SERVICES,
    });

    if (!device.gatt) {
      return { ok: false, message: 'La impresora seleccionada no admite conexión GATT Bluetooth.' };
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    let writableChar: any = null;
    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      for (const char of characteristics) {
        if (char.properties?.write || char.properties?.writeWithoutResponse) {
          writableChar = char;
          break;
        }
      }
      if (writableChar) break;
    }

    if (!writableChar) {
      return {
        ok: false,
        message: 'No se encontró un canal de escritura compatible en esta impresora Bluetooth.',
      };
    }

    activeBluetoothDevice = device;
    activeBluetoothCharacteristic = writableChar;

    device.addEventListener?.('gattserverdisconnected', () => {
      activeBluetoothCharacteristic = null;
      notifyConnectionChange();
    });

    const deviceName = device.name || 'Impresora Bluetooth';
    savePrinterConfig({ ...config, deviceName });
    notifyConnectionChange();
    return { ok: true, deviceName };
  } catch (err: any) {
    if (err?.name === 'NotFoundError') {
      return { ok: false, message: 'Cancelaste la búsqueda de impresora Bluetooth.' };
    }
    return {
      ok: false,
      message: 'No se pudo vincular la impresora Bluetooth. Verifica que esté encendida y cerca.',
    };
  }
}

export async function disconnectPrinter(): Promise<void> {
  try {
    if (activeSerialPort) {
      try {
        await activeSerialPort.close();
      } catch {
        // Ignorar error al cerrar puerto
      }
      activeSerialPort = null;
    }
    if (activeBluetoothDevice) {
      try {
        if (activeBluetoothDevice.gatt?.connected) {
          activeBluetoothDevice.gatt.disconnect();
        }
      } catch {
        // Ignorar error al desconectar GATT
      }
      activeBluetoothDevice = null;
      activeBluetoothCharacteristic = null;
    }
  } finally {
    notifyConnectionChange();
  }
}

async function sendBytesOverTransport(
  bytes: Uint8Array,
  config: PrinterConfig
): Promise<boolean> {
  if (config.connection === 'serial') {
    if (!activeSerialPort) {
      // Intento de reconexión silenciosa a puerto previamente autorizado
      const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
      if (nav?.serial?.getPorts) {
        const ports = await nav.serial.getPorts();
        if (ports && ports.length > 0) {
          const port = ports[0];
          if (!port.writable) {
            await port.open({ baudRate: config.baudRate || 9600 });
          }
          activeSerialPort = port;
          notifyConnectionChange();
        }
      }
    }

    if (!activeSerialPort || !activeSerialPort.writable) {
      return false;
    }

    const writer = activeSerialPort.writable.getWriter();
    try {
      await writer.write(bytes);
      return true;
    } finally {
      writer.releaseLock();
    }
  }

  // Bluetooth: envío en fragmentos de 100 bytes para no saturar el buffer BLE
  if (
    !activeBluetoothDevice ||
    !activeBluetoothDevice.gatt?.connected ||
    !activeBluetoothCharacteristic
  ) {
    return false;
  }

  const CHUNK_SIZE = 100;
  const canWriteWithoutResponse = Boolean(
    activeBluetoothCharacteristic.properties?.writeWithoutResponse
  );

  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const chunk = bytes.slice(offset, offset + CHUNK_SIZE);
    if (
      canWriteWithoutResponse &&
      typeof activeBluetoothCharacteristic.writeValueWithoutResponse === 'function'
    ) {
      await activeBluetoothCharacteristic.writeValueWithoutResponse(chunk);
    } else if (typeof activeBluetoothCharacteristic.writeValueWithResponse === 'function') {
      await activeBluetoothCharacteristic.writeValueWithResponse(chunk);
    } else {
      await activeBluetoothCharacteristic.writeValue(chunk);
    }
    // Pausa breve de 15ms entre paquetes para estabilidad en térmicas portátiles
    if (offset + CHUNK_SIZE < bytes.length) {
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }

  return true;
}

/**
 * Función unificada de impresión directa ESC/POS con respaldo automático.
 * - Si `mode === 'escpos'` y hay conexión activa, envía los bytes ESC/POS silenciosamente
 *   y devuelve `{ ok: true, method: 'escpos' }`.
 * - Si falla, no está conectada o el navegador no soporta la API, devuelve
 *   `{ ok: false, fallback: true }` para que la app ejecute `window.print()`.
 */
export async function printTicketDirect(
  payload: EscPosTicketPayload,
  config: PrinterConfig = loadPrinterConfig()
): Promise<PrintDirectResult> {
  if (config.mode !== 'escpos') {
    return { ok: false, fallback: true, reason: 'browser_mode' };
  }

  const support = getBrowserPrinterSupport();
  if (!support.anySupported) {
    return { ok: false, fallback: true, reason: 'unsupported_browser' };
  }

  try {
    let logoBitmap: RasterBitmapData | null = null;
    if (payload.logoUrl) {
      try {
        const maxLogoWidth = config.paperWidth === '80mm' ? 240 : 192;
        logoBitmap = await convertLogoUrlToRasterBitmap(payload.logoUrl, maxLogoWidth);
      } catch {
        logoBitmap = null;
      }
    }
    const bytes = buildEscPosBytes(payload, config, logoBitmap);
    const sent = await sendBytesOverTransport(bytes, config);
    if (!sent) {
      return { ok: false, fallback: true, reason: 'not_connected' };
    }
    return { ok: true, method: 'escpos' };
  } catch (err) {
    console.warn('[ESC/POS] Falló envío directo, activando respaldo window.print():', err);
    return { ok: false, fallback: true, reason: 'transport_error' };
  }
}

/**
 * Imprime un ticket de prueba corto mostrando explícitamente los 3 tamaños de fuente
 * (`compact`, `normal`, `large`) para verificar nitidez, acentos y corte de papel.
 */
export async function printTestTicketSample(
  config: PrinterConfig = loadPrinterConfig(),
  businessName = 'COBRANZA.STORE',
  logoUrl?: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const colsNormal = getColumnsForConfig(config.paperWidth, 'normal');
  const colsCompact = getColumnsForConfig(config.paperWidth, 'compact');
  const nowStr = format(new Date(), 'dd/MM/yyyy HH:mm:ss', { locale: es });

  const builder = new EscPosBuilder().init();

  if (logoUrl) {
    try {
      const maxLogoW = config.paperWidth === '80mm' ? 240 : 192;
      const bitmap = await convertLogoUrlToRasterBitmap(logoUrl, maxLogoW);
      if (bitmap) {
        builder.rasterBitmap(bitmap.width, bitmap.height, bitmap.bytes);
      }
    } catch {
      // Omitir logo si falla
    }
  }

  // Encabezado en Grande (Doble Alto)
  builder
    .applyBaseFont('large')
    .align('center')
    .bold(true)
    .charScale('doubleHeight')
    .line(businessName)
    .charScale('normal')
    .line('PRUEBA DE IMPRESION TERMICA')
    .bold(false)
    .line(`Papel: ${config.paperWidth} | Conexion: ${config.connection.toUpperCase()}`)
    .line(`Fecha: ${nowStr}`)
    .align('left')
    .divider(colsNormal, '-');

  // Muestra 1: Compacta (Fuente B)
  builder
    .applyBaseFont('compact')
    .bold(true)
    .line('[1] FUENTE COMPACTA (FONT B)')
    .bold(false)
    .line(`Capacidad: ${colsCompact} columnas por linea`)
    .line('Ideal para ahorrar papel en listas largas.')
    .divider(colsCompact, '-');

  // Muestra 2: Normal (Fuente A)
  builder
    .applyBaseFont('normal')
    .bold(true)
    .line('[2] FUENTE NORMAL (FONT A)')
    .bold(false)
    .line(`Capacidad: ${colsNormal} columnas por linea`)
    .line('Prueba de acentos y N: Espanol, Diseno.')
    .divider(colsNormal, '-');

  // Muestra 3: Grande (Doble Alto)
  builder
    .applyBaseFont('large')
    .bold(true)
    .charScale('doubleHeight')
    .line('[3] FUENTE GRANDE (DOBLE ALTO)')
    .line(formatTwoColumnRow('TOTAL PRUEBA:', 'USD 25.00', colsNormal)[0])
    .charScale('normal')
    .bold(false)
    .divider(colsNormal, '-');

  // Configuración activa y cierre
  builder
    .applyBaseFont(config.fontSize)
    .align('center')
    .bold(true)
    .line(`TAMANO ACTIVO: ${config.fontSize.toUpperCase()}`)
    .bold(false)
    .line('Impresora lista para facturar')
    .feed(3);

  if (config.autoCut) {
    builder.cut();
  }

  try {
    const sent = await sendBytesOverTransport(builder.toUint8Array(), config);
    if (!sent) {
      return {
        ok: false,
        message: 'La impresora no está vinculada. Pulsa "Vincular impresora" primero.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: 'No se pudo enviar el ticket de prueba. Revisa la conexión de la impresora.',
    };
  }
}

// ============================================================================
// ADAPTADORES DE TICKETS (POS Y ÓRDENES DE REPARACIÓN)
// ============================================================================

export function buildSaleEscPosPayload(props: {
  sale: Sale;
  currency: {
    format: (value: number, targetCurrency?: any) => string;
    getSymbol: (targetCurrency?: any) => string;
  };
  businessName?: string;
  profile?: UserProfile | null;
  repairData?: RepairJob | null;
}): EscPosTicketPayload {
  const { sale, currency, businessName, profile, repairData } = props;
  const { format: formatCurrency, getSymbol } = currency;

  const showInfo = profile?.showInfoOnReceipt;
  const showRate = profile?.showRateOnReceipt !== false;
  const multiAllocations =
    Array.isArray(sale.repairAllocations) && sale.repairAllocations.length > 1
      ? sale.repairAllocations
      : null;
  const isRepairReceipt = !multiAllocations && Boolean(sale.repairJobId && repairData);
  const bcvRate = sale.bcvRateAtTime || 1;
  const totalBs = sale.totalAmount * bcvRate;

  const totalDiscount = sale.items.reduce(
    (sum, item) => sum + (item.discount || 0) * item.quantity,
    0
  );
  const grossSubtotal = sale.totalAmount + totalDiscount;

  const businessMeta: string[] = [];
  if (showInfo && profile?.businessRIF) {
    businessMeta.push(`RIF: ${profile.businessRIF}`);
  }
  if (showInfo && profile?.businessAddress) {
    businessMeta.push(profile.businessAddress);
  }

  let dateStr = '';
  try {
    dateStr = `Fecha: ${format(parseISO(sale.transactionDate), 'dd/MM/yyyy HH:mm:ss', { locale: es })}`;
  } catch {
    dateStr = `Fecha: ${sale.transactionDate}`;
  }

  const sections: EscPosTicketSection[] = [];

  if ((sale.customerName || sale.customerID) && !isRepairReceipt) {
    const lines: string[] = [];
    if (sale.customerName) lines.push(sale.customerName);
    if (sale.customerID) lines.push(`C.I./RIF: ${sale.customerID}`);
    sections.push({
      title: 'CLIENTE',
      centeredLines: lines,
    });
  }

  if (isRepairReceipt && repairData) {
    sections.push({
      title: 'DATOS DEL SERVICIO',
      lines: [
        `CLIENTE: ${sale.customerName || repairData.customerName || ''}`,
        `TRABAJO: ${sale.repairJobId || ''}`,
        `EQUIPO: ${[repairData.deviceMake, repairData.deviceModel].filter(Boolean).join(' ').trim()}`,
      ],
    });
  }

  const itemRows: EscPosTicketRow[] = [];
  for (const item of sale.items) {
    const hasDiscount = (item.discount || 0) > 0;
    const itemOriginalPrice = item.price + (item.discount || 0);
    let label = `${item.name} (${item.quantity})`;
    if (item.isWarranty) label += ' [GARANTIA]';
    if (item.isGift) label += ' [OBSEQUIO]';

    itemRows.push({
      left: label,
      right: formatCurrency(itemOriginalPrice * item.quantity, 'USD'),
    });

    if (hasDiscount) {
      itemRows.push({
        left: '  Descuento aplicado:',
        right: `-${formatCurrency((item.discount || 0) * item.quantity, 'USD')}`,
      });
    }
  }

  sections.push({
    rows: itemRows,
  });

  const totals: EscPosTicketRow[] = [
    { left: 'Monto Bruto:', right: formatCurrency(grossSubtotal, 'USD') },
  ];
  if (totalDiscount > 0) {
    totals.push({
      left: 'Descuento Total:',
      right: `-${formatCurrency(totalDiscount, 'USD')}`,
    });
  }
  totals.push({
    left: 'TOTAL A PAGAR:',
    right: `USD ${formatCurrency(sale.totalAmount, 'USD')}`,
    bold: true,
    doubleHeight: true,
  });
  totals.push({
    left: 'VALOR EN BS:',
    right: `Bs ${formatCurrency(totalBs, 'Bs')}`,
    bold: true,
  });

  if (isRepairReceipt && repairData) {
    const prevPaid = Math.max(0, repairData.amountPaid - (sale.actualPaidAmount || 0));
    const remaining = Math.max(0, repairData.estimatedCost - repairData.amountPaid);
    sections.push({
      title: 'RESUMEN DE CUENTA',
      rows: [
        {
          left: 'COSTO ESTIMADO:',
          right: `$${formatCurrency(repairData.estimatedCost, 'USD')}`,
        },
        {
          left: 'ABONADO PREVIO:',
          right: `-$${formatCurrency(prevPaid, 'USD')}`,
        },
        {
          left: 'SALDO RESTANTE:',
          right: `$${formatCurrency(remaining, 'USD')}`,
          bold: true,
        },
      ],
    });
  } else if (multiAllocations) {
    const allocRows: EscPosTicketRow[] = [];
    for (const alloc of multiAllocations) {
      allocRows.push({
        left: `${alloc.repairJobId}`,
        right: `+$${formatCurrency(alloc.amountApplied, 'USD')}`,
        bold: true,
      });
      allocRows.push({
        left: `  ${alloc.deviceLabel || 'Equipo'}`,
        right:
          alloc.remainingAfter <= 0.009
            ? 'PAGADO'
            : `Resta $${formatCurrency(alloc.remainingAfter, 'USD')}`,
      });
    }
    const totalRemainingAfter = multiAllocations.reduce(
      (sum, a) => sum + Math.max(0, a.remainingAfter),
      0
    );
    allocRows.push({
      left: 'SALDO TOTAL RESTANTE:',
      right: `$${formatCurrency(totalRemainingAfter, 'USD')}`,
      bold: true,
    });
    sections.push({
      title: `DESGLOSE POR EQUIPO (${multiAllocations.length})`,
      rows: allocRows,
    });
  }

  const formatPaymentAmount = (payment: Payment) => {
    const isUSD =
      payment.method === 'Efectivo USD' || payment.method === 'USDT / Crypto';
    const symbol = isUSD ? getSymbol('USD') : getSymbol('Bs');
    return `${symbol}${formatCurrency(payment.amount, isUSD ? 'USD' : 'Bs')}`;
  };

  if (sale.payments && sale.payments.length > 0) {
    sections.push({
      title: 'PAGOS RECIBIDOS',
      rows: sale.payments.map((p) => ({
        left: `${p.method}${p.reference ? ` (${p.reference})` : ''}:`,
        right: formatPaymentAmount(p),
      })),
    });
  }

  if (sale.changeGiven && sale.changeGiven.length > 0) {
    sections.push({
      title: 'VUELTO ENTREGADO',
      rows: sale.changeGiven.map((c) => ({
        left: `${c.method}:`,
        right: formatPaymentAmount(c),
      })),
    });
  }

  const footerLines = ['!GRACIAS POR SU CONFIANZA!'];
  if (showRate) {
    footerLines.push(`TASA REF: ${bcvRate.toFixed(2)} Bs/$`);
  }
  footerLines.push('Documento generado desde el sistema');

  return {
    logoUrl:
      profile?.showTicketLogo && profile?.ticketLogoUrl
        ? profile.ticketLogoUrl
        : undefined,
    businessName: businessName || 'COBRANZA ONLINE',
    businessMeta,
    title: 'NOTA DE VENTA',
    subtitle: sale.id,
    dateLine: dateStr,
    sections,
    totals,
    footerLines,
  };
}

export function buildCustomerRepairEscPosPayload(props: {
  repairJob: RepairJob;
  businessName?: string;
  profile?: UserProfile | null;
  bcvRate?: number;
  parallelRate?: number;
  qrUrl?: string;
  qrCaption?: string;
  qrEnabled?: boolean;
}): EscPosTicketPayload {
  const { repairJob, businessName, profile, bcvRate = 1, parallelRate = 1 } = props;
  const total = repairJob.estimatedCost || 0;
  const abono = repairJob.amountPaid || 0;
  const saldo = Math.max(0, total - abono);
  const appliedRate = repairJob.isPromo ? parallelRate : bcvRate;
  const saldoBs = saldo * appliedRate;

  let fecha = '';
  try {
    const date = repairJob.createdAt ? parseISO(repairJob.createdAt) : new Date();
    fecha = `Fecha: ${format(date, 'dd/MM/yyyy HH:mm:ss', { locale: es })}`;
  } catch {
    fecha = '';
  }

  const warranty =
    profile?.repairWarrantyPolicy || '4 DIAS POR EL SERVICIO REALIZADO.';
  const pickup =
    profile?.repairPickupPolicy ||
    '7 DIAS MAXIMO UNA VEZ NOTIFICADO. EL NEGOCIO NO SE HACE RESPONSABLE PASADO ESTE TIEMPO.';
  const disclaimer =
    profile?.repairDisclaimer ||
    'NO NOS HACEMOS RESPONSABLES POR TELEFONOS MOJADOS O QUE SUFRIERON CAIDAS.';
  const showRate = profile?.showRateOnReceipt !== false;
  const showTerms = profile?.showTermsOnReceipt !== false;

  const clientLines = [
    `Cliente: ${repairJob.customerName}`,
    `Documento: ${repairJob.customerID || 'N/A'}`,
    `Telefono: ${formatPhoneDisplay(repairJob.customerPhone) || 'N/A'}`,
  ];
  if (repairJob.customerAddress) {
    clientLines.push(`Direccion: ${repairJob.customerAddress}`);
  }

  const sections: EscPosTicketSection[] = [
    {
      title: 'DATOS DEL CLIENTE',
      lines: clientLines,
    },
    {
      title: 'DETALLES DEL EQUIPO',
      lines: [
        `Equipo: ${[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(' ').trim()}`,
        `Falla: ${repairJob.reportedIssue}`,
      ],
    },
  ];

  if (repairJob.reservedParts && repairJob.reservedParts.length > 0) {
    sections.push({
      title: 'REPUESTOS / SERVICIOS',
      lines: repairJob.reservedParts.map((part) => {
        let line = `* ${part.productName}`;
        if (part.isWarranty) line += ' [GARANTIA]';
        else if (part.isPromo) line += ' [OFERTA]';
        return line;
      }),
    });
  }

  const totals: EscPosTicketRow[] = [
    { left: 'Costo estimado:', right: `$${total.toFixed(2)}` },
    { left: 'Abono recibido:', right: `$${abono.toFixed(2)}` },
    {
      left: 'SALDO PENDIENTE:',
      right: `$${saldo.toFixed(2)}`,
      bold: true,
      doubleHeight: true,
    },
  ];

  if (saldo > 0) {
    totals.push({
      left: 'EQUIVALENTE EN BS:',
      right: `Bs ${saldoBs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      bold: true,
    });
  }

  if (showTerms) {
    sections.push({
      title: 'TERMINOS Y CONDICIONES',
      lines: [
        `GARANTIA: ${warranty}`,
        `RETIRO: ${pickup}`,
        disclaimer,
      ],
      centeredLines: ['INDISPENSABLE PRESENTAR TICKET'],
    });
  }

  const footerLines = ['!GRACIAS POR SU CONFIANZA!'];
  if (showRate) {
    footerLines.push(`TASA REF: ${appliedRate.toFixed(2)} Bs/$`);
  }

  const trackingUrl =
    props.qrEnabled === false
      ? undefined
      : props.qrUrl ||
        (repairJob.id ? buildRepairTrackingUrl(repairJob.id) : undefined);
  const qrCaption =
    props.qrEnabled === false
      ? undefined
      : props.qrCaption ||
        (trackingUrl
          ? `Escanea para ver el estado de tu equipo: ${repairJob.id}`
          : undefined);

  const businessMeta: string[] = [];
  if (profile?.businessRIF) {
    businessMeta.push(`RIF: ${profile.businessRIF}`);
  }
  if (profile?.businessAddress) {
    businessMeta.push(profile.businessAddress);
  }
  if (profile?.businessPhone) {
    businessMeta.push(`Tel: ${formatPhoneDisplay(profile.businessPhone)}`);
  }

  return {
    logoUrl:
      profile?.showTicketLogo && profile?.ticketLogoUrl
        ? profile.ticketLogoUrl
        : undefined,
    businessName: businessName || 'COBRANZA ONLINE',
    businessMeta,
    title: 'ORDEN DE REPARACION',
    subtitle: repairJob.id,
    dateLine: fecha,
    sections,
    totals,
    footerLines,
    qrUrl: trackingUrl,
    qrCaption,
  };
}

export function buildInternalRepairEscPosPayload(props: {
  repairJob: RepairJob;
  businessName?: string;
  profile?: UserProfile | null;
  bcvRate?: number;
  parallelRate?: number;
}): EscPosTicketPayload {
  const { repairJob, profile, bcvRate = 1, parallelRate = 1 } = props;
  const total = repairJob.estimatedCost || 0;
  const abono = repairJob.amountPaid || 0;
  const saldo = Math.max(0, total - abono);
  const appliedRate = repairJob.isPromo ? parallelRate : bcvRate;
  const showRate = profile?.showRateOnReceipt !== false;

  let fecha = '';
  try {
    const date = repairJob.createdAt ? parseISO(repairJob.createdAt) : new Date();
    fecha = format(date, 'dd/MM/yyyy HH:mm:ss', { locale: es });
  } catch {
    fecha = '';
  }

  const totals: EscPosTicketRow[] = [
    {
      left: 'SALDO:',
      right: `$${saldo.toFixed(2)}`,
      bold: true,
      doubleHeight: true,
    },
  ];
  if (showRate) {
    totals.push({
      left: 'EN BS:',
      right: `Bs ${(saldo * appliedRate).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      bold: true,
    });
  }

  return {
    businessName: 'CONTROL INTERNO',
    title: repairJob.id || 'ORDEN',
    dateLine: fecha,
    sections: [
      {
        title: 'DATOS DE SERVICIO',
        lines: [
          `CLIENTE: ${repairJob.customerName}`,
          `EQUIPO: ${[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(' ').trim()}`,
          `FALLA: ${repairJob.reportedIssue}`,
        ],
      },
    ],
    totals,
    footerLines: [
      ' ',
      '____________________________',
      'FIRMA DEL CLIENTE',
      'ACEPTO TERMINOS Y RECIBO CONFORME',
    ],
  };
}

export function buildStickerRepairEscPosPayload(props: {
  repairJob: RepairJob;
}): EscPosTicketPayload {
  const { repairJob } = props;
  const total = repairJob.estimatedCost || 0;
  const abono = repairJob.amountPaid || 0;
  const saldo = Math.max(0, total - abono);

  return {
    businessName: `ID: ${repairJob.id || ''}`,
    title: repairJob.customerName,
    subtitle: [repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(' ').trim(),
    sections: [
      {
        lines: [`FALLA: ${repairJob.reportedIssue}`],
      },
    ],
    totals: [
      {
        left: 'SALDO:',
        right: `$${saldo.toFixed(2)}`,
        bold: true,
        doubleHeight: true,
      },
    ],
  };
}

export function buildBatchCustomerRepairEscPosPayload(props: {
  repairJobs: RepairJob[];
  businessName?: string;
  profile?: UserProfile | null;
  bcvRate?: number;
  parallelRate?: number;
  qrUrl?: string;
  qrCaption?: string;
  qrEnabled?: boolean;
}): EscPosTicketPayload {
  const { repairJobs, businessName, profile, bcvRate = 1, parallelRate = 1 } = props;
  if (repairJobs.length <= 1 && repairJobs[0]) {
    return buildCustomerRepairEscPosPayload({
      repairJob: repairJobs[0],
      businessName,
      profile,
      bcvRate,
      parallelRate,
      qrUrl: props.qrUrl,
      qrCaption: props.qrCaption,
      qrEnabled: props.qrEnabled,
    });
  }

  const first = repairJobs[0];
  let fecha = '';
  try {
    const date = first?.createdAt ? parseISO(first.createdAt) : new Date();
    fecha = `Fecha: ${format(date, 'dd/MM/yyyy HH:mm:ss', { locale: es })}`;
  } catch {
    fecha = '';
  }

  const total = repairJobs.reduce((sum, job) => sum + (job.estimatedCost || 0), 0);
  const abono = repairJobs.reduce((sum, job) => sum + (job.amountPaid || 0), 0);
  const saldo = Math.max(0, total - abono);
  const hasPromo = repairJobs.some((job) => job.isPromo);
  const appliedRate = hasPromo ? parallelRate : bcvRate;
  const saldoBs = saldo * appliedRate;

  const warranty =
    profile?.repairWarrantyPolicy || '4 DIAS POR EL SERVICIO REALIZADO.';
  const pickup =
    profile?.repairPickupPolicy ||
    '7 DIAS MAXIMO UNA VEZ NOTIFICADO. EL NEGOCIO NO SE HACE RESPONSABLE PASADO ESTE TIEMPO.';
  const disclaimer =
    profile?.repairDisclaimer ||
    'NO NOS HACEMOS RESPONSABLES POR TELEFONOS MOJADOS O QUE SUFRIERON CAIDAS.';
  const showRate = profile?.showRateOnReceipt !== false;
  const showTerms = profile?.showTermsOnReceipt !== false;

  const clientLines = [
    `Cliente: ${first?.customerName || ''}`,
    `Documento: ${first?.customerID || 'N/A'}`,
    `Telefono: ${formatPhoneDisplay(first?.customerPhone) || 'N/A'}`,
  ];
  if (first?.customerAddress) {
    clientLines.push(`Direccion: ${first.customerAddress}`);
  }

  const sections: EscPosTicketSection[] = [
    {
      title: 'DATOS DEL CLIENTE',
      lines: clientLines,
    },
  ];

  for (let i = 0; i < repairJobs.length; i++) {
    const job = repairJobs[i];
    const lines = [
      `Equipo: ${[job.deviceMake, job.deviceModel].filter(Boolean).join(' ').trim()}`,
      `Falla: ${job.reportedIssue}`,
    ];
    if (job.reservedParts && job.reservedParts.length > 0) {
      for (const part of job.reservedParts) {
        lines.push(`* ${part.productName}${part.isPromo && !part.isWarranty ? ' [OFERTA]' : ''}`);
      }
    }
    sections.push({
      rows: [
        {
          left: `#${i + 1} - ${job.id}`,
          right: `$${(job.estimatedCost || 0).toFixed(2)}`,
          bold: true,
        },
      ],
      lines,
    });
  }

  const totals: EscPosTicketRow[] = [
    { left: `Total estimado (${repairJobs.length}):`, right: `$${total.toFixed(2)}` },
    { left: 'Abono recibido:', right: `$${abono.toFixed(2)}` },
    {
      left: 'SALDO PENDIENTE:',
      right: `$${saldo.toFixed(2)}`,
      bold: true,
      doubleHeight: true,
    },
  ];

  if (saldo > 0) {
    totals.push({
      left: 'EQUIVALENTE EN BS:',
      right: `Bs ${saldoBs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      bold: true,
    });
  }

  if (showTerms) {
    sections.push({
      title: 'TERMINOS Y CONDICIONES',
      lines: [
        `GARANTIA: ${warranty}`,
        `RETIRO: ${pickup}`,
        disclaimer,
      ],
      centeredLines: ['INDISPENSABLE PRESENTAR TICKET'],
    });
  }

  const footerLines = ['!GRACIAS POR SU CONFIANZA!'];
  if (showRate) {
    footerLines.push(`TASA REF: ${appliedRate.toFixed(2)} Bs/$`);
  }

  const trackingUrl =
    props.qrEnabled === false
      ? undefined
      : props.qrUrl || undefined;
  const trackingCaption =
    props.qrEnabled === false
      ? undefined
      : props.qrCaption ||
        (trackingUrl && first?.id
          ? `Escanea para ver tus ${repairJobs.length} equipos: ${first.id}`
          : undefined);

  const businessMeta: string[] = [];
  if (profile?.businessRIF) {
    businessMeta.push(`RIF: ${profile.businessRIF}`);
  }
  if (profile?.businessAddress) {
    businessMeta.push(profile.businessAddress);
  }
  if (profile?.businessPhone) {
    businessMeta.push(`Tel: ${formatPhoneDisplay(profile.businessPhone)}`);
  }

  return {
    logoUrl:
      profile?.showTicketLogo && profile?.ticketLogoUrl
        ? profile.ticketLogoUrl
        : undefined,
    businessName: businessName || 'COBRANZA ONLINE',
    businessMeta,
    title: 'ORDEN DE REPARACION',
    subtitle: `${repairJobs.length} EQUIPOS REGISTRADOS`,
    dateLine: fecha,
    sections,
    totals,
    qrUrl: trackingUrl,
    qrCaption: trackingCaption,
    footerLines,
  };
}

export function buildAllRepairTicketsEscPosPayload(props: {
  repairJob: RepairJob;
  businessName?: string;
  profile?: UserProfile | null;
  bcvRate?: number;
  parallelRate?: number;
  qrUrl?: string;
  qrCaption?: string;
  qrEnabled?: boolean;
}): EscPosTicketPayload {
  const customer = buildCustomerRepairEscPosPayload(props);
  const internal = buildInternalRepairEscPosPayload(props);
  const sticker = buildStickerRepairEscPosPayload({ repairJob: props.repairJob });

  return {
    ...customer,
    extraTickets: [internal, sticker],
  };
}
