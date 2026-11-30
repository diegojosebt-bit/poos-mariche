"use client";

import { useCallback, useMemo, useState } from "react";
import type { Table } from "@tanstack/react-table";
import type { Product } from "@/lib/types";
import { Button } from "../ui/button";
import { Printer } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/use-currency";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { PrintLabelsDialog } from "./print-labels-dialog";
import {
    LABEL_FORMATS,
    buildProductLabelHtml,
    getLabelCss,
    getProductLabelKey,
    isLabelFormat,
    type LabelFormat,
    type LabelPrintConfig,
} from "./product-label";

type PrintLabelsButtonProps = {
    table: Table<Product>;
};

export type PrintLabelsJob = {
    config: LabelPrintConfig;
    copies: Record<string, number>;
    businessName?: string;
};

function clampCopies(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(500, Math.max(1, Math.floor(parsed)));
}

/** Reglas exactas de página para el rollo térmico y la planilla A4/Carta. */
function getPageCss(format: LabelFormat): string {
    if (format === "a4") {
        return `
@media print {
    @page {
        size: auto;
        margin: 8mm;
    }
    html, body {
        width: auto;
        margin: 0;
        padding: 0;
    }
    .mm-sheet {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 2mm;
        align-content: start;
    }
    .mm-label,
    .mm-label--a4 {
        break-inside: avoid;
        page-break-inside: avoid;
    }
}
`;
    }

    const spec = LABEL_FORMATS[format];
    return `
@media print {
    @page {
        size: ${spec.widthMm}mm ${spec.heightMm}mm;
        margin: 0;
    }
    html, body {
        width: ${spec.widthMm}mm;
        margin: 0;
        padding: 0;
    }
    .mm-page {
        width: ${spec.widthMm}mm;
        height: ${spec.heightMm}mm;
        overflow: hidden;
        break-after: page;
        page-break-after: always;
    }
    .mm-page:last-child {
        break-after: auto;
        page-break-after: auto;
    }
    .mm-label {
        width: ${spec.widthMm}mm;
        height: ${spec.heightMm}mm;
        border: none !important;
        box-shadow: none !important;
    }
}
`;
}

/**
 * Precalcula una etiqueta por copia y las inyecta en un iframe aislado.
 * El SVG se genera antes de escribir el documento; nunca se usa el SKU como barcode.
 */
export const handlePrint = (
    products: Product[],
    currency: ReturnType<typeof useCurrency>,
    job: PrintLabelsJob,
    onError: (message: string) => void
) => {
    const format = isLabelFormat(job.config.format) ? job.config.format : "50x30";
    const config: LabelPrintConfig = { ...job.config, format };
    const isA4 = format === "a4";

    const labelsHtml: string[] = [];
    products.forEach((product) => {
        const key = getProductLabelKey(product);
        const copies = clampCopies(job.copies[key] ?? 1);
        for (let index = 0; index < copies; index += 1) {
            labelsHtml.push(
                buildProductLabelHtml({
                    product,
                    currency,
                    config,
                    businessName: job.businessName,
                })
            );
        }
    });

    if (labelsHtml.length === 0) {
        onError("No hay etiquetas para imprimir.");
        return;
    }

    const bodyHtml = isA4
        ? `<div class="mm-sheet">${labelsHtml.join("")}</div>`
        : labelsHtml
              .map((labelHtml) => `<div class="mm-page">${labelHtml}</div>`)
              .join("");

    const fullHtml = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Etiquetas de Productos - Cobranza Online</title>
    <style>
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        html, body {
            margin: 0;
            padding: 0;
            background: #ffffff;
        }
        body {
            font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
${getLabelCss()}
${getPageCss(format)}
    </style>
</head>
<body>${bodyHtml}</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("title", "Documento de impresión de etiquetas");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0px";
    iframe.style.height = "0px";
    iframe.style.border = "none";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);

    const printWindow = iframe.contentWindow;
    const doc = printWindow?.document;
    if (!printWindow || !doc) {
        iframe.remove();
        onError("No se pudo inicializar el canal de impresión.");
        return;
    }

    doc.open();
    doc.write(fullHtml);
    doc.close();

    window.setTimeout(() => {
        try {
            printWindow.focus();
            printWindow.print();
        } catch (err) {
            console.warn("[PrintLabels] Error al abrir el diálogo de impresión:", err);
            onError("No se pudo abrir el diálogo de impresión.");
        } finally {
            window.setTimeout(() => {
                iframe.remove();
            }, 1500);
        }
    }, 350);
};

export function PrintLabelsButton({ table }: PrintLabelsButtonProps) {
    const { toast } = useToast();
    const currency = useCurrency();
    const { profile } = useDashboardStore();
    const [isDialogOpen, setIsDialogOpen] = useState(false);

    const rowSelection = table.getState().rowSelection;
    const selectedProducts = useMemo(
        () => table.getSelectedRowModel().rows.map((row) => row.original),
        [rowSelection, table]
    );
    const selectedCount = selectedProducts.length;
    const businessName = profile?.businessName?.trim() || "";

    const handleOpenDialog = () => {
        if (selectedCount === 0) {
            toast({
                variant: "destructive",
                title: "Sin selección",
                description: "Marca los productos que deseas etiquetar en la tabla.",
            });
            return;
        }
        setIsDialogOpen(true);
    };

    const handleConfirmPrint = useCallback(
        (job: { config: LabelPrintConfig; copies: Record<string, number> }) => {
            handlePrint(
                selectedProducts,
                currency,
                { ...job, businessName },
                (error) => {
                    toast({
                        variant: "destructive",
                        title: "Error de Impresión",
                        description: error,
                    });
                }
            );
        },
        [businessName, currency, selectedProducts, toast]
    );

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                onClick={handleOpenDialog}
                disabled={selectedCount === 0}
                className="h-10 sm:h-9 gap-1.5 rounded-xl border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900"
                aria-label="Configurar e imprimir etiquetas"
                aria-haspopup="dialog"
            >
                <Printer className="h-3.5 w-3.5 text-blue-600" />
                <span className="hidden sm:inline">Etiquetas</span>
                {selectedCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold text-white tabular-nums">
                        {selectedCount}
                    </span>
                )}
            </Button>

            {isDialogOpen && (
                <PrintLabelsDialog
                    open={isDialogOpen}
                    onOpenChange={setIsDialogOpen}
                    products={selectedProducts}
                    currency={currency}
                    businessName={businessName}
                    onPrint={handleConfirmPrint}
                />
            )}
        </>
    );
}
