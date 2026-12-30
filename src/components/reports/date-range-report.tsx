"use client";

import { useState, useMemo } from "react";
import dynamic from "next/dynamic";
import type { Sale, Product, DailyReconciliation, RepairJob, CurrencyExchange, Fiado } from "@/lib/types";
import { DateRange } from "react-day-picker";
import { format, startOfDay, endOfDay, isWithinInterval, isSameDay, parseISO, isValid } from "date-fns";
import { es } from "date-fns/locale";
import { DollarSign, TrendingUp, Package, Wallet, Layers, Landmark, CreditCard, Smartphone, Banknote } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCurrency } from "@/hooks/use-currency";
import { Skeleton } from "../ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "../ui/table";
import { useDailyStatsRange } from '@/lib/firestore/stats-range';
import type { ReportMethodSlice, ReportSeriesPoint } from "./report-charts";

const ReportCharts = dynamic(
    () => import("./report-charts").then((mod) => mod.ReportCharts),
    {
        ssr: false,
        loading: () => (
            <div className="grid gap-5 lg:grid-cols-12">
                <Skeleton className="h-[340px] w-full rounded-2xl bg-white lg:col-span-7" />
                <Skeleton className="h-[340px] w-full rounded-2xl bg-white lg:col-span-5" />
            </div>
        ),
    }
);

type DateRangeReportProps = {
    sales: Sale[];
    products: Product[];
    reconciliations: DailyReconciliation[];
    repairJobs: RepairJob[];
    exchanges: CurrencyExchange[];
    fiados: Fiado[];
    isLoading?: boolean;
    /** True cuando el reporte muestra un único cajero (evita mezclar totales globales de stats_daily). */
    isFilteredByCashier?: boolean;
    /** Oculta inversión/costos y utilidad real para cajeros sin ese permiso. */
    canViewCostsAndProfits?: boolean;
    /** Rango de fechas controlado desde la barra superior de Reportes. */
    date?: DateRange;
    onDateChange?: (next: DateRange | undefined) => void;
};

const methodIcons: Record<string, any> = {
    'Efectivo Bs': Landmark,
    'Tarjeta': CreditCard,
    'Pago Móvil': Smartphone,
    'Transferencia': Banknote,
    'Tarjeta / Pago Móvil': Smartphone,
};

const methodStyles: Record<string, { color: string, bg: string, border: string }> = {
    'Efectivo Bs': { color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
    'Tarjeta': { color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
    'Pago Móvil': { color: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200' },
    'Transferencia': { color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200' },
    'Tarjeta / Pago Móvil': { color: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200' },
};

export function DateRangeReport({
    sales,
    products,
    reconciliations,
    repairJobs,
    exchanges,
    fiados,
    isLoading,
    isFilteredByCashier = false,
    canViewCostsAndProfits = true,
    date: controlledDate,
    onDateChange,
}: DateRangeReportProps) {
    const { format: formatCurrency, getSymbol, convert, settings } = useCurrency();
    const [internalDate, setInternalDate] = useState<DateRange | undefined>({
        from: startOfDay(new Date()),
        to: endOfDay(new Date()),
    });
    const date = controlledDate !== undefined ? controlledDate : internalDate;
    void onDateChange;
    void setInternalDate;

    const {
        stats: rangeAggregate,
        hasData: hasRangeStats,
        isLoading: isRangeLoading,
    } = useDailyStatsRange(
        isFilteredByCashier ? undefined : date?.from,
        isFilteredByCashier ? undefined : (date?.to || date?.from),
    );

    const stats = useMemo(() => {
        const empty = {
            totalSales: 0,
            totalProfit: 0,
            totalReconciliationDifference: 0,
            adjustedTotalSales: 0,
            transactionCount: 0,
            bsBreakdown: {} as Record<string, number>,
            usdNet: 0,
            itemsBreakdown: [] as any[],
            totalProductCosts: 0,
            dateRangeLabel: '',
        };

        if (!date?.from || !settings) return empty;

        const from = startOfDay(date.from);
        const to = endOfDay(date.to || date.from);

        // Ventas del periodo con validación segura de fechas
        const filteredSales = (sales || []).filter(s => {
            if (!s.transactionDate) return false;
            let saleDate: Date;
            if (typeof s.transactionDate === 'string') {
                saleDate = parseISO(s.transactionDate);
            } else if ((s.transactionDate as any) instanceof Date) {
                saleDate = s.transactionDate as any;
            } else if (typeof (s.transactionDate as any)?.toDate === 'function') {
                saleDate = (s.transactionDate as any).toDate();
            } else {
                saleDate = new Date(s.transactionDate);
            }
            if (!isValid(saleDate)) return false;
            return isWithinInterval(saleDate, { start: from, end: to });
        });

        // Flujo neto en vivo calculado directamente desde las ventas reales en memoria (0 lecturas)
        const liveBsBreakdown: Record<string, number> = { 
            'Efectivo Bs': 0, 
            'Tarjeta': 0,
            'Pago Móvil': 0,
            'Transferencia': 0 
        };
        let liveUsdNet = 0;

        filteredSales.forEach(s => {
            const isRefunded = s.status === 'refunded';
            const refundMethod = s.refundPaymentMethod;
            const refundAmountUSD = s.actualPaidAmount ?? s.totalAmount;

            if (isRefunded && refundMethod) {
                if (refundMethod === 'Efectivo USD' || refundMethod === 'USDT / Crypto') {
                    liveUsdNet -= refundAmountUSD;
                } else {
                    const amountBs = refundAmountUSD * (s.bcvRateAtTime || settings.bcvRate);
                    const methodKey = refundMethod === 'Tarjeta / Pago Móvil' ? 'Pago Móvil' : refundMethod;
                    if (liveBsBreakdown[methodKey as string] !== undefined) {
                        liveBsBreakdown[methodKey as string] -= amountBs;
                    }
                }
                return;
            }

            if (s.status !== 'completed') return;

            s.payments?.forEach(p => {
                if (p.method === 'Efectivo USD' || p.method === 'USDT / Crypto') liveUsdNet += p.amount;
                else if (p.method === 'Efectivo Bs') liveBsBreakdown['Efectivo Bs'] += p.amount;
                else if (p.method === 'Tarjeta') liveBsBreakdown['Tarjeta'] += p.amount;
                else if (p.method === 'Pago Móvil') liveBsBreakdown['Pago Móvil'] += p.amount;
                else if (p.method === 'Tarjeta / Pago Móvil') {
                    liveBsBreakdown['Pago Móvil'] += p.amount;
                }
                else if (p.method === 'Transferencia') {
                    liveBsBreakdown['Transferencia'] += p.amount;
                }
            });
            s.changeGiven?.forEach(c => {
                if (c.method === 'Efectivo USD' || c.method === 'USDT / Crypto') liveUsdNet -= c.amount;
                else if (c.method === 'Efectivo Bs') liveBsBreakdown['Efectivo Bs'] -= c.amount;
                else if (c.method === 'Tarjeta') liveBsBreakdown['Tarjeta'] -= c.amount;
                else if (c.method === 'Pago Móvil') liveBsBreakdown['Pago Móvil'] -= c.amount;
                else if (c.method === 'Tarjeta / Pago Móvil') {
                    liveBsBreakdown['Pago Móvil'] -= c.amount;
                }
                else if (c.method === 'Transferencia') {
                    liveBsBreakdown['Transferencia'] -= c.amount;
                }
            });
        });

        // Solo descontar cambios de divisas cuando NO está filtrado por cajero (operaciones administrativas globales)
        if (!isFilteredByCashier && exchanges && exchanges.length > 0) {
            const filteredExchanges = exchanges.filter(e => {
                const eDate = e.createdAt ? (typeof e.createdAt === 'string' ? parseISO(e.createdAt) : new Date(e.createdAt)) : null;
                return eDate && isValid(eDate) && isWithinInterval(eDate, { start: from, end: to });
            });

            filteredExchanges.forEach(e => {
                liveUsdNet += e.usdAmount;
                if (e.sourceMethod === 'Tarjeta') liveBsBreakdown['Tarjeta'] -= e.bsAmount;
                else if (e.sourceMethod === 'Pago Móvil' || e.sourceMethod === 'Tarjeta / Pago Móvil') liveBsBreakdown['Pago Móvil'] -= e.bsAmount;
                else if (liveBsBreakdown[e.sourceMethod] !== undefined) {
                    liveBsBreakdown[e.sourceMethod] -= e.bsAmount;
                }
            });
        }

        // Fase 4: totales desde agregados (1 lectura por día del rango) solo en vista global.
        if (!isFilteredByCashier && hasRangeStats && rangeAggregate) {
            const hasLiveSales = filteredSales.length > 0;
            const bsBreakdown: Record<string, number> = hasLiveSales ? liveBsBreakdown : {
                'Efectivo Bs': rangeAggregate.byMethod.cashBs ?? 0,
                'Tarjeta': rangeAggregate.byMethod.card ?? 0,
                'Pago Móvil': rangeAggregate.byMethod.mobile ?? 0,
                'Transferencia': rangeAggregate.byMethod.transfer ?? 0,
            };
            const usdNet = hasLiveSales ? liveUsdNet : (rangeAggregate.byMethod.cashUSD ?? 0);

            const itemsBreakdown = Object.entries(rangeAggregate.items)
                .map(([key, item]) => ({
                    key,
                    name: item.n || key,
                    quantity: item.q,
                    totalCost: item.cost,
                    totalRevenue: item.rev,
                    profit: item.rev - item.cost,
                    isRepair: false,
                    isWarranty: false,
                }))
                .sort((a, b) => b.totalRevenue - a.totalRevenue);

            const filteredReconciliations = (reconciliations || []).filter(r => {
                const reconDate = new Date(r.date);
                return isWithinInterval(reconDate, { start: from, end: to });
            });

            return {
                totalSales: rangeAggregate.salesUSD,
                totalProfit: rangeAggregate.profitUSD,
                totalReconciliationDifference: filteredReconciliations.reduce((sum, r) => sum + r.totalDifference, 0),
                adjustedTotalSales: usdNet + convert(Object.values(bsBreakdown).reduce((a, b) => a + b, 0), 'Bs', 'USD', true),
                transactionCount: rangeAggregate.salesCount,
                bsBreakdown,
                usdNet,
                itemsBreakdown,
                totalProductCosts: rangeAggregate.costUSD,
                dateRangeLabel: date.to
                    ? `${format(from, "dd/MM/yy")} al ${format(to, "dd/MM/yy")}`
                    : format(from, "dd/MM/yy"),
            };
        }

        if (!sales) return empty;

        const bsBreakdown = liveBsBreakdown;
        let usdNet = liveUsdNet;

        const itemsMap = new Map<string, { 
            name: string, 
            quantity: number, 
            totalCost: number, 
            totalRevenue: number,
            isRepair: boolean,
            isWarranty: boolean 
        }>();

        filteredSales.forEach(s => {
            if (s.status !== 'completed') return;

            const totalCollectedNominal = s.actualPaidAmount ?? s.totalAmount;
            const itemsTotalBillable = s.items.reduce((sum, i) => sum + (i.price * i.quantity), 0);
            const paymentRatio = itemsTotalBillable > 0 ? totalCollectedNominal / itemsTotalBillable : 1;

            // Análisis de costos congelados en los artículos de esta transacción
            const itemsWithFrozenCost = s.items.filter(i => {
                const c = i.costPrice ?? i.customCostPrice;
                return c !== undefined && c !== null && c > 0;
            });
            const frozenCostSum = itemsWithFrozenCost.reduce((acc, i) => acc + ((i.costPrice ?? i.customCostPrice ?? 0) * i.quantity), 0);
            const remainingSaleCost = typeof s.costPrice === 'number' && s.costPrice > 0 
                ? Math.max(0, s.costPrice - frozenCostSum) 
                : 0;
            const itemsNeedingCost = s.items.filter(i => {
                const c = i.costPrice ?? i.customCostPrice;
                return c === undefined || c === null || c <= 0;
            });
            const billableOfNeedingCost = itemsNeedingCost.reduce((acc, i) => acc + (i.price * i.quantity), 0);

            s.items.forEach(item => {
                const nominalItemRevenue = (item.price * item.quantity) * paymentRatio;
                const itemRevenue = nominalItemRevenue;
                
                let totalOriginalCost = 0;
                let key = item.productId;
                let name = item.name;
                let isRepair = !!item.isRepair;
                let isWarranty = !!item.isWarranty;

                // --- MOTOR DE RESCATE HÍBRIDO ---
                const persistedCost = item.costPrice ?? item.customCostPrice;

                if (persistedCost !== undefined && persistedCost !== null && persistedCost > 0) {
                    // Caso A: Venta con costo congelado (Inmutable e independiente del precio de cobro)
                    totalOriginalCost = persistedCost * item.quantity;
                } else {
                    // Caso B: Venta antigua o sin costo - Rescate desde Memoria Global (RAM)
                    if (item.isRepair) {
                        const repairFolio = item.productId || s.repairJobId;
                        key = `repair-${repairFolio}`;
                        const repair = repairJobs.find(rj => rj.id === repairFolio);
                        if (repair) {
                            const totalJobPartsCost = [...(repair.reservedParts || []), ...(repair.consumedParts || [])]
                                .reduce((sum, p) => sum + (p.costPrice * p.quantity), 0);
                            const costRatio = repair.estimatedCost > 0 ? totalJobPartsCost / repair.estimatedCost : 0;
                            totalOriginalCost = nominalItemRevenue * costRatio;
                        }
                    } else if (s.fiadoId) {
                        key = `fiado-${s.fiadoId}`;
                        const fiado = fiados?.find(f => f.id === s.fiadoId);
                        if (fiado) {
                            const costRatio = fiado.totalAmount > 0 ? (fiado.totalCost || 0) / fiado.totalAmount : 0;
                            totalOriginalCost = nominalItemRevenue * costRatio;
                        }
                    } else {
                        // Lookup en RAM por ID, SKU o Nombre (Blindaje histórico)
                        const matchedProduct = products.find(p => 
                            p.id === item.productId || 
                            p.sku === item.productId || 
                            p.name === item.name
                        );
                        if (matchedProduct) {
                            const unitCost = matchedProduct.costPrice ?? 0;
                            totalOriginalCost = unitCost * item.quantity;
                        } else {
                            totalOriginalCost = 0;
                        }
                    }

                    // --- FALLBACK MAESTRO (0 LECTURAS): Rescate desde s.costPrice ---
                    // Si el costo dio 0 (ej. RAM sin cargar catálogo de productos/reparaciones o catálogo desasociado),
                    // pero la venta registró un costPrice general en su documento raíz de Firestore:
                    if (totalOriginalCost === 0 && remainingSaleCost > 0) {
                        if (itemsNeedingCost.length === 1) {
                            totalOriginalCost = remainingSaleCost;
                        } else if (billableOfNeedingCost > 0) {
                            totalOriginalCost = ((item.price * item.quantity) / billableOfNeedingCost) * remainingSaleCost;
                        } else {
                            totalOriginalCost = remainingSaleCost / (itemsNeedingCost.length || 1);
                        }
                    } else if (totalOriginalCost === 0 && typeof s.costPrice === 'number' && s.costPrice > 0 && frozenCostSum === 0) {
                        if (s.items.length === 1) {
                            totalOriginalCost = s.costPrice;
                        } else if (itemsTotalBillable > 0) {
                            totalOriginalCost = ((item.price * item.quantity) / itemsTotalBillable) * s.costPrice;
                        } else {
                            totalOriginalCost = s.costPrice / s.items.length;
                        }
                    }
                }

                const existing = itemsMap.get(key);
                if (existing) {
                    existing.quantity += item.quantity;
                    existing.totalCost += totalOriginalCost;
                    existing.totalRevenue += itemRevenue;
                } else {
                    itemsMap.set(key, {
                        name,
                        quantity: item.quantity,
                        totalCost: totalOriginalCost,
                        totalRevenue: itemRevenue,
                        isRepair,
                        isWarranty
                    });
                }
            });
        });

        const totalIncomeFromSales = filteredSales
            .filter(s => s.status === 'completed')
            .reduce((sum, s) => {
                return sum + (s.actualPaidAmount ?? s.totalAmount);
            }, 0);
        
        const itemsBreakdown = Array.from(itemsMap.values()).map(item => ({
            ...item,
            profit: item.totalRevenue - item.totalCost
        })).sort((a, b) => b.totalRevenue - a.totalRevenue);

        const totalProductCosts = itemsBreakdown.reduce((sum, i) => sum + i.totalCost, 0);

        const filteredReconciliations = (reconciliations || []).filter(r => {
             const reconDate = new Date(r.date);
             return isWithinInterval(reconDate, { start: from, end: to });
        });

        const totalProfit = itemsBreakdown.reduce((sum, i) => sum + i.profit, 0);
        const totalReconciliationDifference = filteredReconciliations.reduce((sum, r) => sum + r.totalDifference, 0);

        return {
            totalSales: totalIncomeFromSales,
            totalProfit,
            totalReconciliationDifference,
            adjustedTotalSales: usdNet + convert(Object.values(bsBreakdown).reduce((a,b)=>a+b, 0), 'Bs', 'USD', true),
            transactionCount: filteredSales.filter(s => s.status === 'completed').length,
            bsBreakdown,
            usdNet,
            itemsBreakdown,
            totalProductCosts,
            dateRangeLabel: date.to ? `${format(from, "dd/MM/yy")} al ${format(to, "dd/MM/yy")}` : format(from, "dd/MM/yy")
        };

    }, [date, sales, products, reconciliations, repairJobs, exchanges, fiados, settings, convert, isFilteredByCashier, hasRangeStats, rangeAggregate]);

    const isSingleDay = useMemo(() => {
        if (!date?.from) return true;
        if (!date.to) return true;
        return isSameDay(date.from, date.to);
    }, [date]);

    // Series para la gráfica de barras (100% en memoria con useMemo, 0 lecturas extra)
    const chartSeries = useMemo<ReportSeriesPoint[]>(() => {
        if (!date?.from) return [];
        const from = startOfDay(date.from);
        const to = endOfDay(date.to || date.from);

        const completedSales = (sales || []).filter((s) => {
            if (s.status !== 'completed' || !s.transactionDate) return false;
            const d = typeof s.transactionDate === 'string' ? parseISO(s.transactionDate) : new Date(s.transactionDate);
            return isValid(d) && isWithinInterval(d, { start: from, end: to });
        });

        const buckets = new Map<string, { label: string; fullLabel: string; ingresos: number; utilidad: number; count: number; sortKey: string }>();

        completedSales.forEach((s) => {
            const d = typeof s.transactionDate === 'string' ? parseISO(s.transactionDate) : new Date(s.transactionDate);
            const rev = Number(s.actualPaidAmount ?? s.totalAmount ?? 0);
            const cost = Number(s.costPrice ?? 0);
            const profit = Math.max(0, rev - cost);

            const key = isSingleDay ? format(d, "HH") : format(d, "yyyy-MM-dd");
            const label = isSingleDay ? `${format(d, "HH")}h` : format(d, "dd/MM");
            const fullLabel = isSingleDay
                ? `${format(d, "HH")}:00 – ${format(d, "HH")}:59`
                : format(d, "dd 'de' MMM", { locale: es });

            const existing = buckets.get(key) || { label, fullLabel, ingresos: 0, utilidad: 0, count: 0, sortKey: key };
            existing.ingresos += rev;
            existing.utilidad += profit;
            existing.count += 1;
            buckets.set(key, existing);
        });

        if (buckets.size === 0 && (stats.totalSales > 0 || stats.totalProfit > 0)) {
            return [{
                label: isSingleDay ? format(from, "dd/MM") : stats.dateRangeLabel,
                fullLabel: stats.dateRangeLabel || format(from, "dd/MM/yy"),
                ingresos: Number(stats.totalSales.toFixed(2)),
                utilidad: Number(Math.max(0, stats.totalProfit).toFixed(2)),
                count: stats.transactionCount,
            }];
        }

        return Array.from(buckets.values())
            .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
            .map(({ label, fullLabel, ingresos, utilidad, count }) => ({
                label,
                fullLabel,
                ingresos: Number(ingresos.toFixed(2)),
                utilidad: Number(utilidad.toFixed(2)),
                count,
            }));
    }, [date, sales, isSingleDay, stats.totalSales, stats.totalProfit, stats.transactionCount, stats.dateRangeLabel]);

    const methodSlices = useMemo<ReportMethodSlice[]>(() => {
        const bsEntries = Object.entries(stats.bsBreakdown);
        return [
            {
                name: "Efectivo USD",
                rawAmount: stats.usdNet,
                usdEquivalent: stats.usdNet,
                isUsd: true,
            },
            ...bsEntries.map(([method, amount]) => ({
                name: method,
                rawAmount: Number(amount || 0),
                usdEquivalent: convert(Number(amount || 0), 'Bs', 'USD', true),
                isUsd: false,
            })),
        ];
    }, [stats.usdNet, stats.bsBreakdown, convert]);

    if (isLoading || isRangeLoading) {
        return (
            <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-32 w-full rounded-2xl bg-white" />
                    ))}
                </div>
                <div className="grid gap-5 lg:grid-cols-12">
                    <Skeleton className="h-[340px] w-full rounded-2xl bg-white lg:col-span-7" />
                    <Skeleton className="h-[340px] w-full rounded-2xl bg-white lg:col-span-5" />
                </div>
            </div>
        );
    }

    const totalBsNet = Object.values(stats.bsBreakdown).reduce((a, b) => a + b, 0);
    const marginPct = stats.totalSales > 0 ? (stats.totalProfit / stats.totalSales) * 100 : 0;
    const costPct = stats.totalSales > 0 ? (stats.totalProductCosts / stats.totalSales) * 100 : 0;
    const symbol = getSymbol();

    return (
        <div className="space-y-4">
            {/* 4 KPIs ejecutivos compactos */}
            <div className={cn(
                "grid grid-cols-2 gap-3",
                canViewCostsAndProfits ? "lg:grid-cols-4" : "lg:grid-cols-2"
            )}>
                {/* Recaudación */}
                <div className="rounded-2xl border border-slate-200/75 bg-white px-3.5 py-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-slate-500">Recaudación</p>
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                            <DollarSign className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <p className="truncate text-lg font-bold tracking-tight tabular-nums text-slate-900 sm:text-xl">
                            {symbol}{formatCurrency(stats.totalSales)}
                        </p>
                        <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-px text-[10px] font-semibold text-indigo-700 tabular-nums">
                            {stats.transactionCount} {stats.transactionCount === 1 ? "venta" : "ventas"}
                        </span>
                    </div>
                </div>

                {canViewCostsAndProfits && (
                    <>
                        {/* Costo */}
                        <div className="rounded-2xl border border-slate-200/75 bg-white px-3.5 py-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-medium text-slate-500">Costo</p>
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                                    <Layers className="h-3.5 w-3.5" strokeWidth={1.8} />
                                </div>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                                <p className="truncate text-lg font-bold tracking-tight tabular-nums text-slate-900 sm:text-xl">
                                    {symbol}{formatCurrency(stats.totalProductCosts)}
                                </p>
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-px text-[10px] font-semibold text-slate-600 tabular-nums">
                                    {costPct.toFixed(0)}%
                                </span>
                            </div>
                        </div>

                        {/* Utilidad real */}
                        <div className="rounded-2xl border border-slate-200/75 bg-white px-3.5 py-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-medium text-slate-500">Utilidad real</p>
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                                    <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.8} />
                                </div>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                                <p className={cn("truncate text-lg font-bold tracking-tight tabular-nums sm:text-xl", stats.totalProfit >= 0 ? "text-emerald-700" : "text-rose-600")}>
                                    {symbol}{formatCurrency(stats.totalProfit)}
                                </p>
                                <span className={cn(
                                    "shrink-0 rounded-full px-2 py-px text-[10px] font-semibold tabular-nums",
                                    stats.totalProfit >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                )}>
                                    {marginPct.toFixed(1)}%
                                </span>
                            </div>
                        </div>
                    </>
                )}

                {/* Balance de caja (con Dif. cierres integrada) */}
                <div className="rounded-2xl border border-slate-200/75 bg-white px-3.5 py-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-slate-500">Balance de caja</p>
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                            <Wallet className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <p className="truncate text-lg font-bold tracking-tight tabular-nums text-slate-900 sm:text-xl">
                            {symbol}{formatCurrency(stats.adjustedTotalSales)}
                        </p>
                        <span className={cn(
                            "shrink-0 rounded-full px-2 py-px text-[10px] font-semibold tabular-nums",
                            stats.totalReconciliationDifference >= 0
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                        )}>
                            {stats.totalReconciliationDifference >= 0 ? '+' : ''}{symbol}{formatCurrency(stats.totalReconciliationDifference)}
                        </span>
                    </div>
                </div>
            </div>

            {/* 2 Gráficas reales lado a lado (Barras/Top productos + Dona por método) */}
            <ReportCharts
                series={chartSeries}
                isSingleDay={isSingleDay}
                methods={methodSlices}
                topItems={stats.itemsBreakdown}
                usdNet={stats.usdNet}
                totalBsNet={totalBsNet}
                totalSales={stats.totalSales}
                canViewCostsAndProfits={canViewCostsAndProfits}
                symbol={symbol}
                format={formatCurrency}
            />

            {/* Desglose de Rentabilidad por Artículo */}
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 min-w-0">
                        <h2 className="truncate text-sm font-semibold text-slate-900">
                            {canViewCostsAndProfits ? "Rentabilidad por artículo" : "Artículos vendidos"}
                        </h2>
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                            {stats.itemsBreakdown.length}
                        </span>
                    </div>
                </div>

                {/* Móvil: tarjetas limpias */}
                <div className="space-y-2.5 p-3 md:hidden">
                    {stats.itemsBreakdown.length === 0 ? (
                        <p className="py-8 text-center text-xs text-slate-400">
                            No hay transacciones registradas en este periodo.
                        </p>
                    ) : stats.itemsBreakdown.map((item, idx) => (
                        <div key={idx} className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs">
                            <div className="flex items-start gap-1.5">
                                {item.isRepair
                                    ? <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                                    : <Package className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />}
                                <span className="min-w-0 flex-1 text-xs font-semibold leading-snug text-slate-900">{item.name}</span>
                                {item.isWarranty && (
                                    <span className="shrink-0 rounded-full border border-orange-200 bg-orange-50 px-2 py-px text-[10px] font-medium text-orange-700">Garantía</span>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-400">Cant.</span>
                                    <span className="font-medium tabular-nums text-slate-700">{item.quantity}</span>
                                </div>
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-400">P. Unit.</span>
                                    <span className="tabular-nums text-slate-700">${formatCurrency(item.quantity > 0 ? item.totalRevenue / item.quantity : 0)}</span>
                                </div>
                                {canViewCostsAndProfits && (
                                    <div className="flex justify-between gap-2">
                                        <span className="text-slate-400">Costo</span>
                                        <span className="tabular-nums text-slate-600">${formatCurrency(item.totalCost)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-400">Ingreso</span>
                                    <span className="font-semibold tabular-nums text-slate-900">${formatCurrency(item.totalRevenue)}</span>
                                </div>
                            </div>

                            {canViewCostsAndProfits && (
                                <div className={cn("flex items-center justify-between rounded-lg border px-2.5 py-1.5", item.profit > 0 ? "border-emerald-200/70 bg-emerald-50/70" : "border-rose-200/70 bg-rose-50/70")}>
                                    <span className="text-[11px] font-medium text-slate-600">Ganancia</span>
                                    <span className={cn("text-xs font-semibold tabular-nums", item.profit > 0 ? "text-emerald-700" : "text-rose-700")}>
                                        ${formatCurrency(item.profit)}
                                    </span>
                                </div>
                            )}
                        </div>
                    ))}

                    {stats.itemsBreakdown.length > 0 && canViewCostsAndProfits && (
                        <div className="flex items-center justify-between rounded-xl border border-blue-200/80 bg-blue-50/50 px-3.5 py-2.5">
                            <span className="text-xs font-semibold text-blue-800">Ganancia total del periodo</span>
                            <span className={cn("text-sm font-semibold tabular-nums", stats.totalProfit >= 0 ? "text-emerald-700" : "text-rose-600")}>
                                ${formatCurrency(stats.totalProfit)}
                            </span>
                        </div>
                    )}
                </div>

                {/* Escritorio: tabla limpia */}
                <div className="hidden md:block">
                    <Table>
                        <TableHeader className="bg-slate-50/80 border-b border-slate-100">
                            <TableRow className="hover:bg-transparent border-slate-100">
                                <TableHead className="text-[11px] font-medium text-slate-500">Producto / Servicio</TableHead>
                                <TableHead className="text-center text-[11px] font-medium text-slate-500">Cant.</TableHead>
                                <TableHead className="text-right text-[11px] font-medium text-slate-500">P. Unit. ($)</TableHead>
                                {canViewCostsAndProfits && (
                                    <TableHead className="text-right text-[11px] font-medium text-slate-500">Costo ($)</TableHead>
                                )}
                                <TableHead className="text-right text-[11px] font-medium text-slate-500">Ingreso ($)</TableHead>
                                {canViewCostsAndProfits && (
                                    <TableHead className="text-right text-[11px] font-medium text-slate-500">Ganancia ($)</TableHead>
                                )}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {stats.itemsBreakdown.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={canViewCostsAndProfits ? 6 : 4} className="h-24 text-center text-xs text-slate-400">
                                        No hay transacciones registradas en este periodo.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                stats.itemsBreakdown.map((item, idx) => (
                                    <TableRow key={idx} className="border-slate-100 hover:bg-slate-50/60 transition-colors">
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                {item.isRepair ? <TrendingUp className="w-3.5 h-3.5 text-blue-600 shrink-0" /> : <Package className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                                <span className="font-medium text-xs text-slate-900">{item.name}</span>
                                                {item.isWarranty && <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-px text-[10px] font-medium text-orange-700">Garantía</span>}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-center tabular-nums text-xs font-medium text-slate-700">{item.quantity}</TableCell>
                                        <TableCell className="text-right tabular-nums text-xs text-slate-500">
                                            ${formatCurrency(item.quantity > 0 ? item.totalRevenue / item.quantity : 0)}
                                        </TableCell>
                                        {canViewCostsAndProfits && (
                                            <TableCell className="text-right tabular-nums text-xs text-slate-500">${formatCurrency(item.totalCost)}</TableCell>
                                        )}
                                        <TableCell className="text-right tabular-nums text-xs font-semibold text-slate-900">${formatCurrency(item.totalRevenue)}</TableCell>
                                        {canViewCostsAndProfits && (
                                            <TableCell className="text-right">
                                                <span className={cn(
                                                    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                                                    item.profit > 0
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        : "border-rose-200 bg-rose-50 text-rose-700"
                                                )}>
                                                    ${formatCurrency(item.profit)}
                                                </span>
                                            </TableCell>
                                        )}
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                        {stats.itemsBreakdown.length > 0 && (
                            <TableFooter className="bg-slate-50/90 border-t border-slate-200/80">
                                <TableRow className="hover:bg-transparent">
                                    <TableCell colSpan={3} className="text-xs font-semibold text-slate-700">Totales del periodo</TableCell>
                                    {canViewCostsAndProfits && (
                                        <TableCell className="text-right text-xs font-semibold tabular-nums text-slate-700">${formatCurrency(stats.totalProductCosts)}</TableCell>
                                    )}
                                    <TableCell className="text-right text-xs font-semibold tabular-nums text-slate-900">${formatCurrency(stats.totalSales)}</TableCell>
                                    {canViewCostsAndProfits && (
                                        <TableCell className="text-right">
                                            <span className={cn(
                                                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                                                stats.totalProfit >= 0
                                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                    : "border-rose-200 bg-rose-50 text-rose-700"
                                            )}>
                                                ${formatCurrency(stats.totalProfit)}
                                            </span>
                                        </TableCell>
                                    )}
                                </TableRow>
                            </TableFooter>
                        )}
                    </Table>
                </div>
            </div>
        </div>
    );
}
