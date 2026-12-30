"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { doc } from "firebase/firestore";
import { addMonths, format } from "date-fns";
import { es } from "date-fns/locale";
import {
    BarChart3,
    Calendar,
    ChevronLeft,
    ChevronRight,
    DollarSign,
    Receipt,
    Scale,
    TrendingDown,
    TrendingUp,
    Wallet,
} from "lucide-react";

const AnalysisBarChart = dynamic(
    () => import("@/components/analysis/analysis-charts").then((m) => m.AnalysisBarChart),
    {
        ssr: false,
        loading: () => <div className="h-[370px] w-full animate-pulse rounded-2xl border border-slate-200/70 bg-white" />,
    }
);

const AnalysisDonutChart = dynamic(
    () => import("@/components/analysis/analysis-charts").then((m) => m.AnalysisDonutChart),
    {
        ssr: false,
        loading: () => <div className="h-[370px] w-full animate-pulse rounded-2xl border border-slate-200/70 bg-white" />,
    }
);

const AnalysisIncomeBreakdown = dynamic(
    () => import("@/components/analysis/analysis-charts").then((m) => m.AnalysisIncomeBreakdown),
    {
        ssr: false,
        loading: () => <div className="h-32 w-full animate-pulse rounded-2xl border border-slate-200/70 bg-white" />,
    }
);
import { SecurityGate } from "@/components/security-gate";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDoc, useFirebase, useMemoFirebase } from "@/firebase";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { canOperatorPerform, hasCashierSystemActive } from "@/lib/cashiers";
import { useCurrency } from "@/hooks/use-currency";
import { monthKey } from "@/lib/firestore/rollups";
import { cn } from "@/lib/utils";

type MonthlyStats = {
    salesUSD?: number;
    salesCount?: number;
    costUSD?: number;
    profitUSD?: number;
    expensesUSD?: number;
    expensesBs?: number;
    byMethod?: Record<string, number>;
    byDay?: Record<string, { salesUSD?: number; profitUSD?: number; count?: number }>;
};

const METHOD_LABELS: Record<string, string> = {
    cashUSD: 'Efectivo USD',
    cashBs: 'Efectivo Bs',
    card: 'Tarjeta',
    mobile: 'Pago Móvil',
    transfer: 'Transferencia',
    crypto: 'USDT / Crypto',
    other: 'Otros',
};

const USD_METHODS = new Set(['cashUSD', 'crypto']);

function capitalizeFirst(text: string) {
    if (!text) return text;
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export default function AnalysisPage() {
    return (
        <SecurityGate module="analysis">
            <AnalysisContent />
        </SecurityGate>
    );
}

function AnalysisContent() {
    const { firestore, user } = useFirebase();
    const { profile, activeOperator } = useDashboardStore();
    const { format: formatCurrency, getSymbol, bcvRate } = useCurrency();
    const [monthOffset, setMonthOffset] = useState(0);
    const canViewCostsAndProfits =
        !hasCashierSystemActive(profile) || canOperatorPerform(activeOperator, 'canViewCostsAndProfits');

    const monthDate = useMemo(() => addMonths(new Date(), monthOffset), [monthOffset]);
    const monthId = monthKey(monthDate);
    const monthLabel = capitalizeFirst(format(monthDate, 'MMMM yyyy', { locale: es }));
    const shortMonthLabel = capitalizeFirst(format(monthDate, 'MMM yyyy', { locale: es }));

    const statsRef = useMemoFirebase(
        () => (firestore && user ? doc(firestore, 'users', user.uid, 'stats_monthly', monthId) : null),
        [firestore, user?.uid, monthId],
    );

    // 1 lectura por mes consultado. Revisitar el mismo mes = 0.
    const { data: stats, isLoading } = useDoc<MonthlyStats>(statsRef);

    const sales = Number(stats?.salesUSD || 0);
    const cost = Number(stats?.costUSD || 0);
    const profit = Number(stats?.profitUSD || 0);
    const expenses = Number(stats?.expensesUSD || 0);
    const count = Number(stats?.salesCount || 0);
    const ticket = count > 0 ? sales / count : 0;
    const margin = sales > 0 ? (profit / sales) * 100 : 0;
    const expenseRatio = sales > 0 ? (expenses / sales) * 100 : 0;
    const netResult = profit - expenses;
    const netMargin = sales > 0 ? (netResult / sales) * 100 : 0;

    const days = useMemo(() => {
        const year = monthDate.getFullYear();
        const month = monthDate.getMonth();
        const total = new Date(year, month + 1, 0).getDate();

        return Array.from({ length: total }, (_, index) => {
            const dayNumber = String(index + 1).padStart(2, '0');
            const entry = stats?.byDay?.[dayNumber];
            return {
                day: dayNumber,
                value: Number(entry?.salesUSD || 0),
                profit: canViewCostsAndProfits ? Number(entry?.profitUSD || 0) : 0,
                count: Number(entry?.count || 0),
            };
        });
    }, [monthDate, stats, canViewCostsAndProfits]);

    const activeDaysPct = useMemo(() => {
        const active = days.filter((d) => d.value > 0).length;
        return days.length > 0 ? (active / days.length) * 100 : 0;
    }, [days]);

    const hasMethods = useMemo(
        () => Object.values(stats?.byMethod ?? {}).some((amount) => Number(amount) !== 0),
        [stats],
    );

    const hasData = !!stats && (count > 0 || expenses > 0 || hasMethods);
    const symbol = getSymbol();

    return (
        <div className="min-h-0 flex-1 bg-[#F4F6FA]">
            <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 pt-5 pb-20 sm:px-7 sm:pt-7 sm:pb-10">
                <div className="flex items-center justify-end">

                    {/* Selector de mes sobrio */}
                    <div className="flex items-center justify-between gap-2 sm:justify-end">
                        {monthOffset < 0 && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setMonthOffset(0)}
                                className="h-9 rounded-xl border-[#E5E7EB] bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                                Mes actual
                            </Button>
                        )}
                        <div className="inline-flex flex-1 items-center justify-between gap-1 rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-2xs sm:flex-initial">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                onClick={() => setMonthOffset((value) => value - 1)}
                                aria-label="Mes anterior"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <div className="flex min-w-[126px] items-center justify-center gap-1.5 px-2 text-xs font-semibold text-slate-800">
                                <Calendar className="h-3.5 w-3.5 text-blue-600" strokeWidth={1.75} />
                                <span className="sm:hidden">{shortMonthLabel}</span>
                                <span className="hidden sm:inline">{monthLabel}</span>
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35"
                                onClick={() => setMonthOffset((value) => Math.min(0, value + 1))}
                                disabled={monthOffset >= 0}
                                aria-label="Mes siguiente"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                </div>

                {isLoading ? (
                    <div className="space-y-5">
                        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                            {Array.from({ length: 4 }).map((_, index) => (
                                <Skeleton key={index} className="h-32 w-full rounded-2xl bg-white" />
                            ))}
                        </div>
                        <div className="grid gap-5 lg:grid-cols-12">
                            <Skeleton className="h-80 w-full rounded-2xl bg-white lg:col-span-7" />
                            <Skeleton className="h-80 w-full rounded-2xl bg-white lg:col-span-5" />
                        </div>
                    </div>
                ) : !hasData ? (
                    <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-14 text-center shadow-2xs">
                        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                            <BarChart3 className="h-5 w-5" strokeWidth={1.75} />
                        </div>
                        <h2 className="text-sm font-semibold text-slate-900">
                            Sin datos registrados en {monthLabel}
                        </h2>
                        <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                            Los totales se construyen automáticamente con las ventas y gastos del mes. Si consultas un mes
                            anterior a la activación de los agregados, puedes reconstruir las estadísticas.
                        </p>
                    </section>
                ) : (
                    <>
                        {/* KPIs ejecutivos con ícono pastel cuadrado y tendencia porcentual */}
                        <div className={cn("grid grid-cols-2 gap-3.5", canViewCostsAndProfits ? "lg:grid-cols-4" : "lg:grid-cols-2")}>
                            {/* Ventas */}
                            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                                    <DollarSign className="h-4.5 w-4.5" strokeWidth={1.75} />
                                </div>
                                <p className="mt-3.5 text-xs font-medium text-slate-500">Ventas del mes</p>
                                <p className="mt-1 truncate text-xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-2xl">
                                    {symbol}{formatCurrency(sales)}
                                </p>
                                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 tabular-nums">
                                        <TrendingUp className="h-3 w-3" />
                                        {activeDaysPct.toFixed(0)}%
                                    </span>
                                    <span className="truncate text-slate-400">
                                        {count} {count === 1 ? "venta" : "ventas"}
                                    </span>
                                </div>
                            </div>

                            {canViewCostsAndProfits && (
                                <>
                                    {/* Utilidad */}
                                    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                        <div
                                            className={cn(
                                                "flex h-10 w-10 items-center justify-center rounded-xl",
                                                profit >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600",
                                            )}
                                        >
                                            <TrendingUp className="h-4.5 w-4.5" strokeWidth={1.75} />
                                        </div>
                                        <p className="mt-3.5 text-xs font-medium text-slate-500">Utilidad bruta</p>
                                        <p className="mt-1 truncate text-xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-2xl">
                                            {symbol}{formatCurrency(profit)}
                                        </p>
                                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                            <span
                                                className={cn(
                                                    "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums",
                                                    profit >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
                                                )}
                                            >
                                                {profit >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                                {margin.toFixed(1)}%
                                            </span>
                                            <span className="truncate text-slate-400">margen bruto</span>
                                        </div>
                                    </div>

                                    {/* Gastos */}
                                    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                            <Receipt className="h-4.5 w-4.5" strokeWidth={1.75} />
                                        </div>
                                        <p className="mt-3.5 text-xs font-medium text-slate-500">Gastos del mes</p>
                                        <p className="mt-1 truncate text-xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-2xl">
                                            {symbol}{formatCurrency(expenses)}
                                        </p>
                                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 tabular-nums">
                                                {expenseRatio.toFixed(1)}%
                                            </span>
                                            <span className="truncate text-slate-400">sobre ventas</span>
                                        </div>
                                    </div>
                                </>
                            )}

                            {/* Ticket promedio / Balance */}
                            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                                    <Wallet className="h-4.5 w-4.5" strokeWidth={1.75} />
                                </div>
                                <p className="mt-3.5 text-xs font-medium text-slate-500">Ticket promedio</p>
                                <p className="mt-1 truncate text-xl font-bold tracking-tight tabular-nums text-slate-900 sm:text-2xl">
                                    {symbol}{formatCurrency(ticket)}
                                </p>
                                {canViewCostsAndProfits && (
                                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                        <span
                                            className={cn(
                                                "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums",
                                                netResult >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
                                            )}
                                        >
                                            {netResult >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                            {netMargin.toFixed(1)}%
                                        </span>
                                        <span className="truncate text-slate-400">neto</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Bento de Gráficas Reales (Recharts, 0 lecturas extras) */}
                        <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
                            <div className="space-y-4 lg:col-span-7 xl:col-span-8">
                                <AnalysisBarChart
                                    days={days}
                                    monthLabel={monthLabel}
                                    year={monthDate.getFullYear()}
                                    monthIndex={monthDate.getMonth()}
                                    symbol={symbol}
                                    format={formatCurrency}
                                />

                                {canViewCostsAndProfits && (
                                    <AnalysisIncomeBreakdown
                                        sales={sales}
                                        cost={cost}
                                        profit={profit}
                                        expenses={expenses}
                                        symbol={symbol}
                                        format={formatCurrency}
                                    />
                                )}
                            </div>

                            <div className="space-y-4 lg:col-span-5 xl:col-span-4">
                                <AnalysisDonutChart
                                    byMethod={stats?.byMethod}
                                    sales={sales}
                                    profit={canViewCostsAndProfits ? profit : 0}
                                    expenses={canViewCostsAndProfits ? expenses : 0}
                                    bcvRate={bcvRate}
                                    symbol={symbol}
                                    format={formatCurrency}
                                />

                                {canViewCostsAndProfits && (
                                    /* Balance neto compacto */
                                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                        <div className="flex items-center gap-2.5">
                                            <div
                                                className={cn(
                                                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                                                    netResult >= 0 ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600",
                                                )}
                                            >
                                                <Scale className="h-4 w-4" strokeWidth={1.75} />
                                            </div>
                                            <div>
                                                <p className="text-xs font-semibold text-slate-900">Balance neto</p>
                                                <p className="text-[11px] text-slate-500">Utilidad menos gastos</p>
                                            </div>
                                        </div>
                                        <span
                                            className={cn(
                                                "rounded-full px-2.5 py-1 text-sm font-bold tabular-nums",
                                                netResult >= 0
                                                    ? "bg-emerald-50 text-emerald-700"
                                                    : "bg-rose-50 text-rose-700",
                                            )}
                                        >
                                            {netResult >= 0 ? "+" : ""}
                                            {symbol}
                                            {formatCurrency(netResult)}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </main>
        </div>
    );
}
