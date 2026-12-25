"use client"

import { safeJsonStringify, cleanObject } from "@/lib/json-guard"
import type { ColumnDef } from "@tanstack/react-table"
import type { RepairJob, RepairStatus, UserProfile, Product, ReservedPart, Sale } from "@/lib/types"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Eye, PackageCheck, MoreHorizontal, Edit, Trash2, DollarSign, Printer, ArrowUpDown, Loader2, History, Clock, FileText, Tag, StickyNote, Lock, CheckCircle, Check, ChevronRight, ChevronLeft, QrCode, Link2, MessageCircle, ShieldCheck, Wrench } from "lucide-react"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Badge } from "../ui/badge"
import { useToast } from "@/hooks/use-toast"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { format, parseISO, addDays, differenceInMinutes, differenceInHours, differenceInDays } from "date-fns"
import { es } from "date-fns/locale"
import { useCurrency } from "@/hooks/use-currency"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import { useFirebase, useDoc, useMemoFirebase, useCollection } from "@/firebase"
import { doc, runTransaction, type DocumentSnapshot, collection, query, where, getDoc, getDocs } from "firebase/firestore"
import { handlePrintAllTickets, handlePrintBatchCustomerTicket, handlePrintCustomerTicket, handlePrintInternalTicket, handlePrintStickerTicket } from "./repair-ticket"
import { AdminAuthDialog } from "../admin-auth-dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "../ui/input"
import { useState, type ReactNode, useEffect } from "react"
import { cn } from "@/lib/utils"
import { useRouter } from "next/navigation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog"
import { useDashboardStore } from "@/contexts/dashboard-context"
import { queryCache } from "@/lib/firestore/query-cache"
import { ensureOnline } from "@/lib/offline-guard"
import { buildMultiRepairPosUrl, hasOfflinePendingPaymentForRepair, isRepairPayable } from "@/lib/repair-payment-allocations"
import { buildWhatsAppUrl, normalizeWhatsAppPhone } from "@/lib/phone"
import {
  buildRepairTrackingUrl,
  removePublicRepairTracking,
  stripUndefined,
  syncPublicRepairTracking,
} from "@/lib/repair-tracking"

type RepairTableMeta = {
  onRepairUpdated?: (repairJob: RepairJob) => void;
};

function sanitizeReservedParts(value: unknown): ReservedPart[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((rawPart) => {
    if (!rawPart || typeof rawPart !== "object") return [];

    const part = rawPart as Partial<ReservedPart>;
    const quantity = Number(part.quantity);
    const productId = typeof part.productId === "string" ? part.productId.trim() : "";
    const isManual = part.isManual === true;

    if (!Number.isFinite(quantity) || quantity <= 0) return [];
    if (!isManual && !productId) return [];

    const cleaned = stripUndefined(part as Record<string, unknown>) as Partial<ReservedPart>;
    const costPrice = Number(cleaned.costPrice);

    const sanitized: ReservedPart = {
      productId,
      productName: typeof cleaned.productName === "string" && cleaned.productName.trim()
        ? cleaned.productName
        : "Repuesto",
      quantity,
      costPrice: Number.isFinite(costPrice) ? costPrice : 0,
    };

    if (cleaned.isPromo !== undefined) sanitized.isPromo = Boolean(cleaned.isPromo);
    if (cleaned.isWarranty !== undefined) sanitized.isWarranty = Boolean(cleaned.isWarranty);
    if (cleaned.isManual !== undefined) sanitized.isManual = Boolean(cleaned.isManual);

    const manualPrice = Number(cleaned.manualPrice);
    if (cleaned.manualPrice !== undefined && Number.isFinite(manualPrice)) {
      sanitized.manualPrice = manualPrice;
    }

    const manualPriceOffer = Number(cleaned.manualPriceOffer);
    if (cleaned.manualPriceOffer !== undefined && Number.isFinite(manualPriceOffer)) {
      sanitized.manualPriceOffer = manualPriceOffer;
    }

    return [sanitized];
  });
}

function getStatusErrorMessage(error: any): string {
  if (error?.code === "unavailable" || error?.code === "deadline-exceeded") {
    return "Sin conexión estable: no se pudo guardar el cambio. Intenta de nuevo.";
  }

  return error?.message || "No se pudo cambiar el estado";
}

function logStatusError(
  context: string,
  error: any,
  repairJob: RepairJob,
  newStatus?: RepairStatus,
) {
  console.error(`[repair-status] ${context}`, {
    code: error?.code,
    message: error?.message,
    name: error?.name,
    jobId: repairJob.id,
    newStatus,
    currentStatus: repairJob.status,
    online: typeof navigator !== "undefined" ? navigator.onLine : null,
  });
}

const repairStatuses: RepairStatus[] = ['Pendiente', 'En reparación', 'Pagado', 'Listo', 'Completado', 'Garantía'];

export function ServiceTimer({ createdAt, completedAt, status }: { createdAt: string, completedAt?: string, status: RepairStatus }) {
    const [duration, setDuration] = useState("");

    useEffect(() => {
        const calculateDuration = () => {
            const start = parseISO(createdAt);
            const end = (status === 'Completado' && completedAt) ? parseISO(completedAt) : new Date();
            
            const days = differenceInDays(end, start);
            const hours = differenceInHours(end, start) % 24;
            const minutes = differenceInMinutes(end, start) % 60;

            let result = "";
            if (days > 0) result += `${days}d `;
            if (hours > 0 || days > 0) result += `${hours}h `;
            result += `${minutes}m`;
            
            setDuration(result);
        };

        calculateDuration();

        if (status !== 'Completado') {
            const interval = setInterval(calculateDuration, 60000);
            return () => clearInterval(interval);
        }
    }, [createdAt, completedAt, status]);

    return (
        <div className={cn(
            "flex items-center gap-1.5 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border w-fit mx-auto",
            status === 'Completado' 
                ? "bg-slate-100 text-slate-500 border-slate-200" 
                : "bg-blue-50 text-blue-600 border-blue-100 animate-pulse"
        )}>
            <Clock className="w-3 h-3" />
            {duration || "0m"}
        </div>
    );
}

function RepairHistoryDialog({ repairJob, children }: { repairJob: RepairJob, children: ReactNode }) {
  const { firestore, user } = useFirebase();
  const [open, setOpen] = useState(false);
  const { format: formatCurrency } = useCurrency();
  
  const legacySalesQuery = useMemoFirebase(() => {
    if (!firestore || !user || !repairJob.id || !open) return null;
    return query(
      collection(firestore, "users", user.uid, "sale_transactions"),
      where("repairJobId", "==", repairJob.id)
    );
  }, [firestore, user?.uid, repairJob.id, open]);

  const multiSalesQuery = useMemoFirebase(() => {
    if (!firestore || !user || !repairJob.id || !open) return null;
    return query(
      collection(firestore, "users", user.uid, "sale_transactions"),
      where("repairJobIds", "array-contains", repairJob.id)
    );
  }, [firestore, user?.uid, repairJob.id, open]);

  const { data: legacyRawSales, isLoading: loadingLegacy } = useCollection<Sale>(legacySalesQuery);
  const { data: multiRawSales, isLoading: loadingMulti } = useCollection<Sale>(multiSalesQuery);
  const isLoading = loadingLegacy || loadingMulti;

  const sales = (() => {
    const byId = new Map<string, Sale>();
    for (const s of [...(legacyRawSales || []), ...(multiRawSales || [])]) {
      if (s?.id && !byId.has(s.id)) byId.set(s.id, s);
    }
    return Array.from(byId.values()).sort((a, b) =>
      (a.transactionDate || "").localeCompare(b.transactionDate || "")
    );
  })();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="uppercase font-black flex items-center gap-2">
            <History className="w-5 h-5 text-primary" /> Historial del Trabajo
          </DialogTitle>
          <DialogDescription className="font-bold text-slate-600">
            {repairJob.id} — {[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(" ").trim()}
          </DialogDescription>
        </DialogHeader>
        
        <div className="py-6 max-h-[60vh] overflow-y-auto">
          <div className="relative pl-8 border-l-2 border-slate-200 ml-4 space-y-8">
            <div className="relative">
              <div className="absolute -left-[41px] top-0.5 w-5 h-5 rounded-full bg-primary border-4 border-white shadow-md" />
              <div className="space-y-1">
                <p className="text-[10px] font-black uppercase text-primary tracking-widest">Ingreso al Taller</p>
                <p className="text-xs font-bold text-slate-800">
                  {repairJob.createdAt ? format(parseISO(repairJob.createdAt), "dd/MM/yyyy — hh:mm:ss a", { locale: es }) : 'N/A'}
                </p>
              </div>
            </div>

            {isLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground animate-pulse">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-[10px] font-black uppercase tracking-widest">Sincronizando cobros...</span>
                </div>
            ) : sales.length > 0 ? (
              sales.map((sale) => {
                const allocation = sale.repairAllocations?.find(
                  (a) => a.repairJobId === repairJob.id
                );
                const appliedAmount = allocation
                  ? allocation.amountApplied
                  : (sale.actualPaidAmount || sale.totalAmount);
                return (
                <div key={sale.id} className="relative">
                  <div className="absolute -left-[41px] top-0.5 w-5 h-5 rounded-full bg-green-500 border-4 border-white shadow-md" />
                  <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase text-green-600 tracking-widest">
                      {sale.status === 'refunded' ? 'Pago Reembolsado' : 'Abono / Pago Recibido'}
                    </p>
                    <p className="text-xs font-bold text-slate-800">
                      {sale.transactionDate ? format(parseISO(sale.transactionDate), "dd/MM/yyyy — hh:mm:ss a", { locale: es }) : 'N/A'}
                    </p>
                    <div className="flex items-center gap-2">
                        <span className={cn("text-base font-black text-slate-900", sale.status === 'refunded' && "line-through text-slate-400")}>
                          ${formatCurrency(appliedAmount)}
                        </span>
                        {allocation && (sale.repairAllocations?.length ?? 0) > 1 && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                            Cobro grupal
                          </span>
                        )}
                    </div>
                  </div>
                </div>
                );
              })
            ) : null}

            {repairJob.completedAt && (
                <div className="relative">
                    <div className="absolute -left-[41px] top-0.5 w-5 h-5 rounded-full bg-blue-600 border-4 border-white shadow-md" />
                    <div className="space-y-1">
                        <p className="text-[10px] font-black uppercase text-blue-600 tracking-widest">Trabajo Finalizado</p>
                        <p className="text-xs font-bold text-slate-800">
                            {format(parseISO(repairJob.completedAt), "dd/MM/yyyy — hh:mm:ss a", { locale: es })}
                        </p>
                    </div>
                </div>
            )}
          </div>
        </div>

        <DialogFooter className="bg-slate-50 -mx-6 -mb-6 p-6 border-t">
            <div className="w-full flex justify-between items-center">
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-tighter">Acumulado Abonado</span>
                <span className="text-2xl font-black text-green-600">${formatCurrency(repairJob.amountPaid || 0)}</span>
            </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const ActionsCell = ({
    repairJob,
    table,
    mobile = false,
    showTrackingButton = true,
}: {
    repairJob: RepairJob;
    table: any;
    mobile?: boolean;
    showTrackingButton?: boolean;
}) => {
    const { toast } = useToast();
    const { firestore, user } = useFirebase();
    const { removeCachedItem, updateCachedItem, profile } = useDashboardStore();
    const router = useRouter();
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [deleteReason, setDeleteReason] = useState("");
    const [isDeliverDialogOpen, setIsDeliverDialogOpen] = useState(false);
    const [isDelivering, setIsDelivering] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
    const [mobileSheetView, setMobileSheetView] = useState<'main' | 'print' | 'tracking'>('main');
    const { bcvRate, parallelRate } = useCurrency();

    const estimatedCost = Number(repairJob.estimatedCost || 0);
    const amountPaid = Number(repairJob.amountPaid || 0);
    const remainingBalance = Math.max(0, estimatedCost - amountPaid);
    const isFullyPaid = repairJob.isPaid === true || remainingBalance <= 0.009;
    const hasPendingDebt = !isFullyPaid && remainingBalance > 0.009;
    const useTrackingFlow = profile?.showRepairQr !== false;

    const handlePay = () => {
        if (user && repairJob.id && hasOfflinePendingPaymentForRepair(user.uid, repairJob.id)) {
            toast({
                variant: "destructive",
                title: "Pago pendiente de sincronizar",
                description: "Ya hay un pago offline para esta reparación. Conecta a internet para validar el saldo antes de cobrar de nuevo.",
            });
            return;
        }

        const prepared = buildMultiRepairPosUrl([repairJob], user?.uid);
        if (!prepared.ok) {
            toast({
                variant: "destructive",
                title: prepared.title,
                description: prepared.description,
            });
            return;
        }
        router.push(prepared.url);
    };

    const handlePayBatch = async () => {
        const batchJobs = await loadBatchJobs();
        const payableJobs = batchJobs.filter(isRepairPayable);
        if (payableJobs.length <= 1) {
            handlePay();
            return;
        }
        const prepared = buildMultiRepairPosUrl(payableJobs, user?.uid);
        if (!prepared.ok) {
            toast({
                variant: "destructive",
                title: prepared.title,
                description: prepared.description,
            });
            return;
        }
        router.push(prepared.url);
    };

    const prepareTrackingLink = async (): Promise<string | null> => {
        if (!repairJob.id) return null;

        if (firestore && user) {
            await syncPublicRepairTracking({
                firestore,
                ownerUid: user.uid,
                profile,
                repairJob,
            });
        }

        return buildRepairTrackingUrl(repairJob.id);
    };

    const handleCopyTrackingLink = async () => {
        const url = await prepareTrackingLink();
        if (!url) {
            toast({
                variant: "destructive",
                title: "Sin enlace",
                description: "La reparación no tiene un código válido para seguimiento.",
            });
            return;
        }

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
            } else {
                const input = document.createElement("textarea");
                input.value = url;
                input.style.position = "fixed";
                input.style.opacity = "0";
                document.body.appendChild(input);
                input.select();
                document.execCommand("copy");
                input.remove();
            }
            toast({
                title: "Enlace copiado",
                description: "Puedes enviarlo al cliente por WhatsApp o cualquier otro canal.",
            });
        } catch {
            toast({
                variant: "destructive",
                title: "No se pudo copiar",
                description: url,
            });
        }
    };

    const handleWhatsAppTracking = async () => {
        const normalizedPhone = normalizeWhatsAppPhone(repairJob.customerPhone);
        if (!normalizedPhone.valid) {
            toast({
                variant: "destructive",
                title: "Teléfono inválido",
                description: normalizedPhone.reason || "Agrega un número de teléfono válido para enviar el enlace por WhatsApp.",
            });
            return;
        }

        // Abrimos la pestaña dentro del gesto del usuario para evitar bloqueos;
        // la navegación final ocurre después de sincronizar la ficha pública.
        const whatsappWindow = window.open("about:blank", "_blank");

        const url = await prepareTrackingLink();
        if (!url) {
            whatsappWindow?.close();
            return;
        }

        const firstName = String(repairJob.customerName || "").trim().split(/\s+/)[0] || "";
        const batchCount = Array.isArray(repairJob.batchJobIds) && repairJob.batchJobIds.length > 1
            ? repairJob.batchJobIds.length
            : 1;
        const message = batchCount > 1
            ? `Hola${firstName ? ` ${firstName}` : ""}, tu orden ${repairJob.id} (${batchCount} equipos) ya tiene seguimiento público. Consulta el estado de tus equipos aquí: ${url}`
            : `Hola${firstName ? ` ${firstName}` : ""}, tu orden ${repairJob.id} ya tiene seguimiento público. Consulta el estado de tu equipo aquí: ${url}`;
        const whatsappUrl = buildWhatsAppUrl(normalizedPhone.digits, message);
        if (!whatsappUrl) {
            whatsappWindow?.close();
            toast({
                variant: "destructive",
                title: "Teléfono inválido",
                description: "No se pudo construir un enlace de WhatsApp válido.",
            });
            return;
        }

        if (whatsappWindow) {
            whatsappWindow.opener = null;
            whatsappWindow.location.href = whatsappUrl;
        } else {
            window.location.href = whatsappUrl;
        }
    };

    const handleMarkInRepair = async () => {
        if (!firestore || !user || !repairJob.id || isUpdating) return;
        if (!ensureOnline(toast, 'Marcar equipo en reparación')) return;

        setIsUpdating(true);
        try {
            const updated = await runTransaction(firestore, async (transaction) => {
                const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', repairJob.id!);
                const jobSnap = await transaction.get(jobRef);
                if (!jobSnap.exists()) return false;
                transaction.update(jobRef, { status: 'En reparación' });
                return true;
            });

            if (!updated) {
                toast({
                    variant: "destructive",
                    title: "La reparación ya no existe",
                    description: "No se encontró el documento para actualizar el estado.",
                });
                return;
            }

            const update = { status: 'En reparación' as RepairStatus };
            updateCachedItem(repairJob.id, update);
            queryCache.patchItem(user.uid, 'repair_jobs', repairJob.id, update);
            (table.options.meta as RepairTableMeta | undefined)?.onRepairUpdated?.({
                ...repairJob,
                ...update,
            });

            const syncResult = await syncPublicRepairTracking({
                firestore,
                ownerUid: user.uid,
                profile,
                repairJob: { ...repairJob, status: 'En reparación' },
            });

            if (!syncResult.ok) {
                console.warn("[repair-status] Seguimiento pendiente:", syncResult);
            }

            toast({
                title: "Equipo en Reparación",
                description: syncResult.ok
                    ? "El cliente ya puede ver que el equipo está en reparación."
                    : "El estado se guardó. El enlace público quedó pendiente de sincronizar.",
            });
        } catch (error: any) {
            logStatusError("No se pudo marcar en reparación", error, repairJob, 'En reparación');
            toast({
                variant: "destructive",
                title: "No se pudo cambiar el estado",
                description: getStatusErrorMessage(error),
            });
        } finally {
            setIsUpdating(false);
        }
    };

    const handleMarkReady = async () => {
        if (!firestore || !user || !repairJob.id || isUpdating) return;
        if (!ensureOnline(toast, 'Marcar equipo listo')) return;

        setIsUpdating(true);
        try {
            const updated = await runTransaction(firestore, async (transaction) => {
                const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', repairJob.id!);
                const jobSnap = await transaction.get(jobRef);
                if (!jobSnap.exists()) return false;
                transaction.update(jobRef, { status: 'Listo' });
                return true;
            });

            if (!updated) {
                toast({
                    variant: "destructive",
                    title: "La reparación ya no existe",
                    description: "No se encontró el documento para actualizar el estado.",
                });
                return;
            }

            const update = { status: 'Listo' as RepairStatus };
            updateCachedItem(repairJob.id, update);
            queryCache.patchItem(user.uid, 'repair_jobs', repairJob.id, update);
            (table.options.meta as RepairTableMeta | undefined)?.onRepairUpdated?.({
                ...repairJob,
                ...update,
            });

            const syncResult = await syncPublicRepairTracking({
                firestore,
                ownerUid: user.uid,
                profile,
                repairJob: { ...repairJob, status: 'Listo' },
            });

            if (!syncResult.ok) {
                console.warn("[repair-status] Seguimiento pendiente:", syncResult);
            }

            toast({
                title: "Equipo Marcado como Listo",
                description: syncResult.ok
                    ? "El cliente ya puede pasar a retirarlo."
                    : "El estado se guardó. El enlace público quedó pendiente de sincronizar.",
            });
        } catch (error: any) {
            logStatusError("No se pudo marcar listo", error, repairJob, 'Listo');
            toast({
                variant: "destructive",
                title: "No se pudo cambiar el estado",
                description: getStatusErrorMessage(error),
            });
        } finally {
            setIsUpdating(false);
        }
    };

    const handleDeliverConfirm = async () => {
        if (!firestore || !user || !repairJob.id || isDelivering || isUpdating) return;
        if (hasPendingDebt) {
            toast({
                variant: "destructive",
                title: "Entrega Bloqueada por Deuda",
                description: `Esta reparación tiene un saldo pendiente de $${remainingBalance.toFixed(2)}. Cobra el saldo antes de entregar el equipo.`
            });
            return;
        }

        setIsDelivering(true);
        if (!ensureOnline(toast, 'Entregar equipo')) {
            setIsDelivering(false);
            return;
        }
        try {
            const committedUpdate = await runTransaction(firestore, async (transaction) => {
                const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', repairJob.id!);
                const jobSnap = await transaction.get(jobRef);
                if (!jobSnap.exists()) return null;
                const jobData = jobSnap.data() as RepairJob;

                const jobRemaining = Math.max(0, Number(jobData.estimatedCost || 0) - Number(jobData.amountPaid || 0));
                if (jobRemaining > 0.009 && !jobData.isPaid) {
                    throw new Error(`Entrega bloqueada: Saldo deudor pendiente de $${jobRemaining.toFixed(2)}.`);
                }

                const reservedParts = sanitizeReservedParts(jobData.reservedParts);
                const currentConsumed = sanitizeReservedParts(jobData.consumedParts);

                for (const part of reservedParts) {
                    if (part.isManual) continue;
                    const pRef = doc(firestore, 'users', user.uid, 'products', part.productId);
                    const pSnap = await transaction.get(pRef);
                    if (pSnap?.exists()) {
                        const pData = pSnap.data() as Product;
                        transaction.update(pSnap.ref, {
                            stockLevel: (pData.stockLevel || 0) - part.quantity,
                            reservedStock: Math.max(0, (pData.reservedStock || 0) - part.quantity)
                        });
                    }
                }

                const completionDate = new Date();
                const updateData: Partial<RepairJob> = {
                    status: 'Completado',
                    completedAt: completionDate.toISOString(),
                    warrantyEndDate: addDays(completionDate, 4).toISOString(),
                    partsConsumed: true,
                    consumedParts: [...currentConsumed, ...reservedParts],
                    reservedParts: []
                };

                transaction.update(jobRef, updateData);
                return updateData;
            });

            if (!committedUpdate) {
                toast({
                    variant: "destructive",
                    title: "La reparación ya no existe",
                    description: "No se encontró el documento para entregar la orden.",
                });
                return;
            }

            updateCachedItem(repairJob.id, committedUpdate);
            queryCache.patchItem(user.uid, 'repair_jobs', repairJob.id, committedUpdate);
            (table.options.meta as RepairTableMeta | undefined)?.onRepairUpdated?.({
                ...repairJob,
                ...committedUpdate,
            });

            const syncResult = await syncPublicRepairTracking({
                firestore,
                ownerUid: user.uid,
                profile,
                repairJob: { ...repairJob, ...committedUpdate },
            });

            if (!syncResult.ok) {
                console.warn("[repair-status] Seguimiento pendiente:", syncResult);
            }

            toast({
                title: "Equipo Entregado con Éxito",
                description: syncResult.ok
                    ? "Se ha finalizado la orden y activado la garantía."
                    : "La orden quedó entregada. El enlace público quedó pendiente de sincronizar.",
            });
            setIsDeliverDialogOpen(false);
        } catch (error: any) {
            logStatusError("No se pudo entregar la reparación", error, repairJob, 'Completado');
            toast({
                variant: "destructive",
                title: "No se pudo entregar la reparación",
                description: getStatusErrorMessage(error),
            });
        } finally {
            setIsDelivering(false);
        }
    };

    const handleDelete = async () => {
        if (!firestore || !repairJob.id || !user) return;
        if (!ensureOnline(toast, 'Eliminar reparación')) return;
        if (!deleteReason.trim()) {
            toast({ variant: 'destructive', title: 'Motivo requerido', description: 'Indica por qué se elimina la reparación.' });
            return;
        }
        const jobId = repairJob.id;
        const deletedPatch = {
            isDeleted: true,
            deletedAt: new Date().toISOString(),
            deletedBy: user.uid,
            deletionReason: deleteReason.trim(),
            updatedAt: new Date().toISOString(),
        };
        
        try {
            await runTransaction(firestore, async (transaction) => {
                const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', jobId);
                const jobSnap = await transaction.get(jobRef);
                if (!jobSnap.exists()) return;
                const data = jobSnap.data() as RepairJob;

                const reservedParts = data.reservedParts || [];
                const consumedParts = data.consumedParts || [];
                
                const productIds = Array.from(new Set([
                    ...reservedParts.map(p => p.productId),
                    ...consumedParts.map(p => p.productId)
                ])).filter(id => !id.startsWith('manual-'));

                const productSnapshots = new Map<string, DocumentSnapshot>();
                for (const pid of productIds) {
                    const productRef = doc(firestore, 'users', user.uid, 'products', pid);
                    const snap = await transaction.get(productRef);
                    productSnapshots.set(pid, snap);
                }

                for (const part of reservedParts) {
                    if (part.isManual) continue;
                    const pSnap = productSnapshots.get(part.productId);
                    if (pSnap?.exists()) {
                        const pData = pSnap.data() as Product;
                        transaction.update(pSnap.ref, { 
                            reservedStock: Math.max(0, (pData.reservedStock || 0) - part.quantity) 
                        });
                    }
                }

                for (const part of consumedParts) {
                    if (part.isManual) continue;
                    const pSnap = productSnapshots.get(part.productId);
                    if (pSnap?.exists()) {
                        const pData = pSnap.data() as Product;
                        transaction.update(pSnap.ref, { 
                            stockLevel: (pData.stockLevel || 0) + part.quantity 
                        });
                    }
                }
                
                transaction.update(jobRef, deletedPatch);
            });

            // Soft delete: conservar el documento y reflejarlo en ambas cachés.
            updateCachedItem(jobId, deletedPatch);
            queryCache.patchItem(user.uid, 'repair_jobs', jobId, deletedPatch);
            void removePublicRepairTracking(firestore, jobId);
            setDeleteReason("");

            toast({ title: "Reparación eliminada", description: "Se conserva el historial del cliente." });
        } catch (error: any) {
             toast({ title: "Error", description: "No se pudo eliminar.", variant: "destructive" });
        } finally {
            setIsDeleteDialogOpen(false);
        }
    }
    
    const hasBatch = Boolean(
        repairJob.batchId ||
        (Array.isArray(repairJob.batchJobIds) && repairJob.batchJobIds.length > 1)
    );
    const batchCountHint = Array.isArray(repairJob.batchJobIds) && repairJob.batchJobIds.length > 1
        ? repairJob.batchJobIds.length
        : undefined;

    const loadBatchJobs = async (): Promise<RepairJob[]> => {
        const tableRows = (table?.options?.data as RepairJob[] | undefined) || [];
        const byId = new Map<string, RepairJob>();

        if (repairJob.id && !repairJob.isDeleted) {
            byId.set(repairJob.id, repairJob);
        }

        const expectedIds = Array.isArray(repairJob.batchJobIds)
            ? repairJob.batchJobIds.filter((id): id is string => Boolean(id))
            : [];

        for (const row of tableRows) {
            if (!row?.id || row.isDeleted) continue;
            const matchesBatchId = Boolean(repairJob.batchId && row.batchId === repairJob.batchId);
            const matchesSiblingList = expectedIds.includes(row.id);
            if (matchesBatchId || matchesSiblingList) {
                byId.set(row.id, row);
            }
        }

        if (firestore && user) {
            const missingIds = expectedIds.filter((id) => !byId.has(id));
            if (missingIds.length > 0) {
                const snaps = await Promise.all(
                    missingIds.map((id) =>
                        getDoc(doc(firestore, 'users', user.uid, 'repair_jobs', id)).catch(() => null)
                    )
                );
                for (const snap of snaps) {
                    if (snap?.exists()) {
                        const data = { ...snap.data(), id: snap.id } as RepairJob;
                        if (!data.isDeleted) byId.set(snap.id, data);
                    }
                }
            } else if (repairJob.batchId && expectedIds.length === 0) {
                try {
                    const snap = await getDocs(
                        query(
                            collection(firestore, 'users', user.uid, 'repair_jobs'),
                            where('batchId', '==', repairJob.batchId)
                        )
                    );
                    snap.docs.forEach((d) => {
                        const data = { ...d.data(), id: d.id } as RepairJob;
                        if (!data.isDeleted) byId.set(d.id, data);
                    });
                } catch (err) {
                    console.warn('[repairs] No se pudieron consultar equipos del lote:', err);
                }
            }
        }

        return Array.from(byId.values()).sort((a, b) =>
            (a.createdAt || '').localeCompare(b.createdAt || '')
        );
    };

    const onPrintBatchCustomer = async () => {
        const batchJobs = await loadBatchJobs();
        if (batchJobs.length <= 1) {
            onPrintCustomer();
            return;
        }
        handlePrintBatchCustomerTicket(
            {
                repairJobs: batchJobs,
                businessName: profile?.businessName,
                profile,
                bcvRate,
                parallelRate,
                firestore: firestore || undefined,
                ownerUid: user?.uid,
            },
            (error) => {
                toast({ variant: "destructive", title: "Error", description: error });
            }
        );
    };

    const onPrintAll = () => {
        handlePrintAllTickets({ repairJob, businessName: profile?.businessName, profile, bcvRate, parallelRate, firestore: firestore || undefined, ownerUid: user?.uid }, (error) => {
             toast({ variant: "destructive", title: "Error", description: error })
        });
    }

    const onPrintCustomer = () => {
        handlePrintCustomerTicket({ repairJob, businessName: profile?.businessName, profile, bcvRate, parallelRate, firestore: firestore || undefined, ownerUid: user?.uid }, (error) => {
            toast({ variant: "destructive", title: "Error", description: error })
        });
    }

    const onPrintInternal = () => {
        handlePrintInternalTicket({ repairJob, businessName: profile?.businessName, profile, bcvRate, parallelRate }, (error) => {
            toast({ variant: "destructive", title: "Error", description: error })
        });
    }

    const onPrintSticker = () => {
        handlePrintStickerTicket({ repairJob, businessName: profile?.businessName, profile, bcvRate, parallelRate }, (error) => {
            toast({ variant: "destructive", title: "Error", description: error })
        });
    }

    if (repairJob.isDeleted) {
        return (
            <div className="flex flex-col items-end gap-1">
                <Badge variant="outline" className="border-destructive/30 text-[9px] font-black uppercase text-destructive">
                    Eliminada
                </Badge>
                {repairJob.deletionReason && (
                    <span
                        className="line-clamp-2 max-w-[180px] text-left text-[9px] leading-snug text-muted-foreground"
                        title={repairJob.deletionReason}
                    >
                        Motivo: {repairJob.deletionReason}
                    </span>
                )}
            </div>
        );
    }

    const lockedForEdit = isFullyPaid || repairJob.status === 'Completado';
    const showTrackingSection = profile?.showRepairQr !== false && profile?.enableRepairs !== false;

    const handleMobileSheetOpenChange = (open: boolean) => {
        setMobileSheetOpen(open);
        if (!open) setMobileSheetView('main');
    };

    return (
        <>
            <div className="flex items-center justify-end gap-1">
                {mobile ? (
                    <>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setMobileSheetView('main');
                                setMobileSheetOpen(true);
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white p-0 text-slate-600 hover:bg-slate-50"
                        >
                            <span className="sr-only">Abrir menú</span>
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>

                        <Sheet open={mobileSheetOpen} onOpenChange={handleMobileSheetOpenChange}>
                            <SheetContent
                                side="bottom"
                                className="rounded-t-2xl border-t border-slate-200 bg-white px-3.5 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))]"
                            >
                                <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-slate-200" />

                                {mobileSheetView === 'main' && (
                                    <div className="space-y-1.5">
                                        <SheetHeader className="space-y-0 border-b border-slate-100 pb-2 pr-10 text-left">
                                            <SheetTitle className="truncate text-xs font-medium text-slate-900">
                                                {repairJob.customerName || "Reparación"}
                                            </SheetTitle>
                                            <p className="font-mono text-[10px] text-slate-400">
                                                {repairJob.id || "—"}
                                            </p>
                                        </SheetHeader>

                                        <div className="space-y-0.5 pt-0.5">
                                            {!useTrackingFlow ? (
                                                <>
                                                    {!isFullyPaid &&
                                                        repairJob.status !== 'Completado' &&
                                                        repairJob.status !== 'Garantía' && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={isUpdating || isDelivering}
                                                                    onClick={() => {
                                                                        setMobileSheetOpen(false);
                                                                        handlePay();
                                                                    }}
                                                                    className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                                >
                                                                    <DollarSign className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                                    <span>Cobrar saldo (${remainingBalance.toFixed(2)})</span>
                                                                </button>
                                                                {hasBatch && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={isUpdating || isDelivering}
                                                                        onClick={() => {
                                                                            setMobileSheetOpen(false);
                                                                            void handlePayBatch();
                                                                        }}
                                                                        className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                                    >
                                                                        <DollarSign className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                                        <span>
                                                                            {batchCountHint
                                                                                ? `Cobrar lote (${batchCountHint} equipos)`
                                                                                : "Cobrar lote completo"}
                                                                        </span>
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                    {isFullyPaid &&
                                                        repairJob.status !== 'Completado' &&
                                                        repairJob.status !== 'Garantía' && (
                                                            <button
                                                                type="button"
                                                                disabled={isUpdating || isDelivering}
                                                                onClick={() => {
                                                                    setMobileSheetOpen(false);
                                                                    setIsDeliverDialogOpen(true);
                                                                }}
                                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                            >
                                                                <PackageCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                                <span>Por entregar</span>
                                                            </button>
                                                        )}
                                                </>
                                            ) : (
                                                <>
                                                    {repairJob.status === 'Listo' ? (
                                                        <button
                                                            type="button"
                                                            disabled={isUpdating || isDelivering}
                                                            onClick={() => {
                                                                setMobileSheetOpen(false);
                                                                setIsDeliverDialogOpen(true);
                                                            }}
                                                            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                        >
                                                            <PackageCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                            <span>Entregar</span>
                                                        </button>
                                                    ) : repairJob.status === 'Pendiente' ? (
                                                        <button
                                                            type="button"
                                                            disabled={isUpdating}
                                                            onClick={() => {
                                                                setMobileSheetOpen(false);
                                                                void handleMarkInRepair();
                                                            }}
                                                            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                        >
                                                            <Wrench className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                            <span>Marcar en reparación</span>
                                                        </button>
                                                    ) : null}

                                                    {hasPendingDebt &&
                                                        repairJob.status !== 'Completado' &&
                                                        repairJob.status !== 'Garantía' && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={isUpdating || isDelivering}
                                                                    onClick={() => {
                                                                        setMobileSheetOpen(false);
                                                                        handlePay();
                                                                    }}
                                                                    className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                                >
                                                                    <DollarSign className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                                    <span>Cobrar saldo (${remainingBalance.toFixed(2)})</span>
                                                                </button>
                                                                {hasBatch && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={isUpdating || isDelivering}
                                                                        onClick={() => {
                                                                            setMobileSheetOpen(false);
                                                                            void handlePayBatch();
                                                                        }}
                                                                        className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100 disabled:opacity-50"
                                                                    >
                                                                        <DollarSign className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                                        <span>
                                                                            {batchCountHint
                                                                                ? `Cobrar lote (${batchCountHint} equipos)`
                                                                                : "Cobrar lote completo"}
                                                                        </span>
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                </>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    (table.options.meta as any)?.onEditRepair?.(repairJob);
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                {lockedForEdit ? (
                                                    <>
                                                        <Eye className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                        <span>Ver detalle</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Edit className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                        <span>Editar</span>
                                                    </>
                                                )}
                                            </button>

                                            {showTrackingSection && (
                                                <button
                                                    type="button"
                                                    onClick={() => setMobileSheetView('tracking')}
                                                    className="flex h-9 w-full items-center justify-between gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                                >
                                                    <span className="flex items-center gap-2.5">
                                                        <QrCode className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                        <span>Seguimiento</span>
                                                    </span>
                                                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                                </button>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => setMobileSheetView('print')}
                                                className="flex h-9 w-full items-center justify-between gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <span className="flex items-center gap-2.5">
                                                    <Printer className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                    <span>Imprimir</span>
                                                </span>
                                                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                            </button>

                                            <div className="my-1 border-t border-slate-100" />

                                            <AdminAuthDialog
                                                actionType="deleteRepairs"
                                                onAuthorized={() => {
                                                    setMobileSheetOpen(false);
                                                    setIsDeleteDialogOpen(true);
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-rose-600 active:bg-rose-50"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                                    <span>Eliminar</span>
                                                </button>
                                            </AdminAuthDialog>
                                        </div>
                                    </div>
                                )}

                                {mobileSheetView === 'print' && (
                                    <div className="space-y-1.5">
                                        <div className="flex items-center gap-1.5 border-b border-slate-100 pb-2 pr-10">
                                            <button
                                                type="button"
                                                onClick={() => setMobileSheetView('main')}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 active:bg-slate-200/70"
                                                aria-label="Volver"
                                            >
                                                <ChevronLeft className="h-3.5 w-3.5" />
                                            </button>
                                            <SheetTitle className="text-xs font-medium text-slate-900">
                                                Imprimir tickets
                                            </SheetTitle>
                                        </div>

                                        <div className="space-y-0.5 pt-0.5">
                                            {hasBatch && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setMobileSheetOpen(false);
                                                        void onPrintBatchCustomer();
                                                    }}
                                                    className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                                >
                                                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                    <span>
                                                        {batchCountHint
                                                            ? `Nota del lote (${batchCountHint} equipos)`
                                                            : "Nota del lote (todos)"}
                                                    </span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    onPrintAll();
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <Printer className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                <span>Imprimir todo (3)</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    onPrintCustomer();
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                <span>Nota de entrega</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    onPrintInternal();
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <StickyNote className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                <span>Control interno</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    onPrintSticker();
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <Tag className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                <span>Etiqueta de equipo</span>
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {mobileSheetView === 'tracking' && (
                                    <div className="space-y-1.5">
                                        <div className="flex items-center gap-1.5 border-b border-slate-100 pb-2 pr-10">
                                            <button
                                                type="button"
                                                onClick={() => setMobileSheetView('main')}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 active:bg-slate-200/70"
                                                aria-label="Volver"
                                            >
                                                <ChevronLeft className="h-3.5 w-3.5" />
                                            </button>
                                            <SheetTitle className="text-xs font-medium text-slate-900">
                                                Seguimiento QR
                                            </SheetTitle>
                                        </div>

                                        <div className="space-y-0.5 pt-0.5">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMobileSheetOpen(false);
                                                    void handleCopyTrackingLink();
                                                }}
                                                className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                            >
                                                <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                <span>Copiar enlace</span>
                                            </button>
                                            {repairJob.customerPhone && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setMobileSheetOpen(false);
                                                        void handleWhatsAppTracking();
                                                    }}
                                                    className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-normal text-slate-700 active:bg-slate-100"
                                                >
                                                    <MessageCircle className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                    <span>Enviar por WhatsApp</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </SheetContent>
                        </Sheet>
                    </>
                ) : (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        className="h-8 w-8 p-0"
                    >
                        <span className="sr-only">Abrir menú</span>
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Acciones</DropdownMenuLabel>

                        {/* Con QR activo: Pendiente → En reparación → Listo → Entregado. */}
                        {!useTrackingFlow ? (
                            <>
                                {!isFullyPaid &&
                                    repairJob.status !== 'Completado' &&
                                    repairJob.status !== 'Garantía' && (
                                        <>
                                            <DropdownMenuItem
                                                onSelect={() => handlePay()}
                                                disabled={isUpdating || isDelivering}
                                                className="text-xs font-normal text-slate-700"
                                                title="Cobra el saldo pendiente del cliente"
                                            >
                                                <DollarSign className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                                Cobrar saldo (${remainingBalance.toFixed(2)})
                                            </DropdownMenuItem>
                                            {hasBatch && (
                                                <DropdownMenuItem
                                                    onSelect={() => {
                                                        void handlePayBatch();
                                                    }}
                                                    disabled={isUpdating || isDelivering}
                                                    className="text-xs font-normal text-slate-700"
                                                    title="Cobra juntos todos los equipos con saldo de este lote"
                                                >
                                                    <DollarSign className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                                    {batchCountHint
                                                        ? `Cobrar lote (${batchCountHint} equipos)`
                                                        : "Cobrar lote completo"}
                                                </DropdownMenuItem>
                                            )}
                                        </>
                                    )}
                                {isFullyPaid &&
                                    repairJob.status !== 'Completado' &&
                                    repairJob.status !== 'Garantía' && (
                                        <DropdownMenuItem
                                            onSelect={() => setIsDeliverDialogOpen(true)}
                                            disabled={isUpdating || isDelivering}
                                            className="text-xs font-normal text-slate-700"
                                        >
                                            <PackageCheck className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                            Por entregar
                                        </DropdownMenuItem>
                                    )}
                            </>
                        ) : (
                            <>
                                {repairJob.status === 'Listo' ? (
                                    <DropdownMenuItem
                                        onSelect={() => setIsDeliverDialogOpen(true)}
                                        disabled={isUpdating || isDelivering}
                                        className="text-xs font-normal text-slate-700"
                                    >
                                        <PackageCheck className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                        Entregar
                                    </DropdownMenuItem>
                                ) : repairJob.status === 'Pendiente' ? (
                                    <DropdownMenuItem
                                        onSelect={() => void handleMarkInRepair()}
                                        disabled={isUpdating}
                                        className="text-xs font-normal text-slate-700"
                                    >
                                        <Wrench className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                        Marcar en reparación
                                    </DropdownMenuItem>
                                ) : null}

                                {hasPendingDebt &&
                                    repairJob.status !== 'Completado' &&
                                    repairJob.status !== 'Garantía' && (
                                        <>
                                            <DropdownMenuItem
                                                onSelect={() => handlePay()}
                                                disabled={isUpdating || isDelivering}
                                                className="text-xs font-normal text-slate-700"
                                                title="Cobra el saldo pendiente del cliente"
                                            >
                                                <DollarSign className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                                Cobrar saldo (${remainingBalance.toFixed(2)})
                                            </DropdownMenuItem>
                                            {hasBatch && (
                                                <DropdownMenuItem
                                                    onSelect={() => {
                                                        void handlePayBatch();
                                                    }}
                                                    disabled={isUpdating || isDelivering}
                                                    className="text-xs font-normal text-slate-700"
                                                    title="Cobra juntos todos los equipos con saldo de este lote"
                                                >
                                                    <DollarSign className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                                    {batchCountHint
                                                        ? `Cobrar lote (${batchCountHint} equipos)`
                                                        : "Cobrar lote completo"}
                                                </DropdownMenuItem>
                                            )}
                                        </>
                                    )}
                            </>
                        )}

                        {/* Regla B: pagada o entregada no se edita; sólo un reembolso la libera. */}
                        {/* Pagada o entregada: se puede VER (solo lectura), no editar. */}
                        {(() => {
                            const lockedForEdit = isFullyPaid || repairJob.status === 'Completado';
                            return lockedForEdit ? (
                                <DropdownMenuItem
                                    onSelect={() => (table.options.meta as any)?.onEditRepair?.(repairJob)}
                                    title="Ver el detalle (solo lectura)"
                                    className="text-xs font-normal text-slate-700"
                                >
                                    <Eye className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Ver
                                </DropdownMenuItem>
                            ) : (
                                <DropdownMenuItem
                                    onSelect={() => (table.options.meta as any)?.onEditRepair?.(repairJob)}
                                    className="text-xs font-normal text-slate-700"
                                >
                                    <Edit className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Editar
                                </DropdownMenuItem>
                            );
                        })()}

                        <DropdownMenuSeparator />

                        {showTrackingSection && (
                            <DropdownMenuSub>
                                <DropdownMenuSubTrigger className="text-xs font-normal text-slate-700">
                                    <QrCode className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Seguimiento
                                </DropdownMenuSubTrigger>
                                <DropdownMenuSubContent>
                                    <DropdownMenuItem
                                        className="text-xs font-normal text-slate-700"
                                        onSelect={(event) => {
                                            event.preventDefault();
                                            void handleCopyTrackingLink();
                                        }}
                                    >
                                        <Link2 className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                        Copiar enlace
                                    </DropdownMenuItem>
                                    {repairJob.customerPhone && (
                                        <DropdownMenuItem
                                            className="text-xs font-normal text-slate-700"
                                            onSelect={(event) => {
                                                event.preventDefault();
                                                void handleWhatsAppTracking();
                                            }}
                                        >
                                            <MessageCircle className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                            Enviar por WhatsApp
                                        </DropdownMenuItem>
                                    )}
                                </DropdownMenuSubContent>
                            </DropdownMenuSub>
                        )}

                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger className="text-xs font-normal text-slate-700">
                                <Printer className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                Imprimir
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                                {hasBatch && (
                                    <>
                                        <DropdownMenuItem
                                            onSelect={() => {
                                                void onPrintBatchCustomer();
                                            }}
                                            className="text-xs font-normal text-slate-700"
                                        >
                                            <FileText className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                            {batchCountHint
                                                ? `Nota del lote (${batchCountHint} equipos)`
                                                : "Nota del lote (todos)"}
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                    </>
                                )}
                                <DropdownMenuItem className="text-xs font-normal text-slate-700" onSelect={() => onPrintAll()}>
                                    <Printer className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Imprimir todo (3)
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-xs font-normal text-slate-700" onSelect={() => onPrintCustomer()}>
                                    <FileText className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Nota de entrega
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-xs font-normal text-slate-700" onSelect={() => onPrintInternal()}>
                                    <StickyNote className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Control interno
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-xs font-normal text-slate-700" onSelect={() => onPrintSticker()}>
                                    <Tag className="mr-2 h-3.5 w-3.5 text-slate-500" />
                                    Etiqueta de equipo
                                </DropdownMenuItem>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>

                        <DropdownMenuSeparator />
                        <AdminAuthDialog actionType="deleteRepairs" onAuthorized={() => setIsDeleteDialogOpen(true)}>
                            <DropdownMenuItem className="text-xs font-normal text-rose-600 focus:text-rose-700" onSelect={(e) => { e.preventDefault(); }}>
                                <Trash2 className="mr-2 h-3.5 w-3.5" />
                                Eliminar
                            </DropdownMenuItem>
                        </AdminAuthDialog>
                    </DropdownMenuContent>
                </DropdownMenu>
                )}
            </div>

            {/* Modal de confirmación de entrega segura */}
            <AlertDialog open={isDeliverDialogOpen} onOpenChange={setIsDeliverDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2 text-green-700">
                            <CheckCircle className="w-5 h-5 text-green-600" />
                            ¿Entregar equipo al cliente?
                        </AlertDialogTitle>
                        <p className="text-sm text-muted-foreground">
                            Esta orden se encuentra <strong>totalmente saldada</strong> ($0.00 de deuda). Al confirmar la entrega:
                        </p>
                        <ul className="text-xs space-y-1 list-disc pl-5 text-muted-foreground pt-1">
                            <li>El estado pasará a <strong>ENTREGADO (Completado)</strong>.</li>
                            <li>Se descontarán definitivamente los repuestos utilizados del inventario.</li>
                            <li>Se activará la garantía de entrega para el cliente.</li>
                        </ul>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDelivering}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDeliverConfirm} disabled={isDelivering} className="bg-green-600 hover:bg-[#008f39] text-white font-bold">
                            {isDelivering ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                            Confirmar Entrega
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={isDeleteDialogOpen} onOpenChange={(open) => {
                setIsDeleteDialogOpen(open);
                if (!open) setDeleteReason("");
            }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                    <AlertDialogTitle>¿Eliminar este trabajo?</AlertDialogTitle>
                    </AlertDialogHeader>
                    <div className="space-y-2 py-2">
                        <p className="text-[10px] font-black uppercase text-muted-foreground">
                            Motivo de la eliminación
                        </p>
                        <Input
                            value={deleteReason}
                            onChange={(event) => setDeleteReason(event.target.value)}
                            placeholder="Ej: el cliente canceló, orden duplicada..."
                            maxLength={160}
                            autoFocus
                        />
                        <p className="text-[10px] text-muted-foreground">
                            La reparación quedará tachada y conservará los datos del cliente.
                        </p>
                    </div>
                    <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} disabled={!deleteReason.trim()} className="bg-destructive">Eliminar</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}

export const StatusCell = ({ repairJob, table }: { repairJob: RepairJob, table: any }) => {
    const { toast } = useToast();
    const { firestore, user } = useFirebase();
    const { updateCachedItem, profile } = useDashboardStore();
    const [isUpdating, setIsUpdating] = useState(false);

    const estimatedCost = Number(repairJob.estimatedCost || 0);
    const amountPaid = Number(repairJob.amountPaid || 0);
    const remainingBalance = Math.max(0, estimatedCost - amountPaid);
    const isFullyPaid = repairJob.isPaid === true || remainingBalance <= 0.009;
    const hasPendingDebt = !isFullyPaid && remainingBalance > 0.009;

    const handleStatusChange = async (newStatus: RepairStatus) => {
        if (!firestore || !user || !repairJob.id || repairJob.status === 'Completado' || isUpdating) return;

        // Sólo la entrega exige el pago completo. El avance del taller es independiente.
        if (newStatus === 'Completado' && hasPendingDebt) {
            toast({
                variant: "destructive",
                title: "Entrega bloqueada por deuda",
                description: `Esta reparación tiene un saldo pendiente de $${remainingBalance.toFixed(2)}. Cobra el saldo completo antes de entregarla.`
            });
            return;
        }
        
        setIsUpdating(true);
        if (!ensureOnline(toast, 'Actualizar estado de reparación')) {
            setIsUpdating(false);
            return;
        }
        try {
            const committedUpdate = await runTransaction(firestore, async (transaction) => {
                const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', repairJob.id!);
                const jobSnap = await transaction.get(jobRef);
                if (!jobSnap.exists()) return null;
                const jobData = jobSnap.data() as RepairJob;

                // Verificación atómica en base de datos: sólo "Completado"
                // exige que el saldo esté cubierto.
                if (newStatus === 'Completado') {
                    const dbEstimated = Number(jobData.estimatedCost || 0);
                    const dbPaid = Number(jobData.amountPaid || 0);
                    const dbRemaining = Math.max(0, dbEstimated - dbPaid);
                    if (dbRemaining > 0.009 && !jobData.isPaid) {
                        throw new Error(`Saldo pendiente de $${dbRemaining.toFixed(2)}: no se puede entregar sin cobrar el total.`);
                    }
                }

                const reservedParts = sanitizeReservedParts(jobData.reservedParts);
                const currentConsumed = sanitizeReservedParts(jobData.consumedParts);

                const productSnapshots = new Map<string, DocumentSnapshot>();
                if (newStatus === 'Completado') {
                    for (const part of reservedParts) {
                        if (part.isManual) continue;
                        const pRef = doc(firestore, 'users', user.uid, 'products', part.productId);
                        productSnapshots.set(part.productId, await transaction.get(pRef));
                    }
                }

                const updateData: Partial<RepairJob> = { status: newStatus };

                if (newStatus === 'Completado') {
                    for (const part of reservedParts) {
                        if (part.isManual) continue;
                        const pSnap = productSnapshots.get(part.productId);
                        if (pSnap?.exists()) {
                            const pData = pSnap.data() as Product;
                            transaction.update(pSnap.ref, {
                                stockLevel: (pData.stockLevel || 0) - part.quantity,
                                reservedStock: Math.max(0, (pData.reservedStock || 0) - part.quantity)
                            });
                        }
                    }
                    
                    const completionDate = new Date();
                    updateData.completedAt = completionDate.toISOString();
                    updateData.warrantyEndDate = addDays(completionDate, 4).toISOString();
                    updateData.partsConsumed = true;
                    updateData.consumedParts = [...currentConsumed, ...reservedParts];
                    updateData.reservedParts = [];
                }

                transaction.update(jobRef, updateData);
                return updateData;
            });

            if (!committedUpdate) {
                toast({
                    variant: "destructive",
                    title: "La reparación ya no existe",
                    description: "No se encontró el documento para actualizar el estado.",
                });
                return;
            }

            updateCachedItem(repairJob.id!, committedUpdate);
            queryCache.patchItem(user.uid, 'repair_jobs', repairJob.id!, committedUpdate);
            (table.options.meta as RepairTableMeta | undefined)?.onRepairUpdated?.({
                ...repairJob,
                ...committedUpdate,
            });

            const syncResult = await syncPublicRepairTracking({
                firestore,
                ownerUid: user.uid,
                profile,
                repairJob: { ...repairJob, ...committedUpdate },
            });

            if (!syncResult.ok) {
                console.warn("[repair-status] Seguimiento pendiente:", syncResult);
            }

            toast({
                title:
                    newStatus === 'Completado'
                        ? 'Equipo Entregado y Finalizado'
                        : newStatus === 'Listo'
                            ? 'Equipo listo para retirar'
                            : newStatus === 'En reparación'
                                ? 'Equipo en Reparación'
                                : 'Estado Actualizado',
                description: syncResult.ok
                    ? undefined
                    : 'El estado se guardó. El enlace público quedó pendiente de sincronizar.',
            });
        } catch (e: any) {
            logStatusError("No se pudo actualizar el estado", e, repairJob, newStatus);
            toast({
                variant: "destructive",
                title: "No se pudo cambiar el estado",
                description: getStatusErrorMessage(e),
            });
        } finally {
            setIsUpdating(false);
        }
    }

    const status: RepairStatus = repairJob.status;

    // Estilo minimalista limpio en una sola pieza (Apple / Vercel)
    if (repairJob.isDeleted) {
        return (
            <span className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-400 line-through whitespace-nowrap">
                Eliminada
            </span>
        );
    }

    if (status === 'Completado') {
        return (
            <span
                className="inline-flex h-7 items-center rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs whitespace-nowrap"
                title="Pagado y entregado al cliente"
            >
                Entregado
            </span>
        );
    }

    if (status === 'Garantía') {
        return (
            <span
                className="inline-flex h-7 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 shadow-2xs whitespace-nowrap"
                title="Orden en garantía"
            >
                Garantía
            </span>
        );
    }

    // Sin QR activo se conserva el flujo anterior: pagado → Por entregar → Entregado.
    if (profile?.showRepairQr === false) {
        if (isFullyPaid) {
            return (
                <button
                    type="button"
                    onClick={() => handleStatusChange('Completado')}
                    disabled={isUpdating}
                    title="Marcar como entregado"
                    aria-label="Por entregar"
                    className="inline-flex h-7 items-center justify-center gap-1.5 rounded-lg border border-blue-600 bg-blue-600 px-2.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                >
                    <span>Por entregar</span>
                    <span aria-hidden="true" className="h-3.5 w-[1.5px] shrink-0 rounded-full bg-white/45" />
                    {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                        <PackageCheck className="h-3.5 w-3.5 shrink-0" />
                    )}
                </button>
            );
        }

        return (
            <span
                className="inline-flex h-7 items-center rounded-lg border border-rose-200/90 bg-rose-50/80 px-2.5 text-xs font-semibold text-rose-700 shadow-2xs whitespace-nowrap"
                title="Saldo deudor pendiente de cobro"
            >
                Deudor
            </span>
        );
    }

    if (status === 'Listo') {
        return (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-emerald-300/90 bg-emerald-50 text-xs font-semibold text-emerald-700 shadow-2xs">
                <span className="inline-flex h-7 items-center px-2.5 whitespace-nowrap">
                    Listo
                </span>
                <span aria-hidden="true" className="h-4 w-[1.5px] shrink-0 rounded-full bg-emerald-400/80" />
                <button
                    type="button"
                    onClick={() => handleStatusChange('Completado')}
                    disabled={isUpdating}
                    title={hasPendingDebt ? "Hay saldo pendiente; se solicitará cobrarlo antes de entregar" : "Entregar equipo al cliente"}
                    aria-label="Entregar equipo"
                    className="inline-flex h-7 items-center justify-center px-2.5 text-emerald-700 transition-colors hover:bg-emerald-100/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                        <PackageCheck className="h-3.5 w-3.5 shrink-0" />
                    )}
                </button>
            </div>
        );
    }

    if (status === 'Pendiente') {
        return (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-amber-300/90 bg-amber-50 text-xs font-semibold text-amber-800 shadow-2xs">
                <span
                    className="inline-flex h-7 items-center px-2.5 whitespace-nowrap"
                    title="Equipo recibido en el taller"
                >
                    En taller
                </span>
                <span aria-hidden="true" className="h-4 w-[1.5px] shrink-0 rounded-full bg-amber-400/85" />
                <button
                    type="button"
                    onClick={() => handleStatusChange('En reparación')}
                    disabled={isUpdating}
                    title="Marcar el equipo en reparación"
                    aria-label="Marcar en reparación"
                    className="inline-flex h-7 items-center justify-center px-2.5 text-amber-800 transition-colors hover:bg-amber-100/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                        <Wrench className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                    )}
                </button>
            </div>
        );
    }

    if (status === 'En reparación' || status === 'Pagado') {
        return (
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-blue-300/90 bg-blue-50 text-xs font-semibold text-blue-700 shadow-2xs">
                <span
                    className="inline-flex h-7 items-center px-2.5 whitespace-nowrap"
                    title="Equipo en proceso de reparación"
                >
                    En reparación
                </span>
                <span aria-hidden="true" className="h-4 w-[1.5px] shrink-0 rounded-full bg-blue-400/80" />
                <button
                    type="button"
                    onClick={() => handleStatusChange('Listo')}
                    disabled={isUpdating}
                    title="Marcar el equipo como listo para retirar"
                    aria-label="Marcar Listo"
                    className="inline-flex h-7 items-center justify-center px-2.5 text-blue-700 transition-colors hover:bg-blue-100/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isUpdating ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                    )}
                </button>
            </div>
        );
    }

    return (
        <span
            className="inline-flex h-7 items-center rounded-lg border border-amber-300/90 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 shadow-2xs whitespace-nowrap"
            title="Equipo recibido en el taller"
        >
            En taller
        </span>
    );
}

export const columns: ColumnDef<RepairJob>[] = [
  {
    id: "select",
    meta: { className: "w-9 pr-0" },
    header: () => <span className="sr-only">Seleccionar</span>,
    cell: ({ row, table }) => {
      const job = row.original;
      if (!isRepairPayable(job) || !job.id) return null;
      const meta = table.options.meta as {
        selectedRepairIds?: string[];
        onToggleRepairSelect?: (id: string) => void;
      } | undefined;
      if (!meta?.onToggleRepairSelect) return null;
      const checked = Boolean(meta.selectedRepairIds?.includes(job.id));
      return (
        <div className="flex items-center justify-center">
          <Checkbox
            checked={checked}
            onCheckedChange={() => meta.onToggleRepairSelect?.(job.id!)}
            aria-label={`Seleccionar orden ${job.id} para cobro múltiple`}
            className="h-4 w-4 rounded border-slate-300 data-[state=checked]:border-blue-600 data-[state=checked]:bg-blue-600"
          />
        </div>
      );
    },
  },
  {
    accessorKey: "createdAt",
    meta: { className: "whitespace-nowrap" },
    header: () => <span className="whitespace-nowrap">Ingreso</span>,
    cell: ({ row }) => {
      const raw = row.original.createdAt;
      if (!raw) return <span className="text-[11px] text-slate-400">—</span>;
      try {
        const parsed = parseISO(raw);
        if (Number.isNaN(parsed.getTime())) return <span className="text-[11px] text-slate-400">—</span>;
        return (
          <div
            className="flex flex-col leading-tight tabular-nums whitespace-nowrap"
            title={`Ingreso: ${format(parsed, "dd/MM/yyyy · hh:mm a", { locale: es })}`}
          >
            <span className="text-[11px] font-medium text-slate-700">
              {format(parsed, "dd/MM/yy", { locale: es })}
            </span>
            <span className="text-[10px] text-slate-400">
              {format(parsed, "hh:mm a", { locale: es })}
            </span>
          </div>
        );
      } catch {
        return <span className="text-[11px] text-slate-400">—</span>;
      }
    },
  },
  {
    accessorKey: "id",
    meta: { className: "whitespace-nowrap" },
    header: "ID",
    cell: ({ row }) => {
      const batchCount = Array.isArray(row.original.batchJobIds) && row.original.batchJobIds.length > 1
        ? row.original.batchJobIds.length
        : 0;
      return (
        <div className="flex flex-col leading-tight whitespace-nowrap">
          <span className="font-mono text-[10px] text-muted-foreground">{row.original.id}</span>
          {batchCount > 1 && (
            <span className="mt-0.5 inline-flex w-fit items-center rounded bg-blue-50 px-1 py-px text-[9px] font-semibold text-blue-700 border border-blue-200/70">
              Lote · {batchCount}
            </span>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: "customerName",
    header: ({ column }) => (
      <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
        Cliente
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => <div className="font-medium text-xs">{row.getValue("customerName")}</div>
  },
  {
    accessorKey: "device",
    header: "Dispositivo",
    cell: ({ row }) => (
      <span className="uppercase text-xs">
        {[row.original.deviceMake, row.original.deviceModel].filter(Boolean).join(" ").trim()}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Estado",
    cell: ({ row, table }) => <StatusCell repairJob={row.original} table={table} />,
  },
  {
    id: "timer",
    meta: { className: "hidden xl:table-cell text-center" },
    header: () => <div className="text-center">Duración</div>,
    cell: ({ row }) => (
        <ServiceTimer 
            createdAt={row.original.createdAt} 
            completedAt={row.original.completedAt} 
            status={row.original.status} 
        />
    )
  },
  {
    accessorKey: "estimatedCost",
    header: () => <div className="text-right">Total</div>,
    cell: function Cell({ row }) {
      const { format, getSymbol } = useCurrency();
      const estimated = Number(row.original.estimatedCost || 0);
      const amountPaid = Number(row.original.amountPaid || 0);
      const remaining = Math.max(0, estimated - amountPaid);
      const hasDebt = !row.original.isDeleted && remaining > 0.009 && !row.original.isPaid;

      return (
        <div
          className={cn(
            "text-right text-xs tabular-nums whitespace-nowrap",
            hasDebt ? "text-rose-700 font-bold" : "text-slate-900 font-semibold"
          )}
        >
          {getSymbol()}{format(estimated)}
        </div>
      );
    },
  },
   {
    accessorKey: "amountPaid",
    meta: { className: "hidden xl:table-cell text-right" },
    header: () => <div className="text-right">Pagado</div>,
    cell: function Cell({ row }) {
      const { format, getSymbol } = useCurrency();
      const estimated = Number(row.original.estimatedCost || 0);
      const amountPaid = Number(row.original.amountPaid || 0);
      const remaining = Math.max(0, estimated - amountPaid);
      const hasDebt = !row.original.isDeleted && remaining > 0.009 && !row.original.isPaid;

      return (
        <div
          className={cn(
            "text-right text-xs tabular-nums whitespace-nowrap",
            amountPaid <= 0
              ? "text-slate-400 font-medium"
              : hasDebt
                ? "text-amber-700 font-semibold"
                : "text-blue-700 font-semibold"
          )}
        >
          {getSymbol()}{format(amountPaid)}
        </div>
      );
    },
  },
  {
    id: "remainingBalance",
    header: () => <div className="text-right">Saldo Deudor</div>,
    cell: function Cell({ row }) {
      const { format, getSymbol } = useCurrency();
      const estimated = Number(row.original.estimatedCost || 0);
      const amountPaid = Number(row.original.amountPaid || 0);
      const remaining = Math.max(0, estimated - amountPaid);
      const hasDebt = remaining > 0.009 && !row.original.isPaid;

      if (!hasDebt) {
        return (
          <div className="text-right">
            <span className="inline-flex items-center rounded-md border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
              $0.00 Al día
            </span>
          </div>
        );
      }

      return (
        <div className="text-right flex items-center justify-end gap-1">
          <Lock className="w-3 h-3 text-rose-600 shrink-0" />
          <span className="text-rose-600 font-semibold text-xs tabular-nums whitespace-nowrap">
            {getSymbol()}{format(remaining)}
          </span>
        </div>
      );
    },
  },
  {
    id: "actions",
    cell: ({ row, table }) => <ActionsCell repairJob={row.original} table={table} />,
  },
]
