"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
    RefreshCw,
    Loader2,
    Trash2,
    ChevronRight,
    ChevronDown,
} from "lucide-react";
import { SmoothCollapse } from "@/components/ui/smooth-collapse";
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
import { CashiersManager } from "@/components/settings/cashiers-manager";
import { PrinterSettingsCard } from "@/components/settings/printer-settings-card";
import { LegalSettingsSection } from "@/components/settings/legal-settings-section";
import { SettingsCard, SETTINGS_INPUT_CLASS } from "@/components/settings/settings-card";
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
    const [pagoMovilOpen, setPagoMovilOpen] = useState(false);
    const [policiesOpen, setPoliciesOpen] = useState(false);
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
                businessName: profile.businessName || "",
                businessAddress: profile.businessAddress || "",
                businessRIF: profile.businessRIF || "",
                businessPhone: profile.businessPhone || "",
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

    const handleSaveBusinessTab = async () => {
        const profileDirty = profileForm.formState.isDirty;
        const settingsDirty = settingsForm.formState.isDirty;
        if ((!profileDirty && !settingsDirty) || isSavingProfile || isSavingSettings) return;

        let valid = true;
        if (profileDirty) {
            const profileOk = await profileForm.trigger();
            if (!profileOk) valid = false;
        }
        if (settingsDirty) {
            const settingsOk = await settingsForm.trigger();
            if (!settingsOk) valid = false;
        }
        if (!valid) {
            toast({
                variant: "destructive",
                title: "Revisa los campos resaltados",
                description: "Corrige los datos inválidos antes de guardar.",
            });
            return;
        }

        const updatedAt = new Date().toISOString();
        setIsSavingProfile(profileDirty);
        setIsSavingSettings(settingsDirty);

        try {
            let nextProfile = profile;
            let nextSettings = settings;

            if (settingsDirty && settingsRef) {
                const sValues = settingsForm.getValues();
                await setDocumentNonBlocking(
                    settingsRef,
                    { ...sValues, lastUpdated: updatedAt },
                    { merge: true }
                );
                settingsForm.reset(sValues);
                nextSettings = { ...(settings || { currency: "USD" }), ...sValues, lastUpdated: updatedAt };
            }

            if (profileDirty && userProfileRef) {
                const rawP = profileForm.getValues();
                const parsedP = profileSchema.parse(rawP);
                const normalizedValues = {
                    ...parsedP,
                    pagoMovilBank: parsedP.pagoMovilBank?.trim() || "",
                    pagoMovilId: normalizePagoMovilId(parsedP.pagoMovilId),
                    pagoMovilPhone: sanitizePagoMovilPhone(parsedP.pagoMovilPhone),
                };
                await setDocumentNonBlocking(userProfileRef, normalizedValues, { merge: true });
                profileForm.reset(normalizedValues);
                nextProfile = { ...(profile as any), ...normalizedValues };
            }

            if (firestore && user) {
                const publicPaymentRef = doc(firestore, PUBLIC_BUSINESS_PAYMENT_COLLECTION, user.uid);
                void setDocumentNonBlocking(
                    publicPaymentRef,
                    buildPublicBusinessPaymentPayload({
                        ownerUid: user.uid,
                        profile: nextProfile,
                        settings: nextSettings,
                        now: updatedAt,
                    }),
                    { merge: true }
                );
            }

            toast({ title: "Cambios guardados correctamente" });
        } catch {
            toast({ variant: "destructive", title: "No se pudieron guardar los cambios" });
        } finally {
            setIsSavingProfile(false);
            setIsSavingSettings(false);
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
    const watchedBcvRate = Number(settingsForm.watch("bcvRate") || 0);
    const watchedAutoUpdateBcv = Boolean(settingsForm.watch("autoUpdateBcv"));
    const isBusinessDirty = profileForm.formState.isDirty || settingsForm.formState.isDirty;
    const isSavingBusiness = isSavingProfile || isSavingSettings;
    const tabsScrollRef = useRef<HTMLDivElement | null>(null);
    const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);

    useEffect(() => {
        const el = tabsScrollRef.current;
        if (!el) return;
        const update = () => {
            setCanScrollTabsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
        };
        update();
        el.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);
        return () => {
            el.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, []);

    const tabs: { id: SettingsTab; label: string }[] = [
        { id: 'business', label: 'Negocio' },
        { id: 'printing', label: 'Impresión' },
        { id: 'team', label: 'Cajeros y Seguridad' },
        { id: 'backup', label: 'Respaldo' },
        { id: 'legal', label: 'Legal' },
    ];

    return (
        <div className="min-h-0 flex-1 bg-white">
            <main className="w-full max-w-5xl mx-auto space-y-7 px-4 pt-6 pb-28 sm:px-7 sm:pt-8 md:pb-24">
                {/* 1. CABECERA LIMPIA Y BARRA DE 5 PESTAÑAS EN FILA CON INDICADOR DE DESPLAZAMIENTO */}
                <div className="flex items-center justify-start border-b border-slate-200/80 pb-3.5">

                    {/* Barra de pestañas sin contenedor gris ni punto, solo fondo del botón activo */}
                    <div className="relative w-full sm:w-auto">
                        <div
                            ref={tabsScrollRef}
                            className="overflow-x-auto no-scrollbar"
                        >
                            <div className="inline-flex items-center gap-1 min-w-max pr-7 sm:pr-0">
                                {tabs.map((tab) => {
                                    const active = activeTab === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            aria-current={active ? "page" : undefined}
                                            onClick={() => setActiveTab(tab.id)}
                                            className={cn(
                                                "flex h-8 shrink-0 items-center justify-center rounded-lg px-3 text-xs whitespace-nowrap transition-all duration-150 active:scale-[0.98]",
                                                active
                                                    ? "bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-600 text-white font-semibold shadow-sm shadow-blue-600/25 hover:from-blue-500 hover:to-indigo-500"
                                                    : "font-medium text-slate-600 hover:bg-blue-50/90 hover:text-blue-700"
                                            )}
                                        >
                                            <span>{tab.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {canScrollTabsRight && (
                            <button
                                type="button"
                                aria-label="Ver más pestañas de configuración"
                                onClick={() => {
                                    tabsScrollRef.current?.scrollBy({ left: 160, behavior: "smooth" });
                                }}
                                className="sm:hidden absolute right-0 top-0 bottom-0 flex items-center justify-end bg-gradient-to-l from-white via-white/95 to-transparent pl-6 pr-1 text-blue-600 active:text-blue-800"
                            >
                                <ChevronRight className="h-4 w-4 animate-pulse" />
                            </button>
                        )}
                    </div>
                </div>

                {/* PESTAÑA 1: NEGOCIO (1 sola columna de ancho completo) */}
                {activeTab === 'business' && (
                    <div className="space-y-5">
                        {/* Datos del negocio + Pago Móvil */}
                        <Form {...profileForm}>
                            <SettingsCard
                                title="Datos del negocio"
                                subtitle="Identificación comercial impresa en tus comprobantes"
                            >
                                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                                    <FormField
                                        control={profileForm.control}
                                        name="businessName"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                <FormLabel className="text-xs font-medium text-slate-600">
                                                    Nombre del negocio
                                                </FormLabel>
                                                <FormControl>
                                                    <Input
                                                        {...field}
                                                        placeholder="Mi Negocio C.A."
                                                        className={SETTINGS_INPUT_CLASS}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={profileForm.control}
                                        name="businessRIF"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                <FormLabel className="text-xs font-medium text-slate-600">
                                                    RIF / Identificación fiscal
                                                </FormLabel>
                                                <FormControl>
                                                    <Input
                                                        {...field}
                                                        placeholder="J-12345678-0"
                                                        className={SETTINGS_INPUT_CLASS}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={profileForm.control}
                                        name="businessPhone"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                <FormLabel className="text-xs font-medium text-slate-600">
                                                    Teléfono de contacto
                                                </FormLabel>
                                                <FormControl>
                                                    <Input
                                                        {...field}
                                                        type="tel"
                                                        inputMode="tel"
                                                        placeholder="0412-0000000"
                                                        onChange={(e) => field.onChange(sanitizePhoneInput(e.target.value))}
                                                        className={SETTINGS_INPUT_CLASS}
                                                    />
                                                </FormControl>
                                                <FormMessage className="text-[11px]" />
                                            </FormItem>
                                        )}
                                    />
                                    <FormField
                                        control={profileForm.control}
                                        name="businessAddress"
                                        render={({ field }) => (
                                            <FormItem className="space-y-1">
                                                    <FormLabel className="text-xs font-medium text-slate-600">
                                                        Dirección / Ubicación
                                                    </FormLabel>
                                                    <FormControl>
                                                        <Input
                                                            {...field}
                                                            placeholder="Av. Principal, Local 1"
                                                            className={SETTINGS_INPUT_CLASS}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                    </div>

                                    {/* Pago Móvil en bloque desplegable compacto */}
                                    <div className="mt-4 border-t border-slate-200/80 pt-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setPagoMovilOpen((prev) => !prev)}
                                                className="flex items-center gap-2 text-left group min-w-0"
                                            >
                                                <ChevronDown
                                                    className={cn(
                                                        "h-4 w-4 text-slate-400 transition-transform duration-200 shrink-0 group-hover:text-slate-600",
                                                        pagoMovilOpen && "rotate-180 text-slate-700"
                                                    )}
                                                />
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <p className="text-xs font-semibold text-slate-900">
                                                            Pago Móvil del negocio
                                                        </p>
                                                        {profileForm.watch("showPagoMovilOnRepairTracking") ? (
                                                            <span className="rounded-full bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                                                Activo en QR
                                                            </span>
                                                        ) : (
                                                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                                                                Opcional
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-[11px] text-slate-500">
                                                        Se muestra en el seguimiento QR si hay saldo pendiente
                                                    </p>
                                                </div>
                                            </button>
                                            {profile && profile.enableRepairs !== false && (
                                                <FormField
                                                    control={profileForm.control}
                                                    name="showPagoMovilOnRepairTracking"
                                                    render={({ field }) => (
                                                        <label className="flex items-center gap-2 cursor-pointer select-none">
                                                            <span className="text-[11px] font-medium text-slate-600">
                                                                Mostrar en QR
                                                            </span>
                                                            <Switch
                                                                checked={Boolean(field.value)}
                                                                onCheckedChange={(checked) => {
                                                                    field.onChange(checked);
                                                                    if (checked) setPagoMovilOpen(true);
                                                                }}
                                                                aria-label="Mostrar Pago Móvil en el seguimiento QR de reparaciones"
                                                            />
                                                        </label>
                                                    )}
                                                />
                                            )}
                                        </div>

                                        <SmoothCollapse
                                            open={
                                                pagoMovilOpen ||
                                                Boolean(
                                                    profileForm.formState.errors.pagoMovilBank ||
                                                    profileForm.formState.errors.pagoMovilId ||
                                                    profileForm.formState.errors.pagoMovilPhone
                                                )
                                            }
                                            collapseMargin={false}
                                        >
                                            <div className="pt-3 grid grid-cols-1 gap-3.5 md:grid-cols-3">
                                                <FormField
                                                    control={profileForm.control}
                                                    name="pagoMovilBank"
                                                    render={({ field }) => (
                                                        <FormItem className="space-y-1">
                                                            <FormLabel className="text-xs font-medium text-slate-600">
                                                                Banco
                                                            </FormLabel>
                                                            <Select
                                                                value={field.value || ""}
                                                                onValueChange={field.onChange}
                                                            >
                                                                <FormControl>
                                                                    <SelectTrigger className={SETTINGS_INPUT_CLASS}>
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
                                                            <FormLabel className="text-xs font-medium text-slate-600">
                                                                Cédula / RIF
                                                            </FormLabel>
                                                            <FormControl>
                                                                <Input
                                                                    {...field}
                                                                    placeholder="V-12345678"
                                                                    onChange={field.onChange}
                                                                    className={cn(SETTINGS_INPUT_CLASS, "font-mono placeholder:font-sans")}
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
                                                            <FormLabel className="text-xs font-medium text-slate-600">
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
                                                                    className={cn(SETTINGS_INPUT_CLASS, "font-mono tabular-nums placeholder:font-sans")}
                                                                />
                                                            </FormControl>
                                                            <FormMessage className="text-[11px]" />
                                                        </FormItem>
                                                    )}
                                                />
                                            </div>
                                        </SmoothCollapse>
                                    </div>
                                </SettingsCard>
                            </Form>

                            {/* Derecha (lg:col-span-6): Parámetros financieros */}
                            <Form {...settingsForm}>
                                <SettingsCard
                                    title="Parámetros financieros"
                                    subtitle="Tasa BCV, reposición y margen global"
                                    headerAction={
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={handleFetchOfficialRateInSettings}
                                            disabled={isFetchingOfficialRate}
                                            className="h-8 rounded-lg border-blue-200/80 bg-white px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-50 transition-all duration-150 active:scale-[0.98]"
                                        >
                                            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", isFetchingOfficialRate && "animate-spin")} />
                                            {isFetchingOfficialRate ? "Consultando..." : "Consultar BCV"}
                                        </Button>
                                    }
                                    bodyClassName="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
                                >
                                    <div className="lg:col-span-5 rounded-xl bg-slate-50 border border-slate-200/75 p-3.5 space-y-2.5">
                                        <FormField
                                            control={settingsForm.control}
                                            name="autoUpdateBcv"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Sincronización automática BCV
                                                        </Label>
                                                        <p className="text-[11px] text-slate-500">
                                                            Actualiza a las 7:00, 15:00 y 20:00.
                                                        </p>
                                                    </div>
                                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                                </div>
                                            )}
                                        />

                                        {watchedAutoUpdateBcv && (
                                            <div className="flex items-center justify-between gap-2 border-t border-slate-200/75 pt-2.5 text-xs">
                                                <span className="text-slate-500">Tasa BCV sincronizada</span>
                                                <span className="font-semibold tabular-nums text-emerald-700">
                                                    Bs {watchedBcvRate > 0 ? watchedBcvRate.toFixed(4) : "0.0000"}
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    <div className={cn("lg:col-span-7 grid grid-cols-1 gap-3.5", watchedAutoUpdateBcv ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
                                        {!watchedAutoUpdateBcv && (
                                            <FormField
                                                control={settingsForm.control}
                                                name="bcvRate"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1">
                                                        <FormLabel className="text-xs font-medium text-slate-600">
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
                                                                className={cn(SETTINGS_INPUT_CLASS, "font-semibold tabular-nums text-emerald-700")}
                                                            />
                                                        </FormControl>
                                                        <FormMessage className="text-[11px]" />
                                                    </FormItem>
                                                )}
                                            />
                                        )}
                                        <FormField
                                            control={settingsForm.control}
                                            name="parallelRate"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-xs font-medium text-slate-600">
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
                                                            className={cn(SETTINGS_INPUT_CLASS, "font-semibold tabular-nums")}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                        <FormField
                                            control={settingsForm.control}
                                            name="profitMargin"
                                            render={({ field }) => (
                                                <FormItem className="space-y-1">
                                                    <FormLabel className="text-xs font-medium text-slate-600">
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
                                                            className={cn(SETTINGS_INPUT_CLASS, "font-semibold tabular-nums text-blue-700")}
                                                        />
                                                    </FormControl>
                                                    <FormMessage className="text-[11px]" />
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                </SettingsCard>
                            </Form>
                    </div>
                )}

                {/* PESTAÑA 2: IMPRESIÓN (1 sola columna agrupada) */}
                {activeTab === 'printing' && (
                    <div className="space-y-5">
                        <Form {...profileForm}>
                            <form
                                noValidate
                                onSubmit={profileForm.handleSubmit(handleSaveProfile)}
                                className="space-y-5"
                            >
                                {/* Tarjeta 1: Logo y Preferencias del ticket */}
                                <SettingsCard
                                    title="Logo y preferencias del ticket"
                                    subtitle="Encabezado gráfico y datos visibles en recibos"
                                    bodyClassName="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
                                >
                                    {/* Izquierda (lg:col-span-5): Bloque de Logo con simulación térmica */}
                                    <div className="lg:col-span-5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-slate-800">
                                                    Logo para ticket
                                                </p>
                                                <p className="text-[11px] text-slate-500">
                                                    PNG, JPG o WebP · 240px monocromo
                                                </p>
                                            </div>
                                            <input
                                                ref={logoInputRef}
                                                type="file"
                                                accept="image/png,image/jpeg,image/webp"
                                                onChange={handleLogoFileChange}
                                                className="hidden"
                                            />
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    onClick={() => logoInputRef.current?.click()}
                                                    disabled={isProcessingLogo}
                                                    className="h-8 px-2.5 text-xs font-medium rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98]"
                                                >
                                                    {isProcessingLogo && (
                                                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-blue-600" />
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

                                        {currentLogoUrl ? (
                                            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={currentLogoUrl}
                                                    alt="Vista previa térmica del logo"
                                                    className="max-w-[140px] max-h-[56px] object-contain mx-auto grayscale contrast-125"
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
                                                        <p className="text-[11px] text-slate-500">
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
                                    </div>

                                    {/* Derecha (lg:col-span-7): Switches de preferencias del ticket */}
                                    <div className="lg:col-span-7 space-y-2.5">
                                        {profile && profile.enableRepairs !== false && (
                                            <FormField
                                                control={profileForm.control}
                                                name="showRepairQr"
                                                render={({ field }) => (
                                                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                                                        <div className="space-y-0.5">
                                                            <Label className="text-xs font-medium text-slate-800">
                                                                Mostrar código QR de seguimiento en tickets
                                                            </Label>
                                                            <p className="text-[11px] text-slate-500">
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

                                        <FormField
                                            control={profileForm.control}
                                            name="showRateOnReceipt"
                                            render={({ field }) => (
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar tasa BCV
                                                        </Label>
                                                        <p className="text-[11px] text-slate-500">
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
                                                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-xs font-medium text-slate-800">
                                                            Mostrar dirección y RIF
                                                        </Label>
                                                        <p className="text-[11px] text-slate-500">
                                                            Incluye tus datos fiscales en el encabezado.
                                                        </p>
                                                    </div>
                                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                                </div>
                                            )}
                                        />
                                    </div>
                                </SettingsCard>

                                {/* Tarjeta 2: Políticas para tickets de reparación (Desplegable) */}
                                <SettingsCard
                                    title="Políticas para tickets de reparación"
                                    subtitle="Condiciones de garantía y retiro impresas al pie de la orden del cliente"
                                    headerAction={
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setPoliciesOpen((prev) => !prev)}
                                            className="h-8 rounded-lg border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 gap-1.5"
                                        >
                                            <span>{policiesOpen ? "Ocultar" : "Editar textos"}</span>
                                            <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform duration-200", policiesOpen && "rotate-180")} />
                                        </Button>
                                    }
                                    bodyClassName={policiesOpen ? "p-5" : "p-0"}
                                >
                                    <SmoothCollapse open={policiesOpen} collapseMargin={false}>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <FormField
                                                control={profileForm.control}
                                                name="repairWarrantyPolicy"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1.5">
                                                        <FormLabel className="text-xs font-medium text-slate-600">
                                                            Garantía del servicio
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Textarea
                                                                {...field}
                                                                rows={3}
                                                                placeholder="Ej: 4 días de garantía sobre el servicio realizado..."
                                                                className="min-h-[84px] resize-none rounded-lg border-slate-200 bg-slate-50/70 text-sm font-normal leading-relaxed text-slate-800 focus:bg-white focus-visible:bg-white transition-colors"
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={profileForm.control}
                                                name="repairPickupPolicy"
                                                render={({ field }) => (
                                                    <FormItem className="space-y-1.5">
                                                        <FormLabel className="text-xs font-medium text-slate-600">
                                                            Política de retiro de equipos
                                                        </FormLabel>
                                                        <FormControl>
                                                            <Textarea
                                                                {...field}
                                                                rows={3}
                                                                placeholder="Ej: 7 días máximo para retirar una vez notificado..."
                                                                className="min-h-[84px] resize-none rounded-lg border-slate-200 bg-slate-50/70 text-sm font-normal leading-relaxed text-slate-800 focus:bg-white focus-visible:bg-white transition-colors"
                                                            />
                                                        </FormControl>
                                                    </FormItem>
                                                )}
                                            />
                                        </div>
                                    </SmoothCollapse>
                                </SettingsCard>
                            </form>
                        </Form>

                        {/* Fila 2 (w-full): Impresión térmica directa ESC/POS */}
                        <PrinterSettingsCard />
                    </div>
                )}

                {/* PESTAÑA 3: CAJEROS Y SEGURIDAD */}
                {activeTab === 'team' && <CashiersManager />}

                {/* PESTAÑA 4: RESPALDO */}
                {activeTab === 'backup' && (
                    <SettingsCard
                        title="Respaldo y exportación"
                        subtitle="Descarga copias locales en formato Excel (.xlsx) de tu inventario y parámetros del sistema"
                    >
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                                <div className="space-y-1">
                                    <h3 className="text-xs font-semibold text-slate-900">
                                        Catálogo de inventario completo
                                    </h3>
                                    <p className="text-xs leading-relaxed text-slate-500">
                                        Genera una hoja de cálculo con todos los productos, códigos SKU, precios de costo, venta y existencias actuales.
                                    </p>
                                </div>
                                <div>
                                    <Button
                                        type="button"
                                        onClick={() => setExportInventoryConfirmOpen(true)}
                                        disabled={isExportingInventory}
                                        className="h-9 px-4 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors active:scale-[0.98] disabled:opacity-50 w-full sm:w-auto"
                                    >
                                        {isExportingInventory && (
                                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                        )}
                                        <span>
                                            {isExportingInventory ? "Exportando inventario..." : "Exportar inventario (.xlsx)"}
                                        </span>
                                    </Button>
                                </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                                <div className="space-y-1">
                                    <h3 className="text-xs font-semibold text-slate-900">
                                        Parámetros y configuraciones
                                    </h3>
                                    <p className="text-xs leading-relaxed text-slate-500">
                                        Descarga un respaldo rápido con las tasas de cambio configuradas, márgenes de ganancia y ajustes operativos.
                                    </p>
                                </div>
                                <div>
                                    <Button
                                        type="button"
                                        onClick={handleExportSettings}
                                        className="h-9 px-4 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors active:scale-[0.98] w-full sm:w-auto"
                                    >
                                        <span>Exportar configuraciones (.xlsx)</span>
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </SettingsCard>
                )}

                {/* PESTAÑA 5: LEGAL */}
                {activeTab === 'legal' && <LegalSettingsSection />}
            </main>

            {/* Barra flotante condicional: solo aparece cuando hay cambios sin guardar en Negocio o Impresión */}
            {((activeTab === 'business' && isBusinessDirty) ||
                (activeTab === 'printing' && profileForm.formState.isDirty)) && (
                <div className="pointer-events-none fixed inset-x-3 bottom-20 z-40 flex justify-center md:bottom-6">
                    <div className="pointer-events-auto flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border border-slate-200/95 bg-white/95 px-4 py-2.5 shadow-[0_14px_40px_-10px_rgba(15,23,42,0.22),0_4px_12px_-2px_rgba(15,23,42,0.08)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                            <span className="truncate text-xs font-medium text-slate-700">
                                Cambios sin guardar
                            </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isSavingBusiness}
                                onClick={() => {
                                    profileForm.reset();
                                    if (activeTab === 'business') {
                                        settingsForm.reset();
                                    }
                                }}
                                className="h-8 rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                                Descartar
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                disabled={isSavingBusiness}
                                onClick={() => {
                                    if (activeTab === 'business') {
                                        void handleSaveBusinessTab();
                                    } else {
                                        void profileForm.handleSubmit(handleSaveProfile)();
                                    }
                                }}
                                className="h-8 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 text-xs font-medium text-white shadow-2xs transition-colors active:scale-[0.98] disabled:opacity-50"
                            >
                                {isSavingBusiness && (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                )}
                                {isSavingBusiness ? "Guardando..." : "Guardar cambios"}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmación limpia para exportar inventario completo */}
            <AlertDialog open={exportInventoryConfirmOpen} onOpenChange={setExportInventoryConfirmOpen}>
                <AlertDialogContent className="w-[calc(100%-1.5rem)] gap-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-0 shadow-xl sm:max-w-[400px] sm:p-0">
                    <div className="px-5 py-5">
                        <AlertDialogHeader className="space-y-1.5 text-left">
                            <AlertDialogTitle className="text-base font-semibold text-slate-900">
                                ¿Exportar inventario completo?
                            </AlertDialogTitle>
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
                            className="h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors"
                        >
                            Exportar Excel
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
