"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import {
  LEGAL_UPDATED_LABEL,
  downloadLegalDocumentTxt,
  type LegalDocument,
} from "@/lib/legal-documents";

type LegalDocumentModalProps = {
  document: LegalDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function LegalDocumentModal({
  document: legalDocument,
  open,
  onOpenChange,
}: LegalDocumentModalProps) {
  if (!legalDocument) return null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[3px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed left-[50%] top-[50%] z-50 flex max-h-[85vh] w-[95vw] max-w-3xl translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-0 shadow-xl focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="line-clamp-2 text-base font-semibold tracking-tight text-slate-900">
                {legalDocument.title}
              </DialogPrimitive.Title>
              <div className="mt-1 flex min-w-0 items-center gap-2">
                <DialogPrimitive.Description className="hidden min-w-0 truncate text-[11px] text-slate-500 sm:block">
                  {legalDocument.subtitle}
                </DialogPrimitive.Description>
                <span className="inline-flex shrink-0 items-center rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-emerald-700">
                  Versión Vigente: {LEGAL_UPDATED_LABEL}
                </span>
              </div>
            </div>
            <DialogPrimitive.Close
              aria-label="Cerrar documento legal"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
            >
              <X className="h-4 w-4" />
              <span className="sr-only">Cerrar</span>
            </DialogPrimitive.Close>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-50/60 p-5 scroll-smooth">
            <div className="rounded-xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
              <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">
                {legalDocument.content}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 bg-white px-5 py-3">
            <button
              type="button"
              onClick={() => downloadLegalDocumentTxt(legalDocument)}
              aria-label={`Descargar ${legalDocument.title} (.txt)`}
              className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 sm:text-sm"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar (.txt)
            </button>
            <DialogPrimitive.Close className="flex h-9 items-center justify-center rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white shadow-sm transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 sm:text-sm">
              Entendido
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
