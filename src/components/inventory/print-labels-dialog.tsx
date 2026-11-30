"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
    Barcode,
    Layers3,
    ListChecks,
    Minus,
    Plus,
    Printer,
    Ruler,
    X,
} from "lucide-react";
import type { Product } from "@/lib/types";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import {
    DEFAULT_LABEL_PRINT_CONFIG,
    LABEL_FORMATS,
    LABEL_FORMAT_OPTIONS,
    ProductLabel,
    getLabelCss,
    getProductLabelKey,
    getProductStock,
    normalizeLabelPrintConfig,
    type LabelFormat,
    type LabelPrintConfig,
    type LabelVisibleFields,
} from "./product-label";

export const LABEL_PRINT_CONFIG_STORAGE_KEY = "mm_label_print_config";

const MAX_COPIES = 500;
const MM_TO_PX = 96 / 25.4;

function clampCopies(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(MAX_COPIES, Math.max(1, Math.floor(parsed)));
}

function getCopiesForProduct(
    copies: Record<string, number>,
    product: Product
): number {
    return clampCopies(copies[getProductLabelKey(product)] ?? 1);
}

function readStoredConfig(): LabelPrintConfig {
    if (typeof window === "undefined") {
        return normalizeLabelPrintConfig(DEFAULT_LABEL_PRINT_CONFIG);
    }
    try {
        const raw = window.localStorage.getItem(LABEL_PRINT_CONFIG_STORAGE_KEY);
        return normalizeLabelPrintConfig(raw ? JSON.parse(raw) : null);
    } catch {
        return normalizeLabelPrintConfig(DEFAULT_LABEL_PRINT_CONFIG);
    }
}

function persistConfig(config: LabelPrintConfig) {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(
            LABEL_PRINT_CONFIG_STORAGE_KEY,
            JSON.stringify(config)
        );
    } catch {
        // Modo privado o almacenamiento lleno: la impresión sigue funcionando.
    }
}

const PREVIEW_ONLY_CSS = `
.mm-label-preview {
    display: flex;
    justify-content: center;
    width: 100%;
}
.mm-label-preview .mm-label {
    outline: 0.2mm solid rgba(148, 163, 184, 0.5);
    box-shadow: 0 18px 35px -24px rgba(15, 23, 42, 0.45);
}
.mm-label-preview .mm-label--a4 {
    outline: none;
    box-shadow: none;
}
.mm-label-preview .mm-sheet-page {
    box-sizing: border-box;
    width: 210mm;
    min-height: 297mm;
    padding: 8mm;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    box-shadow: 0 24px 60px -32px rgba(15, 23, 42, 0.5);
}
`;

type PrintLabelsDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    products: Product[];
    currency: ReturnType<typeof useCurrency>;
    businessName?: string;
    onPrint: (payload: {
        config: LabelPrintConfig;
        copies: Record<string, number>;
    }) => void;
};

export function PrintLabelsDialog({
    open,
    onOpenChange,
    products,
    currency,
    businessName,
    onPrint,
}: PrintLabelsDialogProps) {
    const [config, setConfig] = useState<LabelPrintConfig>(readStoredConfig);
    const [copies, setCopies] = useState<Record<string, number>>(() => {
        const initial: Record<string, number> = {};
        products.forEach((product) => {
            initial[getProductLabelKey(product)] = 1;
        });
        return initial;
    });
    const [stageWidth, setStageWidth] = useState(0);
    const stageRef = useRef<HTMLDivElement | null>(null);

    const productKeys = useMemo(
        () => products.map((product) => getProductLabelKey(product)),
        [products]
    );

    // Mantiene una copia válida por cada producto seleccionado.
    useEffect(() => {
        setCopies((previous) => {
            let changed = false;
            const next = { ...previous };
            productKeys.forEach((key) => {
                if (!Number.isFinite(next[key]) || next[key] < 1) {
                    next[key] = 1;
                    changed = true;
                }
            });
            return changed ? next : previous;
        });
    }, [productKeys]);

    // Persistencia liviana: solo localStorage, nunca Firestore.
    useEffect(() => {
        persistConfig(config);
    }, [config]);

    useEffect(() => {
        const node = stageRef.current;
        if (!node) return;

        const updateWidth = () => setStageWidth(node.clientWidth);
        updateWidth();

        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(updateWidth);
        observer.observe(node);
        return () => observer.disconnect();
    }, [config.format]);

    const totalLabels = useMemo(
        () =>
            products.reduce(
                (total, product) => total + getCopiesForProduct(copies, product),
                0
            ),
        [copies, products]
    );

    const setFormat = useCallback((format: LabelFormat) => {
        setConfig((previous) => ({ ...previous, format }));
    }, []);

    const toggleField = useCallback((field: keyof LabelVisibleFields) => {
        setConfig((previous) => ({
            ...previous,
            visibleFields: {
                ...previous.visibleFields,
                [field]: !previous.visibleFields[field],
            },
        }));
    }, []);

    const updateCopies = useCallback((product: Product, value: unknown) => {
        const key = getProductLabelKey(product);
        setCopies((previous) => ({
            ...previous,
            [key]: clampCopies(value),
        }));
    }, []);

    const applyOneCopy = useCallback(() => {
        const next: Record<string, number> = {};
        products.forEach((product) => {
            next[getProductLabelKey(product)] = 1;
        });
        setCopies(next);
    }, [products]);

    const applyStockCopies = useCallback(() => {
        const next: Record<string, number> = {};
        products.forEach((product) => {
            next[getProductLabelKey(product)] = clampCopies(
                Math.max(1, getProductStock(product))
            );
        });
        setCopies(next);
    }, [products]);

    const previewTitle =
        config.format === "a4"
            ? "Vista Previa de Impresión (Planilla A4 / Carta)"
            : "Vista Previa de Impresión (Rollo Térmico Continuo)";

    const maxPreview = config.format === "a4" ? 9 : 2;
    const previewLabels = useMemo(() => {
        const labels: Product[] = [];
        for (const product of products) {
            const count = getCopiesForProduct(copies, product);
            for (let index = 0; index < count; index += 1) {
                if (labels.length >= maxPreview) return labels;
                labels.push(product);
            }
        }
        return labels;
    }, [copies, maxPreview, products]);

    const formatSpec = LABEL_FORMATS[config.format];
    const isA4 = config.format === "a4";
    const previewCount = Math.max(1, previewLabels.length);
    const baseWidth = formatSpec.widthMm * MM_TO_PX;
    const baseHeight = isA4
        ? formatSpec.heightMm * MM_TO_PX
        : (previewCount * formatSpec.heightMm + (previewCount - 1) * 2) * MM_TO_PX;

    const preferredScale = isA4
        ? 0.82
        : config.format === "60x40"
          ? 1.28
          : 1.55;
    const availableWidth = stageWidth > 0 ? Math.max(0, stageWidth - 2) : 0;
    const scale = Math.max(
        0.18,
        Math.min(
            preferredScale,
            availableWidth > 0 ? availableWidth / baseWidth : preferredScale
        )
    );

    const previewCss = useMemo(
        () => `${getLabelCss(".mm-label-preview")}${PREVIEW_ONLY_CSS}`,
        []
    );

    const handlePrintClick = useCallback(() => {
        if (products.length === 0) return;
        const normalizedCopies: Record<string, number> = {};
        products.forEach((product) => {
            normalizedCopies[getProductLabelKey(product)] = getCopiesForProduct(
                copies,
                product
            );
        });
        onPrint({ config, copies: normalizedCopies });
    }, [config, copies, onPrint, products]);

    const fieldRows: { field: keyof LabelVisibleFields; label: string }[] = [
        { field: "businessName", label: "Nombre del Negocio" },
        { field: "productName", label: "Nombre del Producto" },
        { field: "barcodeText", label: "Código de Barra en Texto" },
        { field: "priceUsd", label: "Precio en Dólares ($)" },
        { field: "priceBs", label: "Precio en Bolívares (Bs)" },
        { field: "fiscalCondition", label: "Condición Fiscal (+IVA / Exento)" },
    ];

    return (
        <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[3px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
                <DialogPrimitive.Content
                    className="fixed left-[50%] top-[50%] z-50 flex max-h-[90vh] w-[95vw] max-w-5xl translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-0 shadow-xl focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 px-5 py-3.5 sm:flex-nowrap sm:gap-3">
                        <div className="flex min-w-0 flex-1 basis-full items-center gap-2.5 sm:basis-0">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600">
                                <Barcode className="h-4 w-4" strokeWidth={2.2} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <DialogPrimitive.Title className="truncate text-[15px] font-semibold tracking-tight text-slate-900 sm:text-base">
                                    Imprimir Códigos de Barra
                                </DialogPrimitive.Title>
                                <div className="mt-1 flex min-w-0 items-center gap-2">
                                    <DialogPrimitive.Description className="hidden min-w-0 truncate text-[11px] text-slate-500 sm:block">
                                        Configura el tamaño, contenido y copias antes de imprimir.
                                    </DialogPrimitive.Description>
                                    <span
                                        className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600"
                                        aria-live="polite"
                                    >
                                        {totalLabels} Etiquetas ({products.length} productos)
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div className="flex w-full shrink-0 items-center justify-end gap-1.5 sm:w-auto">
                            <button
                                type="button"
                                onClick={handlePrintClick}
                                disabled={totalLabels === 0}
                                className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                            >
                                <Printer className="hidden h-3.5 w-3.5 sm:block" />
                                Imprimir ({totalLabels})
                            </button>
                            <DialogPrimitive.Close
                                aria-label="Cerrar configurador"
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                            >
                                <X className="h-4 w-4" />
                                <span className="sr-only">Cerrar</span>
                            </DialogPrimitive.Close>
                        </div>
                    </div>

                    <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
                        <div className="space-y-4 border-b border-slate-200/80 bg-white p-4 lg:col-span-4 lg:overflow-y-auto lg:border-b-0 lg:border-r">
                            <section className="rounded-xl border border-slate-200/80 p-3.5">
                                <div className="mb-2.5 flex items-center gap-1.5">
                                    <Ruler className="h-3.5 w-3.5 text-slate-400" />
                                    <h3 className="text-xs font-semibold tracking-tight text-slate-800">
                                        Formato y Tamaño
                                    </h3>
                                </div>
                                <div
                                    role="radiogroup"
                                    aria-label="Formato de etiqueta"
                                    className="grid grid-cols-2 gap-2"
                                >
                                    {LABEL_FORMAT_OPTIONS.map((format) => {
                                        const selected = config.format === format;
                                        return (
                                            <button
                                                key={format}
                                                type="button"
                                                role="radio"
                                                aria-checked={selected}
                                                onClick={() => setFormat(format)}
                                                className={cn(
                                                    "flex h-9 items-center justify-center rounded-lg border px-1.5 text-center text-xs font-medium leading-tight transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
                                                    selected
                                                        ? "border-blue-600 bg-blue-50 text-blue-700 shadow-[inset_0_0_0_1px_rgba(37,99,235,0.12)]"
                                                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                                                )}
                                            >
                                                {LABEL_FORMATS[format].label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </section>

                            <section className="rounded-xl border border-slate-200/80 p-3.5">
                                <div className="mb-1.5 flex items-center gap-1.5">
                                    <ListChecks className="h-3.5 w-3.5 text-slate-400" />
                                    <h3 className="text-xs font-semibold tracking-tight text-slate-800">
                                        Contenido Visible
                                    </h3>
                                </div>
                                <div className="space-y-0.5">
                                    {fieldRows.map(({ field, label }) => (
                                        <label
                                            key={field}
                                            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 transition-colors hover:bg-slate-50"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={config.visibleFields[field]}
                                                onChange={() => toggleField(field)}
                                                className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                                            />
                                            <span className="truncate text-[11px] font-medium text-slate-700">
                                                {label}
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            </section>

                            <section className="rounded-xl border border-slate-200/80 p-3.5">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                        <Layers3 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                        <h3 className="truncate text-xs font-semibold tracking-tight text-slate-800">
                                            Copias por Producto
                                        </h3>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={applyOneCopy}
                                            className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition-all duration-150 hover:bg-slate-50 hover:text-slate-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                                        >
                                            1 c/u
                                        </button>
                                        <button
                                            type="button"
                                            onClick={applyStockCopies}
                                            className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition-all duration-150 hover:bg-slate-50 hover:text-slate-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                                        >
                                            Stock
                                        </button>
                                    </div>
                                </div>

                                <div className="mt-2 max-h-[188px] space-y-0.5 overflow-y-auto pr-0.5">
                                    {products.map((product) => {
                                        const key = getProductLabelKey(product);
                                        const stock = getProductStock(product);
                                        const quantity = getCopiesForProduct(copies, product);
                                        return (
                                            <div
                                                key={key}
                                                className="rounded-lg px-1.5 py-1.5 transition-colors hover:bg-slate-50"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <p
                                                            className="truncate text-[11px] font-medium leading-tight text-slate-800"
                                                            title={product.name}
                                                        >
                                                            {product.name}
                                                        </p>
                                                        <p className="mt-0.5 truncate font-mono text-[10px] leading-tight text-slate-500">
                                                            {product.barcode?.trim() ||
                                                                product.sku?.trim() ||
                                                                "Sin código"}
                                                        </p>
                                                    </div>
                                                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-600">
                                                        Stock {stock}
                                                    </span>
                                                </div>
                                                <div className="mt-1 flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateCopies(product, quantity - 1)
                                                        }
                                                        disabled={quantity <= 1}
                                                        aria-label={`Reducir copias de ${product.name}`}
                                                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-all duration-150 hover:bg-slate-50 active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                                                    >
                                                        <Minus className="h-3 w-3" />
                                                    </button>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={MAX_COPIES}
                                                        step={1}
                                                        inputMode="numeric"
                                                        value={quantity}
                                                        onChange={(event) =>
                                                            updateCopies(
                                                                product,
                                                                event.target.value
                                                            )
                                                        }
                                                        onFocus={(event) =>
                                                            event.currentTarget.select()
                                                        }
                                                        aria-label={`Copias para ${product.name}`}
                                                        className="h-7 w-12 rounded-md border border-slate-200 bg-white text-center text-xs font-semibold tabular-nums text-slate-800 transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateCopies(product, quantity + 1)
                                                        }
                                                        disabled={quantity >= MAX_COPIES}
                                                        aria-label={`Aumentar copias de ${product.name}`}
                                                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-all duration-150 hover:bg-slate-50 active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                                                    >
                                                        <Plus className="h-3 w-3" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        </div>

                        <div className="flex flex-col items-center bg-slate-50/80 p-5 lg:col-span-8 lg:min-h-0 lg:overflow-y-auto">
                            <p className="mb-4 text-center text-xs font-medium text-slate-500">
                                {previewTitle}
                            </p>

                            <div
                                ref={stageRef}
                                className="flex w-full justify-center"
                            >
                                <style
                                    dangerouslySetInnerHTML={{ __html: previewCss }}
                                />
                                <div
                                    style={{
                                        width: baseWidth * scale,
                                        height: baseHeight * scale,
                                    }}
                                >
                                    <div
                                        style={{
                                            width: baseWidth,
                                            height: baseHeight,
                                            transform: `scale(${scale})`,
                                            transformOrigin: "top left",
                                        }}
                                    >
                                        <div className="mm-label-preview">
                                            {isA4 ? (
                                                <div className="mm-sheet-page">
                                                    <div className="mm-sheet">
                                                        {previewLabels.map((product, index) => (
                                                            <ProductLabel
                                                                key={`${getProductLabelKey(product)}-${index}`}
                                                                product={product}
                                                                currency={currency}
                                                                config={config}
                                                                businessName={businessName}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="mm-roll">
                                                    {previewLabels.map((product, index) => (
                                                        <ProductLabel
                                                            key={`${getProductLabelKey(product)}-${index}`}
                                                            product={product}
                                                            currency={currency}
                                                            config={config}
                                                            businessName={businessName}
                                                        />
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <p className="mt-4 text-center text-[10px] font-medium text-slate-500">
                                {isA4
                                    ? "Grilla de 3 columnas · saltos de página automáticos"
                                    : `${formatSpec.widthMm} × ${formatSpec.heightMm} mm · 1 etiqueta por página`}
                            </p>

                            {totalLabels > previewLabels.length && (
                                <p className="mt-1 text-center text-[10px] font-medium text-slate-500 tabular-nums">
                                    Vista parcial: se imprimirán {totalLabels} etiquetas.
                                </p>
                            )}

                            {products.some((product) => !product.barcode?.trim()) && (
                                <p className="mt-2 max-w-md text-center text-[10px] leading-relaxed text-slate-500">
                                    Los productos sin código de barras se imprimen solo con su
                                    SKU como referencia, sin generar barras.
                                </p>
                            )}
                        </div>
                    </div>
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}
