"use client";

import { useMemo } from "react";
import JsBarcode from "jsbarcode";
import type { Product } from "@/lib/types";
import { useCurrency } from "@/hooks/use-currency";

/** Formatos físicos soportados por el configurador de etiquetas. */
export type LabelFormat = "50x30" | "40x25" | "60x40" | "a4";

/** Campos que el usuario puede mostrar u ocultar en la etiqueta. */
export type LabelVisibleFields = {
    businessName: boolean;
    productName: boolean;
    barcodeText: boolean;
    priceUsd: boolean;
    priceBs: boolean;
    fiscalCondition: boolean;
};

/** Configuración persistida en `localStorage` (mm_label_print_config). */
export type LabelPrintConfig = {
    format: LabelFormat;
    visibleFields: LabelVisibleFields;
};

export const LABEL_FORMATS: Record<
    LabelFormat,
    { label: string; widthMm: number; heightMm: number }
> = {
    "50x30": { label: "Térmica 50x30mm", widthMm: 50, heightMm: 30 },
    "40x25": { label: "Térmica 40x25mm", widthMm: 40, heightMm: 25 },
    "60x40": { label: "Térmica 60x40mm", widthMm: 60, heightMm: 40 },
    a4: { label: "Planilla A4 / Carta", widthMm: 210, heightMm: 297 },
};

export const LABEL_FORMAT_OPTIONS: LabelFormat[] = ["50x30", "40x25", "60x40", "a4"];

export const DEFAULT_LABEL_PRINT_CONFIG: LabelPrintConfig = {
    format: "50x30",
    visibleFields: {
        businessName: true,
        productName: true,
        barcodeText: true,
        priceUsd: true,
        priceBs: true,
        fiscalCondition: true,
    },
};

export function isLabelFormat(value: unknown): value is LabelFormat {
    return (
        typeof value === "string" &&
        Object.prototype.hasOwnProperty.call(LABEL_FORMATS, value)
    );
}

/** Normaliza datos venidos de localStorage sin confiar en su forma. */
export function normalizeLabelPrintConfig(value: unknown): LabelPrintConfig {
    if (!value || typeof value !== "object") {
        return {
            format: DEFAULT_LABEL_PRINT_CONFIG.format,
            visibleFields: { ...DEFAULT_LABEL_PRINT_CONFIG.visibleFields },
        };
    }

    const candidate = value as Partial<LabelPrintConfig>;
    const format = isLabelFormat(candidate.format)
        ? candidate.format
        : DEFAULT_LABEL_PRINT_CONFIG.format;
    const visibleFields = { ...DEFAULT_LABEL_PRINT_CONFIG.visibleFields };

    if (candidate.visibleFields && typeof candidate.visibleFields === "object") {
        (Object.keys(visibleFields) as (keyof LabelVisibleFields)[]).forEach((field) => {
            const nextValue = (candidate.visibleFields as Partial<LabelVisibleFields>)[field];
            if (typeof nextValue === "boolean") {
                visibleFields[field] = nextValue;
            }
        });
    }

    return { format, visibleFields };
}

/** Clave estable para copias e inputs (sin depender de nombres duplicados). */
export function getProductLabelKey(product: Product): string {
    return (
        product.id?.trim() ||
        product.barcode?.trim() ||
        product.sku?.trim() ||
        product.name
    );
}

/** Stock físico disponible; en este esquema el campo real es `stockLevel`. */
export function getProductStock(product: Product): number {
    const stock = Number(product.stockLevel);
    if (!Number.isFinite(stock)) return 0;
    return Math.max(0, Math.floor(stock));
}

export const JSBARCODE_OPTIONS: JsBarcode.Options = {
    format: "CODE128",
    lineColor: "#000000",
    background: "#ffffff",
    width: 1,
    height: 22,
    margin: 4,
    displayValue: true,
    fontSize: 9,
    fontOptions: "bold",
    textMargin: 2,
};

const BARCODE_FORMAT_OPTIONS: Record<LabelFormat, JsBarcode.Options> = {
    "50x30": { width: 1, height: 22, margin: 4, fontSize: 9, textMargin: 2 },
    "40x25": { width: 0.8, height: 18, margin: 3, fontSize: 8, textMargin: 1 },
    "60x40": { width: 1.4, height: 36, margin: 6, fontSize: 12, textMargin: 3 },
    a4: { width: 1.6, height: 32, margin: 5, fontSize: 11, textMargin: 2 },
};

export function getBarcodeOptions(
    format: LabelFormat,
    displayValue: boolean
): JsBarcode.Options {
    return {
        ...JSBARCODE_OPTIONS,
        ...BARCODE_FORMAT_OPTIONS[format],
        displayValue,
    };
}

/** Escape explícito para todo texto dinámico inyectado en el iframe. */
export function escapeHtml(value: string | number | null | undefined): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Genera el marcado SVG vectorial de JsBarcode de forma síncrona en cliente
 * para inyectarlo tanto en la vista previa como en el documento de impresión.
 */
export function buildBarcodeSvgHtml(
    cleanBarcode: string,
    options: JsBarcode.Options = JSBARCODE_OPTIONS
): string {
    if (!cleanBarcode || typeof document === "undefined") {
        return "";
    }
    try {
        const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        JsBarcode(svgNode, cleanBarcode, options);
        svgNode.setAttribute("class", "barcode-svg");
        svgNode.setAttribute("data-barcode", cleanBarcode);
        return svgNode.outerHTML;
    } catch (err) {
        console.warn("[ProductLabel] No se pudo generar el código de barras CODE128:", err);
        return "";
    }
}

type LabelCurrency = ReturnType<typeof useCurrency>;

type LabelData = {
    businessName: string;
    productName: string;
    sku: string;
    barcode: string;
    hasBarcode: boolean;
    hasIva: boolean;
    usdFormatted: string;
    bsFormatted: string;
    usdSymbol: string;
    bsSymbol: string;
};

function resolveLabelData(
    product: Product,
    currency: LabelCurrency,
    businessName?: string
): LabelData {
    let priceUsd = currency.getFinalPrice(product);
    if (product.promoPrice && product.promoPrice > 0) {
        priceUsd = product.promoPrice;
    }
    if (!Number.isFinite(priceUsd)) priceUsd = 0;

    const bcvRate = Number(currency.bcvRate) || 0;
    const priceBs = priceUsd * bcvRate;

    return {
        businessName: businessName?.trim() || "",
        productName: product.name?.trim() || "Producto sin nombre",
        // Regla estricta: solo `barcode` alimenta JsBarcode. Nunca el SKU.
        sku: product.sku?.trim() || "",
        barcode: product.barcode?.trim() || "",
        hasBarcode: Boolean(product.barcode?.trim()),
        hasIva: product.hasIVA === true,
        usdFormatted: currency.format(priceUsd),
        bsFormatted: currency.format(priceBs),
        usdSymbol: currency.getSymbol("USD"),
        bsSymbol: currency.getSymbol("Bs"),
    };
}

type BuildProductLabelHtmlArgs = {
    product: Product;
    currency: LabelCurrency;
    config: LabelPrintConfig;
    businessName?: string;
};

/**
 * Construye el HTML final de una etiqueta. Todo valor dinámico pasa por
 * `escapeHtml` antes de concatenarse: este markup se inyecta con `dangerouslySetInnerHTML`
 * en la vista previa y con `iframe.contentWindow.document.write` al imprimir.
 */
export function buildProductLabelHtml({
    product,
    currency,
    config,
    businessName,
}: BuildProductLabelHtmlArgs): string {
    const { visibleFields } = config;
    const format = isLabelFormat(config.format) ? config.format : "50x30";
    const data = resolveLabelData(product, currency, businessName);

    const businessHtml =
        visibleFields.businessName && data.businessName
            ? `<div class="mm-label__business">${escapeHtml(data.businessName)}</div>`
            : "";

    const nameHtml = visibleFields.productName
        ? `<div class="mm-label__name">${escapeHtml(data.productName)}</div>`
        : "";

    let middleHtml = "";
    if (data.hasBarcode) {
        const barcodeSvg = buildBarcodeSvgHtml(
            data.barcode,
            getBarcodeOptions(format, visibleFields.barcodeText)
        );
        const skuHtml =
            visibleFields.barcodeText && data.sku
                ? `<span class="mm-label__sku">${escapeHtml(data.sku)}</span>`
                : "";
        const barcodeHtml = barcodeSvg
            ? barcodeSvg
            : `<span class="mm-label__barcode-fallback">${escapeHtml(data.barcode)}</span>`;

        middleHtml = `<div class="mm-label__middle mm-label__middle--barcode">${skuHtml}<div class="mm-label__barcode">${barcodeHtml}</div></div>`;
    } else {
        // Caso B: sin barcode no se generan barras. Se muestra el SKU limpio.
        const referenceHtml = data.sku
            ? `<span class="mm-label__sku-box">SKU ${escapeHtml(data.sku)}</span>`
            : `<span class="mm-label__no-code">SIN CÓDIGO</span>`;
        middleHtml = `<div class="mm-label__middle">${referenceHtml}</div>`;
    }

    const priceParts: string[] = [];
    if (visibleFields.priceUsd) {
        priceParts.push(
            `<span class="mm-label__price mm-label__price--usd"><span class="mm-label__price-symbol">${escapeHtml(
                data.usdSymbol
            )}</span><span>${escapeHtml(data.usdFormatted)}</span></span>`
        );
    }
    if (visibleFields.priceBs) {
        priceParts.push(
            `<span class="mm-label__price mm-label__price--bs"><span class="mm-label__price-symbol">${escapeHtml(
                data.bsSymbol
            )}</span><span>${escapeHtml(data.bsFormatted)}</span></span>`
        );
    }

    const pricesHtml = priceParts.length
        ? `<div class="mm-label__prices">${priceParts.join("")}</div>`
        : "";

    const fiscalHtml = visibleFields.fiscalCondition
        ? `<span class="mm-label__fiscal${data.hasIva ? " mm-label__fiscal--iva" : ""}">${
              data.hasIva ? "+IVA" : "Exento"
          }</span>`
        : "";

    const footerHtml =
        pricesHtml || fiscalHtml
            ? `<div class="mm-label__footer">${pricesHtml}${fiscalHtml}</div>`
            : "";

    return `<div class="mm-label mm-label--${format}">${businessHtml}${nameHtml}${middleHtml}${footerHtml}</div>`;
}

/**
 * CSS compartido entre la vista previa (con scope) y el documento impreso.
 * Se mantienen las reglas de color exactas y el negro puro del CODE128.
 */
export function getLabelCss(scope = ""): string {
    const p = scope ? `${scope} ` : "";

    return `
${p}.mm-label {
    --mm-business: 5pt;
    --mm-name: 7.4pt;
    --mm-price: 9.4pt;
    --mm-price-symbol: 5.8pt;
    --mm-sku: 5.1pt;
    --mm-fiscal: 4.2pt;
    --mm-barcode-height: 9.6mm;
    box-sizing: border-box;
    width: 50mm;
    height: 30mm;
    padding: 1.2mm 1.4mm;
    background: #ffffff;
    color: #000000;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: space-between;
    gap: 0.55mm;
    overflow: hidden;
    font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
    font-variant-numeric: tabular-nums;
    line-height: 1.08;
    text-align: center;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
}

${p}.mm-label--40x25 {
    --mm-business: 4.2pt;
    --mm-name: 6.2pt;
    --mm-price: 8pt;
    --mm-price-symbol: 5pt;
    --mm-sku: 4.5pt;
    --mm-fiscal: 3.7pt;
    --mm-barcode-height: 7.6mm;
    width: 40mm;
    height: 25mm;
    padding: 0.95mm 1.1mm;
    gap: 0.45mm;
}

${p}.mm-label--60x40 {
    --mm-business: 6.2pt;
    --mm-name: 9.6pt;
    --mm-price: 12.4pt;
    --mm-price-symbol: 7.6pt;
    --mm-sku: 6.4pt;
    --mm-fiscal: 5.4pt;
    --mm-barcode-height: 15.5mm;
    width: 60mm;
    height: 40mm;
    padding: 1.8mm 2mm;
    gap: 0.9mm;
}

${p}.mm-label--a4 {
    --mm-business: 5.8pt;
    --mm-name: 8.4pt;
    --mm-price: 11pt;
    --mm-price-symbol: 6.8pt;
    --mm-sku: 5.8pt;
    --mm-fiscal: 4.8pt;
    --mm-barcode-height: 13mm;
    width: 100%;
    height: 30mm;
    padding: 1.35mm 1.6mm;
    border: 0.2mm dashed #cbd5e1;
}

${p}.mm-label__business {
    flex: 0 0 auto;
    font-size: var(--mm-business);
    font-weight: 800;
    letter-spacing: 0.045em;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: #111827;
}

${p}.mm-label__name {
    flex: 0 1 auto;
    min-height: 0;
    font-size: var(--mm-name);
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
}

${p}.mm-label__middle {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.35mm;
    overflow: hidden;
}

${p}.mm-label__sku {
    max-width: 100%;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--mm-sku);
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.08em;
    color: #111827;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

${p}.mm-label__barcode {
    width: 100%;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
}

${p}.mm-label__barcode svg {
    display: block;
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: var(--mm-barcode-height);
    margin: 0 auto;
    shape-rendering: crispEdges;
}

${p}.mm-label__barcode-fallback {
    max-width: 100%;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--mm-sku);
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

${p}.mm-label__sku-box {
    display: inline-block;
    max-width: 100%;
    padding: 0.45mm 1.1mm;
    border: 0.25mm solid #000000;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--mm-sku);
    font-weight: 800;
    letter-spacing: 0.08em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

${p}.mm-label__no-code {
    font-size: var(--mm-sku);
    font-weight: 700;
    letter-spacing: 0.06em;
    color: #4b5563;
}

${p}.mm-label__footer {
    flex: 0 0 auto;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3mm;
    padding-top: 0.35mm;
    border-top: 0.2mm solid #e5e7eb;
}

${p}.mm-label__prices {
    width: 100%;
    display: flex;
    flex-wrap: nowrap;
    align-items: baseline;
    justify-content: center;
    gap: 1.1mm;
    min-width: 0;
}

${p}.mm-label__price {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25mm;
    min-width: 0;
    font-size: var(--mm-price);
    font-weight: 900;
    line-height: 1;
    color: #000000;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}

${p}.mm-label__price--bs {
    font-size: calc(var(--mm-price) * 0.78);
}

${p}.mm-label__price-symbol {
    font-size: var(--mm-price-symbol);
    font-weight: 800;
}

${p}.mm-label__fiscal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.7mm;
    border: 0.22mm solid #000000;
    font-size: var(--mm-fiscal);
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #000000;
}

${p}.mm-label__fiscal--iva {
    background: #000000;
    color: #ffffff;
}

${p}.mm-sheet {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 2mm;
    align-content: start;
    width: 100%;
}

${p}.mm-roll {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2mm;
    width: max-content;
}

${p}.mm-label-mount {
    display: contents;
}

${p}.barcode-svg g rect,
${p}.barcode-svg g text {
    fill: #000000 !important;
}
`;
}

type ProductLabelProps = {
    product: Product;
    currency: ReturnType<typeof useCurrency>;
    config?: LabelPrintConfig;
    businessName?: string;
};

export function ProductLabel({
    product,
    currency,
    config = DEFAULT_LABEL_PRINT_CONFIG,
    businessName,
}: ProductLabelProps) {
    const labelHtml = useMemo(
        () => buildProductLabelHtml({ product, currency, config, businessName }),
        [product, currency, config, businessName]
    );

    return (
        <div
            className="mm-label-mount"
            dangerouslySetInnerHTML={{ __html: labelHtml }}
        />
    );
}
