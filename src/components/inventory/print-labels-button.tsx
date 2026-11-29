"use client";

import type { Table } from "@tanstack/react-table";
import type { Product } from "@/lib/types";
import { Button } from "../ui/button";
import { Printer } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { renderToString } from "react-dom/server";
import JsBarcode from "jsbarcode";
import { ProductLabel, JSBARCODE_OPTIONS } from "./product-label";
import { useCurrency } from "@/hooks/use-currency";

type PrintLabelsButtonProps = {
    table: Table<Product>;
};

export const handlePrint = (
  products: Product[],
  currency: ReturnType<typeof useCurrency>,
  onError: (message: string) => void
) => {
  const labelsHtml = renderToString(
    <div className="labels-grid">
      {products.map((product) => (
        <ProductLabel key={product.id || product.sku} product={product} currency={currency} />
      ))}
    </div>
  );

  const fullHtml = `
        <html>
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Etiquetas de Productos - COBRANZA ONLINE</title>
                <style>
                    @media print {
                        @page {
                            size: letter;
                            margin: 0.4in;
                        }
                        * {
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                        }
                        body {
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                            visibility: visible !important;
                        }
                        .label-container {
                            break-inside: avoid !important;
                            page-break-inside: avoid !important;
                        }
                        .barcode-svg g rect {
                            fill: #000000 !important;
                        }
                        .barcode-svg g text {
                            fill: #000000 !important;
                        }
                    }
                    body {
                        margin: 0;
                        padding: 0;
                        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                        background-color: #fff;
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }
                    .labels-grid {
                        display: grid;
                        grid-template-columns: repeat(4, 1fr);
                        gap: 0;
                        align-items: stretch;
                    }
                    .label-container {
                        border: 1px dotted #ccc;
                        padding: 8px 6px;
                        width: 1.75in;
                        min-height: 1.1in;
                        box-sizing: border-box;
                        display: flex;
                        flex-direction: column;
                        justify-content: space-between;
                        align-items: center;
                        text-align: center;
                        overflow: hidden;
                        position: relative;
                        break-inside: avoid;
                        page-break-inside: avoid;
                        background-color: #ffffff;
                    }
                    .label-container.label-with-barcode {
                        padding: 6px 4px;
                        min-height: 1.32in;
                    }
                    .label-header {
                        width: 100%;
                    }
                    .product-name {
                        font-size: 10px;
                        font-weight: 800;
                        line-height: 1.15;
                        margin: 0;
                        color: #000000;
                        text-transform: uppercase;
                        display: -webkit-box;
                        -webkit-line-clamp: 2;
                        -webkit-box-orient: vertical;
                        overflow: hidden;
                        text-align: center;
                    }
                    .label-middle {
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        width: 100%;
                    }
                    .barcode-middle {
                        margin: 2px 0;
                        gap: 1px;
                    }
                    .product-sku-discrete {
                        font-size: 9px;
                        font-family: monospace;
                        font-weight: 600;
                        color: #222222;
                        line-height: 1.1;
                        letter-spacing: 0.5px;
                    }
                    .barcode-wrapper {
                        width: 100%;
                        display: flex;
                        justify-content: center;
                        align-items: center;
                        background-color: #ffffff;
                    }
                    .barcode-svg {
                        max-width: 100%;
                        height: auto;
                        display: block;
                        margin: 0 auto;
                        shape-rendering: crispEdges;
                    }
                    .barcode-svg g rect {
                        fill: #000000 !important;
                    }
                    .barcode-svg g text {
                        fill: #000000 !important;
                    }
                    .sku-box {
                        border: 1px solid #000;
                        padding: 1px 4px;
                        margin: 4px 0;
                        display: inline-block;
                    }
                    .product-sku {
                        font-size: 8px;
                        font-family: monospace;
                        font-weight: bold;
                        letter-spacing: 1px;
                        color: #000000;
                    }
                    .label-footer {
                        width: 100%;
                        border-top: 1px solid #eee;
                        padding-top: 3px;
                    }
                    .price-usd-row {
                        display: flex;
                        justify-content: center;
                        align-items: baseline;
                        gap: 1px;
                        color: #000000;
                        font-variant-numeric: tabular-nums;
                    }
                    .tabular-nums {
                        font-variant-numeric: tabular-nums;
                    }
                    .currency-symbol {
                        font-size: 10px;
                        font-weight: bold;
                    }
                    .price-value {
                        font-size: 17px;
                        font-weight: 900;
                        font-variant-numeric: tabular-nums;
                    }
                    .ref-only-text {
                        font-size: 6px;
                        font-weight: bold;
                        color: #555;
                        margin-top: -1px;
                        text-transform: uppercase;
                    }
                </style>
            </head>
            <body>
                ${labelsHtml}
            </body>
        </html>
    `;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0px';
  iframe.style.height = '0px';
  iframe.style.border = 'none';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(fullHtml);
    doc.close();

    // Respaldo adicional: asegurar que cualquier nodo <svg data-barcode> vacío se inicialice en el iframe
    try {
      const barcodeNodes = doc.querySelectorAll<SVGSVGElement>('svg[data-barcode]');
      barcodeNodes.forEach((svgNode) => {
        const code = svgNode.getAttribute('data-barcode')?.trim();
        if (code && svgNode.childNodes.length === 0) {
          JsBarcode(svgNode, code, JSBARCODE_OPTIONS);
        }
      });
    } catch (err) {
      console.warn('[PrintLabels] Error al inicializar SVG en iframe:', err);
    }

    setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
            document.body.removeChild(iframe);
        }, 1500);
    }, 500);
  } else {
    onError("No se pudo inicializar el canal de impresión.");
  }
};


export function PrintLabelsButton({ table }: PrintLabelsButtonProps) {
    const { toast } = useToast();
    const currency = useCurrency();
    const selectedRows = table.getSelectedRowModel().rows;
    const selectedProducts = selectedRows.map(row => row.original);

    const handlePrintClick = () => {
        if(selectedProducts.length === 0) {
            toast({
                variant: 'destructive',
                title: 'Sin selección',
                description: 'Marca los productos que deseas etiquetar en la tabla.'
            });
            return;
        }

        handlePrint(selectedProducts, currency, (error) => {
             toast({
                variant: "destructive",
                title: "Error de Impresión",
                description: error,
            });
        });
    }

    return (
        <Button
            variant="outline"
            size="sm"
            onClick={handlePrintClick}
            disabled={selectedRows.length === 0}
            className="h-10 sm:h-9 gap-1.5 rounded-xl border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900"
            aria-label="Imprimir etiquetas"
        >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            <span className="hidden sm:inline">Etiquetas</span>
            {selectedRows.length > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold text-white">
                    {selectedRows.length}
                </span>
            )}
        </Button>
    )
}
