"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Boxes, Menu, ShoppingBag, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useSidebar } from "@/components/ui/sidebar";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { canOperatorAccessModule, hasCashierSystemActive } from "@/lib/cashiers";
import type { UserModule } from "@/lib/types";
import { cn } from "@/lib/utils";

type MobileNavItem = {
  href: string;
  icon: LucideIcon;
  label: string;
  module: UserModule;
};

/**
 * Accesos rápidos del mostrador. El resto de módulos (gastos, fiados,
 * análisis, configuración y administración) siguen viviendo en el menú
 * lateral, que se abre desde "Más".
 *
 * Sólo es presentación: no crea rutas ni consultas nuevas.
 */
const ITEMS: MobileNavItem[] = [
  { href: "/dashboard/pos", icon: ShoppingBag, label: "Vender", module: "pos" },
  { href: "/dashboard/inventory", icon: Boxes, label: "Inventario", module: "inventory" },
  { href: "/dashboard/repairs", icon: Wrench, label: "Reparar", module: "repairs" },
  { href: "/dashboard/reports", icon: BarChart3, label: "Reportes", module: "reports" },
];

export function MobileBottomNav() {
  const pathname = usePathname();
  const { setOpenMobile, openMobile } = useSidebar();
  const { profile, activeOperator } = useDashboardStore();
  const cashierMode = hasCashierSystemActive(profile);

  const items = ITEMS.filter((item) => {
    if (!profile) return false;
    if (item.module === "repairs" && profile.enableRepairs === false) return false;
    if (!(profile.enabledModules || []).includes(item.module)) return false;
    if (cashierMode) return canOperatorAccessModule(activeOperator, item.module);
    return true;
  });

  // Sin módulos habilitados no hay nada que mostrar.
  if (items.length === 0) return null;

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      aria-label="Navegación principal"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.06] bg-[#161622] shadow-[0_-4px_20px_rgba(0,0,0,0.28)] md:hidden text-white"
    >
      <ul className="flex items-stretch px-1">
        {items.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full w-full flex-col items-center justify-center gap-1 py-2 px-1 text-xs transition-colors",
                  active ? "text-white" : "text-[#8E8EA4] hover:text-white"
                )}
              >
                <div className="relative">
                  <Icon
                    strokeWidth={active ? 2 : 1.55}
                    className={cn(
                      "h-5 w-5 transition-colors duration-150",
                      active
                        ? "text-blue-400 drop-shadow-[0_0_6px_rgba(96,165,250,0.65)]"
                        : "text-[#8E8EA4]"
                    )}
                    aria-hidden
                  />
                </div>
                <span className={cn("truncate leading-none text-[11px]", active ? "text-white font-semibold" : "text-[#8E8EA4] font-normal")}>
                  {item.label}
                </span>
              </Link>
            </li>
          );
        })}
        <li className="flex-1">
          <button
            type="button"
            onClick={() => setOpenMobile(!openMobile)}
            aria-expanded={openMobile}
            aria-label="Abrir el menú de módulos"
            className="flex h-full w-full flex-col items-center justify-center gap-1 py-2 px-1 text-xs font-normal text-[#8E8EA4] hover:text-white transition-colors"
          >
            <Menu strokeWidth={1.55} className="h-5 w-5 text-[#8E8EA4]" aria-hidden />
            <span className="leading-none text-[11px]">Más</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
