"use client";

import React, { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import type { Product } from "@/lib/types";
import { useCurrency } from "@/hooks/use-currency";

type ProductLabelProps = {
    product: Product;
    currency: ReturnType<typeof useCurrency>;
};

export const JSBARCODE_OPTIONS: JsBarcode.Options = {
    format: "CODE128",
    lineColor: "#000000",
    background: "#ffffff",
    width: 1.4,
    height: 34,
    margin: 6,
    displayValue: true,
    fontSize: 10,
    fontOptions: "bold",
    textMargin: 2,
};

/**
 * Genera el marcado SVG vectorial de JsBarcode de forma síncrona en cliente
 * para que funcione tanto con `renderToString` (impresión por iframe) como en DOM vivo.
 */
export function buildBarcodeSvgHtml(cleanBarcode: string): string {
    if (!cleanBarcode || typeof document === "undefined") {
        return "";
    }
    try {
        const svgNode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        JsBarcode(svgNode, cleanBarcode, JSBARCODE_OPTIONS);
        svgNode.setAttribute("class", "barcode-svg");
        svgNode.setAttribute("data-barcode", cleanBarcode);
        return svgNode.outerHTML;
    } catch (err) {
        console.warn("[ProductLabel] No se pudo generar el código de barras CODE128:", err);
        return "";
    }
}

export function ProductLabel({ product, currency }: ProductLabelProps) {
    const { format, getSymbol, getFinalPrice } = currency;
    const svgRef = useRef<SVGSVGElement | null>(null);

    let priceUsd = getFinalPrice(product);
    if (product.promoPrice && product.promoPrice > 0) {
        priceUsd = product.promoPrice;
    }

    // Regla estricta: evaluar únicamente product.barcode?.trim(). NUNCA usar sku para generar barras.
    const cleanBarcode = product.barcode?.trim() || "";
    const cleanSku = product.sku?.trim() || "";
    const hasBarcode = cleanBarcode.length > 0;

    useEffect(() => {
        if (hasBarcode && svgRef.current) {
            try {
                JsBarcode(svgRef.current, cleanBarcode, JSBARCODE_OPTIONS);
            } catch (err) {
                console.warn("[ProductLabel] Error al renderizar JsBarcode en SVG:", err);
            }
        }
    }, [hasBarcode, cleanBarcode]);

    if (hasBarcode) {
        const preRenderedSvg = buildBarcodeSvgHtml(cleanBarcode);

        return (
            <div className="label-container label-with-barcode">
                <div className="label-header">
                    <p className="product-name">{product.name}</p>
                </div>

                <div className="label-middle barcode-middle">
                    {cleanSku && (
                        <span className="product-sku-discrete">{cleanSku}</span>
                    )}
                    {preRenderedSvg ? (
                        <div
                            className="barcode-wrapper"
                            dangerouslySetInnerHTML={{ __html: preRenderedSvg }}
                        />
                    ) : (
                        <div className="barcode-wrapper">
                            <svg
                                ref={svgRef}
                                className="barcode-svg"
                                data-barcode={cleanBarcode}
                            />
                        </div>
                    )}
                </div>

                <div className="label-footer">
                    <div className="price-usd-row tabular-nums">
                        <span className="currency-symbol">{getSymbol("USD")}</span>
                        <span className="price-value tabular-nums">{format(priceUsd)}</span>
                    </div>
                    <div className="ref-only-text">
                        PRECIO REF. EN DIVISAS
                    </div>
                </div>
            </div>
        );
    }

    // Caso B — El producto NO tiene barcode: diseño original intacto con recuadro de SKU
    return (
        <div className="label-container">
            <div className="label-header">
                <p className="product-name">{product.name}</p>
            </div>
            <div className="label-middle">
                <div className="sku-box">
                    <span className="product-sku">{product.sku}</span>
                </div>
            </div>
            <div className="label-footer">
                <div className="price-usd-row tabular-nums">
                    <span className="currency-symbol">{getSymbol("USD")}</span>
                    <span className="price-value tabular-nums">{format(priceUsd)}</span>
                </div>
                <div className="ref-only-text">
                    PRECIO REF. EN DIVISAS
                </div>
            </div>
        </div>
    );
}
