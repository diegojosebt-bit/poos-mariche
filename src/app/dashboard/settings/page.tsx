"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
    Settings,
    PiggyBank,
    DownloadCloud,
    RefreshCw,
    Receipt,
    Wrench,
    Loader2,
    Store,
    FileSpreadsheet,
    Save,
    Printer,
    ShieldCheck,
    Database,
    ImagePlus,
    Trash2,
    FileText,
    Smartphone,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFirebase, setDocumentNonBlocking, useMemoFirebase } from "@/firebase";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { doc, collection, getDocs, query, orderBy, startAfter, limit, documentId } from "firebase/firestore";
import { useEffect, useState, useRef, type ChangeEvent } from "react";
import type { Product } from "@/lib/types";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { SecurityGate } from "@/components/security-gate";
import { ensureOnline } from "@/lib/offline-guard";
import { normalizeWhatsAppPhone, sanitizePhoneInput } from "@/lib/phone";
import {
    VENEZUELA_BANKS,
    isValidPagoMovilPhone,
    normalizePagoMovilId,
    sanitizePagoMovilPhone,
} from "@/lib/pago-movil";
import {
    PUBLIC_BUSINESS_PAYMENT_COLLECTION,
    buildPublicBusinessPaymentPayload,
} from "@/lib/repair-tracking";
import { BUSINESS_RUBROS, getBusinessRubro } from "@/lib/business-rubros";
import { CashiersManager } from "@/components/settings/cashiers-manager";
import { PrinterSettingsCard } from "@/components/settings/printer-settings-card";
import { LegalSettingsSection } from "@/components/settings/legal-settings-section";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const settingsSchema = z.object({
    bcvRate: z.coerce.number().positive("La tasa debe ser mayor a 0"),
    parallelRate: z.coerce.number().positive("La tasa debe ser mayor a 0"),
    profitMargin: z.coerce.number().min(0, "El margen no puede ser negativo"),
    autoUpdateBcv: z.boolean().default(false),
    lastUpdated: z.string().optional(),
    weeklyRent: z.coerce.number().min(0, "Mínimo 0"),
    investmentPercentage: z.coerce.number().min(0).max(100, "Máximo 100%"),
    partnersCount: z.coerce.number().min(1, "Al menos 1 socio"),
    repairInputMode: z.enum(['inventory', 'manual', 'both']).default('both'),
    largeText: z.boolean().default(false),
});

const profileSchema = z.object({
    businessName: z.string().min(2, "Mínimo 2 caracteres"),
    businessType: z.string().default("retail_general"),
    businessAddress: z.string().optional(),
    businessRIF: z.string().optional(),
    businessPhone: z.string().optional()
        .superRefine((value, ctx) => {
            if (!value || !value.trim()) return;
            const normalized = normalizeWhatsAppPhone(value);
            if (!normalized.valid) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: normalized.reason || "Teléfono inválido.",
                });
            }
        })
        .transform((value) => {
            if (!value || !value.trim()) return "";
            const normalized = normalizeWhatsAppPhone(value);
            return normalized.valid ? normalized.digits : value;
        }),
    showInfoOnReceipt: z.boolean().default(false),
    showRateOnReceipt: z.boolean().default(true),
    showTermsOnReceipt: z.boolean().default(true),
    showTicketLogo: z.boolean().default(false),
    showRepairQr: z.boolean().default(true),
    ticketLogoUrl: z.string().optional(),
    printLeftMargin: z.coerce.number().min(0).max(10).default(0),
    repairWarrantyPolicy: z.string().optional(),
    repairPickupPolicy: z.string().optional(),
    repairDisclaimer: z.string().optional(),
    pagoMovilBank: z.string().optional().default(""),
    pagoMovilId: z.string().optional().default(""),
    pagoMovilPhone: z.string().optional().default(""),
    showPagoMovilOnRepairTracking: z.boolean().default(false),
}).superRefine((data, ctx) => {
    if (!data.showPagoMovilOnRepairTracking) return;

    if (!data.pagoMovilBank || !data.pagoMovilBank.trim()) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["pagoMovilBank"],
            message: "Selecciona el banco del Pago Móvil.",
        });
    }
    if (!normalizePagoMovilId(data.pagoMovilId)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["pagoMovilId"],
            message: "Ingresa la Cédula o RIF del titular.",
        });
    }
    if (!isValidPagoMovilPhone(data.pagoMovilPhone)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["pagoMovilPhone"],
            message: "Ingresa un teléfono venezolano válido de 11 dígitos (ej. 04121234567).",
        });
    }
});

type SettingsTab = 'business' | 'printing' | 'team' | 'backup' | 'legal';

/**
 * Redimensiona y comprime un logo en `<canvas>` a máximo 240px de ancho
 * (múltiplo de 8px para compatibilidad directa con ESC/POS `GS v 0`).
 */
async function compressTicketLogoFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("Formato de imagen no válido."));
            img.onload = () => {
                const naturalW = img.naturalWidth || img.width;
                const naturalH = img.naturalHeight || img.height;
                if (!naturalW || !naturalH) {
                    reject(new Error("Dimensiones de imagen inválidas."));
                    return;
                }

                const maxW = 240;
                const maxH = 112;
                let targetW = Math.min(naturalW, maxW);
                let targetH = Math.round((naturalH * targetW) / naturalW);

                if (targetH > maxH) {
                    targetH = maxH;
                    targetW = Math.round((naturalW * targetH) / naturalH);
                }

                const alignedW = Math.max(8, Math.min(240, Math.floor(targetW / 8) * 8));
                const finalH = Math.max(8, targetH);

                const canvas = document.createElement("canvas");
                canvas.width = alignedW;
                canvas.height = finalH;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("No se pudo procesar el lienzo de imagen."));
                    return;
                }

                ctx.fillStyle = "#FFFFFF";
                ctx.fillRect(0, 0, alignedW, finalH);
                const offsetX = Math.floor((alignedW - Math.min(alignedW, targetW)) / 2);
                ctx.drawImage(img, offsetX, 0, Math.min(alignedW, targetW), finalH);

                let dataUrl = canvas.toDataURL("image/webp", 0.82);
                if (!dataUrl.startsWith("data:image/webp")) {
                    dataUrl = canvas.toDataURL("image/png");
                }
                resolve(dataUrl);
            };
            img.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
    });
}

export default function SettingsPage() {
    return (
        <SecurityGate module="settings">
            <SettingsContent />
        </SecurityGate>
    );
}

function SettingsContent() {
    const { toast } = useToast();
    const { firestore, user } = useFirebase();
    const [activeTab, setActiveTab] = useState<SettingsTab>('business');
    const [isSavingProfile, setIsSavingProfile] = useState(false);
    const [isSavingSettings, setIsSavingSettings] = useState(false);
    const [isFetchingOfficialRate, setIsFetchingOfficialRate] = useState(false);
    const [isExportingInventory, setIsExportingInventory] = useState(false);
    const [exportInventoryConfirmOpen, setExportInventoryConfirmOpen] = useState(false);
    const [isProcessingLogo, setIsProcessingLogo] = useState(false);
    const logoInputRef = useRef<HTMLInputElement | null>(null);

    const settingsRef = useMemoFirebase(
        () => (firestore && user ? doc(firestore, 'users', user.uid, 'app-settings', 'main') : null),
        [firestore, user?.uid]
    );

    const userProfileRef = useMemoFirebase(
        () => (firestore && user ? doc(firestore, 'users', user.uid) : null),
        [firestore, user?.uid]
    );

    const handleFetchOfficialRateInSettings = async () => {
        setIsFetchingOfficialRate(true);
        try {
            const res = await fetch(`/api/bcv-rate?t=${Date.now()}`);
            if (!res.ok) throw new Error('API Error');
            const data = await res.json();
            if (data && typeof data.bcvRate === 'number' && data.bcvRate > 0) {
                settingsForm.setValue('bcvRate', parseFloat(data.bcvRate.toFixed(4)), { shouldDirty: true });
                toast({
                    title: "Tasa oficial obtenida",
                    description: `BCV: ${data.bcvRate.toFixed(2)} Bs.`,
                });
            } else {
                toast({ title: "No se pudo obtener la tasa oficial", variant: "destructive" });
            }
        } catch {
            toast({ title: "Error al consultar la tasa oficial", variant: "destructive" });
        } finally {
            setIsFetchingOfficialRate(false);
        }
    };

    const { settings, profile } = useDashboardStore();

    const settingsForm = useForm<z.infer<typeof settingsSchema>>({
        resolver: zodResolver(settingsSchema),
        defaultValues: {
            bcvRate: 1,
            parallelRate: 1,
            profitMargin: 100,
            autoUpdateBcv: false,
            weeklyRent: 40,
            investmentPercentage: 30,
            partnersCount: 2,
            repairInputMode: 'both',
            largeText: false,
        },
    });

    const profileForm = useForm<z.infer<typeof profileSchema>>({
        resolver: zodResolver(profileSchema),
        defaultValues: {
            businessName: "",
            businessType: "retail_general",
            businessAddress: "",
            businessRIF: "",
            businessPhone: "",
            showInfoOnReceipt: false,
            showRateOnReceipt: true,
            showTermsOnReceipt: true,
            showTicketLogo: false,
            showRepairQr: true,
            ticketLogoUrl: "",
            printLeftMargin: 0,
            repairWarrantyPolicy: "",
            repairPickupPolicy: "",
            repairDisclaimer: "",
            pagoMovilBank: "",
            pagoMovilId: "",
            pagoMovilPhone: "",
            showPagoMovilOnRepairTracking: false,
        },
    });

    useEffect(() => {
        if (settings) {
            settingsForm.reset({
                bcvRate: settings.bcvRate,
                parallelRate: settings.parallelRate,
                profitMargin: settings.profitMargin,
                autoUpdateBcv: settings.autoUpdateBcv || false,
                lastUpdated: settings.lastUpdated,
                weeklyRent: settings.weeklyRent ?? 40,
                investmentPercentage: settings.investmentPercentage ?? 30,
                partnersCount: settings.partnersCount ?? 2,
                repairInputMode: settings.repairInputMode || 'both',
                largeText: settings.largeText || false,
            });
        }
    }, [settings, settingsForm]);

    useEffect(() => {
        if (profile) {
            profileForm.reset({
                businessName: (profile.businessName || "").toUpperCase(),
                businessType: getBusinessRubro(profile.businessType).id,
                businessAddress: (profile.businessAddress || "").toUpperCase(),
                businessRIF: (profile.businessRIF || "").toUpperCase(),
                businessPhone: (profile.businessPhone || "").toUpperCase(),
                showInfoOnReceipt: profile.showInfoOnReceipt || false,
                showRateOnReceipt: profile.showRateOnReceipt !== false,
                showTermsOnReceipt: profile.showTermsOnReceipt !== false,
                showTicketLogo: profile.showTicketLogo || false,
                showRepairQr: profile.showRepairQr !== false,
                ticketLogoUrl: profile.ticketLogoUrl || "",
                printLeftMargin: profile.printLeftMargin || 0,
                repairWarrantyPolicy: profile.repairWarrantyPolicy || "4 días por el servicio realizado.",
                repairPickupPolicy: profile.repairPickupPolicy || "7 días máximo una vez notificado...",
                repairDisclaimer: profile.repairDisclaimer || "No nos hacemos responsables...",
                pagoMovilBank: profile.pagoMovilBank || "",
                pagoMovilId: normalizePagoMovilId(profile.pagoMovilId),
                pagoMovilPhone: sanitizePagoMovilPhone(profile.pagoMovilPhone),
                showPagoMovilOnRepairTracking: Boolean(profile.showPagoMovilOnRepairTracking),
            });
        }
    }, [profile, profileForm]);

    const handleSaveSettings = async (values: z.infer<typeof settingsSchema>) => {
        if (!settingsRef) return;
        setIsSavingSettings(true);
        try {
            const updatedAt = new Date().toISOString();
            await setDocumentNonBlocking(
                settingsRef,
                { ...values, lastUpdated: updatedAt },
                { merge: true }
            );
            if (firestore && user) {
                const publicPaymentRef = doc(firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, user.uid);
                void setDocumentNonBlocking(
                    publicPaymentRef,
                    buildPublicBusinessPaymentPayload({
                        ownerUid: user.uid,
                        profile,
                        bcvRate: values.bcvRate,
                        parallelRate: values.parallelRate,
                        now: updatedAt,
                    }),
                    { merge: true }
                );
            }
            settingsForm.reset(values);
            toast({ title: "Parámetros guardados" });
        } catch {
            toast({ variant: "destructive", title: "Error al guardar parámetros" });
        } finally {
            setIsSavingSettings(false);
        }
    };

    const handleSaveProfile = async (values: z.infer<typeof profileSchema>) => {
        if (!userProfileRef || isSavingProfile) return;
        setIsSavingProfile(true);
        try {
            const normalizedValues = {
                ...values,
                pagoMovilBank: values.pagoMovilBank?.trim() || "",
                pagoMovilId: normalizePagoMovilId(values.pagoMovilId),
                pagoMovilPhone: sanitizePagoMovilPhone(values.pagoMovilPhone),
            };
            await setDocumentNonBlocking(userProfileRef, normalizedValues, { merge: true });
            if (firestore && user) {
                const publicPaymentRef = doc(firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, user.uid);
                void setDocumentNonBlocking(
                    publicPaymentRef,
                    buildPublicBusinessPaymentPayload({
                        ownerUid: user.uid,
                        profile: { ...profile, ...normalizedValues },
                        settings,
                    }),
                    { merge: true }
                );
            }
            profileForm.reset(normalizedValues);
            toast({ title: "Cambios guardados correctamente" });
        } catch {
            toast({ variant: "destructive", title: "No se pudieron guardar los datos" });
        } finally {
            setIsSavingProfile(false);
        }
    };

    const handleLogoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            toast({
                variant: "destructive",
                title: "Archivo no válido",
                description: "Selecciona una imagen en formato PNG, JPG o WebP.",
            });
            return;
        }

        setIsProcessingLogo(true);
        try {
            const compressedDataUrl = await compressTicketLogoFile(file);
            profileForm.setValue("ticketLogoUrl", compressedDataUrl, { shouldDirty: true });
            profileForm.setValue("showTicketLogo", true, { shouldDirty: true });
            toast({
                title: "Logo cargado y optimizado",
                description: "Pulsa Guardar tickets y políticas para aplicar los cambios.",
            });
        } catch {
            toast({
                variant: "destructive",
                title: "No se pudo procesar el logo",
                description: "Intenta con otra imagen más liviana en PNG o JPG.",
            });
        } finally {
            setIsProcessingLogo(false);
        }
    };

    const handleRemoveLogo = () => {
        profileForm.setValue("ticketLogoUrl", "", { shouldDirty: true });
        profileForm.setValue("showTicketLogo", false, { shouldDirty: true });
    };

    const runExportInventory = async () => {
        if (!firestore || !user || isExportingInventory) return;
        if (!ensureOnline(toast, 'Exportar inventario')) return;
        setIsExportingInventory(true);
        try {
            const prods: Product[] = [];
            let last: any = null;

            for (;;) {
                const base = collection(firestore, 'users', user.uid, 'products');
                const pageQuery = last
                    ? query(base, orderBy(documentId()), startAfter(last), limit(300))
                    : query(base, orderBy(documentId()), limit(300));

                const snap = await getDocs(pageQuery);
                prods.push(...snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Product));

                if (snap.size < 300) break;
                last = snap.docs[snap.docs.length - 1];
            }

            if (prods.length === 0) {
                toast({ title: "No hay productos para exportar" });
                return;
            }

            const XLSX = await import("xlsx");
            const worksheet = XLSX.utils.json_to_sheet(prods);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Inventario");
            XLSX.writeFile(workbook, "inventario.xlsx");
            toast({ title: "Inventario exportado", description: `${prods.length} productos descargados en Excel.` });
        } catch {
            toast({ variant: "destructive", title: "Error al exportar inventario" });
        } finally {
            setIsExportingInventory(false);
        }
    };

    const handleExportSettings = async () => {
        if (!settings) return;
        const XLSX = await import("xlsx");
        const worksheet = XLSX.utils.json_to_sheet([settings]);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Configuracion");
        XLSX.writeFile(workbook, "configuracion.xlsx");
        toast({ title: "Configuración exportada" });
    };

    const currentLogoUrl = profileForm.watch("ticketLogoUrl");
    const selectedBusinessRubro = getBusinessRubro(profileForm.watch("businessType"));

    const tabs: { id: SettingsTab; label: string; icon: typeof Store }[] = [
        { id: 'business', label: 'Negocio', icon: Store },
        { id: 'printing', label: 'Impresión', icon: Printer },
        { id: 'team', label: 'Cajeros y Seguridad', icon: ShieldCheck },
        { id: 'backup', label: 'Respaldo', icon: Database },
        { id: 'legal', label: 'Legal', icon: FileText },
    ];

    return (
        <div className="min-h-0 flex-1 bg-slate-100/70">
            <main className="max-w-6xl mx-auto space-y-5 px-3.5 py-4 pb-20 sm:px-6 sm:py-5">
                {/* 1. CABECERA Y BARRA DE 5 PESTAÑAS UNIFICADA */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-600 shadow-sm">
                            <Settings className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
                                Configuración
                            </h1>
                            <p className="text-[11px] text-slate-500">
                                Negocio, impresión, cajeros, respaldos y documentación legal
                            </p>
                        </div>
                    </div>

                    {/* Barra segmentada con scroll horizontal limpio en móvil */}
                    <div className="overflow-x-auto no-scrollbar -mx-1 px-1 sm:mx-0 sm:px-0">
                        <div className="inline-flex min-w-full sm:min-w-0 items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-sm">
                            {tabs.map((tab) => {
                                const Icon = tab.icon;
                                const active = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveTab(tab.id)}
                                        className={cn(
                                            "flex flex-1 sm:flex-initial shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all duration-150",
                                            active
                                                ? "bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-600 text-white shadow-sm"
                                                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                                        )}
                                    >
                                        <Icon className="h-3.5 w-3.5 shrink-0" />
                                        <span>{tab.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* PESTAÑA 1: NEGOCIO (Datos del negocio + Parámetros financieros) */}
                {activeTab === 'business' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                        {/* Izquierda (lg:col-span-6): Datos del negocio */}
                        <Form {...profileForm}>
                            <form
                                noValidate
                                onSubmit={profileForm.handleSubmit(handleSaveProfile)}
                                className="lg:col-span-6 flex flex-col"
                            >
                                <section className="flex-1 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col">
                                    <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                                            <Store className="h-4 w-4" />
                                        </div>
                                        <div className="min-w-0">
                                            <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                                Datos del negocio
                                            </h2>
                                            <p className="text-[11px] text-slate-500">
                                                Identificación comercial impresa en tus comprobantes
                                            </p>
                                        </div>
                                    </div>

                                    <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                                        <FormField
                                            control={profileForm.control}
                                            name="businessType"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1 sm:col-span-2">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Tipo de negocio / Rubro
                                                    </FormLabel>
                                                    <FormControl>
                                                        <select
                                                            {...field}
                                                            onChange={(event) => {
                                                                const rubro = getBusinessRubro(event.target.value);
                                                                field.onChange(rubro.id);
                                                            }}
                                                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-base font-medium text-slate-900 transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:text-xs"
                                                        >
                                                            {BUSINESS_RUBROS.map((rubro) => (
                                                                <option key={rubro.id} value={rubro.id}>
                                                                    {rubro.label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </FormControl>
                                                    <p className="text-[10px] leading-relaxed text-slate-500">
                                                        {selectedBusinessRubro.mode}
                                                    </p>
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={profileForm.control}
                                            name="businessName"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Nombre del negocio
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            placeholder="Mi Negocio C.A."
                                                            className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-medium uppercase text-slate-900"
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={profileForm.control}
                                            name="businessRIF"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        RIF / Identificación fiscal
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            placeholder="J-12345678-0"
                                                            className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-medium uppercase text-slate-900"
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={profileForm.control}
                                            name="businessPhone"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Teléfono de contacto
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            type="tel"
                                                            inputMode="tel"
                                                            placeholder="0412-0000000"
                                                            onChange={(e) => field.onChange(sanitizePhoneInput(e.target.value))}
                                                            className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-medium text-slate-900"
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={profileForm.control}
                                            name="businessAddress"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Dirección / Ubicación
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            placeholder="Av. Principal, Local 1"
                                                            className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-medium uppercase text-slate-900"
                                                        />
                                                    </FormControl>
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    <div className="mt-auto pt-4 border-t border-slate-100 flex justify-end">
                                        <Button
                                            type="submit"
                                            disabled={!profileForm.formState.isDirty || isSavingProfile}
                                            className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white shadow-sm hover:opacity-95 transition-all duration-150 active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto"
                                        >
                                            {isSavingProfile ? (
                                                <>
                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                    Guardando...
                                                </>
                                            ) : (
                                                <>
                                                    <Save className="mr-1.5 h-3.5 w-3.5" />
                                                    Guardar datos
                                                </>
                                            )}
                                        </Button>
                                    </div>
                                </section>
                            </form>
                        </Form>

                        {/* Derecha (lg:col-span-6): Parámetros financieros */}
                        <Form {...settingsForm}>
                            <form
                                noValidate
                                onSubmit={settingsForm.handleSubmit(handleSaveSettings)}
                                className="lg:col-span-6 flex flex-col"
                            >
                                <section className="flex-1 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col">
                                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3.5">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50 text-emerald-600">
                                                <PiggyBank className="h-4 w-4" />
                                            </div>
                                            <div className="min-w-0">
                                                <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                                    Parámetros financieros
                                                </h2>
                                                <p className="text-[11px] text-slate-500">
                                                    Tasa BCV, reposición y margen global
                                                </p>
                                            </div>
                                        </div>

                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={handleFetchOfficialRateInSettings}
                                            disabled={isFetchingOfficialRate}
                                            className="h-8 rounded-lg border-blue-200/80 bg-blue-50/50 px-2.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50 transition-all duration-150 active:scale-[0.98]"
                                        >
                                            <RefreshCw className={cn("mr-1.5 h-3 w-3", isFetchingOfficialRate && "animate-spin")} />
                                            {isFetchingOfficialRate ? "Consultando..." : "Consultar BCV"}
                                        </Button>
                                    </div>

                                    <div className="mt-4 space-y-3.5">
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                            <FormField
                                                control={settingsForm.control}
                                                name="bcvRate"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1">
                                                        <FormLabel className="text-[11px] font-medium text-slate-600">
                                                            Tasa BCV (Bs.)
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Input
                                                                type="number"
                                                                inputMode="decimal"
                                                                step="0.0001"
                                                                placeholder="0.00"
                                                                {...field}
                                                                value={field.value === 0 ? '' : (field.value ?? '')}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    field.onChange(val === '' ? 0 : parseFloat(val) || 0);
                                                                }}
                                                                className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-semibold tabular-nums text-emerald-700"
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={settingsForm.control}
                                                name="parallelRate"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1">
                                                        <FormLabel className="text-[11px] font-medium text-slate-600">
                                                            Reposición (Bs.)
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Input
                                                                type="number"
                                                                inputMode="decimal"
                                                                step="0.0001"
                                                                placeholder="0.00"
                                                                {...field}
                                                                value={field.value === 0 ? '' : (field.value ?? '')}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    field.onChange(val === '' ? 0 : parseFloat(val) || 0);
                                                                }}
                                                                className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-semibold tabular-nums text-slate-900"
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={settingsForm.control}
                                                name="profitMargin"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1">
                                                        <FormLabel className="text-[11px] font-medium text-slate-600">
                                                            Margen global (%)
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Input
                                                                type="number"
                                                                inputMode="decimal"
                                                                placeholder="0"
                                                                {...field}
                                                                value={field.value === 0 ? '' : (field.value ?? '')}
                                                                onChange={(e) => {
                                                                    const val = e.target.value;
                                                                    field.onChange(val === '' ? 0 : parseFloat(val) || 0);
                                                                }}
                                                                className="h-9 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-semibold tabular-nums text-blue-700"
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                        </div>

                                        <FormField
                                            control={settingsForm.control}
                                            name="autoUpdateBcv"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Sincronización automática BCV
                                                        </Label>
                                                        <p className="text-[10px] text-slate-500">
                                                            Actualiza la tasa automáticamente a las 7:00, 15:00 y 20:00.
                                                        </p>
                                                    </div>
                                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                                </div>
                                            )}
                                        />
                                    </div>

                                    <div className="mt-auto pt-4 border-t border-slate-100 flex justify-end">
                                        <Button
                                            type="submit"
                                            disabled={isSavingSettings || !settingsForm.formState.isDirty}
                                            className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white shadow-sm hover:opacity-95 transition-all duration-150 active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto"
                                        >
                                            {isSavingSettings ? (
                                                <>
                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                    Guardando...
                                                </>
                                            ) : (
                                                <>
                                                    <Save className="mr-1.5 h-3.5 w-3.5" />
                                                    Guardar parámetros
                                                </>
                                            )}
                                        </Button>
                                    </div>
                                </section>
                            </form>
                        </Form>

                        {/* Fila inferior completa (lg:col-span-12): Pago Móvil del negocio */}
                        <Form {...profileForm}>
                            <form
                                noValidate
                                onSubmit={profileForm.handleSubmit(handleSaveProfile)}
                                className="lg:col-span-12 flex flex-col"
                            >
                                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col gap-4">
                                    <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                                            <Smartphone className="h-4 w-4" />
                                        </div>
                                        <div className="min-w-0">
                                            <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                                Pago Móvil del negocio
                                            </h2>
                                            <p className="text-[11px] text-slate-500">
                                                Datos bancarios para cobrar saldos pendientes desde el seguimiento QR
                                            </p>
                                        </div>
                                    </div>

                                    {profile && profile.enableRepairs !== false && (
                                        <FormField
                                            control={profileForm.control}
                                            name="showPagoMovilOnRepairTracking"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar Pago Móvil en el seguimiento QR de reparaciones
                                                        </Label>
                                                        <p className="text-[11px] text-slate-500">
                                                            Cuando un cliente escanee el QR de su reparación con saldo pendiente, verá estos datos y el monto calculado en Bs.
                                                        </p>
                                                    </div>
                                                    <Switch
                                                        checked={Boolean(field.value)}
                                                        onCheckedChange={field.onChange}
                                                        aria-label="Mostrar Pago Móvil en el seguimiento QR de reparaciones"
                                                    />
                                                </div>
                                            )}
                                        />
                                    )}

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <FormField
                                            control={profileForm.control}
                                            name="pagoMovilBank"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Banco
                                                    </FormLabel>
                                                    <Select
                                                        value={field.value || ""}
                                                        onValueChange={field.onChange}
                                                    >
                                                        <FormControl>
                                                            <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-base sm:text-xs font-medium text-slate-900">
                                                                <SelectValue placeholder="Selecciona un banco" />
                                                            </SelectTrigger>
                                                        </FormControl>
                                                        <SelectContent className="bg-white border-slate-200 text-slate-900 shadow-xl max-h-64">
                                                            {VENEZUELA_BANKS.map((bank) => (
                                                                <SelectItem key={bank} value={bank} className="text-xs">
                                                                    {bank}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />

                                        <FormField
                                            control={profileForm.control}
                                            name="pagoMovilId"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Cédula o RIF
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            placeholder="V-12345678 / J-123456789"
                                                            onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                                            className="h-10 rounded-lg border-slate-200 bg-white font-mono text-base sm:text-xs font-medium uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400"
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />

                                        <FormField
                                            control={profileForm.control}
                                            name="pagoMovilPhone"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-[11px] font-medium text-slate-600">
                                                        Teléfono Pago Móvil
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            type="tel"
                                                            inputMode="numeric"
                                                            maxLength={11}
                                                            placeholder="04121234567"
                                                            onChange={(e) => field.onChange(sanitizePagoMovilPhone(e.target.value))}
                                                            className="h-10 rounded-lg border-slate-200 bg-white font-mono text-base sm:text-xs font-medium tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400"
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    <div className="pt-3 border-t border-slate-100 flex justify-end">
                                        <Button
                                            type="submit"
                                            disabled={!profileForm.formState.isDirty || isSavingProfile}
                                            className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white shadow-sm hover:opacity-95 transition-all duration-150 active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto"
                                        >
                                            {isSavingProfile ? (
                                                <>
                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                    Guardando...
                                                </>
                                            ) : (
                                                <>
                                                    <Save className="mr-1.5 h-3.5 w-3.5" />
                                                    Guardar Pago Móvil
                                                </>
                                            )}
                                        </Button>
                                    </div>
                                </section>
                            </form>
                        </Form>
                    </div>
                )}

                {/* PESTAÑA 2: IMPRESIÓN (Fila 1: Logo y Preferencias + Políticas | Fila 2: ESC/POS) */}
                {activeTab === 'printing' && (
                    <Form {...profileForm}>
                        <form
                            noValidate
                            onSubmit={profileForm.handleSubmit(handleSaveProfile)}
                            className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
                        >
                            {/* Fila 1 - Izquierda (lg:col-span-5): Logo y Preferencias del ticket */}
                            <section className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col">
                                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                                        <Receipt className="h-4 w-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                            Logo y preferencias del ticket
                                        </h2>
                                        <p className="text-[11px] text-slate-500">
                                            Encabezado gráfico y datos visibles en recibos
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-4 space-y-3.5">
                                    {/* Bloque de Logo para ticket con simulación térmica */}
                                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <div>
                                                <p className="text-xs font-semibold text-slate-800">
                                                    Logo para ticket (PNG, JPG, WebP)
                                                </p>
                                                <p className="text-[10px] text-slate-500">
                                                    Optimizado automáticamente a 240px monocromo
                                                </p>
                                            </div>
                                            <input
                                                ref={logoInputRef}
                                                type="file"
                                                accept="image/png,image/jpeg,image/webp"
                                                onChange={handleLogoFileChange}
                                                className="hidden"
                                            />
                                            <div className="flex items-center gap-1.5">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    onClick={() => logoInputRef.current?.click()}
                                                    disabled={isProcessingLogo}
                                                    className="h-8 px-2.5 text-xs font-medium rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98]"
                                                >
                                                    {isProcessingLogo ? (
                                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-blue-600" />
                                                    ) : (
                                                        <ImagePlus className="mr-1.5 h-3.5 w-3.5 text-blue-600" />
                                                    )}
                                                    {currentLogoUrl ? "Cambiar" : "Subir logo"}
                                                </Button>
                                                {currentLogoUrl && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={handleRemoveLogo}
                                                        aria-label="Quitar logo"
                                                        className="h-8 w-8 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Vista previa en blanco y negro simulando papel térmico */}
                                        {currentLogoUrl ? (
                                            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={currentLogoUrl}
                                                    alt="Vista previa térmica del logo"
                                                    className="max-w-[140px] max-h-[64px] object-contain mx-auto grayscale contrast-125"
                                                />
                                                <span className="mt-1.5 text-[10px] font-mono text-slate-400">
                                                    Vista previa en papel térmico
                                                </span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white px-3 py-4 text-center">
                                                <p className="text-[11px] text-slate-400">
                                                    Sin logo cargado · Se imprimirá el nombre del negocio en texto.
                                                </p>
                                            </div>
                                        )}

                                        <FormField
                                            control={profileForm.control}
                                            name="showTicketLogo"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar logo en tickets
                                                        </Label>
                                                        <p className="text-[10px] text-slate-500">
                                                            Imprime el logo en navegador y térmica ESC/POS.
                                                        </p>
                                                    </div>
                                                    <Switch
                                                        checked={Boolean(field.value && currentLogoUrl)}
                                                        disabled={!currentLogoUrl}
                                                        onCheckedChange={field.onChange}
                                                    />
                                                </div>
                                            )}
                                        />

                                        {profile && profile.enableRepairs !== false && (
                                            <FormField
                                                control={profileForm.control}
                                                name="showRepairQr"
                                                render={({ field }) => (
                                                    <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5">
                                                        <div className="space-y-0.5">
                                                            <Label className="text-xs font-medium text-slate-800">
                                                                Mostrar código QR de seguimiento en tickets
                                                            </Label>
                                                            <p className="text-[10px] text-slate-500">
                                                                Permite al cliente escanear el ticket para ver el estado de su reparación.
                                                            </p>
                                                        </div>
                                                        <Switch
                                                            checked={field.value !== false}
                                                            onCheckedChange={field.onChange}
                                                            aria-label="Mostrar código QR de seguimiento en tickets"
                                                        />
                                                    </div>
                                                )}
                                            />
                                        )}
                                    </div>

                                    {/* Switches de preferencias del ticket */}
                                    <div className="space-y-2.5">
                                        <FormField
                                            control={profileForm.control}
                                            name="showRateOnReceipt"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar tasa BCV
                                                        </Label>
                                                        <p className="text-[10px] text-slate-500">
                                                            Imprime la tasa de referencia al pie del recibo.
                                                        </p>
                                                    </div>
                                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                                </div>
                                            )}
                                        />

                                        <FormField
                                            control={profileForm.control}
                                            name="showInfoOnReceipt"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar dirección y RIF
                                                        </Label>
                                                        <p className="text-[10px] text-slate-500">
                                                            Incluye tus datos fiscales en el encabezado.
                                                        </p>
                                                    </div>
                                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                                </div>
                                            )}
                                        />
                                    </div>
                                </div>
                            </section>

                            {/* Fila 1 - Derecha (lg:col-span-7): Políticas para tickets de reparación */}
                            <section className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col">
                                <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                                        <Wrench className="h-4 w-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                            Políticas para tickets de reparación
                                        </h2>
                                        <p className="text-[11px] text-slate-500">
                                            Condiciones de garantía y retiro impresas al pie de la orden del cliente
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-4 space-y-3.5">
                                    <FormField
                                        control={profileForm.control}
                                        name="repairWarrantyPolicy"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                <FormLabel className="text-[11px] font-medium text-slate-600">
                                                    Garantía del servicio
                                                </FormLabel>
                                                <FormControl>
                                                    <Textarea
                                                        {...field}
                                                        rows={3}
                                                        placeholder="Ej: 4 días de garantía sobre el servicio realizado..."
                                                        className="min-h-[76px] resize-none rounded-lg border-slate-200 bg-white text-base sm:text-xs leading-relaxed text-slate-800"
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={profileForm.control}
                                        name="repairPickupPolicy"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                <FormLabel className="text-[11px] font-medium text-slate-600">
                                                    Política de retiro de equipos
                                                </FormLabel>
                                                <FormControl>
                                                    <Textarea
                                                        {...field}
                                                        rows={3}
                                                        placeholder="Ej: 7 días máximo para retirar una vez notificado..."
                                                        className="min-h-[76px] resize-none rounded-lg border-slate-200 bg-white text-base sm:text-xs leading-relaxed text-slate-800"
                                                    />
                                                </FormControl>
                                            </FormItem>
                                        )}
                                    />
                                </div>

                                <div className="mt-auto pt-4 border-t border-slate-100 flex justify-end">
                                    <Button
                                        type="submit"
                                        disabled={!profileForm.formState.isDirty || isSavingProfile}
                                        className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white shadow-sm hover:opacity-95 transition-all duration-150 active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto"
                                    >
                                        {isSavingProfile ? (
                                            <>
                                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                Guardando...
                                            </>
                                        ) : (
                                            <>
                                                <Save className="mr-1.5 h-3.5 w-3.5" />
                                                Guardar tickets y políticas
                                            </>
                                        )}
                                    </Button>
                                </div>
                            </section>

                            {/* Fila 2 (lg:col-span-12): Impresión térmica directa ESC/POS */}
                            <div className="lg:col-span-12">
                                <PrinterSettingsCard />
                            </div>
                        </form>
                    </Form>
                )}

                {/* PESTAÑA 3: CAJEROS Y SEGURIDAD */}
                {activeTab === 'team' && <CashiersManager />}

                {/* PESTAÑA 4: RESPALDO */}
                {activeTab === 'backup' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                        <section className="lg:col-span-12 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col">
                            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50 text-blue-600">
                                    <FileSpreadsheet className="h-4 w-4" />
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-[13px] font-semibold tracking-tight text-slate-900">
                                        Respaldo y exportación
                                    </h2>
                                    <p className="text-[11px] text-slate-500">
                                        Descarga copias locales en formato Excel (.xlsx) de tu inventario y parámetros del sistema
                                    </p>
                                </div>
                            </div>

                            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 flex flex-col justify-between gap-3">
                                    <div className="space-y-1">
                                        <h3 className="text-xs font-semibold text-slate-900">
                                            Catálogo de inventario completo
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-slate-500">
                                            Genera una hoja de cálculo con todos los productos, códigos SKU, precios de costo, venta y existencias actuales.
                                        </p>
                                    </div>
                                    <div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={() => setExportInventoryConfirmOpen(true)}
                                            disabled={isExportingInventory}
                                            className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] w-full sm:w-auto"
                                        >
                                            {isExportingInventory ? (
                                                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin text-blue-600" />
                                            ) : (
                                                <DownloadCloud className="mr-2 h-3.5 w-3.5 text-blue-600" />
                                            )}
                                            <span>
                                                {isExportingInventory ? "Exportando inventario..." : "Exportar inventario (.xlsx)"}
                                            </span>
                                        </Button>
                                    </div>
                                </div>

                                <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 flex flex-col justify-between gap-3">
                                    <div className="space-y-1">
                                        <h3 className="text-xs font-semibold text-slate-900">
                                            Parámetros y configuraciones
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-slate-500">
                                            Descarga un respaldo rápido con las tasas de cambio configuradas, márgenes de ganancia y ajustes operativos.
                                        </p>
                                    </div>
                                    <div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={handleExportSettings}
                                            className="h-9 px-3.5 text-xs sm:text-sm font-medium rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] w-full sm:w-auto"
                                        >
                                            <DownloadCloud className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                                            <span>Exportar configuraciones (.xlsx)</span>
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </section>
                    </div>
                )}

                {/* PESTAÑA 5: LEGAL */}
                {activeTab === 'legal' && <LegalSettingsSection />}
            </main>

            {/* Confirmación limpia para exportar inventario completo */}
            <AlertDialog open={exportInventoryConfirmOpen} onOpenChange={setExportInventoryConfirmOpen}>
                <AlertDialogContent className="w-[calc(100%-1.5rem)] gap-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-0 shadow-xl sm:max-w-[400px] sm:p-0">
                    <div className="px-5 py-5">
                        <AlertDialogHeader className="space-y-2 text-left">
                            <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-600">
                                    <DownloadCloud className="h-4 w-4" />
                                </div>
                                <AlertDialogTitle className="text-base font-semibold text-slate-900">
                                    ¿Exportar inventario completo?
                                </AlertDialogTitle>
                            </div>
                            <AlertDialogDescription className="text-xs leading-relaxed text-slate-500">
                                Se leerán todos los productos del inventario desde Firestore para generar el archivo Excel. ¿Deseas continuar?
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                    </div>
                    <AlertDialogFooter className="flex-row justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3.5">
                        <AlertDialogCancel className="mt-0 h-9 rounded-lg border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50">
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setExportInventoryConfirmOpen(false);
                                void runExportInventory();
                            }}
                            className="h-9 rounded-lg bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-600 text-xs font-semibold text-white hover:opacity-95"
                        >
                            Exportar Excel
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
