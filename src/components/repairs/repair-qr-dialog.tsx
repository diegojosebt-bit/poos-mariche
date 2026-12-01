"use client";

import { useEffect, useState } from "react";
import {
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Printer,
  QrCode,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { useFirebase } from "@/firebase";
import { useToast } from "@/hooks/use-toast";
import type { RepairJob } from "@/lib/types";
import { buildWhatsAppUrl } from "@/lib/phone";
import {
  buildRepairTrackingQrSvg,
  buildRepairTrackingUrl,
  syncPublicRepairTracking,
} from "@/lib/repair-tracking";

type RepairQrDialogProps = {
  repairJob: RepairJob;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function RepairQrDialog({ repairJob }: RepairQrDialogProps) {
  const { firestore, user } = useFirebase();
  const { profile } = useDashboardStore();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [qrSvg, setQrSvg] = useState("");
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const trackingEnabled =
    profile?.showRepairQr !== false && profile?.enableRepairs !== false;

  useEffect(() => {
    if (!open || !trackingEnabled) return;

    let cancelled = false;
    const loadQr = async () => {
      setLoading(true);
      setError("");
      setQrSvg("");

      if (!repairJob.id) {
        setError("La reparación no tiene un código de seguimiento válido.");
        setLoading(false);
        return;
      }

      const trackingUrl = buildRepairTrackingUrl(repairJob.id);
      setUrl(trackingUrl);

      if (firestore && user) {
        const syncResult = await syncPublicRepairTracking({
          firestore,
          ownerUid: user.uid,
          profile,
          repairJob,
        });
        if (!syncResult.ok && !cancelled) {
          console.warn("[RepairQrDialog] Ficha pública pendiente:", syncResult);
          setError("El QR se generó, pero la ficha pública no se pudo sincronizar.");
        }
      }

      const svg = await buildRepairTrackingQrSvg(repairJob.id);
      if (cancelled) return;

      if (!svg) {
        setError("No se pudo generar el código QR.");
        setLoading(false);
        return;
      }

      setQrSvg(svg);
      setLoading(false);
    };

    void loadQr();

    return () => {
      cancelled = true;
    };
  }, [open, repairJob, firestore, user, profile, trackingEnabled]);

  if (!trackingEnabled) return null;

  const whatsappMessage = `Hola${repairJob.customerName ? ` ${String(repairJob.customerName).split(/\s+/)[0]}` : ""}, aquí puedes consultar el estado de tu reparación ${repairJob.id}: ${url}`;
  const whatsappUrl = url ? buildWhatsAppUrl(repairJob.customerPhone, whatsappMessage) : null;

  const handleDownload = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: "image/svg+xml;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `seguimiento-${repairJob.id || "reparacion"}.svg`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handlePrint = () => {
    if (!qrSvg || !url) return;
    const printWindow = window.open("", "_blank", "width=380,height=640");
    if (!printWindow) {
      toast({
        variant: "destructive",
        title: "No se pudo abrir la impresión",
        description: "Permite las ventanas emergentes e intenta de nuevo.",
      });
      return;
    }

    const safeCode = escapeHtml(repairJob.id || "");
    const safeUrl = escapeHtml(url);
    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Seguimiento ${safeCode}</title>
          <style>
            * { box-sizing: border-box; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 16px; text-align: center; color: #0f172a; }
            .qr { width: 220px; max-width: 100%; margin: 0 auto; }
            .qr svg { width: 100%; height: auto; display: block; }
            .code { margin-top: 12px; font-family: monospace; font-size: 15px; font-weight: 700; }
            .url { margin-top: 6px; font-size: 10px; color: #64748b; overflow-wrap: anywhere; }
            .hint { margin-top: 8px; font-size: 11px; color: #475569; }
          </style>
        </head>
        <body>
          <div class="qr">${qrSvg}</div>
          <div class="code">${safeCode}</div>
          <div class="url">${safeUrl}</div>
          <div class="hint">Escanea para consultar el estado de tu reparación</div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => printWindow.print(), 250);
  };

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Enlace copiado", description: "Ya puedes compartirlo con el cliente." });
    } catch {
      window.prompt("Copia el enlace de seguimiento:", url);
    }
  };

  const handleWhatsApp = () => {
    if (!whatsappUrl) {
      toast({
        variant: "destructive",
        title: "Teléfono inválido",
        description: "El cliente no tiene un número de WhatsApp válido.",
      });
      return;
    }
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  };

  const actionClassName =
    "h-9 px-3 text-xs font-medium rounded-lg transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition-all duration-150 hover:bg-slate-100 active:scale-[0.98]"
          aria-label="Mostrar código QR de seguimiento"
          title="Código QR de seguimiento"
        >
          <QrCode className="h-3.5 w-3.5" />
          QR
        </button>
      </DialogTrigger>

      <DialogContent className="w-[calc(100vw-2rem)] max-w-sm max-h-[90dvh] gap-3 overflow-x-hidden overflow-y-auto rounded-2xl p-4 sm:p-4">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <QrCode className="h-4 w-4" />
            </span>
            QR de seguimiento
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-slate-500">
            El cliente puede escanear este código para consultar el estado de su reparación.
          </DialogDescription>
        </DialogHeader>

        <div className="mx-auto w-full max-w-[200px] rounded-xl border border-slate-200 bg-white p-3">
          {loading ? (
            <div className="flex aspect-square w-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : qrSvg ? (
            <div
              className="w-full [&>svg]:h-auto [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
          ) : (
            <div className="flex aspect-square w-full items-center justify-center text-center text-[11px] text-slate-400">
              QR no disponible
            </div>
          )}
        </div>

        <div className="min-w-0 text-center">
          <p className="font-mono text-sm font-semibold text-slate-900">{repairJob.id || "Sin código"}</p>
          <p className="mt-1 break-all text-[10px] leading-relaxed text-slate-500">
            {url || "Enlace de seguimiento no disponible"}
          </p>
          {error && (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-left text-[10px] leading-relaxed text-amber-800">
              {error}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleWhatsApp}
            disabled={loading || !whatsappUrl}
            className={`${actionClassName} col-span-2 inline-flex items-center justify-center gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Compartir por WhatsApp
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading || !qrSvg}
            className={`${actionClassName} inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}
          >
            <Download className="h-3.5 w-3.5" />
            Descargar
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={loading || !qrSvg}
            className={`${actionClassName} inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={loading || !url}
            className={`${actionClassName} col-span-2 inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar enlace
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
