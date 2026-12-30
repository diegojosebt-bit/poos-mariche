"use client";

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Boxes,
  Wrench,
  ShoppingBag,
  BarChart3,
  Settings,
  ShieldCheck,
  Lock,
  ReceiptText,
  LineChart,
  HandCoins,
  PanelLeftClose,
  PanelLeftOpen,
  Wallet,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  useSidebar
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SmoothCollapse } from '@/components/ui/smooth-collapse';
import { BrandLockup } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';
import { useDashboardStore } from '@/contexts/dashboard-context';
import { canOperatorAccessModule, hasCashierSystemActive } from '@/lib/cashiers';
import type { UserModule } from '@/lib/types';
import { useState, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';

type NavItem = {
    href: string;
    icon: any;
    label: string;
    module?: UserModule;
};

const coreNavItems: NavItem[] = [
  { href: '/dashboard/pos', icon: ShoppingBag, label: 'Punto de Venta', module: 'pos' },
  { href: '/dashboard/inventory', icon: Boxes, label: 'Inventario', module: 'inventory' },
  { href: '/dashboard/repairs', icon: Wrench, label: 'Reparaciones', module: 'repairs' },
];

const financeNavItems: NavItem[] = [
  { href: '/dashboard/reports', icon: BarChart3, label: 'Reportes', module: 'reports' },
  { href: '/dashboard/analysis', icon: LineChart, label: 'Análisis de Negocio', module: 'analysis' },
  { href: '/dashboard/expenses', icon: ReceiptText, label: 'Gastos / Egresos', module: 'expenses' },
  { href: '/dashboard/fiados', icon: HandCoins, label: 'Fiados / Créditos', module: 'fiados' },
];

const allNavItems: NavItem[] = [...coreNavItems, ...financeNavItems];

export function SidebarNav() {
  const pathname = usePathname();
  const { state, toggleSidebar, isMobile, setOpenMobile } = useSidebar();
  const isFinanceRoute = financeNavItems.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
  const [financeOpen, setFinanceOpen] = useState<boolean>(isFinanceRoute);

  useEffect(() => {
    if (isFinanceRoute) setFinanceOpen(true);
  }, [isFinanceRoute]);

  // En movil el panel es una hoja: al elegir un modulo se cierra sola.
  const closeMobileNav = () => {
    if (isMobile) setOpenMobile(false);
  };

  const {
    profile,
    activeOperator,
    isSecurityUnlocked,
    lockSecurity,
  } = useDashboardStore();
  const router = useRouter();
  const { toast } = useToast();

  // Precarga los payloads de las rutas mientras hay internet. Así, al pasar
  // offline, cambiar de módulo no espera una petición RSC de Next.
  useEffect(() => {
    const prefetchRoutes = () => {
      if (typeof navigator === 'undefined' || !navigator.onLine) return;
      allNavItems.forEach((item) => router.prefetch(item.href));
      router.prefetch('/dashboard/settings');
    };

    prefetchRoutes();
    window.addEventListener('online', prefetchRoutes);
    return () => window.removeEventListener('online', prefetchRoutes);
  }, [router]);

  const cashierMode = hasCashierSystemActive(profile);
  const isOwnerOperator = !activeOperator || activeOperator.isOwner;
  const isAdmin = !!profile?.isAdmin && isOwnerOperator;
  
  const handleLockManager = () => {
    lockSecurity();

    // Si la ruta actual es una zona protegida, redirigir inmediatamente al POS
    const protectedRoutes = ['/dashboard/settings', '/dashboard/admin'];
    const activeLockedModules = profile?.lockedModules || [];
    const isCurrentRouteLocked = 
      protectedRoutes.some(route => pathname.startsWith(route)) ||
      activeLockedModules.some(mod => pathname.startsWith(`/dashboard/${mod}`));

    if (isCurrentRouteLocked) {
      router.push('/dashboard/pos');
    }

    toast({
      title: "Modo Administrador Bloqueado",
      description: "Modo Administrador bloqueado exitosamente.",
    });
  };

  const filterItem = (item: NavItem) => {
    if (item.module === 'repairs' && profile?.enableRepairs === false) return false;
    if (!item.module) return true;
    if (!profile) return false;
    const enabledModules = profile.enabledModules || [];
    if (!enabledModules.includes(item.module)) return false;
    if (cashierMode) {
      return canOperatorAccessModule(activeOperator, item.module);
    }
    return true;
  };

  const filteredCoreItems = coreNavItems.filter(filterItem);
  const filteredFinanceItems = financeNavItems.filter(filterItem);
  const isIconCollapsed = state === 'collapsed' && !isMobile;

  return (
    <Sidebar collapsible="icon" className="border-r border-white/[0.06] bg-[#161622]">
      <SidebarHeader className="flex h-16 shrink-0 flex-row items-center border-b border-white/[0.06] px-4 py-0 group-data-[collapsible=icon]:px-2">
        <div className="flex h-full w-full items-center justify-between gap-2 group-data-[collapsible=icon]:gap-0">
          <Link
            href="/dashboard/pos"
            scroll={false}
            className="flex min-w-0 items-center gap-2 overflow-hidden opacity-100 transition-[width,opacity] duration-200 ease-out group-data-[collapsible=icon]:w-0 group-data-[collapsible=icon]:opacity-0"
          >
              <BrandLockup size="sm" className="text-white" />
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            title={state === 'collapsed' ? 'Mostrar menú' : 'Ocultar menú'}
            aria-label={state === 'collapsed' ? 'Mostrar menú' : 'Ocultar menú'}
            className="h-8 w-8 shrink-0 p-0 text-[#B4B4C6] hover:bg-white/[0.11] hover:text-white group-data-[collapsible=icon]:mx-auto"
          >
            {state === 'collapsed'
              ? <PanelLeftOpen className="h-4 w-4" strokeWidth={1.6} />
              : <PanelLeftClose className="h-4 w-4" strokeWidth={1.6} />}
          </Button>
        </div>
      </SidebarHeader>
      <SidebarContent className="mt-1 px-3 py-3 transition-[padding] duration-200 ease-out group-data-[collapsible=icon]:px-2">
        <SidebarMenu className="gap-1">
          {filteredCoreItems.map((item) => {
            const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  tooltip={{ children: item.label }}
                  className={cn(
                    "group/nav h-10 rounded-lg px-3 transition-colors duration-150 !bg-transparent data-[active=true]:!bg-transparent",
                    active
                      ? "!text-white font-semibold !shadow-none hover:!bg-white/[0.04] hover:!text-white"
                      : "text-[#8F8FA8] font-medium hover:!bg-white/[0.04] hover:!text-white"
                  )}
                >
                  <Link href={item.href} scroll={false} onClick={closeMobileNav}>
                    <item.icon
                      strokeWidth={active ? 2 : 1.55}
                      className={cn(
                        "transition-colors duration-150",
                        active ? "text-blue-400" : "text-[#8F8FA8] group-hover/nav:text-white"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    {active && (
                      <ChevronRight
                        aria-hidden
                        strokeWidth={2.4}
                        className="ml-auto h-4 w-4 shrink-0 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)] group-data-[collapsible=icon]:hidden"
                      />
                    )}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}

          {filteredFinanceItems.length > 0 && (
            <SidebarMenuItem>
              {isIconCollapsed ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuButton
                      isActive={isFinanceRoute}
                      tooltip={{ children: 'Finanzas' }}
                      className={cn(
                        "group/nav relative h-10 rounded-lg px-3 transition-colors duration-150 !bg-transparent data-[active=true]:!bg-transparent",
                        isFinanceRoute
                          ? "!text-white font-semibold !shadow-none hover:!bg-white/[0.04] hover:!text-white"
                          : "text-[#8F8FA8] font-medium hover:!bg-white/[0.04] hover:!text-white"
                      )}
                    >
                      <Wallet
                        strokeWidth={isFinanceRoute ? 2 : 1.55}
                        className={cn(
                          "transition-colors duration-150",
                          isFinanceRoute ? "text-blue-400" : "text-[#8F8FA8] group-hover/nav:text-white"
                        )}
                      />
                      <span>Finanzas</span>
                      {isFinanceRoute && (
                        <ChevronRight
                          aria-hidden
                          strokeWidth={2.6}
                          className="absolute right-0 top-1/2 -translate-y-1/2 !size-3 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)]"
                        />
                      )}
                    </SidebarMenuButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="right"
                    align="start"
                    sideOffset={10}
                    className="w-52 rounded-xl border-white/10 bg-[#1C1C2B] p-1.5 text-white shadow-2xl"
                  >
                    <DropdownMenuLabel className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9A9AB0]">
                      Finanzas
                    </DropdownMenuLabel>
                    {filteredFinanceItems.map((item) => {
                      const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                      return (
                        <DropdownMenuItem
                          key={item.href}
                          asChild
                          className={cn(
                            "cursor-pointer rounded-lg px-2.5 py-2 text-xs focus:bg-white/[0.06] focus:text-white",
                            active ? "text-white font-semibold" : "text-[#8F8FA8] font-medium"
                          )}
                        >
                          <Link href={item.href} scroll={false} onClick={closeMobileNav} className="flex w-full items-center">
                            <item.icon
                              strokeWidth={active ? 2 : 1.55}
                              className={cn("mr-2 h-4 w-4 shrink-0", active && "text-blue-400")}
                            />
                            <span className="truncate">{item.label}</span>
                            {active && (
                              <ChevronRight
                                aria-hidden
                                strokeWidth={2.4}
                                className="ml-auto h-3.5 w-3.5 shrink-0 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)]"
                              />
                            )}
                          </Link>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <>
                  <SidebarMenuButton
                    type="button"
                    onClick={() => setFinanceOpen((prev) => !prev)}
                    aria-expanded={financeOpen}
                    isActive={isFinanceRoute && !financeOpen}
                    className={cn(
                      "group/nav h-10 rounded-lg px-3 transition-colors duration-150 justify-between !bg-transparent data-[active=true]:!bg-transparent",
                      isFinanceRoute
                        ? "!text-white font-semibold !shadow-none hover:!bg-white/[0.04] hover:!text-white"
                        : "text-[#8F8FA8] font-medium hover:!bg-white/[0.04] hover:!text-white"
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Wallet
                        strokeWidth={isFinanceRoute ? 2 : 1.55}
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors duration-150",
                          isFinanceRoute ? "text-blue-400" : "text-[#8F8FA8] group-hover/nav:text-white"
                        )}
                      />
                      <span className="truncate">Finanzas</span>
                    </span>
                    <ChevronDown
                      strokeWidth={isFinanceRoute && !financeOpen ? 2.4 : 1.7}
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                        financeOpen
                          ? "rotate-180 text-white"
                          : isFinanceRoute
                            ? "text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)]"
                            : "text-[#8F8FA8]"
                      )}
                    />
                  </SidebarMenuButton>

                  <SmoothCollapse open={financeOpen} collapseMargin={false}>
                    <div className="mt-1 ml-5 space-y-0.5 border-l border-white/[0.08] pl-2.5 py-0.5">
                      {filteredFinanceItems.map((item) => {
                        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            scroll={false}
                            onClick={closeMobileNav}
                            className={cn(
                              "group/sub flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors duration-150",
                              active
                                ? "text-white font-semibold"
                                : "text-[#8F8FA8] font-medium hover:bg-white/[0.04] hover:text-white"
                            )}
                          >
                            <item.icon
                              strokeWidth={active ? 2 : 1.55}
                              className={cn(
                                "h-4 w-4 shrink-0 transition-colors duration-150",
                                active ? "text-blue-400" : "text-[#8F8FA8] group-hover/sub:text-white"
                              )}
                            />
                            <span className="truncate">{item.label}</span>
                            {active && (
                              <ChevronRight
                                aria-hidden
                                strokeWidth={2.4}
                                className="ml-auto h-3.5 w-3.5 shrink-0 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)]"
                              />
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </SmoothCollapse>
                </>
              )}
            </SidebarMenuItem>
          )}

          {isAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname.startsWith('/dashboard/admin')}
                tooltip={{ children: 'Administración' }}
                className={cn(
                  "group/nav h-10 rounded-lg px-3 transition-colors duration-150 !bg-transparent data-[active=true]:!bg-transparent",
                  pathname.startsWith('/dashboard/admin')
                    ? "!text-white font-semibold !shadow-none hover:!bg-white/[0.04] hover:!text-white"
                    : "text-[#8F8FA8] font-medium hover:!bg-white/[0.04] hover:!text-white"
                )}
              >
                <Link href="/dashboard/admin" scroll={false} onClick={closeMobileNav}>
                  <ShieldCheck
                    strokeWidth={pathname.startsWith('/dashboard/admin') ? 2 : 1.55}
                    className={cn(
                      "transition-colors duration-150",
                      pathname.startsWith('/dashboard/admin') ? "text-blue-400" : "text-[#8F8FA8] group-hover/nav:text-white"
                    )}
                  />
                  <span className="truncate">Administración</span>
                  {pathname.startsWith('/dashboard/admin') && (
                    <ChevronRight
                      aria-hidden
                      strokeWidth={2.4}
                      className="ml-auto h-4 w-4 shrink-0 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)] group-data-[collapsible=icon]:hidden"
                    />
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarContent>
      <SidebarFooter className='mt-auto p-3.5 group-data-[collapsible=icon]:p-2 space-y-2'>
        <Separator className="my-1 bg-white/[0.08]"/>

        {!cashierMode && profile?.isPinRequired === true && isSecurityUnlocked && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton 
                onClick={handleLockManager}
                tooltip={{ children: 'Bloquear Modo Gerente' }}
                className="bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 hover:text-white font-medium transition-colors border border-rose-400/20 h-10 px-3 rounded-lg"
              >
                <Lock className="w-4 h-4 shrink-0 text-rose-200" strokeWidth={1.6} />
                <span className="truncate group-data-[collapsible=icon]:hidden">Bloquear Modo Gerente</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}

        {(!cashierMode || isOwnerOperator) && (
          <SidebarMenu>
              <SidebarMenuItem>
                  <SidebarMenuButton 
                    asChild 
                    tooltip={{children: 'Configuración'}} 
                    isActive={pathname === '/dashboard/settings'}
                    className={cn(
                      "group/nav h-10 rounded-lg px-3 transition-colors duration-150 !bg-transparent data-[active=true]:!bg-transparent",
                      pathname === '/dashboard/settings'
                        ? "!text-white font-semibold !shadow-none hover:!bg-white/[0.04] hover:!text-white"
                        : "text-[#8F8FA8] font-medium hover:!bg-white/[0.04] hover:!text-white"
                    )}
                  >
                      <Link href="/dashboard/settings" scroll={false} onClick={closeMobileNav}>
                          <Settings
                            strokeWidth={pathname === '/dashboard/settings' ? 2 : 1.55}
                            className={cn(
                              "transition-colors duration-150",
                              pathname === '/dashboard/settings' ? "text-blue-400" : "text-[#8F8FA8] group-hover/nav:text-white"
                            )}
                          />
                          <span className="truncate group-data-[collapsible=icon]:hidden">Configuración</span>
                          {pathname === '/dashboard/settings' && (
                            <ChevronRight
                              aria-hidden
                              strokeWidth={2.4}
                              className="ml-auto h-4 w-4 shrink-0 text-blue-400 drop-shadow-[0_0_8px_rgba(96,165,250,0.95)] group-data-[collapsible=icon]:hidden"
                            />
                          )}
                      </Link>
                  </SidebarMenuButton>
              </SidebarMenuItem>
          </SidebarMenu>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
