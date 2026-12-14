"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  LEGAL_DOCUMENTS,
  LEGAL_UPDATED_LABEL,
  LEGAL_VERSION,
  downloadLegalDocumentTxt,
  type LegalDocument,
} from "@/lib/legal-documents";
import { LegalDocumentModal } from "@/components/legal/legal-document-modal";
import { SettingsCard } from "@/components/settings/settings-card";

const ACCENT_STYLES: Record<LegalDocument["accent"], { primary: string }> = {
  blue: {
    primary:
      "bg-blue-600 text-white shadow-sm hover:bg-blue-700 focus-visible:ring-blue-500/40",
  },
  emerald: {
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
      <SettingsCard
        title="Documentación Legal, Licencia y Privacidad"
        subtitle="Términos de entrega, licencia de pago único, aviso SENIAT y manejo de datos."
        headerAction={
          <span
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium tabular-nums text-emerald-700"
            title={`Versión documental ${LEGAL_VERSION}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Vigente: {LEGAL_UPDATED_LABEL}
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Datos en la Nube
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Información aislada por cuenta con respaldo exportable en Excel
              (.xlsx).
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Licencia de Pago Único
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Sin mensualidades forzadas; cupos de cajas y cajeros según plan.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Aviso Fiscal SENIAT
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Herramienta de gestión interna. No sustituye máquina ni factura
              fiscal.
            </p>
          </div>
        </div>
      </SettingsCard>

      {LEGAL_DOCUMENTS.map((document) => {
        const accent = ACCENT_STYLES[document.accent];

        return (
          <SettingsCard
            key={document.id}
            title={document.title}
            subtitle={document.subtitle}
            headerAction={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openDocument(document)}
                  aria-label={`Ver completo: ${document.title}`}
                  className={cn(
                    "flex h-8 items-center justify-center rounded-lg px-3 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
                    accent.primary
                  )}
                >
                  Ver completo
                </button>
                <button
                  type="button"
                  onClick={() => downloadLegalDocumentTxt(document)}
                  aria-label={`Descargar ${document.title} (.txt)`}
                  className="flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                >
                  Descargar (.txt)
                </button>
              </div>
            }
          >
            <div
              className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 font-mono text-xs leading-relaxed text-slate-700"
              aria-label={`Vista previa de ${document.title}`}
            >
              {document.content}
            </div>
          </SettingsCard>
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
