"use client";

import type { ReactNode } from "react";
import type { Product, Sale, DailyReconciliation, RepairJob, CurrencyExchange, Fiado } from "@/lib/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { TransactionList } from "./transaction-list";
import { useCollection, useFirebase, useMemoFirebase } from "@/firebase";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { collection, query, orderBy, limit } from "firebase/firestore";
import { CashReconciliationDialog } from "./cash-reconciliation-dialog";
import { ReconciliationHistory } from "./reconciliation-history";
import { DateRangeReport } from "./date-range-report";
import { ExportSalesButton } from "./export-sales-button";
import { ArrowLeftRight, Calendar as CalendarIcon, History, PieChart, Users } from "lucide-react";
import { format, startOfDay, endOfDay } from "date-fns";
import { es } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Calendar } from "../ui/calendar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { useDraftModals } from "@/contexts/draft-modals-context";
import {
    OWNER_OPERATOR_ID,
    canOperatorPerform,
    hasCashierSystemActive,
} from "@/lib/cashiers";
import { cn } from "@/lib/utils";

type ReportsViewProps = {
    sales: Sale[];
    products: Product[];
    repairJobs: RepairJob[];
    exchanges: CurrencyExchange[];
    fiados: Fiado[];
    isLoading?: boolean;
    salesHasMore?: boolean;
    salesLoadingMore?: boolean;
    onLoadMoreSales?: () => void;
    headerAction?: ReactNode;
};

function matchesCashier(recordCashierId: string | undefined, targetId: string) {
    if (targetId === OWNER_OPERATOR_ID) {
        return !recordCashierId || recordCashierId === OWNER_OPERATOR_ID;
    }
    return recordCashierId === targetId;
}

export function ReportsView({
    sales, products, repairJobs, exchanges, fiados, isLoading,
    salesHasMore, salesLoadingMore, onLoadMoreSales, headerAction,
}: ReportsViewProps) {
    const { firestore, user } = useFirebase();
    const { profile, activeOperator } = useDashboardStore();
    const isMobile = useIsMobile();
    const [reportDate, setReportDate] = useState<DateRange | undefined>(() => ({
        from: startOfDay(new Date()),
        to: endOfDay(new Date()),
    }));

    const reconciliationsCollection = useMemoFirebase(
        () => (firestore && user)
            ? query(collection(firestore, "users", user.uid, "daily_reconciliations"), orderBy("closedAt", "desc"), limit(50))
            : null,
        [firestore, user?.uid]
    );
    const { data: reconciliations, isLoading: reconciliationsLoading } = useCollection<DailyReconciliation>(reconciliationsCollection);

    const cashierMode = hasCashierSystemActive(profile);
    const canViewAll = !cashierMode || !activeOperator || activeOperator.isOwner || canOperatorPerform(activeOperator, 'canViewAllCashiersReports');
    const canViewCostsAndProfits = !cashierMode || canOperatorPerform(activeOperator, 'canViewCostsAndProfits');
    const [selectedCashierFilter, setSelectedCashierFilter] = useState<string>('all');
    const [activeTab, setActiveTab] = useState<string>('summary');
    const searchParams = useSearchParams();
    const { drafts } = useDraftModals();

    // Lista de operadores para el filtro rápido del Dueño / Encargado (0 lecturas extra)
    const cashierOptions = useMemo(() => {
        if (!cashierMode || !profile) return [];
        const ownerLabel = profile.accountName?.trim() || 'Dueño';
        const list: { id: string; label: string }[] = [
            { id: 'all', label: 'Todos' },
            { id: OWNER_OPERATOR_ID, label: ownerLabel },
        ];
        for (const c of profile.cashiers || []) {
            list.push({ id: c.id, label: c.name });
        }
        return list;
    }, [cashierMode, profile]);

    // Regla de visibilidad: un cajero normal solo ve sus propias ventas y cierres
    const effectiveFilter = useMemo(() => {
        if (!cashierMode) return 'all';
        if (!canViewAll && activeOperator) return activeOperator.id;
        return selectedCashierFilter;
    }, [cashierMode, canViewAll, activeOperator, selectedCashierFilter]);

    const visibleSales = useMemo(() => {
        if (!sales) return [];
        if (effectiveFilter === 'all') return sales;
        return sales.filter((s) => matchesCashier(s.cashierId, effectiveFilter));
    }, [sales, effectiveFilter]);

    const visibleReconciliations = useMemo(() => {
        if (!reconciliations) return [];
        if (effectiveFilter === 'all') return reconciliations;
        return reconciliations.filter((r) => matchesCashier(r.cashierId, effectiveFilter));
    }, [reconciliations, effectiveFilter]);

    // Cierre de caja: cada operador cierra SU propia gaveta; solo el Dueño (`isOwner`) puede cerrar la gaveta de otro cajero filtrado.
    const closingTarget = useMemo(() => {
        if (!cashierMode) {
            return {
                id: OWNER_OPERATOR_ID,
                name: profile?.accountName?.trim() || 'Dueño',
            };
        }
        const isOwnerOperator = Boolean(!activeOperator || activeOperator.isOwner);
        if (isOwnerOperator && effectiveFilter !== 'all') {
            const found = cashierOptions.find((o) => o.id === effectiveFilter);
            return {
                id: effectiveFilter,
                name: found?.label || activeOperator?.name || 'Operador',
            };
        }
        // Si es un cajero/encargado (o el dueño está en vista "Todos"), el cierre cuadra su propia gaveta
        return {
            id: activeOperator?.id || OWNER_OPERATOR_ID,
            name: activeOperator?.name || profile?.accountName?.trim() || 'Dueño',
        };
    }, [cashierMode, effectiveFilter, cashierOptions, activeOperator, profile]);

    const openSalesForClose = useMemo(() => {
        if (!sales) return [];
        const open = sales.filter((s) => s.status === 'completed' && !s.reconciliationId);
        if (!cashierMode) return open;
        return open.filter((s) => matchesCashier(s.cashierId, closingTarget.id));
    }, [sales, cashierMode, closingTarget.id]);

    useEffect(() => {
        if (searchParams.get('restoreDraft') === 'reconciliation') {
            setActiveTab('summary');
            const draftCashierId = (drafts.reconciliation?.values as { closingCashierId?: string } | undefined)?.closingCashierId;
            if (
                cashierMode &&
                canViewAll &&
                typeof draftCashierId === 'string' &&
                draftCashierId &&
                cashierOptions.some((o) => o.id === draftCashierId)
            ) {
                setSelectedCashierFilter(draftCashierId);
            }
        }
    }, [searchParams, drafts.reconciliation, cashierMode, canViewAll, cashierOptions]);

    return (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <TabsList className="grid w-full sm:w-auto sm:inline-grid grid-cols-3 rounded-xl border border-slate-200/90 bg-white p-1 h-auto shadow-2xs">
                        <TabsTrigger
                            value="summary"
                            className="rounded-lg py-1.5 px-3 sm:px-4 text-xs font-medium text-slate-600 transition-all data-[state=active]:bg-blue-600 data-[state=active]:text-white data-[state=active]:shadow-2xs flex items-center justify-center gap-1.5"
                        >
                            <PieChart className="w-3.5 h-3.5 shrink-0" />
                            <span>Resumen</span>
                        </TabsTrigger>
                        <TabsTrigger
                            value="history"
                            className="rounded-lg py-1.5 px-3 sm:px-4 text-xs font-medium text-slate-600 transition-all data-[state=active]:bg-blue-600 data-[state=active]:text-white data-[state=active]:shadow-2xs flex items-center justify-center gap-1.5"
                        >
                            <History className="w-3.5 h-3.5 shrink-0" />
                            <span>Cierres</span>
                        </TabsTrigger>
                        <TabsTrigger
                            value="transactions"
                            className="rounded-lg py-1.5 px-3 sm:px-4 text-xs font-medium text-slate-600 transition-all data-[state=active]:bg-blue-600 data-[state=active]:text-white data-[state=active]:shadow-2xs flex items-center justify-center gap-1.5"
                        >
                            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                            <span>Transacciones</span>
                        </TabsTrigger>
                    </TabsList>

                    {cashierMode && canViewAll && cashierOptions.length > 0 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
                            <span className="hidden items-center gap-1 text-[11px] font-medium text-slate-400 md:inline-flex">
                                <Users className="h-3.5 w-3.5" />
                            </span>
                            {cashierOptions.map((opt) => {
                                const active = selectedCashierFilter === opt.id;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => setSelectedCashierFilter(opt.id)}
                                        className={cn(
                                            "shrink-0 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all",
                                            active
                                                ? "border-blue-300 bg-blue-50 text-blue-700 shadow-2xs"
                                                : "border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50"
                                        )}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Acciones unificadas: 2 filas simétricas en móvil, 1 fila en escritorio */}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center xl:justify-end">
                    {activeTab === "summary" && (
                        <div className="flex w-full items-center gap-2 sm:w-auto">
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className={cn(
                                            "h-9 flex-1 sm:flex-none justify-center sm:justify-start text-left text-xs font-medium rounded-xl border-[#E5E7EB] bg-white px-3 text-slate-700 hover:bg-slate-50 shadow-2xs",
                                            !reportDate && "text-slate-400"
                                        )}
                                    >
                                        <CalendarIcon className="mr-1.5 h-3.5 w-3.5 text-blue-600 shrink-0" />
                                        <span className="tabular-nums truncate">
                                            {reportDate?.from
                                                ? (reportDate.to
                                                    ? `${format(reportDate.from, "dd/MM/yy")} - ${format(reportDate.to, "dd/MM/yy")}`
                                                    : format(reportDate.from, "dd/MM/yy"))
                                                : "Seleccionar fecha"}
                                        </span>
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0 rounded-xl border-slate-200 bg-white shadow-xl" align="end">
                                    <Calendar
                                        initialFocus
                                        mode="range"
                                        selected={reportDate}
                                        onSelect={setReportDate}
                                        numberOfMonths={isMobile ? 1 : 2}
                                        locale={es}
                                    />
                                </PopoverContent>
                            </Popover>

                            {canViewAll && (
                                <ExportSalesButton
                                    compact
                                    dateRange={reportDate}
                                    sales={visibleSales}
                                    products={products || []}
                                    repairJobs={repairJobs || []}
                                    fiados={fiados || []}
                                    canViewCostsAndProfits={canViewCostsAndProfits}
                                />
                            )}
                        </div>
                    )}

                    <div className="flex w-full items-center gap-2 sm:w-auto">
                        <CashReconciliationDialog
                            compact
                            openSales={openSalesForClose}
                            targetCashierId={closingTarget.id}
                            targetCashierName={closingTarget.name}
                        />
                        {headerAction}
                    </div>
                </div>
            </div>

            <TabsContent value="summary" className="space-y-5 mt-0">
                <DateRangeReport
                    sales={visibleSales}
                    products={products || []}
                    repairJobs={repairJobs || []}
                    fiados={fiados || []}
                    reconciliations={visibleReconciliations}
                    exchanges={exchanges || []}
                    isLoading={isLoading || reconciliationsLoading}
                    isFilteredByCashier={cashierMode && effectiveFilter !== 'all'}
                    canViewCostsAndProfits={canViewCostsAndProfits}
                    date={reportDate}
                    onDateChange={setReportDate}
                />
            </TabsContent>

            <TabsContent value="history" className="mt-0">
                <ReconciliationHistory
                    reconciliations={visibleReconciliations}
                    isLoading={reconciliationsLoading}
                    baseLoadedCount={reconciliations?.length ?? 0}
                    effectiveCashierFilter={effectiveFilter}
                />
            </TabsContent>

            <TabsContent value="transactions" className="mt-0">
                <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
                    <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
                        <h2 className="text-sm font-semibold text-slate-900">
                            {canViewAll ? "Todas las transacciones" : "Mis transacciones"}
                        </h2>
                    </div>
                    <div className="p-3.5 sm:p-5">
                        <TransactionList
                            sales={visibleSales}
                            isLoading={isLoading}
                            hasMore={salesHasMore}
                            isLoadingMore={salesLoadingMore}
                            onLoadMore={onLoadMoreSales}
                        />
                    </div>
                </div>
            </TabsContent>
        </Tabs>
    );
}
