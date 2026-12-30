"use client";

import dynamic from "next/dynamic";
import { PageHeader } from "@/components/page-header";
import type { MonthlyDayPoint } from "@/components/dashboard/monthly-activity-overview";
import { useDoc, useFirebase, useMemoFirebase } from "@/firebase";
import { doc } from "firebase/firestore";
import { monthKey } from "@/lib/firestore/rollups";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useMemo } from "react";
import { DollarSign, Receipt, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { SecurityGate } from "@/components/security-gate";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { canOperatorPerform, hasCashierSystemActive } from "@/lib/cashiers";

const MonthlyActivityOverview = dynamic(
    () => import("@/components/dashboard/monthly-activity-overview"),
    {
        ssr: false,
        loading: () => (
            <div className="h-[340px] w-full animate-pulse rounded-2xl border border-slate-200/80 bg-white/60 p-6" />
        ),
    }
);

type MonthlyStats = {
    salesUSD?: number;
    salesCount?: number;
    profitUSD?: number;
    expensesUSD?: number;
    byDay?: Record<string, { salesUSD?: number; profitUSD?: number; count?: number }>;
};

export default function DashboardPage() {
    return (
        <SecurityGate module="analysis">
            <DashboardContent />
        </SecurityGate>
    );
}

function DashboardContent() {
    const { firestore, user } = useFirebase();
    const { profile, activeOperator } = useDashboardStore();
    const { format: formatCurrency, getSymbol } = useCurrency();
    const now = useMemo(() => new Date(), []);
    const canViewCostsAndProfits =
        !hasCashierSystemActive(profile) || canOperatorPerform(activeOperator, 'canViewCostsAndProfits');

    const statsRef = useMemoFirebase(
        () => (firestore && user)
            ? doc(firestore, 'users', user.uid, 'stats_monthly', monthKey(now))
            : null,
        [firestore, user?.uid],
    );

    // 1 lectura por mes. Antes: 50 ventas + 100 reparaciones.
    const { data: stats, isLoading } = useDoc<MonthlyStats>(statsRef);

    const days: MonthlyDayPoint[] = useMemo(() => {
        const total = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

        return Array.from({ length: total }, (_, index) => {
            const day = String(index + 1).padStart(2, '0');
            const point = stats?.byDay?.[day];

            return {
                name: day,
                ventas: Number(point?.salesUSD || 0),
                utilidad: canViewCostsAndProfits ? Number(point?.profitUSD || 0) : 0,
            };
        });
    }, [stats, now, canViewCostsAndProfits]);

    const kpis = useMemo(() => {
        const sales = Number(stats?.salesUSD || 0);
        const profit = Number(stats?.profitUSD || 0);
        const expenses = Number(stats?.expensesUSD || 0);
        const count = Number(stats?.salesCount || 0);
        const net = profit - expenses;
        const marginPct = sales > 0 ? (profit / sales) * 100 : 0;
        const expenseRatioPct = sales > 0 ? (expenses / sales) * 100 : 0;
        const netPct = sales > 0 ? (net / sales) * 100 : 0;
        const activeDays = days.filter((d) => d.ventas > 0).length;
        const activeDaysPct = days.length > 0 ? (activeDays / days.length) * 100 : 0;
        return { sales, profit, expenses, count, net, marginPct, expenseRatioPct, netPct, activeDaysPct };
    }, [stats, days]);

    const symbol = getSymbol();

    return (
        <div className="flex-1 bg-[#F4F6FA]">
            <PageHeader title="Panel de Control" shortTitle="Inicio" />
            <main className="mx-auto max-w-7xl flex-1 px-4 pt-5 pb-6 sm:px-7 sm:pt-7 sm:pb-8 space-y-6">
                <div className={cn("grid grid-cols-2 gap-3.5", canViewCostsAndProfits ? "lg:grid-cols-4" : "lg:grid-cols-2")}>
                    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                            <DollarSign className="h-4.5 w-4.5" strokeWidth={1.75} />
                        </div>
                        <p className="mt-3.5 text-xs font-medium text-slate-500">Ventas del mes</p>
                        <p className="mt-1 truncate text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                            {symbol}{formatCurrency(kpis.sales)}
                        </p>
                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 tabular-nums">
                                <TrendingUp className="h-3 w-3" />
                                {kpis.activeDaysPct.toFixed(0)}%
                            </span>
                            <span className="truncate text-slate-400">{kpis.count} ventas</span>
                        </div>
                    </div>

                    {canViewCostsAndProfits && (
                        <>
                            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                                    <TrendingUp className="h-4.5 w-4.5" strokeWidth={1.75} />
                                </div>
                                <p className="mt-3.5 text-xs font-medium text-slate-500">Utilidad bruta</p>
                                <p className="mt-1 truncate text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                                    {symbol}{formatCurrency(kpis.profit)}
                                </p>
                                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                    <span className={cn(
                                        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums",
                                        kpis.profit >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                    )}>
                                        {kpis.profit >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                        {kpis.marginPct.toFixed(1)}%
                                    </span>
                                    <span className="truncate text-slate-400">margen bruto</span>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                    <Receipt className="h-4.5 w-4.5" strokeWidth={1.75} />
                                </div>
                                <p className="mt-3.5 text-xs font-medium text-slate-500">Gastos del mes</p>
                                <p className="mt-1 truncate text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                                    {symbol}{formatCurrency(kpis.expenses)}
                                </p>
                                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 tabular-nums">
                                        {kpis.expenseRatioPct.toFixed(1)}%
                                    </span>
                                    <span className="truncate text-slate-400">sobre ventas</span>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                                    <Wallet className="h-4.5 w-4.5" strokeWidth={1.75} />
                                </div>
                                <p className="mt-3.5 text-xs font-medium text-slate-500">Balance neto</p>
                                <p className="mt-1 truncate text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                                    {kpis.net >= 0 ? "" : "-"}{symbol}{formatCurrency(Math.abs(kpis.net))}
                                </p>
                                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                                    <span className={cn(
                                        "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums",
                                        kpis.net >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                    )}>
                                        {kpis.net >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                        {kpis.netPct.toFixed(1)}%
                                    </span>
                                    <span className="truncate text-slate-400">rentabilidad</span>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                <MonthlyActivityOverview
                    monthLabel={format(now, 'MMMM yyyy', { locale: es })}
                    days={days}
                    isLoading={isLoading}
                />
            </main>
        </div>
    );
}
