"use client";

import { useState } from "react";
import {
  BadgeCheck,
  Cloud,
  Download,
  Eye,
  FileText,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  LEGAL_DOCUMENTS,
  LEGAL_UPDATED_LABEL,
  LEGAL_VERSION,
  downloadLegalDocumentTxt,
  type LegalDocument,
} from "@/lib/legal-documents";
import { LegalDocumentModal } from "@/components/legal/legal-document-modal";

const ACCENT_STYLES: Record<
  LegalDocument["accent"],
  { circle: string; primary: string }
> = {
  blue: {
    circle: "border-blue-200 bg-blue-50 text-blue-700",
    primary:
      "bg-blue-600 text-white shadow-sm hover:bg-blue-700 focus-visible:ring-blue-500/40",
  },
  emerald: {
    circle: "border-emerald-200 bg-emerald-50 text-emerald-700",
    primary:
      "bg-emerald-700 text-white shadow-sm hover:bg-emerald-800 focus-visible:ring-emerald-500/40",
  },
};

export function LegalSettingsSection() {
  const [selectedDocument, setSelectedDocument] = useState<LegalDocument | null>(
    null
  );
  const [isDocumentOpen, setIsDocumentOpen] = useState(false);

  const openDocument = (document: LegalDocument) => {
    setSelectedDocument(document);
    setIsDocumentOpen(true);
  };

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-600">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">
                Documentación Legal, Licencia y Privacidad
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Términos de entrega, licencia de pago único, aviso SENIAT y
                manejo de datos.
              </p>
            </div>
          </div>
          <span
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-emerald-700"
            title={`Versión documental ${LEGAL_VERSION}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Versión Vigente: {LEGAL_UPDATED_LABEL}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/60 p-3.5">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white text-blue-600">
                <Cloud className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-xs font-semibold text-slate-900">
                Datos en la Nube
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
              Información aislada por cuenta con respaldo exportable en Excel
              (.xlsx).
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-700">
                <BadgeCheck className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-xs font-semibold text-slate-900">
                Licencia de Pago Único
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
              Sin mensualidades forzadas; cupos de cajas y cajeros según plan.
            </p>
          </div>

          <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-white text-amber-700">
                <ShieldAlert className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-xs font-semibold text-slate-900">
                Aviso Fiscal SENIAT
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
              Herramienta de gestión interna. No sustituye máquina ni factura
              fiscal.
            </p>
          </div>
        </div>
      </section>

      {LEGAL_DOCUMENTS.map((document) => {
        const accent = ACCENT_STYLES[document.accent];

        return (
          <article
            key={document.id}
            className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums",
                    accent.circle
                  )}
                >
                  {document.number}
                </span>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold leading-snug tracking-tight text-slate-900">
                    {document.title}
                  </h3>
                  <p
                    className="truncate text-[11px] text-slate-500"
                    title={document.subtitle}
                  >
                    {document.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <button
                  type="button"
                  onClick={() => openDocument(document)}
                  aria-label={`Ver completo: ${document.title}`}
                  className={cn(
                    "flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
                    accent.primary
                  )}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Ver Completo
                </button>
                <button
                  type="button"
                  onClick={() => downloadLegalDocumentTxt(document)}
                  aria-label={`Descargar ${document.title} (.txt)`}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar (.txt)
                </button>
              </div>
            </div>

            <div
              className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 font-mono text-xs leading-relaxed text-slate-700"
              aria-label={`Vista previa de ${document.title}`}
            >
              {document.content}
            </div>
          </article>
        );
      })}

      <LegalDocumentModal
        document={selectedDocument}
        open={isDocumentOpen}
        onOpenChange={setIsDocumentOpen}
      />
    </div>
  );
}
