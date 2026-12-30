"use client";

import { cleanObject } from "@/lib/json-guard";
import type { CartItem, Payment, Product, Sale, RepairJob, ReservedPart, RepairPaymentAllocation } from "@/lib/types";
import { Button } from "../ui/button";
import { Trash2, TicketPercent, Gift, ParkingSquare, UserPlus, UserX, UserCheck, User, Search, BadgePercent, Tag, ShoppingCart, ArrowRight, ArrowLeft, ShieldAlert, Plus, Minus, MoreVertical } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import dynamic from "next/dynamic";
import { useState, useMemo, useEffect } from "react";
import { useCurrency } from "@/hooks/use-currency";
import { ScrollArea } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { useFirebase, useDoc, useMemoFirebase, useCollection } from "@/firebase";
import { doc, writeBatch, runTransaction, collection, query, orderBy, increment, serverTimestamp, getDocs, where, limit } from "firebase/firestore";
import { canOperatorPerform, getEffectivePlanLimits, OWNER_OPERATOR_ID } from "@/lib/cashiers";
import { fetchDocsByIds } from '@/lib/firestore/fetch-by-ids';
import { dailyRef, monthlyRef, saleStatsWrites } from '@/lib/firestore/rollups';
import { queryCache, type WithId } from '@/lib/firestore/query-cache';
import { invalidateStatsRange } from '@/lib/firestore/stats-range';
import { useToast } from "@/hooks/use-toast";
import { format } from 'date-fns';
import { cn } from "@/lib/utils";
import { Badge } from "../ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";

const CheckoutDialog = dynamic(
    () => import("./checkout-dialog").then((m) => m.CheckoutDialog),
    { ssr: false }
);
const HoldSaleDialog = dynamic(
    () => import("./hold-sale-dialog").then((m) => m.HoldSaleDialog),
    { ssr: false }
);
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { enqueueOfflineOperation } from "@/lib/offline-sync-manager";
import { SmoothCollapse } from "@/components/ui/smooth-collapse";
import { syncPublicRepairTracking } from "@/lib/repair-tracking";
import {
  computeCascadeRepairAllocations,
  validateRepairAllocations,
  type RepairAllocationCandidate,
} from "@/lib/repair-payment-allocations";

const SALE_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function randomSaleSuffix(length = 6): string {
    if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
        const bytes = new Uint8Array(length);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => SALE_ID_ALPHABET[b % SALE_ID_ALPHABET.length]).join("");
    }
    let out = "";
    for (let i = 0; i < length; i++) {
        out += SALE_ID_ALPHABET[Math.floor(Math.random() * SALE_ID_ALPHABET.length)];
    }
    return out;
}

function generateSaleId() {
    const date = new Date();
    const timePart = Date.now().toString(36).slice(-3).toUpperCase();
    return `S-${format(date, "yyMMdd")}-${timePart}${randomSaleSuffix(5)}`;
}

function CustomerDialog({ onSave, currentName, currentID }: { onSave: (name: string, id: string) => void, currentName: string, currentID: string }) {
    const { firestore, user } = useFirebase();
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(currentName);
    const [id, setId] = useState(currentID);
    const [foundCustomer, setFoundCustomer] = useState<string | null>(null);
    const { toast } = useToast();

    useEffect(() => {
        if (open) {
            setName(currentName);
            setId(currentID);
            setFoundCustomer(null);
        }
    }, [open, currentName, currentID]);

    useEffect(() => {
        if (!id || id.length < 5 || !firestore || !user || !open) {
            setFoundCustomer(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const q = query(
                    collection(firestore, 'users', user.uid, 'sale_transactions'),
                    where('customerID', '==', id.toUpperCase().trim()),
                    limit(1)
                );
                const snap = await getDocs(q);
                if (!snap.empty) {
                    const data = snap.docs[0].data();
                    if (data?.customerName) {
                        setFoundCustomer(data.customerName);
                    }
                }
            } catch (e) {}
        }, 400);
        return () => clearTimeout(timer);
    }, [id, firestore, user, open]);

    const handleApplyCustomerData = () => {
        if (foundCustomer) {
            setName(foundCustomer);
            toast({ title: "Datos cargados", description: `Se aplicó el nombre guardado para el ID ${id}` });
        }
    };

    const handleSave = () => {
        onSave(name.trim(), id.trim());
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button 
                    variant="outline" 
                    size="sm" 
                    className={cn(
                        "h-8 shrink-0 whitespace-nowrap text-xs font-medium flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 px-2.5 transition-all duration-150 active:scale-[0.98] shadow-2xs", 
                        (currentName || currentID) ? "text-emerald-700 border-emerald-300 bg-emerald-50 hover:bg-emerald-100" : "text-slate-700"
                    )}
                >
                    {(currentName || currentID) ? <UserCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <UserPlus className="w-3.5 h-3.5 shrink-0 text-slate-500" />}
                    <span>{(currentName || currentID) ? "Cliente Asignado" : "Asignar Cliente"}</span>
                </Button>
            </DialogTrigger>
            <DialogContent className="w-[calc(100%-1.5rem)] max-w-[400px] p-0 sm:p-0 gap-0 overflow-hidden rounded-2xl bg-white border border-slate-200 text-slate-900 shadow-2xl">
                <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 bg-white">
                    <DialogHeader className="space-y-0.5 pr-10 text-left">
                        <DialogTitle className="text-sm sm:text-[15px] font-semibold text-slate-900">
                            Datos del Cliente
                        </DialogTitle>
                        <DialogDescription className="text-slate-500 text-[11px] font-normal">
                            Aparecerán en la nota de venta y el comprobante.
                        </DialogDescription>
                    </DialogHeader>
                </div>
                <div className="px-4 py-3.5 sm:px-5 space-y-3 bg-white">
                    <div className="space-y-1">
                        <Label className="text-xs font-medium text-slate-600">Cédula / RIF</Label>
                        <Input 
                            name="mm-customer-id"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={id} 
                            onChange={(e) => setId(e.target.value)} 
                            placeholder="Ej: V-12345678" 
                            className="h-10 sm:h-9 font-mono text-xs rounded-lg bg-white border-slate-200 text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus-visible:border-blue-500" 
                        />
                    </div>

                    <SmoothCollapse open={Boolean(foundCustomer && name.toUpperCase() !== foundCustomer.toUpperCase())}>
                        <Button 
                            type="button" 
                            variant="ghost" 
                            size="sm" 
                            className="h-8 text-xs text-emerald-700 bg-emerald-50 hover:bg-emerald-100 flex items-center gap-1.5 font-medium w-full border border-emerald-200 rounded-lg"
                            onClick={handleApplyCustomerData}
                        >
                            <Search className="w-3.5 h-3.5" />
                            Cargar: {foundCustomer}
                        </Button>
                    </SmoothCollapse>

                    <div className="space-y-1">
                        <Label className="text-xs font-medium text-slate-600">Nombre y Apellido</Label>
                        <Input 
                            name="mm-customer-name"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={name} 
                            onChange={(e) => setName(e.target.value)} 
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && (id.trim() || name.trim())) handleSave();
                            }}
                            placeholder="Ej: Juan Pérez" 
                            className="h-10 sm:h-9 text-xs rounded-lg bg-white border-slate-200 text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus-visible:border-blue-500" 
                        />
                    </div>
                </div>
                <div className="px-4 py-3 sm:px-5 border-t border-slate-100 bg-white">
                    <Button onClick={handleSave} className="w-full h-10 rounded-xl text-xs sm:text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white shadow-2xs" disabled={!id.trim() && !name.trim()}>
                        Guardar Datos
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

function PreCheckoutCustomerDialog({
    open,
    onOpenChange,
    onContinueGeneral,
    onAssignAndContinue,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onContinueGeneral: () => void;
    onAssignAndContinue: (name: string, id: string) => void;
}) {
    const { firestore, user } = useFirebase();
    const { toast } = useToast();
    const [mode, setMode] = useState<'ask' | 'assign'>('ask');
    const [name, setName] = useState("");
    const [id, setId] = useState("");
    const [foundCustomer, setFoundCustomer] = useState<string | null>(null);

    useEffect(() => {
        if (open) {
            setMode('ask');
            setName("");
            setId("");
            setFoundCustomer(null);
        }
    }, [open]);

    useEffect(() => {
        if (!id || id.length < 5 || !firestore || !user || !open || mode !== 'assign') {
            setFoundCustomer(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const q = query(
                    collection(firestore, 'users', user.uid, 'sale_transactions'),
                    where('customerID', '==', id.toUpperCase().trim()),
                    limit(1)
                );
                const snap = await getDocs(q);
                if (!snap.empty) {
                    const data = snap.docs[0].data();
                    if (data?.customerName) {
                        setFoundCustomer(data.customerName);
                    }
                }
            } catch (e) {}
        }, 400);
        return () => clearTimeout(timer);
    }, [id, firestore, user, open, mode]);

    const handleApplyCustomerData = () => {
        if (foundCustomer) {
            setName(foundCustomer);
            toast({ title: "Datos cargados", description: `Se aplicó el nombre guardado para el ID ${id}` });
        }
    };

    const handleSaveAndPay = () => {
        if (!id.trim() && !name.trim()) return;
        onAssignAndContinue(name.trim(), id.trim());
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100%-1.5rem)] max-w-[390px] p-0 sm:p-0 gap-0 overflow-hidden rounded-2xl bg-white border border-slate-200 text-slate-900 shadow-2xl">
                <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 bg-white">
                    <DialogHeader className="space-y-0 pr-10 text-left">
                        <DialogTitle className="text-sm sm:text-[15px] font-semibold text-slate-900">
                            {mode === 'ask' ? '¿Asignar cliente?' : 'Asignar cliente'}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            {mode === 'ask'
                                ? 'Elige si continuar como cliente general o asignar datos del cliente antes de pagar.'
                                : 'Ingresa la cédula o nombre del cliente antes de continuar al cobro.'}
                        </DialogDescription>
                    </DialogHeader>
                </div>

                {mode === 'ask' ? (
                    <div className="px-4 py-4 sm:px-5 space-y-3 bg-white">
                        <p className="text-xs leading-relaxed text-slate-500">
                            No has asignado un cliente a esta venta. Puedes continuar como <span className="font-medium text-slate-700">Cliente General</span> o registrar sus datos antes de cobrar.
                        </p>

                        <div className="flex flex-col gap-2 pt-0.5">
                            <Button
                                type="button"
                                onClick={() => setMode('assign')}
                                className="w-full h-10 rounded-xl text-xs sm:text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white shadow-2xs flex items-center justify-center gap-2"
                            >
                                <UserPlus className="w-4 h-4" />
                                <span>Asignar cliente</span>
                            </Button>

                            <Button
                                type="button"
                                variant="outline"
                                onClick={onContinueGeneral}
                                className="w-full h-10 rounded-xl text-xs sm:text-sm font-medium border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center justify-center gap-2"
                            >
                                <User className="w-4 h-4 text-slate-500" />
                                <span>Continuar como Cliente General</span>
                                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                            </Button>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="px-4 py-3.5 sm:px-5 space-y-3 bg-white">
                            <div className="space-y-1">
                                <Label className="text-xs font-medium text-slate-600">Cédula / RIF</Label>
                                <Input
                                    name="mm-precheckout-customer-id"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    autoFocus
                                    value={id}
                                    onChange={(e) => setId(e.target.value)}
                                    placeholder="Ej: V-12345678"
                                    className="h-10 sm:h-9 font-mono text-xs rounded-lg bg-white border-slate-200 text-slate-900 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus-visible:border-blue-500"
                                />
                            </div>

                            <SmoothCollapse open={Boolean(foundCustomer && name.toUpperCase() !== foundCustomer.toUpperCase())}>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-xs text-emerald-700 bg-emerald-50 hover:bg-emerald-100 flex items-center gap-1.5 font-medium w-full border border-emerald-200 rounded-lg"
                                    onClick={handleApplyCustomerData}
                                >
                                    <Search className="w-3.5 h-3.5" />
                                    Cargar: {foundCustomer}
                                </Button>
                            </SmoothCollapse>

                            <div className="space-y-1">
                                <Label className="text-xs font-medium text-slate-600">Nombre y Apellido</Label>
                                <Input
                                    name="mm-precheckout-customer-name"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && (id.trim() || name.trim())) {
                                            handleSaveAndPay();
                                        }
                                    }}
                                    placeholder="Ej: Juan Pérez"
                                    className="h-10 sm:h-9 text-xs rounded-lg bg-white border-slate-200 text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus-visible:border-blue-500"
                                />
                            </div>
                        </div>

                        <div className="px-4 py-3 sm:px-5 border-t border-slate-100 bg-white flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setMode('ask')}
                                className="h-10 sm:h-9 px-3 rounded-xl sm:rounded-lg text-xs font-medium border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                            >
                                <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                                Volver
                            </Button>
                            <Button
                                type="button"
                                onClick={handleSaveAndPay}
                                disabled={!id.trim() && !name.trim()}
                                className="flex-1 h-10 sm:h-9 rounded-xl sm:rounded-lg text-xs sm:text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white shadow-2xs flex items-center justify-center gap-1.5"
                            >
                                <span>Guardar y cobrar</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </Button>
                        </div>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

function DiscountItemControl({
    productId,
    currentDiscount,
    onApply,
    touch = false,
}: {
    productId: string;
    currentDiscount: number;
    onApply: (id: string, d: number) => void;
    touch?: boolean;
}) {
    const [tempVal, setTempVal] = useState(currentDiscount > 0 ? currentDiscount.toString() : "");
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setTempVal(currentDiscount > 0 ? currentDiscount.toString() : "");
        }
    }, [isOpen, currentDiscount]);

    const handleConfirm = () => {
        const d = Math.max(0, parseFloat(tempVal) || 0);
        onApply(productId, d);
        setIsOpen(false);
    };

    return (
        <Popover open={isOpen} onOpenChange={setIsOpen}>
            <PopoverTrigger asChild>
                <Button 
                    type="button"
                    variant="ghost" 
                    size="icon" 
                    title="Descuento por unidad"
                    aria-label="Descuento por unidad"
                    className={cn(
                        touch ? "h-9 w-9 rounded-lg" : "h-7 w-7 rounded-lg inline-flex items-center justify-center transition-all duration-150 active:scale-95",
                        currentDiscount > 0
                            ? "text-amber-700 bg-amber-100 hover:bg-amber-200/70"
                            : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                    )}
                >
                    <BadgePercent className="w-3.5 h-3.5" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-48 p-3 bg-white border-slate-200 shadow-xl text-slate-900" align="end">
                <div className="space-y-3">
                    <Label className="text-xs font-medium text-slate-600">Descuento ($/un)</Label>
                    <Input 
                        type="number" 
                        name="mm-item-discount"
                        autoComplete="off"
                        step="0.01" 
                        value={tempVal} 
                        onChange={(e) => setTempVal(e.target.value)}
                        className="h-9 rounded-lg text-xs font-medium bg-white border-slate-200 text-slate-900 shadow-2xs"
                        placeholder="0.00"
                        autoFocus
                        onKeyDown={(e) => e.key === 'Enter' && handleConfirm()}
                    />
                    <Button onClick={handleConfirm} className="w-full h-8 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors">
                        Aplicar
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}

/** Input numérico para cantidad en el carrito con auto-selección al enfocar y borrado libre sin bloqueo del 0. */
function CartQuantityInput({
    quantity,
    disabled,
    onUpdate,
    className,
    ariaLabel,
}: {
    quantity: number;
    disabled?: boolean;
    onUpdate: (qty: number) => void;
    className?: string;
    ariaLabel?: string;
}) {
    const [localVal, setLocalVal] = useState<string>(() => quantity.toString());

    useEffect(() => {
        setLocalVal(quantity.toString());
    }, [quantity]);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
        try {
            e.currentTarget.select();
        } catch {}
        const target = e.currentTarget;
        if (typeof window !== "undefined") {
            window.requestAnimationFrame(() => {
                try {
                    target.select();
                } catch {}
            });
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setLocalVal(val);
        const parsed = parseFloat(val);
        if (!isNaN(parsed) && parsed > 0) {
            onUpdate(parsed);
        }
    };

    const handleBlur = () => {
        const parsed = parseFloat(localVal);
        if (isNaN(parsed) || parsed <= 0) {
            setLocalVal(quantity.toString());
            onUpdate(quantity);
        } else {
            onUpdate(parsed);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            (e.target as HTMLInputElement).blur();
        }
    };

    return (
        <input
            type="number"
            step="any"
            inputMode="decimal"
            enterKeyHint="done"
            value={localVal}
            onFocus={handleFocus}
            onChange={handleChange}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            className={className}
            disabled={disabled}
            aria-label={ariaLabel}
        />
    );
}

/** Acciones de una línea del carrito: menú ⋮ (Oferta/Descuento/Obsequio) + Eliminar. */
function CartLineActions({
    item,
    hasPromoAvailable,
    canGiveDiscounts = true,
    onTogglePromo,
    onToggleGift,
    onRemoveItem,
    onUpdateDiscount,
    touch = false,
}: {
    item: CartItem;
    hasPromoAvailable: boolean;
    canGiveDiscounts?: boolean;
    onTogglePromo: (productId: string) => void;
    onToggleGift: (productId: string) => void;
    onRemoveItem: (productId: string, isRepair?: boolean) => void;
    onUpdateDiscount: (productId: string, discount: number) => void;
    touch?: boolean;
}) {
    const [discountOpen, setDiscountOpen] = useState(false);
    const [tempDiscount, setTempDiscount] = useState("");

    const showPromo = canGiveDiscounts && hasPromoAvailable && !item.isCustom;
    const showDiscountOrGift = canGiveDiscounts && !item.isRepair;
    const hasMenuOptions = showPromo || showDiscountOrGift;
    const hasActiveModifier = Boolean(item.isPromo || item.isGift || (item.discount || 0) > 0);

    const baseBtnClass = touch
        ? "h-9 w-9 rounded-lg inline-flex items-center justify-center transition-all duration-150 active:scale-95"
        : "h-7 w-7 rounded-lg inline-flex items-center justify-center transition-all duration-150 active:scale-95";

    const openDiscountDialog = () => {
        setTempDiscount((item.discount || 0) > 0 ? String(item.discount) : "");
        setDiscountOpen(true);
    };

    const handleConfirmDiscount = () => {
        const d = Math.max(0, parseFloat(tempDiscount) || 0);
        onUpdateDiscount(item.productId, d);
        setDiscountOpen(false);
    };

    return (
        <>
            <div className="flex items-center justify-end gap-1">
                {hasMenuOptions && (
                    <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                title="Opciones del artículo"
                                aria-label="Opciones del artículo"
                                className={cn(
                                    baseBtnClass,
                                    hasActiveModifier
                                        ? "bg-blue-50 text-blue-700 hover:bg-blue-100"
                                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                )}
                            >
                                <MoreVertical className="h-3.5 w-3.5" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-xl border-slate-200 bg-white p-1 shadow-xl">
                            {showPromo && (
                                <DropdownMenuItem
                                    onSelect={() => onTogglePromo(item.productId)}
                                    className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-normal text-slate-700"
                                >
                                    <TicketPercent className={cn("mr-2 h-3.5 w-3.5", item.isPromo ? "text-blue-600" : "text-slate-500")} />
                                    <span>{item.isPromo ? "Quitar oferta" : "Aplicar oferta"}</span>
                                </DropdownMenuItem>
                            )}
                            {showDiscountOrGift && (
                                <>
                                    <DropdownMenuItem
                                        onSelect={() => openDiscountDialog()}
                                        className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-normal text-slate-700"
                                    >
                                        <BadgePercent className={cn("mr-2 h-3.5 w-3.5", (item.discount || 0) > 0 ? "text-amber-600" : "text-slate-500")} />
                                        <span>{(item.discount || 0) > 0 ? `Descuento (-$${(item.discount || 0).toFixed(2)})` : "Aplicar descuento"}</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onSelect={() => onToggleGift(item.productId)}
                                        className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-normal text-slate-700"
                                    >
                                        <Gift className={cn("mr-2 h-3.5 w-3.5", item.isGift ? "text-emerald-600" : "text-slate-500")} />
                                        <span>{item.isGift ? "Quitar obsequio" : "Marcar obsequio"}</span>
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}

                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Quitar del carrito"
                    aria-label="Quitar del carrito"
                    className={cn(baseBtnClass, "text-slate-400 hover:text-rose-600 hover:bg-rose-50")}
                    onClick={() => onRemoveItem(item.productId, item.isRepair)}
                >
                    <Trash2 className="w-3.5 h-3.5" />
                </Button>
            </div>

            {showDiscountOrGift && (
                <Dialog open={discountOpen} onOpenChange={setDiscountOpen}>
                    <DialogContent className="w-[calc(100%-2rem)] max-w-[320px] rounded-2xl border-slate-200 bg-white p-4 shadow-xl">
                        <DialogHeader className="space-y-0.5 text-left">
                            <DialogTitle className="text-sm font-semibold text-slate-900">Descuento por unidad</DialogTitle>
                            <DialogDescription className="truncate text-[11px] text-slate-500">
                                {item.name}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-2 py-2">
                            <Label className="text-xs font-medium text-slate-600">Monto a descontar ($/un)</Label>
                            <Input
                                type="number"
                                name="mm-item-discount"
                                autoComplete="off"
                                step="0.01"
                                min="0"
                                value={tempDiscount}
                                onChange={(e) => setTempDiscount(e.target.value)}
                                placeholder="0.00"
                                autoFocus
                                onKeyDown={(e) => e.key === 'Enter' && handleConfirmDiscount()}
                                className="h-9 rounded-lg border-slate-200 bg-white text-xs font-medium tabular-nums text-slate-900"
                            />
                        </div>
                        <DialogFooter className="flex-row justify-end gap-2">
                            <Button type="button" variant="outline" size="sm" onClick={() => setDiscountOpen(false)} className="h-8 rounded-lg border-[#E5E7EB] text-xs">
                                Cancelar
                            </Button>
                            <Button type="button" size="sm" onClick={handleConfirmDiscount} className="h-8 rounded-lg bg-blue-600 text-xs text-white hover:bg-blue-700">
                                Aplicar
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}

export interface CartDisplayProps {
  cart: CartItem[];
  allProducts: Product[];
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onUpdateDiscount: (productId: string, discount: number) => void;
  onRemoveItem: (productId: string, isRepair?: boolean) => void;
  onClearCart: () => void;
  onTogglePromo: (productId: string) => void;
  onToggleGift: (productId: string) => void;
  onHoldSale?: (name: string, customerName?: string, customerID?: string) => void;
  onCheckoutSuccess?: (sale: Sale, consumedParts?: ReservedPart[]) => void;
  repairJobId?: string | null;
  repairJobs?: RepairJob[];
  /** En móvil: vuelve a la pestaña de productos. */
  onBrowseProducts?: () => void;
}

export function CartDisplay({ cart, allProducts, onUpdateQuantity, onUpdateDiscount, onRemoveItem, onClearCart, repairJobId, repairJobs = [], onTogglePromo, onToggleGift, onHoldSale, onCheckoutSuccess, onBrowseProducts }: CartDisplayProps) {
  const { firestore, user } = useFirebase();
  const { toast } = useToast();
  const { format: formatCurrency, getFinalPrice, getSymbol, convert, bcvRate, parallelRate } = useCurrency();
  const {
    updateCachedItem,
    addItemToCache,
    profile,
    activeOperator,
    registerName,
    isSupervisorMode,
    supervisorRegisterHolder,
  } = useDashboardStore();
  const canGiveDiscounts = canOperatorPerform(activeOperator, 'canGiveDiscounts');
  
  const [customerName, setCustomerName] = useState("");
  const [customerID, setCustomerID] = useState("");
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCustomerPromptOpen, setIsCustomerPromptOpen] = useState(false);

  const singleRepairId = repairJobs.length <= 1 ? (repairJobs[0]?.id || repairJobId || null) : null;
  const repairJobRef = useMemoFirebase(() => 
    (singleRepairId && firestore && user) ? doc(firestore, 'users', user.uid, 'repair_jobs', singleRepairId) : null,
    [singleRepairId, firestore, user?.uid]
  );
  const { data: liveSingleRepairJob } = useDoc<RepairJob>(repairJobRef);

  const activeRepairJobsMap = useMemo(() => {
    const map = new Map<string, RepairJob>();
    for (const job of repairJobs) {
      if (job?.id) map.set(job.id, job);
    }
    if (liveSingleRepairJob?.id) {
      map.set(liveSingleRepairJob.id, liveSingleRepairJob);
    }
    return map;
  }, [repairJobs, liveSingleRepairJob]);

  const activeRepairJob = useMemo(() => {
    if (liveSingleRepairJob) return liveSingleRepairJob;
    if (repairJobs.length > 0) return repairJobs[0];
    return null;
  }, [liveSingleRepairJob, repairJobs]);

  const getRepairDiscount = (job: RepairJob, isPromoItem: boolean | undefined, catalog: Product[]) => {
    if (!isPromoItem || !job.reservedParts || job.reservedParts.length === 0) return 0;
    let totalAdditionalDiscount = 0;
    job.reservedParts.forEach(part => {
      if (!part.isPromo) {
        const product = catalog.find(p => p.id === part.productId);
        if (product && product.promoPrice && product.promoPrice > 0) {
          const retailPriceOfPart = getFinalPrice(product);
          const diff = Math.max(0, retailPriceOfPart - product.promoPrice);
          totalAdditionalDiscount += diff * part.quantity;
        }
      }
    });
    return totalAdditionalDiscount;
  };

  const getPrice = (item: CartItem, catalog: Product[] = allProducts) => {
    if (item.isGift || item.isWarranty) return 0;
    
    let base = 0;
    if (item.isRepair) {
        const job = activeRepairJobsMap.get(item.productId) || (activeRepairJob?.id === item.productId ? activeRepairJob : undefined);
        if (!job) return 0;
        base = Math.max(0, Number(job.estimatedCost || 0) - Number(job.amountPaid || 0));
        const additionalDiscount = getRepairDiscount(job, item.isPromo, catalog);
        base = Math.max(0, base - additionalDiscount);
    } else if (item.isCustom) {
        base = item.customPrice || 0;
    } else {
        const product = catalog.find(p => p.id === item.productId);
        if (!product) {
            // Producto fuera de la página y ya no está en RAM: usar el precio
            // congelado al añadirlo, en lugar de cobrar 0.
            return Math.max(0, (item.basePrice || 0) - (item.discount || 0));
        }
        
        base = (item.isPromo && typeof product.promoPrice === 'number' && product.promoPrice > 0) 
            ? product.promoPrice 
            : getFinalPrice(product);
    }

    return Math.max(0, base - (item.discount || 0));
  };
  
  const total = cart.reduce((acc, item) => acc + getPrice(item) * item.quantity, 0);
  const nonRepairTotal = cart
    .filter((item) => !item.isRepair)
    .reduce((acc, item) => acc + getPrice(item) * item.quantity, 0);

  const repairEntries: RepairAllocationCandidate[] = useMemo(() => {
    return cart
      .filter((item) => item.isRepair)
      .map((item) => {
        const job = activeRepairJobsMap.get(item.productId) || (activeRepairJob?.id === item.productId ? activeRepairJob : undefined);
        const device = job ? [job.deviceMake, job.deviceModel].filter(Boolean).join(" ").trim() : "";
        return {
          repairJobId: item.productId,
          label: device ? `${device} · ${item.productId}` : item.name,
          remaining: Number(getPrice(item).toFixed(2)),
        };
      });
  }, [cart, activeRepairJobsMap, activeRepairJob, allProducts]);

  const hasPromo = cart.some(i => i.isPromo);
  const cartCount = cart.reduce((acc, item) => acc + (item.quantity || 0), 0);

  const handleCheckout = async (
    payments: Payment[],
    changeGiven: Payment[],
    totalChangeInUSD: number,
    customRepairAllocations?: Record<string, number>,
    customerOverride?: { name?: string; id?: string },
  ): Promise<Sale | null> => {
      if (!firestore || !user) return null;

      if (isSupervisorMode) {
          toast({
              variant: "destructive",
              title: "Modo Supervisor activo",
              description: `La caja está en uso por ${supervisorRegisterHolder || 'un cajero'}. Tu plan permite 1 caja cobrando a la vez.`,
          });
          return null;
      }

      // Catálogo paginado: si algún artículo no está en RAM, se trae por id
      // para no registrar costo 0 ni saltarse la validación de stock.
      let catalog = allProducts;
      const missingIds = cart
          .filter((item) => !item.isCustom && !item.isRepair && !catalog.some((p) => p.id === item.productId))
          .map((item) => item.productId);

      if (missingIds.length > 0) {
          const fetched = await fetchDocsByIds<Product>(firestore, user.uid, 'products', missingIds);
          if (fetched.length > 0) catalog = [...catalog, ...fetched];
      }

      const saleId = generateSaleId();
      
      const cartWithPrices = cart.map(item => {
          const product = catalog.find(p => p.id === item.productId);
          const finalCost = item.isCustom ? (item.customCostPrice || 0) : (item.costPrice ?? product?.costPrice ?? 0);
          return { 
              ...item, 
              price: getPrice(item, catalog),
              costPrice: finalCost
          };
      });

      const repairCartItems = cartWithPrices.filter(i => i.isRepair);
      const hasRepairInCart = repairCartItems.length > 0;

      // Bloquear mezcla de tasas (isPromo vs BCV) en cobro múltiple de reparaciones
      if (repairCartItems.length > 1) {
          const anyPromo = repairCartItems.some(i => Boolean(i.isPromo));
          const anyNormal = repairCartItems.some(i => !i.isPromo);
          if (anyPromo && anyNormal) {
              toast({
                  variant: "destructive",
                  title: "Tasas distintas en el carrito",
                  description: "No se pueden cobrar juntas reparaciones en oferta (reposición) con reparaciones a tasa BCV.",
              });
              return null;
          }
      }

      const totalPaidInUSD = payments.reduce((acc, p) => {
          return acc + (p.method === 'Efectivo USD' || p.method === 'USDT / Crypto' ? p.amount : convert(p.amount, 'Bs', 'USD', true));
      }, 0);
      const actualNetPaidInUSD = totalPaidInUSD - totalChangeInUSD;
      // Valoracion del mismo cobro en la base del dialogo (BCV). El cliente paga
      // los Bs que el sistema le pide, asi que la reparacion debe quedar saldada
      // aunque su valor real en dolares (a reposicion) sea menor.
      const settledPaidInUSD = payments.reduce((acc, p) => {
          return acc + (p.method === 'Efectivo USD' || p.method === 'USDT / Crypto' ? p.amount : convert(p.amount, 'Bs', 'USD', hasPromo));
      }, 0) - totalChangeInUSD;
      const realIncomeUSD = actualNetPaidInUSD;

      try {
        const otherItemsTotal = cartWithPrices
            .filter(i => !i.isRepair)
            .reduce((sum, i) => sum + (i.price * i.quantity), 0);

        if (hasRepairInCart && otherItemsTotal > 0.009 && settledPaidInUSD < otherItemsTotal - 0.01) {
            throw new Error(`El pago debe cubrir al menos los productos de tienda ($${otherItemsTotal.toFixed(2)}).`);
        }

        const paidPoolForRepairs = Math.max(0, settledPaidInUSD - otherItemsTotal);

        // Resolver distribución exacta por reparación (cascada o distribución manual editada en CheckoutDialog)
        const allocationCandidates: RepairAllocationCandidate[] = repairCartItems.map((item) => ({
            repairJobId: item.productId,
            label: item.name,
            remaining: Number(item.price.toFixed(2)),
        }));

        let resolvedAllocationsMap: Record<string, number> = {};
        if (allocationCandidates.length === 1) {
            resolvedAllocationsMap[allocationCandidates[0].repairJobId] = Number(paidPoolForRepairs.toFixed(2));
        } else if (allocationCandidates.length > 1) {
            const candidateMap = customRepairAllocations
                ? customRepairAllocations
                : computeCascadeRepairAllocations(allocationCandidates, paidPoolForRepairs);
            const validation = validateRepairAllocations(allocationCandidates, candidateMap, paidPoolForRepairs);
            if (!validation.valid) {
                throw new Error(validation.error || "La distribución del abono entre equipos no cuadra.");
            }
            resolvedAllocationsMap = candidateMap;
        }

        const partsToNotify: ReservedPart[] = [];
        const repairUpdatesList: Array<{
            repairJobId: string;
            sourceJob: RepairJob;
            data: any;
            previousAmountPaid: number;
            partsCost: number;
        }> = [];
        const repairAllocationsList: RepairPaymentAllocation[] = [];
        const repairPartsCostByJobId = new Map<string, number>();
        let totalCostUSD = 0;
        const stockDeductions = new Map<string, { stock: number, reserved: number, salesCount: number }>();

        // 1. Procesar cada reparación que realmente recibió pago (> $0.001)
        const trackingFlowEnabled = profile?.showRepairQr !== false;
        for (const repairItem of repairCartItems) {
            const job = activeRepairJobsMap.get(repairItem.productId) || (activeRepairJob?.id === repairItem.productId ? activeRepairJob : undefined);
            if (!job || !job.id) continue;

            const appliedToJob = Number((resolvedAllocationsMap[job.id] ?? 0).toFixed(2));
            if (appliedToJob <= 0.001) {
                // Equipo con $0 asignado en abono parcial: NO se toca ni se consumen sus repuestos.
                continue;
            }

            let jobPartsCost = 0;
            const jobReservedParts = Array.isArray(job.reservedParts) ? job.reservedParts : [];
            const consumedInThisSale: ReservedPart[] = [];
            if (jobReservedParts.length > 0) {
                for (const part of jobReservedParts) {
                    const partCost = (part.costPrice * part.quantity);
                    jobPartsCost += partCost;
                    totalCostUSD += partCost;
                    consumedInThisSale.push(part);
                    partsToNotify.push(part);
                    if (part.isManual) continue;
                    const current = stockDeductions.get(part.productId) || { stock: 0, reserved: 0, salesCount: 0 };
                    stockDeductions.set(part.productId, {
                        stock: current.stock + part.quantity,
                        reserved: current.reserved + part.quantity,
                        salesCount: current.salesCount + part.quantity,
                    });
                }
            }
            if (jobPartsCost === 0 && job.consumedParts && job.consumedParts.length > 0 && !job.partsConsumed) {
                for (const part of job.consumedParts) {
                    jobPartsCost += (part.costPrice * part.quantity);
                }
            }
            repairPartsCostByJobId.set(job.id, jobPartsCost);

            const additionalDiscountToApply = getRepairDiscount(job, repairItem.isPromo, catalog);
            const previousAmountPaid = Number(job.amountPaid || 0);
            const newEstimatedCost = Number(Math.max(0, Number(job.estimatedCost || 0) - additionalDiscountToApply).toFixed(2));
            const newPaidTotal = Number((previousAmountPaid + appliedToJob).toFixed(2));
            const isFullyPaid = newPaidTotal >= (newEstimatedCost - 0.01);
            const remainingAfter = Number(Math.max(0, newEstimatedCost - newPaidTotal).toFixed(2));
            const nextRepairStatus =
                !trackingFlowEnabled &&
                isFullyPaid &&
                job.status !== 'Listo' &&
                job.status !== 'Completado' &&
                job.status !== 'Garantía'
                    ? 'Pagado'
                    : job.status;

            const updatePayload = {
                estimatedCost: newEstimatedCost,
                amountPaid: newPaidTotal,
                isPaid: isFullyPaid,
                status: nextRepairStatus,
                partsConsumed: true,
                consumedParts: [...(job.consumedParts || []), ...jobReservedParts],
                reservedParts: [],
            };

            repairUpdatesList.push({
                repairJobId: job.id,
                sourceJob: job,
                data: updatePayload,
                previousAmountPaid,
                partsCost: jobPartsCost,
            });

            repairAllocationsList.push(cleanObject({
                repairJobId: job.id,
                deviceLabel: [job.deviceMake, job.deviceModel].filter(Boolean).join(" ").trim() || "Equipo",
                amountApplied: appliedToJob,
                ...(additionalDiscountToApply > 0.001 ? { discountApplied: Number(additionalDiscountToApply.toFixed(2)) } : {}),
                previousAmountPaid,
                newAmountPaid: newPaidTotal,
                estimatedCostAfter: newEstimatedCost,
                remainingAfter,
                partsConsumedInSale: consumedInThisSale.length > 0,
                ...(consumedInThisSale.length > 0 ? { consumedParts: consumedInThisSale } : {}),
            }) as RepairPaymentAllocation);
        }

        // 2. Procesar productos regulares desde memoria RAM (allProducts)
        for (const item of cartWithPrices) {
            if (item.isRepair) continue;
            if (item.isCustom) {
                totalCostUSD += (item.customCostPrice || 0) * item.quantity;
                continue;
            }
            const product = catalog.find(p => p.id === item.productId);
            totalCostUSD += (item.costPrice ?? product?.costPrice ?? 0) * item.quantity;

            const current = stockDeductions.get(item.productId) || { stock: 0, reserved: 0, salesCount: 0 };
            stockDeductions.set(item.productId, { 
                stock: current.stock + item.quantity, 
                reserved: current.reserved,
                salesCount: current.salesCount + item.quantity
            });
        }

        // 3. Verificación de stock disponible en memoria RAM (0ms de latencia, 0 lecturas)
        for (const [pid, ded] of Array.from(stockDeductions.entries())) {
            const product = catalog.find(p => p.id === pid);
            if (product && product.stockLevel < ded.stock) {
                throw new Error(`¡Inventario Bloqueado! Solo quedan ${product.stockLevel} ${product.unit || 'un.'} de "${product.name}".`);
            }
        }

        const profitUSD = realIncomeUSD - totalCostUSD;

        // 4. Congelación precisa de costo unitario por artículo (omitimos reparaciones con $0 aplicado)
        const paidRepairIdsSet = new Set(repairAllocationsList.map(a => a.repairJobId));
        const itemsWithPreciseCost = cartWithPrices
            .filter(item => !item.isRepair || paidRepairIdsSet.has(item.productId))
            .map(item => {
                if (item.isRepair) {
                    const alloc = repairAllocationsList.find(a => a.repairJobId === item.productId);
                    const jobPartsCost = repairPartsCostByJobId.get(item.productId) || 0;
                    return {
                        ...item,
                        price: alloc ? alloc.amountApplied : item.price,
                        costPrice: Number((jobPartsCost / (item.quantity || 1)).toFixed(2)),
                    };
                }
                if (item.isCustom) {
                    return {
                        ...item,
                        costPrice: Number((item.customCostPrice || 0).toFixed(2))
                    };
                }
                const product = catalog.find(p => p.id === item.productId);
                const unitCost = item.costPrice ?? product?.costPrice ?? 0;
                return {
                    ...item,
                    costPrice: Number(unitCost.toFixed(2))
                };
            });

        const primaryRepairJob = repairUpdatesList[0]?.sourceJob || activeRepairJob;
        const effectiveCustomerName = (customerOverride?.name ?? customerName).trim();
        const effectiveCustomerID = (customerOverride?.id ?? customerID).trim();
        const resolvedCustomerName = effectiveCustomerName || primaryRepairJob?.customerName || null;
        const resolvedCustomerID = effectiveCustomerID || primaryRepairJob?.customerID || null;
        const paidRepairIds = repairAllocationsList.map(a => a.repairJobId);

        const cashierId = activeOperator?.id || OWNER_OPERATOR_ID;
        const cashierName = activeOperator?.name || profile?.accountName || 'Dueño';
        const limits = getEffectivePlanLimits(profile);
        const isMultiRegister = limits.isMultiRegister;

        // 6. Construir objeto limpio de la venta
        const saleData = cleanObject({
            id: saleId,
            items: itemsWithPreciseCost,
            customerName: resolvedCustomerName,
            customerID: resolvedCustomerID,
            subtotal: total, 
            discount: 0, 
            totalAmount: total,
            costPrice: Number(totalCostUSD.toFixed(2)), 
            paymentMethod: payments.map(p => p.method).join(', '),
            transactionDate: new Date().toISOString(),
            payments, 
            status: 'completed',
            repairJobId: paidRepairIds[0] || null,
            ...(paidRepairIds.length > 0 ? { repairJobIds: paidRepairIds } : {}),
            ...(repairAllocationsList.length > 0 ? { repairAllocations: repairAllocationsList } : {}),
            ...(changeGiven.length > 0 && { changeGiven, totalChangeInUSD }),
            actualPaidAmount: actualNetPaidInUSD,
            bcvRateAtTime: bcvRate,
            parallelRateAtTime: parallelRate,
            cashierId,
            cashierName,
            registerName,
        });

        const stockDeductionsList = Array.from(stockDeductions.entries()).map(([productId, ded]) => ({
            productId,
            stock: ded.stock,
            reserved: ded.reserved,
            salesCount: ded.salesCount
        }));

        const resultSale = { 
            id: saleId, 
            items: itemsWithPreciseCost, 
            customerName: resolvedCustomerName || undefined,
            customerID: resolvedCustomerID || undefined,
            subtotal: total, 
            discount: 0, 
            totalAmount: total, 
            costPrice: totalCostUSD, 
            payments, 
            transactionDate: new Date().toISOString(), 
            status: 'completed',
            changeGiven,
            totalChangeInUSD,
            // Sin esto, los agregados de Reportes calculaban la ganancia con el
            // precio de lista (totalAmount) en vez de con lo realmente cobrado.
            actualPaidAmount: actualNetPaidInUSD,
            repairJobId: paidRepairIds[0] || null,
            repairJobIds: paidRepairIds.length > 0 ? paidRepairIds : undefined,
            repairAllocations: repairAllocationsList.length > 0 ? repairAllocationsList : undefined,
            bcvRateAtTime: bcvRate,
            parallelRateAtTime: parallelRate,
            cashierId,
            cashierName,
            registerName,
        } as Sale;

        const offlineRepairUpdates = repairUpdatesList.map((ru) => ({
            repairJobId: ru.repairJobId,
            data: ru.data,
        }));

        const applyOptimisticCacheUpdates = () => {
            for (const ded of stockDeductionsList) {
                const product = catalog.find(p => p.id === ded.productId);
                if (product) {
                    const nextStock = Math.max(0, (product.stockLevel || 0) - ded.stock);
                    const nextReserved = Math.max(0, (product.reservedStock || 0) - ded.reserved);
                    const nextSalesCount = (product.salesCount || 0) + ded.salesCount;
                    updateCachedItem(ded.productId, {
                        stockLevel: nextStock,
                        reservedStock: nextReserved,
                        salesCount: nextSalesCount
                    });
                    queryCache.patchItem(user.uid, 'products', ded.productId, {
                        stockLevel: nextStock,
                        reservedStock: nextReserved,
                        salesCount: nextSalesCount
                    });
                }
            }

            for (const ru of repairUpdatesList) {
                updateCachedItem(ru.repairJobId, ru.data);
                // La lista paginada de Reparaciones debe reflejar el pago sin recargar.
                queryCache.patchItem(user.uid, 'repair_jobs', ru.repairJobId, ru.data);
            }

            addItemToCache('sale_transactions', resultSale);
            // La lista paginada de Reportes también debe ver la venta sin recargar.
            queryCache.mergeIntoCatalog(user.uid, 'sale_transactions', [resultSale as WithId<Sale>]);
            invalidateStatsRange(user.uid);
        };

        // 7 y 8. DESPACHO:
        // - En Multi-Caja (`maxRegisters > 1`): exige internet y usa `runTransaction` atómico
        //   para verificar stock real y saldo vivo de TODAS las reparaciones en el servidor.
        // - En Plan 1 Caja: mantiene `writeBatch` optimista (0 lecturas) + cola offline.
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        if (isMultiRegister) {
            if (!isOnline) {
                throw new Error("Sin conexión a internet. En modo Multi-Caja el cobro está bloqueado hasta que regrese la conexión para evitar ventas duplicadas.");
            }

            const saleRef = doc(firestore, 'users', user.uid, 'sale_transactions', saleId);
            const statsRef = doc(firestore, 'users', user.uid, 'system', 'estadisticas_actuales');

            await runTransaction(firestore, async (tx) => {
                // Fase de lectura atómica: productos + todas las reparaciones a cobrar
                const verifiedProducts: { ref: ReturnType<typeof doc>; ded: typeof stockDeductionsList[number] }[] = [];
                for (const ded of stockDeductionsList) {
                    const pRef = doc(firestore, 'users', user.uid, 'products', ded.productId);
                    const pSnap = await tx.get(pRef);
                    if (!pSnap.exists()) {
                        throw new Error("Uno de los productos del carrito ya no existe en el inventario.");
                    }
                    const pData = pSnap.data() as Product;
                    const serverStock = Number(pData.stockLevel || 0);
                    const serverReserved = Number(pData.reservedStock || 0);
                    const availableForSale = serverStock - Math.max(0, serverReserved - ded.reserved);

                    if (serverStock < ded.stock || availableForSale < ded.stock) {
                        updateCachedItem(ded.productId, {
                            stockLevel: serverStock,
                            reservedStock: serverReserved,
                        });
                        queryCache.patchItem(user.uid, 'products', ded.productId, {
                            stockLevel: serverStock,
                            reservedStock: serverReserved,
                        });
                        throw new Error(
                            `Stock insuficiente para "${pData.name}": solo quedan ${Math.max(0, availableForSale)} ${pData.unit || 'un.'} disponibles (otra caja pudo haberlo vendido).`
                        );
                    }
                    verifiedProducts.push({ ref: pRef, ded });
                }

                const verifiedRepairs: { ref: ReturnType<typeof doc>; data: any }[] = [];
                for (const ru of repairUpdatesList) {
                    const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', ru.repairJobId);
                    const jobSnap = await tx.get(jobRef);
                    if (!jobSnap.exists()) {
                        throw new Error(`La orden ${ru.repairJobId} ya no existe en el servidor.`);
                    }
                    const liveJob = jobSnap.data() as RepairJob;
                    if (liveJob.isPaid === true) {
                        throw new Error(`La reparación ${ru.repairJobId} ya fue cobrada en otra caja.`);
                    }
                    if (Math.abs(Number(liveJob.amountPaid || 0) - ru.previousAmountPaid) > 0.01) {
                        throw new Error(`El saldo de la orden ${ru.repairJobId} cambió en otra caja. Actualiza e intenta de nuevo.`);
                    }
                    verifiedRepairs.push({ ref: jobRef, data: ru.data });
                }

                // Fase de escritura atómica
                tx.set(saleRef, saleData);

                for (const { ref, ded } of verifiedProducts) {
                    tx.update(ref, {
                        stockLevel: increment(-ded.stock),
                        reservedStock: increment(-ded.reserved),
                        salesCount: increment(ded.salesCount),
                        updatedAt: serverTimestamp()
                    });
                }

                tx.set(statsRef, {
                    totalRealSales30d: increment(realIncomeUSD),
                    totalRealProfit30d: increment(profitUSD),
                    updatedAt: serverTimestamp()
                }, { merge: true });

                try {
                    const stats = saleStatsWrites(resultSale);
                    tx.set(dailyRef(firestore, user.uid, stats.day), stats.daily, { merge: true });
                    tx.set(monthlyRef(firestore, user.uid, stats.day.slice(0, 7)), stats.monthly, { merge: true });
                } catch (statsError) {
                    console.warn('[POS] No se pudieron preparar los agregados:', statsError);
                }

                for (const { ref, data } of verifiedRepairs) {
                    tx.update(ref, data);
                }
            });

            applyOptimisticCacheUpdates();
            toast({ title: "Venta Registrada con Éxito" });
        } else {
            // PLAN 1 CAJA: Optimista inmediato + 0 lecturas + cola offline
            applyOptimisticCacheUpdates();

            if (isOnline) {
                try {
                    const batch = writeBatch(firestore);

                    const saleRef = doc(firestore, 'users', user.uid, 'sale_transactions', saleId);
                    batch.set(saleRef, saleData);

                    for (const ded of stockDeductionsList) {
                        const pRef = doc(firestore, 'users', user.uid, 'products', ded.productId);
                        batch.update(pRef, {
                            stockLevel: increment(-ded.stock),
                            reservedStock: increment(-ded.reserved),
                            salesCount: increment(ded.salesCount),
                            updatedAt: serverTimestamp()
                        });
                    }

                    const statsRef = doc(firestore, 'users', user.uid, 'system', 'estadisticas_actuales');
                    batch.set(statsRef, {
                        totalRealSales30d: increment(realIncomeUSD),
                        totalRealProfit30d: increment(profitUSD),
                        updatedAt: serverTimestamp()
                    }, { merge: true });

                    try {
                        const stats = saleStatsWrites(resultSale);
                        batch.set(dailyRef(firestore, user.uid, stats.day), stats.daily, { merge: true });
                        batch.set(monthlyRef(firestore, user.uid, stats.day.slice(0, 7)), stats.monthly, { merge: true });
                    } catch (statsError) {
                        console.warn('[POS] No se pudieron preparar los agregados:', statsError);
                    }

                    for (const ru of repairUpdatesList) {
                        const jobRef = doc(firestore, 'users', user.uid, 'repair_jobs', ru.repairJobId);
                        batch.update(jobRef, ru.data);
                    }

                    await batch.commit();
                    toast({ title: "Venta Registrada con Éxito" });
                } catch (networkOrWriteErr) {
                    console.warn("[POS] Falló escritura remota directa, guardando en cola offline:", networkOrWriteErr);
                    enqueueOfflineOperation(user.uid, {
                        id: saleId,
                        type: 'SALE_CHECKOUT',
                        payload: {
                            saleId,
                            saleData,
                            stockDeductions: stockDeductionsList,
                            repairUpdate: offlineRepairUpdates[0] || null,
                            repairUpdates: offlineRepairUpdates,
                            statsUpdate: { incomeUSD: realIncomeUSD, profitUSD }
                        }
                    });
                    toast({ 
                        title: "Venta Guardada Localmente", 
                        description: "Se guardó en memoria y se sincronizará automáticamente al regresar la conexión." 
                    });
                }
            } else {
                enqueueOfflineOperation(user.uid, {
                    id: saleId,
                    type: 'SALE_CHECKOUT',
                    payload: {
                        saleId,
                        saleData,
                        stockDeductions: stockDeductionsList,
                        repairUpdate: offlineRepairUpdates[0] || null,
                        repairUpdates: offlineRepairUpdates,
                        statsUpdate: { incomeUSD: realIncomeUSD, profitUSD }
                    }
                });
                toast({ 
                    title: "Venta Guardada Localmente (Modo Offline)", 
                    description: "Se guardó en memoria y se sincronizará automáticamente al regresar el internet." 
                });
            }
        }

        if (repairUpdatesList.length > 0 && firestore && user) {
            const syncResults = await Promise.all(
                repairUpdatesList.map((ru) =>
                    syncPublicRepairTracking({
                        firestore,
                        ownerUid: user.uid,
                        profile,
                        repairJob: {
                            ...ru.sourceJob,
                            ...ru.data,
                        } as RepairJob,
                        bcvRate,
                        parallelRate,
                    })
                )
            );
            if (syncResults.some((r) => !r.ok)) {
                console.warn("[POS] Seguimiento público pendiente en una o más órdenes:", syncResults);
                toast({
                    title: "Seguimiento pendiente",
                    description: "El pago se guardó, pero la ficha pública se actualizará al reconectar.",
                });
            }
        }

        if (onCheckoutSuccess) {
            onCheckoutSuccess(resultSale, partsToNotify);
        }

        setCustomerName("");
        setCustomerID("");
        return resultSale;
      } catch (e: any) {
        console.error("Operación fallida:", e);
        toast({ 
            variant: "destructive", 
            title: "Error en Venta", 
            description: e.message || "No se pudo completar la operación." 
        });
        return null;
      }
  };

  const handleClearCart = () => {
    onClearCart();
    setCustomerName("");
    setCustomerID("");
  };

  return (
    <div className="flex flex-col h-full bg-white text-slate-900 border-r border-slate-200/80">
        <div className="px-3.5 py-2.5 sm:px-4 border-b border-slate-200/80 bg-slate-50/80 flex justify-between items-center gap-2">
            <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <ShoppingCart className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                    <span className="truncate">Artículos en Caja</span>
                </span>
                {cart.length > 0 && (
                    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-blue-700">
                        {cartCount}
                    </span>
                )}
            </div>
            <CustomerDialog 
                onSave={(name, id) => { setCustomerName(name); setCustomerID(id); }} 
                currentName={customerName} 
                currentID={customerID} 
            />
        </div>
        <SmoothCollapse open={Boolean(customerName || customerID)} collapseMargin={false} className="shrink-0">
            <div className="bg-emerald-50/80 px-4 py-2 border-b border-emerald-100 flex justify-between items-center group">
                <div className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <div className="flex flex-col">
                        <span className="text-xs font-medium text-slate-900 leading-tight">{customerName || 'Sin nombre'}</span>
                        <span className="text-[10px] font-normal text-slate-500">{customerID || 'Sin cédula'}</span>
                    </div>
                </div>
                <button type="button" className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-slate-400 hover:text-rose-600" onClick={() => { setCustomerName(""); setCustomerID(""); }}>
                    <UserX className="w-3.5 h-3.5" />
                </button>
            </div>
        </SmoothCollapse>
      {cart.length === 0 ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2.5 px-6 py-8 text-center bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 border border-slate-200/90 text-slate-400 shadow-sm">
                <Search className="h-5 w-5" />
            </div>
            <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">El carrito está vacío</p>
                <p className="max-w-[230px] text-xs leading-relaxed text-slate-500">
                    Busca un producto o escanea su código para empezar la venta.
                </p>
            </div>
            {onBrowseProducts && (
                <Button
                    size="sm"
                    variant="outline"
                    className="mt-1 h-9 md:hidden rounded-lg border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 font-medium shadow-sm"
                    onClick={onBrowseProducts}
                >
                    Ver productos
                </Button>
            )}
        </div>
      ) : (
      <ScrollArea className="flex-1 bg-white">
        {/* Móvil: una tarjeta por artículo (la tabla no cabe en 375px) */}
        <div className="divide-y divide-slate-100 md:hidden">
            {cart.map((item) => {
                const productData = allProducts.find(p => p.id === item.productId);
                const unitLabel = productData?.unit && productData.unit !== 'unit' ? productData.unit : '';

                let hasPromoAvailable = false;
                if (item.isRepair) {
                    hasPromoAvailable = !!activeRepairJob?.reservedParts?.some(part => {
                        const p = allProducts.find(prod => prod.id === part.productId);
                        return p && p.promoPrice && p.promoPrice > 0;
                    });
                } else {
                    hasPromoAvailable = !!(productData?.promoPrice && productData.promoPrice > 0);
                }

                return (
                    <div
                        key={`m-${item.productId}${item.isRepair ? '-rep' : ''}`}
                        className={cn(
                            "p-3 transition-colors hover:bg-slate-50/70",
                            item.isGift && "bg-emerald-50/50",
                            item.isWarranty && "bg-amber-50/50",
                            item.isPromo && "bg-blue-50/50"
                        )}
                    >
                        <div className="flex items-start justify-between gap-2">
                            <p className={cn(
                                "min-w-0 flex-1 line-clamp-2 text-xs font-medium leading-snug text-slate-800",
                                (item.isGift || item.isWarranty) && "line-through text-slate-400"
                            )}>
                                {item.name}
                            </p>
                            <span className="shrink-0 text-xs font-medium tabular-nums text-slate-900">
                                {getSymbol()}{formatCurrency(getPrice(item) * item.quantity)}
                            </span>
                        </div>

                        <div className="mt-1 flex flex-wrap gap-1">
                            {item.isPromo && <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 text-[10px] h-4 px-1.5 font-medium">Oferta</Badge>}
                            {(item.discount || 0) > 0 && <Badge variant="outline" className="text-[10px] h-4 px-1.5 border-amber-200 bg-amber-50 text-amber-700 font-medium">-${(item.discount ?? 0).toFixed(2)}</Badge>}
                            {item.isGift && <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] h-4 px-1.5 font-medium">Obsequio</Badge>}
                            {item.isWarranty && <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700 text-[10px] h-4 px-1.5 font-medium">Garantía</Badge>}
                            {item.isRepair && <Badge variant="outline" className="text-[10px] h-4 px-1.5 border-blue-200 bg-blue-50 text-blue-700 font-medium">Reparación</Badge>}
                        </div>

                        <div className="mt-2 flex items-center gap-1.5">
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95 shrink-0"
                                onClick={() => onUpdateQuantity(item.productId, Math.max(1, item.quantity - 1))}
                                disabled={item.isRepair || item.quantity <= 1}
                                aria-label="Disminuir cantidad"
                            >
                                <Minus className="h-3 w-3" />
                            </Button>
                            <CartQuantityInput
                                quantity={item.quantity}
                                disabled={item.isRepair}
                                onUpdate={(qty) => onUpdateQuantity(item.productId, qty)}
                                className="h-7 w-12 rounded-lg border border-slate-200 bg-white text-slate-800 text-center text-xs font-semibold shadow-2xs focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                ariaLabel={`Cantidad de ${item.name}`}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-100 active:scale-95 shrink-0"
                                onClick={() => onUpdateQuantity(item.productId, item.quantity + 1)}
                                disabled={item.isRepair}
                                aria-label="Aumentar cantidad"
                            >
                                <Plus className="h-3 w-3" />
                            </Button>
                            {unitLabel && <span className="text-[10px] font-normal text-slate-500">{unitLabel}</span>}
                            <div className="ml-auto">
                                <CartLineActions
                                    item={item}
                                    hasPromoAvailable={hasPromoAvailable}
                                    canGiveDiscounts={canGiveDiscounts}
                                    onTogglePromo={onTogglePromo}
                                    onToggleGift={onToggleGift}
                                    onRemoveItem={onRemoveItem}
                                    onUpdateDiscount={onUpdateDiscount}
                                    touch
                                />
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>

        <div className="hidden md:block">
        <Table>
            <TableHeader className="bg-slate-50/90 border-b border-slate-200/90">
                <TableRow className="border-b border-slate-200/80 hover:bg-transparent">
                    <TableHead className="min-w-0 pl-3.5 pr-2 text-[11px] font-medium whitespace-nowrap text-slate-500">Producto</TableHead>
                    <TableHead className="w-[104px] px-1.5 text-center text-[11px] font-medium whitespace-nowrap text-slate-500">Cant / Peso</TableHead>
                    <TableHead className="w-[72px] px-1.5 text-right text-[11px] font-medium whitespace-nowrap text-slate-500">Total</TableHead>
                    <TableHead className="w-[72px] pl-1.5 pr-3 text-right text-[11px] font-medium whitespace-nowrap text-slate-500">Acciones</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {cart.map((item) => {
                    const productData = allProducts.find(p => p.id === item.productId);
                    const unitLabel = productData?.unit && productData.unit !== 'unit' ? productData.unit : '';
                    
                    let hasPromoAvailable = false;
                    if (item.isRepair) {
                        hasPromoAvailable = !!activeRepairJob?.reservedParts?.some(part => {
                            const p = allProducts.find(prod => prod.id === part.productId);
                            return p && p.promoPrice && p.promoPrice > 0;
                        });
                    } else {
                        hasPromoAvailable = !!(productData?.promoPrice && productData.promoPrice > 0);
                    }

                    return (
                        <TableRow key={item.productId + (item.isRepair ? '-rep' : '')} className={cn(
                            "border-b border-slate-100 hover:bg-slate-50/70 transition-colors",
                            item.isGift && "bg-emerald-50/50",
                            item.isWarranty && "bg-amber-50/50",
                            item.isPromo && "bg-blue-50/50"
                        )}>
                            <TableCell className="min-w-0 pl-3.5 pr-2 py-2.5 text-xs">
                                <div className="flex min-w-0 flex-col gap-1">
                                    <span className={cn("line-clamp-2 break-words text-slate-800 font-medium leading-snug", (item.isGift || item.isWarranty) && "line-through text-slate-400")}>{item.name}</span>
                                    <div className="flex flex-wrap gap-1">
                                        {item.isPromo && <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 text-[10px] h-4 px-1.5 font-medium">Oferta</Badge>}
                                        {(item.discount || 0) > 0 && <Badge variant="outline" className="text-[10px] h-4 px-1.5 border-amber-200 bg-amber-50 text-amber-700 font-medium tabular-nums">-${(item.discount ?? 0).toFixed(2)}</Badge>}
                                        {item.isGift && <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] h-4 px-1.5 font-medium">Obsequio</Badge>}
                                        {item.isWarranty && <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700 text-[10px] h-4 px-1.5 font-medium">Garantía</Badge>}
                                        {item.isRepair && <Badge variant="outline" className="text-[10px] h-4 px-1.5 border-blue-200 bg-blue-50 text-blue-700 font-medium">Reparación</Badge>}
                                    </div>
                                </div>
                            </TableCell>
                            <TableCell className="w-[104px] px-1.5 py-2 text-center">
                                <div className="flex flex-col items-center gap-0.5">
                                    <div className="flex items-center justify-center gap-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-all duration-150 active:scale-95 shrink-0"
                                            onClick={() => onUpdateQuantity(item.productId, Math.max(1, item.quantity - 1))}
                                            disabled={item.isRepair || item.quantity <= 1}
                                            aria-label="Disminuir cantidad"
                                            title="Disminuir"
                                        >
                                            <Minus className="h-3 w-3" />
                                        </Button>
                                        <CartQuantityInput
                                            quantity={item.quantity}
                                            disabled={item.isRepair}
                                            onUpdate={(qty) => onUpdateQuantity(item.productId, qty)}
                                            className="h-7 w-10 px-1 border border-slate-200 bg-white text-slate-800 font-semibold text-xs text-center tabular-nums rounded-lg shadow-2xs focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                            ariaLabel={`Cantidad de ${item.name}`}
                                        />
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            className="h-7 w-7 rounded-lg border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-all duration-150 active:scale-95 shrink-0"
                                            onClick={() => onUpdateQuantity(item.productId, item.quantity + 1)}
                                            disabled={item.isRepair}
                                            aria-label="Aumentar cantidad"
                                            title="Aumentar"
                                        >
                                            <Plus className="h-3 w-3" />
                                        </Button>
                                    </div>
                                    {unitLabel && <span className="text-[10px] font-normal text-slate-500">{unitLabel}</span>}
                                </div>
                            </TableCell>
                            <TableCell className="w-[72px] px-1.5 py-2 text-right font-medium text-xs tabular-nums whitespace-nowrap text-slate-800">
                                {getSymbol()}{formatCurrency(getPrice(item) * item.quantity)}
                            </TableCell>
                            <TableCell className="w-[72px] pl-1.5 pr-3 py-2 text-right">
                                <CartLineActions
                                    item={item}
                                    hasPromoAvailable={hasPromoAvailable}
                                    canGiveDiscounts={canGiveDiscounts}
                                    onTogglePromo={onTogglePromo}
                                    onToggleGift={onToggleGift}
                                    onRemoveItem={onRemoveItem}
                                    onUpdateDiscount={onUpdateDiscount}
                                />
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
        </div>
      </ScrollArea>
      )}
      <div className="space-y-3 border-t border-slate-200/90 bg-slate-50/90 p-3.5 sm:p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white rounded-xl border border-slate-200/90 shadow-2xs">
            <span className="text-xs font-medium text-slate-500">Total a Pagar</span>
            <div className="flex flex-col items-end text-right">
                <div className="text-lg font-semibold leading-none tabular-nums text-slate-900 sm:text-xl">
                    {getSymbol('USD')}{formatCurrency(total, 'USD')}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                    <span>Bs</span>
                    <span>{formatCurrency(convert(total, 'USD', 'Bs', hasPromo), 'Bs')}</span>
                </div>
            </div>
        </div>

        {isSupervisorMode && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="min-w-0 leading-snug">
                    <p className="font-semibold">Modo Supervisor activo</p>
                    <p className="text-[11px] text-amber-800">
                        Caja en uso por <strong>{supervisorRegisterHolder || 'cajero activo'}</strong>. Tu plan permite 1 caja cobrando a la vez; puedes consultar el resto del sistema normalmente.
                    </p>
                </div>
            </div>
        )}

        <Button 
            type="button"
            size="lg" 
            onClick={() => {
                if (cart.length === 0 || isSupervisorMode) return;
                setIsCheckoutOpen(true);
            }}
            className="h-11 w-full text-sm font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-all duration-150 active:scale-[0.98] flex items-center justify-center gap-2" 
            disabled={cart.length === 0 || isSupervisorMode}
        >
            <span>{isSupervisorMode ? 'Cobro pausado (Modo Supervisor)' : 'Pagar Compra'}</span>
            {!isSupervisorMode && (
                <span className="text-xs font-normal tabular-nums opacity-90">({cartCount} {cartCount === 1 ? 'artículo' : 'artículos'})</span>
            )}
        </Button>

        <CheckoutDialog 
            open={isCheckoutOpen}
            onOpenChange={setIsCheckoutOpen}
            cart={cart} 
            allProducts={allProducts} 
            total={total} 
            onCheckout={handleCheckout} 
            onClearCart={handleClearCart} 
            isRepairSale={cart.some(i => i.isRepair)} 
            repairData={repairEntries.length === 1 ? activeRepairJob : null}
            repairEntries={repairEntries}
            nonRepairTotal={nonRepairTotal}
            customerName={customerName || activeRepairJob?.customerName || ""}
            customerID={customerID || activeRepairJob?.customerID || ""}
            onCustomerChange={(name, id) => {
                setCustomerName(name);
                setCustomerID(id);
            }}
        />
        
        <div className="grid grid-cols-2 gap-2">
            {onHoldSale && (
                <HoldSaleDialog onHoldSale={onHoldSale} disabled={cart.length === 0 || cart.some(c => c.isRepair)}>
                    <Button variant="outline" size="sm" className="w-full min-w-0 truncate text-xs h-8 rounded-lg border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium shadow-2xs transition-all duration-150 active:scale-[0.98]">
                        <ParkingSquare className="mr-1.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span className="truncate">Aparcar Venta</span>
                    </Button>
                </HoldSaleDialog>
            )}
            <Button variant="ghost" size="sm" className="w-full min-w-0 truncate text-xs text-slate-500 hover:text-rose-600 hover:bg-rose-50 h-8 rounded-lg font-medium transition-all duration-150 active:scale-[0.98]" onClick={handleClearCart} disabled={cart.length === 0}>
                <span className="truncate">Vaciar Carrito</span>
            </Button>
        </div>
      </div>
    </div>
  );
}
