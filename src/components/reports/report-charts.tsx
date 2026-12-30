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

export interface ReportSeriesPoint {
  label: string;
  fullLabel: string;
  ingresos: number;
  utilidad: number;
  count: number;
}

export interface ReportMethodSlice {
  name: string;
  rawAmount: number;
  usdEquivalent: number;
  isUsd: boolean;
}

export interface ReportTopItem {
  name: string;
  quantity: number;
  totalRevenue: number;
  profit: number;
}

const DONUT_COLORS = [
  "#3B82F6", // Azul (Efectivo USD)
  "#10B981", // Esmeralda (Efectivo Bs)
  "#6366F1", // Índigo (Tarjeta)
  "#8B5CF6", // Violeta (Pago Móvil)
  "#F59E0B", // Ámbar (Transferencia)
];

export function ReportCharts({
  series,
  isSingleDay,
  methods,
  topItems = [],
  usdNet,
  totalBsNet,
  totalSales,
  canViewCostsAndProfits,
  symbol,
  format,
}: {
  series: ReportSeriesPoint[];
  isSingleDay: boolean;
  methods: ReportMethodSlice[];
  topItems?: ReportTopItem[];
  usdNet: number;
  totalBsNet: number;
  totalSales: number;
  canViewCostsAndProfits: boolean;
  symbol: string;
  format: (value: number) => string;
}) {
  const [chartTab, setChartTab] = useState<"trend" | "top">("trend");

  const hasSeriesData = useMemo(
    () => series.some((p) => p.ingresos > 0 || p.utilidad > 0),
    [series]
  );

  const topChartItems = useMemo(() => {
    const sliced = topItems.slice(0, 5);
    const maxRev = Math.max(...sliced.map((i) => i.totalRevenue), 0.01);
    return sliced.map((item) => ({
      ...item,
      pct: Math.min(100, (item.totalRevenue / maxRev) * 100),
    }));
  }, [topItems]);

  const donutSlices = useMemo(() => {
    const positive = methods
      .map((m, idx) => ({
        ...m,
        value: Math.max(0, Number(m.usdEquivalent || 0)),
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
      }))
      .filter((m) => m.value > 0.005);

    const sum = positive.reduce((acc, item) => acc + item.value, 0);
    return positive.map((item) => ({
      ...item,
      pct: sum > 0 ? (item.value / sum) * 100 : 0,
    }));
  }, [methods]);

  const methodRows = useMemo(() => {
    const sum = methods.reduce((acc, item) => acc + Math.max(0, item.usdEquivalent), 0);
    return methods.map((m, idx) => ({
      ...m,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      pct: sum > 0 ? (Math.max(0, m.usdEquivalent) / sum) * 100 : 0,
    }));
  }, [methods]);

  return (
    <div className="grid gap-3.5 lg:grid-cols-12">
      {/* Izquierda: Gráfica de barras redondeadas o Top productos (7 columnas) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] lg:col-span-7 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xs font-semibold text-slate-900">
              {chartTab === "top"
                ? "Top productos"
                : canViewCostsAndProfits
                  ? "Recaudación y utilidad"
                  : "Recaudación del periodo"}
            </h2>
            {chartTab === "trend" && (
              <span className="rounded-full bg-slate-100 px-2 py-px text-[10px] font-medium text-slate-500">
                {isSingleDay ? "Por hora" : "Por día"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {chartTab === "trend" && (
              <div className="hidden sm:flex items-center gap-2.5 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-blue-500" />
                  Recaudación
                </span>
                {canViewCostsAndProfits && (
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Utilidad
                  </span>
                )}
              </div>
            )}
            <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-slate-50 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setChartTab("trend")}
                className={cn(
                  "rounded-md px-2 py-0.5 font-medium transition-colors",
                  chartTab === "trend"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                Evolución
              </button>
              <button
                type="button"
                onClick={() => setChartTab("top")}
                className={cn(
                  "rounded-md px-2 py-0.5 font-medium transition-colors",
                  chartTab === "top"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                Top productos
              </button>
            </div>
          </div>
        </div>

        <div className="p-3.5 flex-1 flex flex-col justify-center">
          {chartTab === "top" ? (
            topChartItems.length === 0 ? (
              <div className="flex h-[168px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 bg-slate-50/50 text-center px-4">
                <p className="text-xs font-medium text-slate-500">Sin artículos vendidos en este periodo</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Aquí verás el Top 5 por volumen de facturación.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 py-0.5">
                {topChartItems.map((item, idx) => (
                  <div key={`${item.name}-${idx}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-semibold tabular-nums text-slate-600">
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium text-slate-800">{item.name}</span>
                        <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">×{item.quantity}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {symbol}{format(item.totalRevenue)}
                        </span>
                        {canViewCostsAndProfits && (
                          <span className={cn("text-[10px] font-semibold", item.profit >= 0 ? "text-emerald-700" : "text-rose-600")}>
                            {item.profit >= 0 ? "+" : "-"}{symbol}{format(Math.abs(item.profit))}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-500 transition-all duration-300"
                        style={{ width: `${Math.max(4, item.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : !hasSeriesData ? (
            <div className="flex h-[168px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 bg-slate-50/50 text-center px-4">
              <p className="text-xs font-medium text-slate-500">Sin movimientos en este periodo</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Las barras se mostrarán automáticamente al registrar ventas.
              </p>
            </div>
          ) : (
            <div className="h-[175px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={series}
                  margin={{ top: 6, right: 6, left: -18, bottom: 0 }}
                  barGap={5}
                  barCategoryGap="24%"
                >
                  <defs>
                    <linearGradient id="reportSalesBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#6366F1" stopOpacity={0.85} />
                    </linearGradient>
                    <linearGradient id="reportProfitBar" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10B981" stopOpacity={0.9} />
                      <stop offset="100%" stopColor="#059669" stopOpacity={0.8} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#E2E8F0" strokeDasharray="3 4" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#64748B", fontSize: 10 }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#94A3B8", fontSize: 10 }}
                    tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
                  />
                  <Tooltip
                    cursor={{ fill: "#F1F5F9", radius: 6 }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const row = payload[0]?.payload as ReportSeriesPoint | undefined;
                      if (!row) return null;
                      return (
                        <div className="rounded-xl border border-slate-200/90 bg-white px-2.5 py-2 text-xs shadow-lg">
                          <p className="font-semibold text-slate-900">{row.fullLabel}</p>
                          <div className="mt-1 space-y-0.5 tabular-nums">
                            <div className="flex items-center justify-between gap-3">
                              <span className="flex items-center gap-1.5 text-slate-500">
                                <span className="h-2 w-2 rounded-full bg-blue-500" />
                                Recaudación
                              </span>
                              <span className="font-semibold text-slate-900">
                                {symbol}{format(row.ingresos)}
                              </span>
                            </div>
                            {canViewCostsAndProfits && (
                              <div className="flex items-center justify-between gap-3">
                                <span className="flex items-center gap-1.5 text-slate-500">
                                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                  Utilidad
                                </span>
                                <span className="font-semibold text-emerald-700">
                                  {symbol}{format(row.utilidad)}
                                </span>
                              </div>
                            )}
                            {row.count > 0 && (
                              <p className="border-t border-slate-100 pt-1 text-[10px] text-slate-400">
                                {row.count} {row.count === 1 ? "venta" : "ventas"}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="ingresos"
                    name="Recaudación"
                    fill="url(#reportSalesBar)"
                    radius={[6, 6, 3, 3]}
                    maxBarSize={22}
                  />
                  {canViewCostsAndProfits && (
                    <Bar
                      dataKey="utilidad"
                      name="Utilidad"
                      fill="url(#reportProfitBar)"
                      radius={[6, 6, 3, 3]}
                      maxBarSize={22}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Derecha: Gráfica de dona por método de pago (5 columnas, layout compacto) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] lg:col-span-5 flex flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <h2 className="text-xs font-semibold text-slate-900">Métodos de pago</h2>
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums">
            <span className="text-blue-700">${format(usdNet)}</span>
            <span className="text-slate-300">·</span>
            <span className="text-emerald-700">Bs {format(totalBsNet)}</span>
          </div>
        </div>

        <div className="p-3.5 flex-1 flex flex-col sm:flex-row sm:items-center gap-3.5">
          <div className="relative mx-auto h-[128px] w-[128px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={
                    donutSlices.length > 0
                      ? donutSlices
                      : [{ name: "Sin datos", value: 1, color: "#E2E8F0", rawAmount: 0, isUsd: true, pct: 0 }]
                  }
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={40}
                  outerRadius={58}
                  paddingAngle={donutSlices.length > 1 ? 3 : 0}
                  strokeWidth={0}
                >
                  {(donutSlices.length > 0
                    ? donutSlices
                    : [{ color: "#E2E8F0" }]
                  ).map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                {donutSlices.length > 0 && (
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const item = payload[0]?.payload as (typeof donutSlices)[number] | undefined;
                      if (!item) return null;
                      return (
                        <div className="rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs shadow-lg tabular-nums">
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          <p className="mt-0.5 font-medium text-slate-700">
                            {item.isUsd ? `$${format(item.rawAmount)}` : `Bs ${format(item.rawAmount)}`}
                          </p>
                          <p className="text-[10px] text-slate-400">{item.pct.toFixed(1)}% del flujo</p>
                        </div>
                      );
                    }}
                  />
                )}
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[9px] font-medium text-slate-400">Total</span>
              <span className="text-xs font-bold tabular-nums text-slate-900">
                {symbol}{format(totalSales)}
              </span>
            </div>
          </div>

          {/* Leyenda limpia en filas compactas */}
          <div className="min-w-0 flex-1 divide-y divide-slate-100">
            {methodRows.map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="truncate font-medium text-slate-700">{row.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className={cn("font-semibold", row.rawAmount < 0 ? "text-rose-600" : "text-slate-900")}>
                    {row.isUsd ? `$${format(row.rawAmount)}` : `Bs ${format(row.rawAmount)}`}
                  </span>
                  <span className="w-7 text-right text-[10px] text-slate-400">
                    {row.pct.toFixed(0)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
