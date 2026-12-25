"use client";

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Boxes,
  Wrench,
  ShoppingBag,
  BarChart3,
  SlidersHorizontal,
  ShieldCheck,
  Lock,
  ReceiptText,
  LineChart,
  HandCoins,
  PanelLeftClose,
  PanelLeftOpen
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

const navItems: NavItem[] = [
  { href: '/dashboard/pos', icon: ShoppingBag, label: 'Punto de Venta', module: 'pos' },
  { href: '/dashboard/inventory', icon: Boxes, label: 'Inventario', module: 'inventory' },
  { href: '/dashboard/repairs', icon: Wrench, label: 'Reparaciones', module: 'repairs' },
  { href: '/dashboard/expenses', icon: ReceiptText, label: 'Gastos / Egresos', module: 'expenses' },
  { href: '/dashboard/fiados', icon: HandCoins, label: 'Fiados / Créditos', module: 'fiados' },
  { href: '/dashboard/reports', icon: BarChart3, label: 'Reportes', module: 'reports' },
  { href: '/dashboard/analysis', icon: LineChart, label: 'Análisis de Negocio', module: 'analysis' },
];

export function SidebarNav() {
  const pathname = usePathname();
  const { state, toggleSidebar, isMobile, setOpenMobile } = useSidebar();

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
      navItems.forEach((item) => router.prefetch(item.href));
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
  
  const filteredNavItems = navItems.filter(item => {
      if (item.module === 'repairs' && profile?.enableRepairs === false) return false;
      if (!item.module) return true;
      if (!profile) return false;
      const enabledModules = profile.enabledModules || [];
      if (!enabledModules.includes(item.module)) return false;
      if (cashierMode) {
        return canOperatorAccessModule(activeOperator, item.module);
      }
      return true;
  });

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
          {filteredNavItems.map((item) => {
            const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={active}
                  tooltip={{ children: item.label }}
                  className={cn(
                    "group/nav h-10 rounded-full px-3.5 transition-colors duration-150 font-medium",
                    active
                      ? "!bg-white/[0.16] !text-white !shadow-none hover:!bg-white/[0.20] hover:!text-white"
                      : "text-[#B4B4C6] hover:bg-white/[0.10] hover:text-white"
                  )}
                >
                  <Link href={item.href} scroll={false} onClick={closeMobileNav}>
                    <item.icon
                      strokeWidth={1.6}
                      className={cn(
                        "transition-colors duration-150",
                        active ? "text-white" : "text-[#B4B4C6] group-hover/nav:text-white"
                      )}
                    />
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}

          {isAdmin && (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname.startsWith('/dashboard/admin')}
                tooltip={{ children: 'Administración' }}
                className={cn(
                  "group/nav h-10 rounded-full px-3.5 transition-colors duration-150 font-medium",
                  pathname.startsWith('/dashboard/admin')
                    ? "!bg-white/[0.16] !text-white !shadow-none hover:!bg-white/[0.20] hover:!text-white"
                    : "text-[#B4B4C6] hover:bg-white/[0.10] hover:text-white"
                )}
              >
                <Link href="/dashboard/admin" scroll={false} onClick={closeMobileNav}>
                  <ShieldCheck
                    strokeWidth={1.6}
                    className={cn(
                      "transition-colors duration-150",
                      pathname.startsWith('/dashboard/admin') ? "text-white" : "text-[#B4B4C6] group-hover/nav:text-white"
                    )}
                  />
                  <span>Administración</span>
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
                className="bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 hover:text-white font-medium transition-colors border border-rose-400/20 h-10 px-3.5 rounded-full"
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
                      "group/nav h-10 rounded-full px-3.5 transition-colors duration-150 font-medium",
                      pathname === '/dashboard/settings'
                        ? "!bg-white/[0.16] !text-white !shadow-none hover:!bg-white/[0.20] hover:!text-white"
                        : "text-[#B4B4C6] hover:bg-white/[0.10] hover:text-white"
                    )}
                  >
                      <Link href="/dashboard/settings" scroll={false} onClick={closeMobileNav}>
                          <SlidersHorizontal
                            strokeWidth={1.6}
                            className={cn(
                              "transition-colors duration-150",
                              pathname === '/dashboard/settings' ? "text-white" : "text-[#B4B4C6] group-hover/nav:text-white"
                            )}
                          />
                          <span className="truncate group-data-[collapsible=icon]:hidden">Configuración</span>
                      </Link>
                  </SidebarMenuButton>
              </SidebarMenuItem>
          </SidebarMenu>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
