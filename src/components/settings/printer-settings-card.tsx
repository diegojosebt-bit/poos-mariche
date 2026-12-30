"use client";

import { useEffect, useState } from "react";
import {
  Usb,
  Bluetooth,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Unplug,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SmoothCollapse } from "@/components/ui/smooth-collapse";
import { SettingsCard } from "@/components/settings/settings-card";
import { useToast } from "@/hooks/use-toast";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { cn } from "@/lib/utils";
import {
  type PrinterConfig,
  type PrinterConnectionType,
  type PrinterFontSize,
  type PrinterMode,
  type PrinterPaperWidth,
  type SerialBaudRate,
  DEFAULT_PRINTER_CONFIG,
  loadPrinterConfig,
  savePrinterConfig,
  getBrowserPrinterSupport,
  isPrinterConnected,
  getConnectedPrinterLabel,
  connectPrinter,
  disconnectPrinter,
  printTestTicketSample,
  subscribePrinterConnection,
} from "@/lib/escpos-printer";

export function PrinterSettingsCard({ className }: { className?: string }) {
  const { toast } = useToast();
  const { profile } = useDashboardStore();

  const [config, setConfig] = useState<PrinterConfig>(DEFAULT_PRINTER_CONFIG);
  const [support, setSupport] = useState({
    serial: false,
    bluetooth: false,
    anySupported: true,
  });
  const [connected, setConnected] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    const loaded = loadPrinterConfig();
    const browserSupport = getBrowserPrinterSupport();
    setSupport(browserSupport);

    if (!browserSupport.anySupported && loaded.mode === "escpos") {
      const safeConfig: PrinterConfig = { ...loaded, mode: "browser" };
      savePrinterConfig(safeConfig);
      setConfig(safeConfig);
    } else {
      setConfig(loaded);
    }

    const syncConnectionState = () => {
      const currentCfg = loadPrinterConfig();
      setConnected(isPrinterConnected(currentCfg.connection));
      setDeviceLabel(getConnectedPrinterLabel());
    };

    syncConnectionState();
    return subscribePrinterConnection(syncConnectionState);
  }, []);

  const updateConfig = (patch: Partial<PrinterConfig>) => {
    setConfig((prev) => {
      const next: PrinterConfig = { ...prev, ...patch };
      savePrinterConfig(next);
      setConnected(isPrinterConnected(next.connection));
      setDeviceLabel(getConnectedPrinterLabel());
      return next;
    });
  };

  const handleModeChange = (mode: PrinterMode) => {
    if (mode === "escpos" && !support.anySupported) {
      updateConfig({ mode: "browser" });
      return;
    }
    if (mode === "escpos") {
      const preferredConnection: PrinterConnectionType =
        config.connection === "serial" && !support.serial && support.bluetooth
          ? "bluetooth"
          : config.connection === "bluetooth" && !support.bluetooth && support.serial
          ? "serial"
          : config.connection;
      updateConfig({ mode, connection: preferredConnection });
    } else {
      updateConfig({ mode });
    }
  };

  const handleConnect = async () => {
    if (isConnecting) return;
    setIsConnecting(true);
    try {
      const result = await connectPrinter(config);
      if (result.ok) {
        setConnected(true);
        setDeviceLabel(result.deviceName);
        setConfig(loadPrinterConfig());
        toast({
          title: "Impresora vinculada",
          description: `${result.deviceName} lista para imprimir.`,
        });
      } else {
        toast({
          variant: "destructive",
          title: "No se pudo vincular",
          description: result.message,
        });
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectPrinter();
    setConnected(false);
    setDeviceLabel(null);
    toast({
      title: "Impresora desconectada",
      description: "Se liberó la conexión con la impresora térmica.",
    });
  };

  const handleTestPrint = async () => {
    if (isTesting) return;
    setIsTesting(true);
    try {
      const res = await printTestTicketSample(
        config,
        profile?.businessName || "COBRANZA.STORE",
        profile?.showTicketLogo ? profile?.ticketLogoUrl : undefined
      );
      if (res.ok) {
        toast({
          title: "Ticket de prueba enviado",
          description: "Verifica los 3 tamaños de fuente en el papel impreso.",
        });
      } else {
        toast({
          variant: "destructive",
          title: "Impresión de prueba no enviada",
          description: res.message,
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const statusBadge =
    config.mode === "escpos" ? (
      connected ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Conectada{deviceLabel ? ` · ${deviceLabel}` : ""}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Sin vincular
        </span>
      )
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
        <CheckCircle2 className="h-3 w-3 text-blue-600" />
        Modo navegador
      </span>
    );

  return (
    <SettingsCard
      title="Impresión térmica directa (ESC/POS)"
      subtitle="Configuración local para esta caja (58mm / 80mm con respaldo automático)"
      headerAction={statusBadge}
      className={className}
    >
      <div className="space-y-4">
        {/* Aviso si el navegador no soporta WebSerial ni WebBluetooth */}
        {!support.anySupported && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="leading-relaxed">
              Este navegador no admite conexión directa USB ni Bluetooth (ej. Safari/iOS). Se mantiene activo el modo de impresión del navegador.
            </p>
          </div>
        )}

        {/* Selector de modo de impresión */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleModeChange("browser")}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all duration-150",
              config.mode === "browser"
                ? "border-blue-500/80 bg-blue-50/40 ring-1 ring-blue-500/20"
                : "border-slate-200/80 bg-white hover:bg-slate-50/80"
            )}
          >
            <div className="flex w-full items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Diálogo del navegador (Por defecto)
              </span>
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  config.mode === "browser" ? "bg-blue-600" : "bg-slate-300"
                )}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Usa la ventana estándar del sistema operativo o PDF.
            </p>
          </button>

          <button
            type="button"
            disabled={!support.anySupported}
            onClick={() => handleModeChange("escpos")}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50",
              config.mode === "escpos"
                ? "border-blue-500/80 bg-blue-50/40 ring-1 ring-blue-500/20"
                : "border-slate-200/80 bg-white hover:bg-slate-50/80"
            )}
          >
            <div className="flex w-full items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Térmica directa ESC/POS
              </span>
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  config.mode === "escpos" ? "bg-blue-600" : "bg-slate-300"
                )}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Impresión rápida sin cuadros de diálogo por USB o Bluetooth.
            </p>
          </button>
        </div>

        {/* Controles detallados de ESC/POS */}
        {config.mode === "escpos" && support.anySupported && (
          <div className="space-y-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Canal de conexión */}
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-600">
                  Tipo de conexión
                </Label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!support.serial}
                    onClick={() => updateConfig({ connection: "serial" })}
                    className={cn(
                      "flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-40",
                      config.connection === "serial"
                        ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                        : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <Usb className="h-3.5 w-3.5 shrink-0" />
                    <span>USB / COM</span>
                  </button>
                  <button
                    type="button"
                    disabled={!support.bluetooth}
                    onClick={() => updateConfig({ connection: "bluetooth" })}
                    className={cn(
                      "flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-40",
                      config.connection === "bluetooth"
                        ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                        : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <Bluetooth className="h-3.5 w-3.5 shrink-0" />
                    <span>Bluetooth</span>
                  </button>
                </div>
              </div>

              {/* Ancho de papel */}
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-600">
                  Ancho del papel
                </Label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["58mm", "80mm"] as PrinterPaperWidth[]).map((width) => (
                    <button
                      key={width}
                      type="button"
                      onClick={() => updateConfig({ paperWidth: width })}
                      className={cn(
                        "flex h-9 items-center justify-center rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-all duration-150 active:scale-[0.98]",
                        config.paperWidth === width
                          ? "border-blue-600 bg-blue-50 text-blue-700 font-semibold"
                          : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {width}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Opciones técnicas avanzadas (acordeón colapsable) */}
            <div className="rounded-xl border border-slate-200/80 bg-white/80 overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50/80 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-medium text-slate-700">
                    Opciones técnicas avanzadas
                  </span>
                  <span className="text-[10px] text-slate-400 truncate">
                    Letra, corte automático y velocidad COM
                  </span>
                </div>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-slate-400 transition-transform duration-200 shrink-0",
                    advancedOpen && "rotate-180 text-slate-700"
                  )}
                />
              </button>

              <SmoothCollapse open={advancedOpen} collapseMargin={false}>
                <div className="px-3 pb-3 pt-2.5 border-t border-slate-100 space-y-3 bg-slate-50/40">
                  {/* Tamaño de fuente nativa */}
                  <div className="space-y-1">
                    <Label className="text-[11px] font-medium text-slate-600">
                      Tamaño de letra nativa
                    </Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "compact", label: "Compacta", hint: "42/56 col" },
                          { id: "normal", label: "Normal", hint: "32/48 col" },
                          { id: "large", label: "Grande", hint: "Doble alto" },
                        ] as { id: PrinterFontSize; label: string; hint: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateConfig({ fontSize: opt.id })}
                          className={cn(
                            "flex h-9 flex-col items-center justify-center rounded-lg border px-2 text-center transition-all duration-150 active:scale-[0.98]",
                            config.fontSize === opt.id
                              ? "border-blue-600 bg-blue-50 text-blue-700"
                              : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50"
                          )}
                        >
                          <span className="text-[11px] font-semibold leading-none">
                            {opt.label}
                          </span>
                          <span className="mt-0.5 text-[9px] text-slate-500 tabular-nums leading-none">
                            {opt.hint}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Corte automático + velocidad serial */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-800">
                          Corte automático de papel
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          Envía comando GS V al finalizar el ticket
                        </p>
                      </div>
                      <Switch
                        checked={config.autoCut}
                        onCheckedChange={(checked) => updateConfig({ autoCut: checked })}
                      />
                    </div>

                    {config.connection === "serial" && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-800">
                            Velocidad puerto COM
                          </p>
                          <p className="truncate text-[10px] text-slate-500">
                            9600 estándar · 115200 rápidas
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          {([9600, 115200] as SerialBaudRate[]).map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => updateConfig({ baudRate: rate })}
                              className={cn(
                                "h-7 rounded-md border px-2 text-[11px] font-medium tabular-nums transition-all",
                                (config.baudRate || 9600) === rate
                                  ? "border-blue-600 bg-blue-50 text-blue-700 font-semibold"
                                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                              )}
                            >
                              {rate}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </SmoothCollapse>
            </div>

            {/* Botones de acción: Vincular, Ticket de prueba y Desconectar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={handleConnect}
                  disabled={isConnecting}
                  className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-all duration-150 active:scale-[0.98]"
                >
                  {isConnecting ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : config.connection === "bluetooth" ? (
                    <Bluetooth className="mr-1.5 h-3.5 w-3.5" />
                  ) : (
                    <Usb className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Vincular impresora
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestPrint}
                  disabled={isTesting}
                  className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98]"
                >
                  {isTesting && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-blue-600" />
                  )}
                  Imprimir ticket de prueba
                </Button>

                {connected && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleDisconnect}
                    className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg border-rose-200/80 bg-white text-rose-600 hover:bg-rose-50 transition-all duration-150 active:scale-[0.98]"
                  >
                    <Unplug className="mr-1.5 h-3.5 w-3.5" />
                    Desconectar
                  </Button>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Si no está conectada al cobrar, se usará el diálogo del navegador.
              </p>
            </div>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
