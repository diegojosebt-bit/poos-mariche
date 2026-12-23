"use client";

import { ProductGrid } from "@/components/pos/product-grid";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CartItem, Product, RepairJob, HeldSale, Sale, ReservedPart } from "@/lib/types";
import { CartDisplay } from "@/components/pos/cart-display";
import { useSearchParams } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { useRouter } from "next/navigation";
import { useCollection, useFirebase, useMemoFirebase, deleteDocumentNonBlocking, setDocumentNonBlocking } from "@/firebase";
import { collection, doc, query, limit, orderBy, runTransaction } from "firebase/firestore";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Calculator, Plus, RefreshCw, SlidersHorizontal } from "lucide-react";
import { AddToCartFlash } from "@/components/pos/add-to-cart-flash";
import { SecurityGate } from "@/components/security-gate";

const HeldSalesSheet = dynamic(
    () => import("@/components/pos/held-sales-sheet").then((m) => m.HeldSalesSheet),
    { ssr: false }
);
const POSActionsSheet = dynamic(
    () => import("@/components/pos/pos-actions-sheet").then((m) => m.POSActionsSheet),
    { ssr: false }
);
const PriceCalculatorDialog = dynamic(
    () => import("@/components/tools/price-calculator-dialog").then((m) => m.PriceCalculatorDialog),
    { ssr: false }
);
const CustomItemDialog = dynamic(
    () => import("@/components/pos/custom-item-dialog").then((m) => m.CustomItemDialog),
    { ssr: false }
);
import { useDashboardStore } from "@/contexts/dashboard-context";
import { useCurrency } from '@/hooks/use-currency';
import { usePagedQuery } from '@/lib/firestore/use-paged-query';
import { useServerSearch } from '@/lib/firestore/use-server-search';
import { queryCache, type WithId } from '@/lib/firestore/query-cache';
import { fetchDocsByIds } from '@/lib/firestore/fetch-by-ids';
import { invalidateStatsRange } from '@/lib/firestore/stats-range';
import { useFeatureFlag } from '@/lib/features';
import { getEffectivePlanLimits, hasCashierSystemActive, canOperatorPerform } from '@/lib/cashiers';
import { POS_REPAIR_BATCH_STORAGE_KEY } from '@/lib/repair-payment-allocations';
import { cn } from '@/lib/utils';

function POSContent() {
    const { firestore, user, isUserLoading } = useFirebase();
    const { toast } = useToast();
    const { getFinalPrice } = useCurrency();
    const searchParams = useSearchParams();
    const router = useRouter();
    const [cart, setCart] = useState<CartItem[]>([]);
    const [mobilePane, setMobilePane] = useState<'products' | 'cart'>('products');
    // Confirmación al añadir: píldora flotante con check (se va sola).
    const [addFlash, setAddFlash] = useState<{ key: number; name: string; qty: number } | null>(null);
    const addFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [activeRepairJobs, setActiveRepairJobs] = useState<RepairJob[]>([]);
    const loadedRepairBatchRef = useRef<string>("");
    const { addItemToCache, removeCachedItem, profile, activeOperator, desktopTopBarHost, mobileTopBarHost } = useDashboardStore();
    const cashierMode = hasCashierSystemActive(profile);
    const canViewCosts = !cashierMode || canOperatorPerform(activeOperator, 'canViewCostsAndProfits');
    const uid = user?.uid ?? '';
    const usePaged = useFeatureFlag(profile, 'pagedData');
    const restoreFetchAttempts = useRef<Set<string>>(new Set());
    const claimedHeldSalesRef = useRef<Set<string>>(new Set());

    // LEGACY (bandera apagada): catálogo completo, como hasta ahora.
    const productsCollection = useMemoFirebase(() => 
        (firestore && user) ? collection(firestore, 'users', user.uid, 'products') : null,
        [firestore, user?.uid]
    );
    const legacy = useCollection<Product>(usePaged ? null : productsCollection);

    // FASE 2 (bandera encendida): 100 productos + "Cargar más".
    const paged = usePagedQuery<Product>({
        collectionName: 'products',
        orderField: 'name',
        orderDir: 'asc',
        pageSize: 100,
        enabled: usePaged,
    });

    const pagedProducts = useMemo(
        () => paged.items.filter((product) => !product.isDeleted),
        [paged.items],
    );

    const products = usePaged ? pagedProducts : legacy.data;
    const productsLoading = usePaged ? paged.isLoading : legacy.isLoading;

    /** Sustituye al `mutate` del hook legacy cuando la bandera está activa. */
    const mutateProducts = useCallback((updater: WithId<Product>[] | ((prev: WithId<Product>[] | null) => WithId<Product>[] | null)) => {
        if (!usePaged || !uid) {
            legacy.mutate(updater);
            return;
        }

        const current = paged.items;
        const next = typeof updater === 'function' ? updater(current) : updater;
        if (!Array.isArray(next)) return;

        const currentById = new Map(current.map((item) => [item.id, item]));
        const nextIds = new Set(next.map((item) => item.id));

        next.forEach((item) => {
            if (!item?.id) return;
            const previous = currentById.get(item.id);
            if (!previous) {
                queryCache.mergeIntoCatalog(uid, 'products', [item]);
            } else if (previous !== item) {
                queryCache.patchItem(uid, 'products', item.id, item);
            }
        });

        current.forEach((item) => {
            if (item.id && !nextIds.has(item.id)) {
                queryCache.removeItem(uid, 'products', item.id);
            }
        });
    }, [usePaged, uid, paged.items, legacy.mutate]);

    // Búsqueda en servidor: los resultados se fusionan al catálogo y el grid
    // los muestra con su filtro local (sin cambiar el flujo de datos).
    const [productSearchTerm, setProductSearchTerm] = useState('');
    const serverSearchFlag = useFeatureFlag(profile, 'serverSearch');
    const productSearch = useServerSearch<Product>({
        collectionName: 'products',
        term: productSearchTerm,
        orderField: 'name',
        orderDir: 'asc',
        pageSize: 20,
        enabled: usePaged && serverSearchFlag,
        onResults: (found) => queryCache.mergeIntoCatalog(uid, 'products', found),
    });
    
    const heldSalesCollection = useMemoFirebase(() => 
        (firestore && user) ? collection(firestore, 'users', user.uid, 'held_sales') : null,
        [firestore, user?.uid]
    );
    const { data: heldSales } = useCollection<HeldSale>(heldSalesCollection);

    useEffect(() => {
        if (!user || isUserLoading) return;

        const repairJobData = searchParams.get('repairJob');
        const repairBatchFlag = searchParams.get('repairBatch');
        const repairBatchIdsParam = searchParams.get('ids');
        const restoredSaleId = searchParams.get('restoredSaleId');
        const restoredCartItems = searchParams.get('items');
       
        if (restoredCartItems && products) {
            try {
                const itemsToRestore: CartItem[] = JSON.parse(decodeURIComponent(restoredCartItems));

                // Catálogo paginado: si la venta retenida apunta a productos que
                // no están en la página, se traen por id antes de restaurar.
                const missingIds = usePaged
                    ? Array.from(new Set(
                        itemsToRestore
                            .filter((item) => !item.isCustom && !products.some((p) => p.id === item.productId))
                            .map((item) => item.productId)
                            .filter((id) => !restoreFetchAttempts.current.has(id)),
                    ))
                    : [];

                if (missingIds.length > 0 && firestore && user) {
                    missingIds.forEach((id) => restoreFetchAttempts.current.add(id));
                    void fetchDocsByIds<Product>(firestore, user.uid, 'products', missingIds);
                    return; // el merge actualiza `products` y el efecto vuelve a entrar
                }

                // Si la venta retenida incluye combos, sus componentes también
                // deben estar en caché para descontar stock y calcular costo.
                const restoredProducts = itemsToRestore
                    .filter((item) => !item.isCustom)
                    .map((item) => products.find((p) => p.id === item.productId))
                    .filter((p): p is WithId<Product> => Boolean(p));

                const missingComboIds = usePaged
                    ? Array.from(new Set(
                        restoredProducts
                            .filter((p) => p.isCombo)
                            .flatMap((p) => (p.comboItems ?? []).map((c) => c.productId))
                            .filter((id) => !products.some((p) => p.id === id) && !restoreFetchAttempts.current.has(id)),
                    ))
                    : [];

                if (missingComboIds.length > 0 && firestore && user) {
                    missingComboIds.forEach((id) => restoreFetchAttempts.current.add(id));
                    void fetchDocsByIds<Product>(firestore, user.uid, 'products', missingComboIds);
                    return;
                }

                const restoredCart = itemsToRestore.map(item => {
                    if (item.isCustom) return item;
                    const product = products.find(p => p.id === item.productId);
                    if (!product) return null;
                    return { ...item, name: product.name };
                }).filter((item): item is CartItem => item !== null);

                const isMultiRegister = getEffectivePlanLimits(profile).isMultiRegister;

                if (restoredSaleId && firestore && isMultiRegister) {
                    if (claimedHeldSalesRef.current.has(restoredSaleId)) return;
                    claimedHeldSalesRef.current.add(restoredSaleId);
                    const heldRef = doc(firestore, 'users', user.uid, 'held_sales', restoredSaleId);
                    router.replace('/dashboard/pos');
                    void runTransaction(firestore, async (tx) => {
                        const heldSnap = await tx.get(heldRef);
                        if (!heldSnap.exists()) {
                            throw new Error("Esta venta en espera ya fue retomada en otra caja.");
                        }
                        tx.delete(heldRef);
                    })
                        .then(() => {
                            removeCachedItem(restoredSaleId);
                            setCart(restoredCart);
                            setMobilePane('cart');
                        })
                        .catch((err: any) => {
                            toast({
                                variant: "destructive",
                                title: "Venta ya retomada",
                                description: err?.message || "Otra caja ya abrió esta venta en espera.",
                            });
                        });
                } else {
                    setCart(restoredCart);
                    setMobilePane('cart');
                    if (restoredSaleId && firestore) {
                        removeCachedItem(restoredSaleId);
                        deleteDocumentNonBlocking(doc(firestore, 'users', user.uid, 'held_sales', restoredSaleId));
                    }
                    router.replace('/dashboard/pos');
                }
            } catch(e) {
                toast({ variant: "destructive", title: "Error", description: "No se pudo restaurar la venta." });
            }
        } else if (repairBatchFlag === '1') {
            const batchKey = repairBatchIdsParam || 'session';
            if (loadedRepairBatchRef.current === batchKey) return;
            loadedRepairBatchRef.current = batchKey;

            const applyBatchJobs = (jobs: RepairJob[]) => {
                const valid = jobs.filter((j) => Boolean(j?.id));
                if (valid.length === 0) {
                    router.push('/dashboard/repairs');
                    return;
                }
                setActiveRepairJobs(valid);
                setCart(
                    valid.map((job) => ({
                        productId: job.id!,
                        name: `Reparación: ${[job.deviceMake, job.deviceModel].filter(Boolean).join(" ").trim() || "Equipo"} · ${job.id}`,
                        quantity: 1,
                        isRepair: true,
                        isPromo: !!job.isPromo,
                    }))
                );
                setMobilePane('cart');
            };

            let loadedFromStorage: RepairJob[] | null = null;
            if (typeof window !== 'undefined') {
                try {
                    const raw = window.sessionStorage.getItem(POS_REPAIR_BATCH_STORAGE_KEY);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            loadedFromStorage = parsed as RepairJob[];
                        }
                        window.sessionStorage.removeItem(POS_REPAIR_BATCH_STORAGE_KEY);
                    }
                } catch {
                    // Fallback a carga por IDs en Firestore.
                }
            }

            if (loadedFromStorage && loadedFromStorage.length > 0) {
                applyBatchJobs(loadedFromStorage);
                router.replace('/dashboard/pos');
            } else if (repairBatchIdsParam && firestore && user) {
                const ids = repairBatchIdsParam
                    .split(',')
                    .map((id) => id.trim())
                    .filter(Boolean);
                if (ids.length > 0) {
                    void fetchDocsByIds<RepairJob>(firestore, user.uid, 'repair_jobs', ids)
                        .then((fetched) => {
                            const ordered = ids
                                .map((id) => fetched.find((j) => j.id === id))
                                .filter((j): j is WithId<RepairJob> => Boolean(j));
                            applyBatchJobs(ordered);
                            router.replace('/dashboard/pos');
                        })
                        .catch(() => router.push('/dashboard/repairs'));
                }
            } else {
                router.push('/dashboard/repairs');
            }
        } else if (repairJobData) {
            try {
                const job: RepairJob = JSON.parse(decodeURIComponent(repairJobData));
                setActiveRepairJobs([job]);
                setCart([{ 
                    productId: job.id!, 
                    // El folio va en la línea del carrito: así se identifica la orden
                    // entre varias del mismo cliente y se puede buscar por él.
                    name: `Reparación: ${[job.deviceMake, job.deviceModel].filter(Boolean).join(" ").trim() || "Equipo"} · ${job.id}`, 
                    quantity: 1, 
                    isRepair: true,
                    isPromo: !!job.isPromo 
                }]);
                // En móvil se abre directo el carrito: es lo que se va a cobrar.
                setMobilePane('cart');
            } catch (error) {
                router.push('/dashboard/repairs');
            }
        }
    }, [searchParams, user, isUserLoading, products, firestore, usePaged]);

    const getAvailableStock = (product: Product, catalog: Product[] = products ?? []) => {
        if (product.isCombo) {
             if (!product.comboItems || product.comboItems.length === 0) return 0;
             const stockCounts = product.comboItems.map(item => {
                 const component = catalog.find(p => p.id === item.productId);
                 if (!component) return 0;
                 const available = (Number(component.stockLevel) || 0) - (Number(component.reservedStock) || 0) - (Number(component.damagedStock) || 0);
                 return Math.floor(available / (item.quantity || 1));
             });
             return Math.min(...stockCounts);
        }
        return (Number(product.stockLevel) || 0) - (Number(product.reservedStock) || 0) - (Number(product.damagedStock) || 0);
    };

    const handleProductSelect = async (product: Product) => {
        let catalog = products ?? [];

        // Catálogo paginado: si el combo depende de productos fuera de la
        // página, se traen por id para calcular stock/costo correctamente.
        if (usePaged && product.isCombo && product.comboItems?.length && firestore && user) {
            const missing = product.comboItems
                .map((component) => component.productId)
                .filter((id) => !catalog.some((p) => p.id === id));

            if (missing.length > 0) {
                const fetched = await fetchDocsByIds<Product>(firestore, user.uid, 'products', missing);
                if (fetched.length > 0) catalog = [...catalog, ...fetched];
            }
        }

        const available = getAvailableStock(product, catalog);

        // Aviso inmediato: se comprueba antes de actualizar para poder confirmar.
        const existingItem = cart.find(i => i.productId === product.id && !i.isRepair && !i.isCustom);
        const nextQuantity = (existingItem?.quantity ?? 0) + 1;

        if (nextQuantity > available) {
            toast({
                variant: "warning",
                title: "Stock insuficiente",
                description: `Solo quedan ${available} unidades de "${product.name}".`,
            });
            return;
        }

        setCart(prev => {
            const existing = prev.find(i => i.productId === product.id && !i.isRepair && !i.isCustom);
            const currentQty = existing ? existing.quantity : 0;

            if (currentQty + 1 > available) return prev;

            if (existing) return prev.map(i => i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i);
            
            const discountToApply = product.hasDiscount ? (product.discountAmount || 0) : 0;
            
            return [...prev, { 
                productId: product.id!, 
                name: product.name, 
                quantity: 1, 
                isPromo: false, // REQUERIMIENTO: No aplicar oferta automáticamente al añadir
                discount: discountToApply,
                // Costo y precio congelados: el checkout no depende de que el
                // producto siga en la página cargada.
                costPrice: product.costPrice,
                basePrice: getFinalPrice(product)
            }];
        });

        // Confirmación visible: sin esto, tocar un producto no daba ninguna señal.
        setAddFlash({ key: Date.now(), name: product.name, qty: nextQuantity });
        if (addFlashTimer.current) clearTimeout(addFlashTimer.current);
        addFlashTimer.current = setTimeout(() => setAddFlash(null), 1000);
        try { navigator.vibrate?.(15); } catch { /* sin vibración disponible */ }
    };

    const handleUpdateQuantity = (id: string, q: number) => {
        const product = products?.find(p => p.id === id);
        
        if (!product) {
            setCart(prev => prev.map(i => i.productId === id ? { ...i, quantity: q } : i));
            return;
        }

        const available = getAvailableStock(product);
        let finalQty = q;

        if (q > available) {
            toast({
                variant: "destructive",
                title: "Límite de Inventario",
                description: `No puedes vender más de ${available} unidades de este producto.`
            });
            finalQty = available;
        }

        setCart(prev => prev.map(i => i.productId === id ? { ...i, quantity: Math.max(0.001, finalQty) } : i));
    };

    const handleUpdateDiscount = (id: string, discount: number) => {
        setCart(prev => prev.map(i => i.productId === id ? { ...i, discount } : i));
    };

    const handleAddCustomItem = (name: string, price: number, costPrice: number) => {
        setCart(prev => [...prev, { productId: `custom-${Date.now()}`, name, quantity: 1, isCustom: true, customPrice: price, customCostPrice: costPrice }]);
    };

    const handleHoldSale = async (name: string) => {
        if (!firestore || !user || cart.length === 0) return;
        const ref = doc(collection(firestore, 'users', user.uid, 'held_sales'));
        const newHeldSale = { 
            id: ref.id, 
            name, 
            items: [...cart], 
            createdAt: new Date().toISOString() 
        };

        // INYECCIÓN ATÓMICA EN MEMORIA GLOBAL (0ms)
        addItemToCache('held_sales', newHeldSale);

        setDocumentNonBlocking(ref, newHeldSale, { merge: true });
        setCart([]);
    };

    const handleRemoveItem = (id: string, isRepair?: boolean) => {
        setCart(prev => prev.filter(i => {
            if (isRepair) return !(i.productId === id && i.isRepair);
            return !(i.productId === id && !i.isRepair);
        }));
        if (isRepair) {
            setActiveRepairJobs(prev => prev.filter(j => j.id !== id));
        }
    };

    const handleCheckoutSuccess = (sale: Sale, consumedParts?: ReservedPart[]) => {
        // 1. INYECCIÓN ATÓMICA EN REPORTE DE VENTAS (0ms)
        addItemToCache('sale_transactions', sale);
        if (user) {
            queryCache.mergeIntoCatalog(user.uid, 'sale_transactions', [sale as WithId<Sale>]);
            invalidateStatsRange(user.uid);
        }

        // 2. ACTUALIZACIÓN DE STOCK EN MEMORIA
        mutateProducts((currentProducts) => {
            if (!currentProducts) return null;
            const productsMap = new Map(currentProducts.map(p => [p.id, { ...p }]));
            let modified = false;

            sale.items.forEach(item => {
                if (item.isRepair || item.isCustom) return;
                const p = productsMap.get(item.productId);
                if (p) {
                    p.stockLevel -= item.quantity;
                    p.salesCount = (p.salesCount || 0) + item.quantity;
                    modified = true;
                }
            });

            if (consumedParts) {
                consumedParts.forEach(part => {
                    if (part.isManual) return;
                    const p = productsMap.get(part.productId);
                    if (p) {
                        p.stockLevel -= part.quantity;
                        p.reservedStock = Math.max(0, (p.reservedStock || 0) - part.quantity);
                        p.salesCount = (p.salesCount || 0) + part.quantity;
                        modified = true;
                    }
                });
            }

            return modified ? Array.from(productsMap.values()) : currentProducts;
        });
        
        setActiveRepairJobs([]);
        loadedRepairBatchRef.current = "";
        localStorage.removeItem('mm_repair_draft');
    };

    const cartCount = cart.reduce((sum, item) => sum + (item.quantity || 0), 0);

    useEffect(() => () => {
        if (addFlashTimer.current) clearTimeout(addFlashTimer.current);
    }, []);

    return (
        <div className="flex-1 flex flex-col bg-slate-100/70 text-slate-900 overflow-hidden">
            {/* Inyección unificada de acciones de POS en la barra superior (1 sola fila) */}
            {desktopTopBarHost && createPortal(
                <div className="flex items-center gap-1.5 sm:gap-2">
                    <HeldSalesSheet heldSales={heldSales || []} />

                    {/* En escritorio amplio (xl: >= 1280px) se ven los dos botones directos */}
                    <div className="hidden xl:flex items-center gap-1.5">
                        {canViewCosts && (
                            <PriceCalculatorDialog>
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    className="h-9 px-3 rounded-full border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs text-xs font-medium flex items-center gap-1.5 transition-all" 
                                    aria-label="Calculadora de precios" 
                                    title="Calculadora de precios"
                                >
                                    <Calculator className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                                    <span>Calculadora</span>
                                </Button>
                            </PriceCalculatorDialog>
                        )}
                        <CustomItemDialog 
                            onAddCustomItem={handleAddCustomItem} 
                            trigger={
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    className="h-9 px-3 rounded-full border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs text-xs font-medium flex items-center gap-1.5 transition-all" 
                                    title="Venta Rápida (Artículo Manual)"
                                >
                                    <Plus className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                    <span>Venta Rápida</span>
                                </Button>
                            }
                        />
                    </div>

                    {/* En tablet (768px - 1180px, ej: 1024x768) se agrupan en un desplegable como en móvil */}
                    <div className="flex xl:hidden items-center">
                        <POSActionsSheet
                            heldSales={heldSales || []}
                            onAddCustomItem={handleAddCustomItem}
                            hideHeldSales
                            trigger={
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-9 px-2.5 rounded-full border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs text-xs font-medium flex items-center gap-1.5 transition-all"
                                    aria-label="Herramientas: Calculadora y Venta Rápida"
                                    title="Herramientas (Calculadora y Venta Rápida)"
                                >
                                    <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                                    <span className="text-xs font-medium">Herramientas</span>
                                </Button>
                            }
                        />
                    </div>
                </div>,
                desktopTopBarHost
            )}

            {mobileTopBarHost && createPortal(
                <POSActionsSheet
                    heldSales={heldSales || []}
                    onAddCustomItem={handleAddCustomItem}
                />,
                mobileTopBarHost
            )}

            {/* En móvil sólo se ve un panel a la vez: evita dos scrolls anidados */}
            <div className="border-b border-slate-200/80 bg-white px-2 py-1.5 md:hidden">
                <div className="flex gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200/70" role="tablist" aria-label="Vista de venta">
                    <Button
                        role="tab"
                        aria-selected={mobilePane === 'products'}
                        variant="ghost"
                        className={cn(
                            "h-8 flex-1 rounded-lg text-xs font-semibold text-slate-600 transition-all",
                            mobilePane === 'products' && "bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-600 text-white shadow-xs font-bold hover:text-white"
                        )}
                        onClick={() => setMobilePane('products')}
                    >
                        Productos
                    </Button>
                    <Button
                        role="tab"
                        aria-selected={mobilePane === 'cart'}
                        variant="ghost"
                        className={cn(
                            "h-8 flex-1 gap-1.5 rounded-lg text-xs font-semibold text-slate-600 transition-all",
                            mobilePane === 'cart' && "bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-600 text-white shadow-xs font-bold hover:text-white"
                        )}
                        onClick={() => setMobilePane('cart')}
                    >
                        Carrito
                        {cartCount > 0 && (
                            <span
                                key={cartCount}
                                className="mm-bump rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-white shadow-xs"
                            >
                                {cartCount}
                            </span>
                        )}
                    </Button>
                </div>
            </div>

            <main className="flex-1 flex flex-col md:grid md:grid-cols-12 lg:grid-cols-[400px_1fr] xl:grid-cols-[435px_1fr] 2xl:grid-cols-[470px_1fr] overflow-hidden bg-slate-100/70">
                <div className={cn(
                    "order-1 md:order-2 md:col-span-5 lg:col-span-1 p-2 sm:p-3 xl:p-4 overflow-hidden flex flex-col flex-1 min-w-0 min-h-0 bg-slate-100/60",
                    mobilePane === 'cart' && "hidden md:flex"
                )}>
                     <ProductGrid 
                        products={products || []} 
                        onProductSelect={handleProductSelect} 
                        isLoading={productsLoading}
                        mutateProducts={mutateProducts}
                        hasMore={usePaged ? paged.hasMore : false}
                        isLoadingMore={paged.isLoadingMore}
                        onLoadMore={usePaged ? () => { void paged.loadMore(); } : undefined}
                        onSearchChange={setProductSearchTerm}
                        isServerSearching={usePaged && serverSearchFlag && productSearch.isSearching}
                    />
                </div>
                <div className={cn(
                    "order-2 md:order-1 md:col-span-7 lg:col-span-1 lg:w-[400px] xl:w-[435px] 2xl:w-[470px] shrink-0 bg-white border-t md:border-t-0 md:border-r border-slate-200/80 flex flex-col flex-1 min-w-0 min-h-0 md:h-full",
                    mobilePane === 'products' && "hidden md:flex"
                )}>
                    <CartDisplay 
                        cart={cart}
                        allProducts={products || []}
                        onUpdateQuantity={handleUpdateQuantity}
                        onUpdateDiscount={handleUpdateDiscount}
                        onRemoveItem={handleRemoveItem}
                        onClearCart={() => {
                            setCart([]);
                            setActiveRepairJobs([]);
                            loadedRepairBatchRef.current = "";
                        }}
                        onTogglePromo={(id) => setCart(prev => prev.map(i => i.productId === id ? { ...i, isPromo: !i.isPromo } : i))}
                        onToggleGift={(id) => setCart(prev => prev.map(i => i.productId === id ? { ...i, isGift: !i.isGift } : i))}
                        onHoldSale={handleHoldSale}
                        onCheckoutSuccess={handleCheckoutSuccess}
                        repairJobId={activeRepairJobs[0]?.id}
                        repairJobs={activeRepairJobs}
                        onBrowseProducts={() => setMobilePane('products')}
                    />
                </div>
            </main>
        {addFlash && (
            <AddToCartFlash name={addFlash.name} quantity={addFlash.qty} flashKey={addFlash.key} />
        )}
        </div>
    )
}

export default function POSPage() {
    return (
        <SecurityGate module="pos">
            <Suspense fallback={<div>Cargando...</div>}>
                <POSContent />
            </Suspense>
        </SecurityGate>
    )
}
