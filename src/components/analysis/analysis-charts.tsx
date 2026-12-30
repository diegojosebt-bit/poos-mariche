"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

export interface AnalysisDayPoint {
  day: string;
  value: number;
  profit: number;
  count: number;
}

const METHOD_LABELS: Record<string, string> = {
  cashUSD: "Efectivo USD",
  cashBs: "Efectivo Bs",
  card: "Tarjeta",
  mobile: "Pago Móvil",
  transfer: "Transferencia",
  crypto: "USDT / Crypto",
  other: "Otros",
};

const USD_METHODS = new Set(["cashUSD", "crypto"]);

const DONUT_COLORS = [
  "#3B82F6", // Azul
  "#8B5CF6", // Violeta
  "#10B981", // Esmeralda
  "#F59E0B", // Ámbar
  "#0EA5E9", // Cielo
  "#F43F5E", // Rosa
  "#64748B", // Pizarra
];

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Lun -> Dom
const WEEKDAY_SHORT: Record<number, string> = {
  1: "Lun",
  2: "Mar",
  3: "Mié",
  4: "Jue",
  5: "Vie",
  6: "Sáb",
  0: "Dom",
};
const WEEKDAY_FULL: Record<number, string> = {
  1: "Lunes",
  2: "Martes",
  3: "Miércoles",
  4: "Jueves",
  5: "Viernes",
  6: "Sábado",
  0: "Domingo",
};

/**
 * Gráfica de barras verticales redondeadas (Recharts).
 * CERO lecturas extras: calcula todo con `useMemo` a partir del array `days` ya en memoria.
 */
export function AnalysisBarChart({
  days,
  monthLabel,
  year,
  monthIndex,
  symbol,
  format,
}: {
  days: AnalysisDayPoint[];
  monthLabel: string;
  year: number;
  monthIndex: number;
  symbol: string;
  format: (value: number) => string;
}) {
  const [granularity, setGranularity] = useState<"weekly" | "daily" | "weekday">("weekly");

  const chartData = useMemo(() => {
    if (granularity === "weekday") {
      const acc = new Map<number, { ventas: number; utilidad: number; count: number; activeDays: number }>();
      WEEKDAY_ORDER.forEach((wd) => acc.set(wd, { ventas: 0, utilidad: 0, count: 0, activeDays: 0 }));

      days.forEach((d) => {
        const dayNum = parseInt(d.day, 10);
        if (!Number.isFinite(dayNum)) return;
        const wd = new Date(year, monthIndex, dayNum).getDay();
        const entry = acc.get(wd);
        if (!entry) return;
        entry.ventas += d.value;
        entry.utilidad += Math.max(0, d.profit);
        entry.count += d.count;
        if (d.value > 0) entry.activeDays += 1;
      });

      return WEEKDAY_ORDER.map((wd) => {
        const entry = acc.get(wd)!;
        return {
          label: WEEKDAY_SHORT[wd],
          fullLabel: `${WEEKDAY_FULL[wd]} (${entry.activeDays} ${entry.activeDays === 1 ? "día activo" : "días activos"})`,
          ventas: Number(entry.ventas.toFixed(2)),
          utilidad: Number(entry.utilidad.toFixed(2)),
          count: entry.count,
        };
      });
    }

    if (granularity === "daily") {
      return days.map((d) => ({
        label: d.day,
        fullLabel: `Día ${d.day}`,
        ventas: Number(d.value.toFixed(2)),
        utilidad: Number(Math.max(0, d.profit).toFixed(2)),
        count: d.count,
      }));
    }

    // Agrupación semanal (Sem 1..Sem 5) 100% en memoria
    const buckets: Array<{ label: string; fullLabel: string; ventas: number; utilidad: number; count: number }> = [];
    for (let i = 0; i < days.length; i += 7) {
      const slice = days.slice(i, i + 7);
      if (slice.length === 0) continue;
      const weekNum = Math.floor(i / 7) + 1;
      const startDay = slice[0].day;
      const endDay = slice[slice.length - 1].day;
      const ventas = slice.reduce((acc, item) => acc + item.value, 0);
      const utilidad = slice.reduce((acc, item) => acc + Math.max(0, item.profit), 0);
      const count = slice.reduce((acc, item) => acc + item.count, 0);
      buckets.push({
        label: `Sem ${weekNum}`,
        fullLabel: `Días ${startDay}–${endDay}`,
        ventas: Number(ventas.toFixed(2)),
        utilidad: Number(utilidad.toFixed(2)),
        count,
      });
    }
    return buckets;
  }, [days, granularity, year, monthIndex]);

  const bestDay = useMemo(() => {
    let best: AnalysisDayPoint | null = null;
    for (const d of days) {
      if (d.value > (best?.value ?? 0)) best = d;
    }
    return best && best.value > 0 ? best : null;
  }, [days]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Ventas y Utilidad</h2>
          <p className="text-xs text-slate-500">
            {monthLabel} · Comparativa en {symbol}
            {bestDay ? ` · Mejor día: ${bestDay.day} (${symbol}${format(bestDay.value)})` : ""}
          </p>
        </div>
        <div className="inline-flex items-center rounded-xl border border-[#E5E7EB] bg-slate-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGranularity("weekly")}
            className={cn(
              "rounded-lg px-2.5 py-1 font-medium transition-colors",
              granularity === "weekly"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            Semanal
          </button>
          <button
            type="button"
            onClick={() => setGranularity("daily")}
            className={cn(
              "rounded-lg px-2.5 py-1 font-medium transition-colors",
              granularity === "daily"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            Diario
          </button>
          <button
            type="button"
            onClick={() => setGranularity("weekday")}
            className={cn(
              "rounded-lg px-2.5 py-1 font-medium transition-colors",
              granularity === "weekday"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            Lun–Dom
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        <div className="h-[270px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 10, right: 8, left: -12, bottom: 2 }}
              barGap={granularity === "daily" ? 2 : 8}
              barCategoryGap={granularity === "daily" ? "18%" : "26%"}
            >
              <defs>
                <linearGradient id="analysisSalesBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#6366F1" stopOpacity={0.85} />
                </linearGradient>
                <linearGradient id="analysisProfitBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A855F7" stopOpacity={0.85} />
                  <stop offset="100%" stopColor="#8B5CF6" stopOpacity={0.75} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#E2E8F0" strokeDasharray="3 4" />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#64748B", fontSize: 11 }}
                interval={granularity === "daily" ? 2 : 0}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#94A3B8", fontSize: 11 }}
                tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
              />
              <Tooltip
                cursor={{ fill: "#F1F5F9", radius: 8 }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload;
                  return (
                    <div className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs shadow-lg">
                      <p className="font-semibold text-slate-900">{row?.fullLabel}</p>
                      <div className="mt-1.5 space-y-1 tabular-nums">
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-slate-500">
                            <span className="h-2 w-2 rounded-full bg-blue-500" />
                            Ventas
                          </span>
                          <span className="font-semibold text-slate-900">
                            {symbol}{format(Number(row?.ventas || 0))}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-slate-500">
                            <span className="h-2 w-2 rounded-full bg-violet-500" />
                            Utilidad
                          </span>
                          <span className="font-semibold text-emerald-700">
                            {symbol}{format(Number(row?.utilidad || 0))}
                          </span>
                        </div>
                        {typeof row?.count === "number" && (
                          <p className="border-t border-slate-100 pt-1 text-[10px] text-slate-400">
                            {row.count} {row.count === 1 ? "operación" : "operaciones"}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="ventas"
                name="Ventas"
                fill="url(#analysisSalesBar)"
                radius={[8, 8, 4, 4]}
                maxBarSize={granularity === "daily" ? 12 : 28}
              />
              <Bar
                dataKey="utilidad"
                name="Utilidad"
                fill="url(#analysisProfitBar)"
                radius={[8, 8, 4, 4]}
                maxBarSize={granularity === "daily" ? 12 : 28}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Leyenda inferior sobria estilo referencia */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-5 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-full bg-gradient-to-r from-blue-500 to-indigo-500" />
            Ventas
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-full bg-gradient-to-r from-purple-500 to-violet-500" />
            Utilidad bruta
          </span>
        </div>
      </div>
    </section>
  );
}

/**
 * Gráfica de dona (Recharts) para distribución de Métodos de pago o Balance financiero.
 * CERO lecturas extras: todo se calcula en memoria con `useMemo`.
 */
export function AnalysisDonutChart({
  byMethod,
  sales,
  profit,
  expenses,
  bcvRate,
  symbol,
  format,
}: {
  byMethod?: Record<string, number>;
  sales: number;
  profit: number;
  expenses: number;
  bcvRate: number;
  symbol: string;
  format: (value: number) => string;
}) {
  const [view, setView] = useState<"methods" | "balance">("methods");

  const { slices, totalEquivalent } = useMemo(() => {
    if (view === "balance") {
      const costEst = Math.max(0, sales - profit);
      const netProfit = Math.max(0, profit - expenses);
      const raw = [
        {
          key: "net",
          name: "Ganancia neta",
          usdValue: netProfit,
          displayValue: `${symbol}${format(netProfit)}`,
          color: "#10B981",
        },
        {
          key: "cost",
          name: "Costo mercancía",
          usdValue: costEst,
          displayValue: `${symbol}${format(costEst)}`,
          color: "#3B82F6",
        },
        {
          key: "expenses",
          name: "Gastos operativos",
          usdValue: Math.max(0, expenses),
          displayValue: `${symbol}${format(Math.max(0, expenses))}`,
          color: "#F43F5E",
        },
      ].filter((item) => item.usdValue > 0.009);

      const sum = raw.reduce((acc, item) => acc + item.usdValue, 0);
      return {
        slices: raw.map((item) => ({
          ...item,
          pct: sum > 0 ? (item.usdValue / sum) * 100 : 0,
        })),
        totalEquivalent: sum,
      };
    }

    const safeRate = bcvRate > 0 ? bcvRate : 1;
    const entries = Object.entries(byMethod ?? {})
      .filter(([, amount]) => Number(amount) > 0.009)
      .map(([key, amount], index) => {
        const num = Number(amount);
        const isUsd = USD_METHODS.has(key);
        const usdValue = isUsd ? num : num / safeRate;
        return {
          key,
          name: METHOD_LABELS[key] ?? key,
          usdValue,
          displayValue: isUsd ? `$${format(num)}` : `Bs ${format(num)}`,
          color: DONUT_COLORS[index % DONUT_COLORS.length],
        };
      })
      .sort((a, b) => b.usdValue - a.usdValue);

    const sum = entries.reduce((acc, item) => acc + item.usdValue, 0);
    return {
      slices: entries.map((item) => ({
        ...item,
        pct: sum > 0 ? (item.usdValue / sum) * 100 : 0,
      })),
      totalEquivalent: sum,
    };
  }, [byMethod, sales, profit, expenses, bcvRate, view, symbol, format]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">
            {view === "methods" ? "Métodos de pago" : "Distribución financiera"}
          </h2>
          <p className="text-xs text-slate-500">
            {view === "methods" ? "Participación de ingresos del mes" : "Ganancia, costo y gastos"}
          </p>
        </div>
        <div className="inline-flex items-center rounded-xl border border-[#E5E7EB] bg-slate-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setView("methods")}
            className={cn(
              "rounded-lg px-2 py-1 font-medium transition-colors",
              view === "methods"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            Métodos
          </button>
          <button
            type="button"
            onClick={() => setView("balance")}
            className={cn(
              "rounded-lg px-2 py-1 font-medium transition-colors",
              view === "balance"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            Balance
          </button>
        </div>
      </div>

      <div className="p-5">
        {slices.length === 0 ? (
          <div className="flex h-[220px] items-center justify-center text-xs text-slate-400">
            Sin datos registrados para esta vista.
          </div>
        ) : (
          <>
            <div className="relative mx-auto h-[196px] w-full max-w-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="usdValue"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={84}
                    paddingAngle={3}
                    cornerRadius={6}
                    stroke="none"
                  >
                    {slices.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const item = payload[0]?.payload;
                      return (
                        <div className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs shadow-lg">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: item.color }}
                            />
                            {item.name}
                          </div>
                          <p className="mt-1 font-semibold tabular-nums text-slate-800">
                            {item.displayValue}{" "}
                            <span className="font-normal text-slate-400">
                              ({item.pct.toFixed(1)}%)
                            </span>
                          </p>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  {view === "methods" ? "Total eq." : "Volumen"}
                </span>
                <span className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                  {symbol}{format(totalEquivalent)}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3.5">
              {slices.map((slice) => (
                <div
                  key={slice.key}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate font-medium text-slate-700">
                      {slice.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 tabular-nums">
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {slice.pct.toFixed(0)}%
                    </span>
                    <span className="font-semibold text-slate-900">
                      {slice.displayValue}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Descomposición visual del ingreso mensual (Costo mercancía · Gastos operativos · Utilidad neta).
 * CERO lecturas extras: calculado con `useMemo` a partir del mismo doc `stats_monthly`.
 */
export function AnalysisIncomeBreakdown({
  sales,
  cost,
  profit,
  expenses,
  symbol,
  format,
}: {
  sales: number;
  cost: number;
  profit: number;
  expenses: number;
  symbol: string;
  format: (value: number) => string;
}) {
  const breakdown = useMemo(() => {
    const resolvedCost = cost > 0 ? cost : Math.max(0, sales - profit);
    const net = profit - expenses;
    const positiveNet = Math.max(0, net);
    const totalBase = Math.max(sales, resolvedCost + expenses + positiveNet, 0.01);

    const segments = [
      {
        key: "cost",
        label: "Costo mercancía",
        value: resolvedCost,
        pct: (resolvedCost / totalBase) * 100,
        barClass: "bg-blue-500",
        dotClass: "bg-blue-500",
        textClass: "text-slate-900",
      },
      {
        key: "expenses",
        label: "Gastos operativos",
        value: Math.max(0, expenses),
        pct: (Math.max(0, expenses) / totalBase) * 100,
        barClass: "bg-rose-500",
        dotClass: "bg-rose-500",
        textClass: "text-rose-700",
      },
      {
        key: "net",
        label: "Utilidad neta",
        value: net,
        pct: (positiveNet / totalBase) * 100,
        barClass: "bg-emerald-500",
        dotClass: "bg-emerald-500",
        textClass: net >= 0 ? "text-emerald-700" : "text-rose-600",
      },
    ];
    return { segments, net };
  }, [sales, cost, profit, expenses]);

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Descomposición del ingreso</h2>
        <span className="text-xs font-medium tabular-nums text-slate-500">
          Base: <strong className="font-semibold text-slate-800">{symbol}{format(sales)}</strong>
        </span>
      </div>

      {/* Barra apilada proporcional */}
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
        {breakdown.segments.map((seg) =>
          seg.pct > 0 ? (
            <div
              key={seg.key}
              style={{ width: `${Math.max(2, seg.pct)}%` }}
              className={cn("h-full transition-all duration-300", seg.barClass)}
              title={`${seg.label}: ${symbol}${format(seg.value)} (${seg.pct.toFixed(1)}%)`}
            />
          ) : null
        )}
      </div>

      {/* 3 métricas alineadas */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-0.5">
        {breakdown.segments.map((seg) => (
          <div key={seg.key} className="flex items-center justify-between sm:flex-col sm:items-start gap-1 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <span className={cn("h-2 w-2 rounded-full shrink-0", seg.dotClass)} />
              {seg.label}
            </span>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className={cn("text-sm font-bold", seg.textClass)}>
                {seg.value < 0 ? "-" : ""}{symbol}{format(Math.abs(seg.value))}
              </span>
              <span className="text-[10px] font-medium text-slate-400">
                {seg.pct.toFixed(0)}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
