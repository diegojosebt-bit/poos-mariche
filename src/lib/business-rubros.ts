export type BusinessRubroId =
  | "retail_bodegon"
  | "tech_repair"
  | "retail_fashion"
  | "retail_hardware"
  | "retail_general";

export type BusinessRubro = {
  id: BusinessRubroId;
  label: string;
  enableRepairs: boolean;
  mode: string;
};

export const BUSINESS_RUBROS: readonly BusinessRubro[] = [
  {
    id: "retail_bodegon",
    label: "Bodegón / Abasto / Supermercado / Víveres",
    enableRepairs: false,
    mode: "Modo Retail: Optimizado para Ventas Rápidas, Inventario y Cuentas por Cobrar (sin módulo de reparaciones).",
  },
  {
    id: "tech_repair",
    label: "Servicio Técnico / Celulares / Electrónica",
    enableRepairs: true,
    mode: "Modo Servicio Técnico: Activa Ventas, Inventario, Cuentas por Cobrar y Órdenes de Reparación.",
  },
  {
    id: "retail_fashion",
    label: "Tienda de Ropa / Calzado / Accesorios",
    enableRepairs: false,
    mode: "Modo Retail: Optimizado para Ventas Rápidas, Inventario y Cuentas por Cobrar (sin módulo de reparaciones).",
  },
  {
    id: "retail_hardware",
    label: "Ferretería / Repuestos / Autopartes",
    enableRepairs: false,
    mode: "Modo Retail: Optimizado para Ventas Rápidas, Inventario y Cuentas por Cobrar (sin módulo de reparaciones).",
  },
  {
    id: "retail_general",
    label: "Comercio General / Otro Negocio",
    enableRepairs: false,
    mode: "Modo Retail: Gestión ágil de ventas, inventario y fiados. El administrador puede activar Reparaciones posteriormente.",
  },
] as const;

export const DEFAULT_BUSINESS_RUBRO_ID: BusinessRubroId = "retail_general";

export function isBusinessRubroId(value: unknown): value is BusinessRubroId {
  return (
    typeof value === "string" &&
    BUSINESS_RUBROS.some((rubro) => rubro.id === value)
  );
}

export function getBusinessRubro(
  value?: string | null
): BusinessRubro {
  return (
    BUSINESS_RUBROS.find((rubro) => rubro.id === value) ??
    BUSINESS_RUBROS.find((rubro) => rubro.id === DEFAULT_BUSINESS_RUBRO_ID) ??
    BUSINESS_RUBROS[0]
  );
}
