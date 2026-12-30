"use client";

import { useMemo, useRef, useState } from "react";
import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useFirebase } from "@/firebase";
import { useDashboardStore } from "@/contexts/dashboard-context";
import { useToast } from "@/hooks/use-toast";
import { hasCashierSystemActive } from "@/lib/cashiers";
import { ensureOnline } from "@/lib/offline-guard";
import { formatCategoryName } from "@/lib/inventory-utils";
import { buildSearchTokens, normalizeText } from "@/lib/search-index";
import { cn } from "@/lib/utils";
import type { Product, ProductUnit } from "@/lib/types";
import type { WithId } from "@/lib/firestore/query-cache";

const MAX_ROWS = 500;
const BATCH_SIZE = 200;
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB
const EXAMPLE_ROW_NAME = "EJEMPLO - Borrar esta fila";
const FORMULA_PREFIX_RE = /^[\s\t\r\n]*[=+\-@]/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

type DuplicateMode = "skip" | "update";

type ParsedRow = {
  rowNumber: number;
  name: string;
  costPrice: number;
  salePrice: number;
  promoPrice: number;
  hasIVA: boolean;
  hasPromoColumn: boolean;
  hasIvaColumn: boolean;
  stockLevel: number;
  sku: string;
  barcode: string;
  category: string;
  unit: ProductUnit;
  lowStockThreshold: number;
  compatibleModels: string[];
  error?: string;
};

type ClassifiedRow = ParsedRow & {
  status: "error" | "duplicate" | "new";
  matchedProduct?: WithId<Product>;
  matchReason?: "SKU" | "Nombre";
};

type BatchFailureReport = {
  failedBatch: number;
  totalBatches: number;
  savedCount: number;
  totalCount: number;
  reason: string;
};

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeLookupKey(value: string | undefined | null): string {
  return String(value ?? "").trim().toLowerCase();
}

function sanitizePlainText(value: unknown): {
  value: string;
  isFormula: boolean;
} {
  const raw = String(value ?? "").replace(CONTROL_CHARS_RE, "");
  const trimmed = raw.trim();
  if (!trimmed) return { value: "", isFormula: false };
  if (FORMULA_PREFIX_RE.test(raw) || FORMULA_PREFIX_RE.test(trimmed)) {
    return {
      value: trimmed.replace(/^[\s\t\r\n=+\-@]+/, "").trim(),
      isFormula: true,
    };
  }
  return { value: trimmed, isFormula: false };
}

function parseStrictNonNegativeNumber(
  value: unknown,
  { required }: { required: boolean }
): { value: number | null; error?: string } {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { value: null, error: "no es un número válido" };
    if (value < 0) return { value: null, error: "no puede ser negativo" };
    return { value };
  }

  const raw = String(value ?? "").replace(CONTROL_CHARS_RE, "").trim();
  if (!raw) {
    return required ? { value: null, error: "es obligatorio" } : { value: null };
  }
  if (FORMULA_PREFIX_RE.test(raw)) {
    return { value: null, error: "contiene fórmula o prefijo no permitido (=, +, -, @)" };
  }

  // Permitir símbolo $ o espacios alrededor del monto, sin letras ni fórmulas
  const cleaned = raw.replace(/^\$\s*/, "").replace(/\s+/g, "");
  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (cleaned.includes(",")) {
    normalized = cleaned.replace(",", ".");
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return { value: null, error: "debe ser un número válido >= 0" };
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, error: "debe ser un número válido >= 0" };
  }

  return { value: parsed };
}

function parseUnit(raw: string): { unit: ProductUnit; invalid: boolean } {
  if (!raw) return { unit: "unit", invalid: false };
  const normalized = normalizeHeader(raw);
  if (["unit", "unidad", "unidades", "und", "unid", "u", "pza", "pieza", "piezas"].includes(normalized)) {
    return { unit: "unit", invalid: false };
  }
  if (["kg", "kilo", "kilos", "kilogramo", "kilogramos"].includes(normalized)) {
    return { unit: "kg", invalid: false };
  }
  if (["g", "gr", "gramo", "gramos"].includes(normalized)) {
    return { unit: "g", invalid: false };
  }
  if (["lb", "lbs", "libra", "libras"].includes(normalized)) {
    return { unit: "lb", invalid: false };
  }
  if (["liter", "litro", "litros", "lt", "lts", "l"].includes(normalized)) {
    return { unit: "liter", invalid: false };
  }
  return { unit: "unit", invalid: true };
}

function parseBooleanFlag(raw: string): { value: boolean; invalid: boolean } {
  if (!raw) return { value: false, invalid: false };
  const normalized = normalizeHeader(raw);
  if (["si", "yes", "true", "1", "x", "con iva"].includes(normalized)) {
    return { value: true, invalid: false };
  }
  if (["no", "false", "0", "sin iva"].includes(normalized)) {
    return { value: false, invalid: false };
  }
  return { value: false, invalid: true };
}

function isExampleRow(rawName: unknown, rawSku: unknown): boolean {
  const nameKey = normalizeText(String(rawName ?? ""));
  const skuKey = normalizeLookupKey(String(rawSku ?? ""));
  if (!nameKey) return false;
  if (nameKey === normalizeText(EXAMPLE_ROW_NAME)) return true;
  if (nameKey.startsWith("ejemplo") && (nameKey.includes("borrar") || nameKey.includes("eliminar") || skuKey === "ej-001")) {
    return true;
  }
  return false;
}

function makeKeywords(name: string, category: string, sku: string, models: string[]): string[] {
  return Array.from(
    new Set(
      `${name} ${category} ${sku} ${models.join(" ")}`
        .toLowerCase()
        .split(/[\s,./-]+/)
        .filter((word) => word.length > 1)
    )
  );
}

export function BulkImportDialog({
  existingProducts,
  onImported,
  children,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  existingProducts: WithId<Product>[];
  onImported: (products: WithId<Product>[]) => void;
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { firestore, user } = useFirebase();
  const { profile, activeOperator } = useDashboardStore();
  const { toast } = useToast();

  // Solo dueño / administrador autorizado
  const isAuthorized = !hasCashierSystemActive(profile) || Boolean(activeOperator?.isOwner);

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = controlledOnOpenChange ?? setInternalOpen;

  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [ignoredExampleCount, setIgnoredExampleCount] = useState(0);
  const [duplicateMode, setDuplicateMode] = useState<DuplicateMode>("skip");
  const [isImporting, setIsImporting] = useState(false);
  const [progressCount, setProgressCount] = useState(0);
  const [totalToWrite, setTotalToWrite] = useState(0);
  const [currentBatchNumber, setCurrentBatchNumber] = useState(0);
  const [totalBatchesCount, setTotalBatchesCount] = useState(0);
  const [failureReport, setFailureReport] = useState<BatchFailureReport | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Lock síncrono anti doble clic y anti ejecuciones simultáneas
  const importingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Índices en memoria O(1) para detectar duplicados con 0 lecturas a Firestore
  const existingMaps = useMemo(() => {
    const bySku = new Map<string, WithId<Product>>();
    const byName = new Map<string, WithId<Product>>();
    for (const product of existingProducts) {
      if (product.isDeleted) continue;
      const skuKey = normalizeLookupKey(product.sku);
      if (skuKey && !bySku.has(skuKey)) {
        bySku.set(skuKey, product);
      }
      const nameKey = normalizeLookupKey(product.name);
      if (nameKey && !byName.has(nameKey)) {
        byName.set(nameKey, product);
      }
    }
    return { bySku, byName };
  }, [existingProducts]);

  // Clasificación en memoria (Nuevos / Duplicados / Con error)
  const classifiedRows = useMemo<ClassifiedRow[]>(() => {
    return rows.map((row) => {
      if (row.error) {
        return { ...row, status: "error" };
      }

      const skuKey = normalizeLookupKey(row.sku);
      const nameKey = normalizeLookupKey(row.name);

      if (skuKey) {
        const matchBySku = existingMaps.bySku.get(skuKey);
        if (matchBySku) {
          return {
            ...row,
            status: "duplicate",
            matchedProduct: matchBySku,
            matchReason: "SKU",
          };
        }
      }

      const matchByName = existingMaps.byName.get(nameKey);
      if (matchByName) {
        return {
          ...row,
          status: "duplicate",
          matchedProduct: matchByName,
          matchReason: "Nombre",
        };
      }

      return { ...row, status: "new" };
    });
  }, [rows, existingMaps]);

  const newRows = useMemo(
    () => classifiedRows.filter((row) => row.status === "new"),
    [classifiedRows]
  );
  const duplicateRows = useMemo(
    () => classifiedRows.filter((row) => row.status === "duplicate"),
    [classifiedRows]
  );
  const errorRows = useMemo(
    () => classifiedRows.filter((row) => row.status === "error"),
    [classifiedRows]
  );

  const operationsCount =
    newRows.length + (duplicateMode === "update" ? duplicateRows.length : 0);
  const canImport = isAuthorized && operationsCount > 0 && !isImporting;

  const resetState = () => {
    setRows([]);
    setFileName("");
    setIgnoredExampleCount(0);
    setDuplicateMode("skip");
    setProgressCount(0);
    setTotalToWrite(0);
    setCurrentBatchNumber(0);
    setTotalBatchesCount(0);
    setFailureReport(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const downloadTemplate = async () => {
    if (!isAuthorized) return;
    const XLSX = await import("xlsx");
    const headers = [
      "Nombre",
      "Costo USD",
      "Precio Venta USD",
      "Stock",
      "Precio Oferta Divisa USD",
      "Lleva IVA (Sí/No)",
      "SKU / Código",
      "Código de barras",
      "Categoría",
      "Unidad",
      "Stock Mínimo",
      "Modelos Compatibles",
    ];

    const exampleRow = [
      EXAMPLE_ROW_NAME,
      12.5,
      20,
      15,
      17,
      "No",
      "EJ-001",
      "7591234567890",
      "Accesorios",
      "unit",
      3,
      "iPhone 13, Samsung A54",
    ];

    const workbook = XLSX.utils.book_new();
    const productsSheet = XLSX.utils.aoa_to_sheet([headers, exampleRow]);
    productsSheet["!cols"] = [
      { wch: 34 }, // Nombre
      { wch: 14 }, // Costo USD
      { wch: 18 }, // Precio Venta USD
      { wch: 12 }, // Stock
      { wch: 24 }, // Precio Oferta Divisa USD
      { wch: 18 }, // Lleva IVA (Sí/No)
      { wch: 18 }, // SKU / Código
      { wch: 20 }, // Código de barras
      { wch: 20 }, // Categoría
      { wch: 12 }, // Unidad
      { wch: 15 }, // Stock Mínimo
      { wch: 32 }, // Modelos Compatibles
    ];
    XLSX.utils.book_append_sheet(workbook, productsSheet, "Productos");

    const instructionsSheet = XLSX.utils.aoa_to_sheet([
      ["Instrucciones para importación masiva de inventario"],
      ["1. Columnas obligatorias: Nombre, Costo USD, Precio Venta USD y Stock."],
      ["2. Columnas opcionales: Precio Oferta Divisa USD, Lleva IVA (Sí/No), SKU / Código, Código de barras, Categoría, Unidad, Stock Mínimo y Modelos Compatibles."],
      ["3. La fila 2 es un ejemplo (EJEMPLO - Borrar esta fila). Si olvidas borrarla, el sistema la ignorará automáticamente."],
      ["4. Precio Oferta Divisa USD es opcional (déjalo vacío o en 0 si el producto no tiene precio en divisa/oferta)."],
      ["5. Lleva IVA (Sí/No) es opcional: escribe Sí para aplicar +16% de IVA o No / vacío si está exento."],
      ["6. Valores numéricos válidos: números >= 0 (usa punto o coma decimal, sin fórmulas ni signos)."],
      ["7. Por seguridad, no uses celdas que inicien con =, +, - o @."],
      ["8. Unidades válidas: unit (unidad), kg, g, lb, liter (litro). Si se deja vacío se usa unit."],
      ["9. Modelos Compatibles: separa varios modelos con comas (ej: iPhone 13, Samsung A54)."],
      ["10. Límites por archivo: formato .xlsx o .csv, máximo 500 productos y 2 MB."],
    ]);
    instructionsSheet["!cols"] = [{ wch: 102 }];
    XLSX.utils.book_append_sheet(workbook, instructionsSheet, "Instrucciones");

    XLSX.writeFile(workbook, "plantilla-inventario.xlsx");
  };

  const processFile = async (file: File) => {
    if (!file || !isAuthorized || importingRef.current) return;

    setFailureReport(null);

    if (file.size > MAX_FILE_SIZE) {
      toast({
        variant: "destructive",
        title: "Archivo demasiado grande",
        description: "El tamaño máximo permitido es 2 MB.",
      });
      return;
    }

    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      toast({
        variant: "destructive",
        title: "Formato no permitido",
        description: "Solo se aceptan archivos .xlsx y .csv.",
      });
      return;
    }

    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, {
        type: "array",
        cellFormula: true,
        raw: false,
      });

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        toast({ variant: "destructive", title: "Archivo sin hojas válidas" });
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        raw: false,
      });

      if (matrix.length < 2) {
        toast({
          variant: "destructive",
          title: "Archivo vacío",
          description: "Incluye la fila de encabezados y al menos un producto.",
        });
        return;
      }

      const headers = (matrix[0] as unknown[]).map(normalizeHeader);
      const findColumn = (...aliases: string[]) =>
        headers.findIndex((header) => aliases.includes(header));

      const nameIndex = findColumn("nombre", "producto", "nombre del producto");
      const costIndex = findColumn("costo usd", "costo", "precio base usd", "precio base");
      const salePriceIndex = findColumn(
        "precio venta usd",
        "precio venta",
        "precio de venta",
        "precio final",
        "precio venta usd opcional"
      );
      const stockIndex = findColumn("stock", "cantidad", "stock inicial", "stock inicial opcional");

      const promoPriceIndex = findColumn(
        "precio oferta divisa usd",
        "precio oferta divisa",
        "precio oferta usd",
        "precio oferta",
        "oferta divisa usd",
        "oferta divisa",
        "oferta usd",
        "precio divisa",
        "precio oferta usd opcional"
      );
      const hasIvaIndex = findColumn(
        "lleva iva si no",
        "lleva iva",
        "iva si no",
        "iva",
        "aplica iva",
        "con iva"
      );
      const skuIndex = findColumn("sku codigo", "sku", "codigo");
      const barcodeIndex = findColumn("codigo de barras", "codigo barras", "barcode", "ean");
      const categoryIndex = findColumn("categoria");
      const unitIndex = findColumn("unidad", "unit");
      const minStockIndex = findColumn("stock minimo", "alerta minima", "minimo", "stock min");
      const modelsIndex = findColumn("modelos compatibles", "modelos", "compatibilidad");

      const missingRequired: string[] = [];
      if (nameIndex < 0) missingRequired.push("Nombre");
      if (costIndex < 0) missingRequired.push("Costo USD");
      if (salePriceIndex < 0) missingRequired.push("Precio Venta USD");
      if (stockIndex < 0) missingRequired.push("Stock");

      if (missingRequired.length > 0) {
        toast({
          variant: "destructive",
          title: "Columnas obligatorias faltantes",
          description: `Faltan: ${missingRequired.join(", ")}. Descarga la plantilla oficial.`,
        });
        return;
      }

      const checkedColumns: { idx: number; label: string }[] = [
        { idx: nameIndex, label: "Nombre" },
        { idx: costIndex, label: "Costo USD" },
        { idx: salePriceIndex, label: "Precio Venta USD" },
        { idx: stockIndex, label: "Stock" },
        { idx: promoPriceIndex, label: "Precio Oferta Divisa USD" },
        { idx: hasIvaIndex, label: "Lleva IVA" },
        { idx: skuIndex, label: "SKU / Código" },
        { idx: barcodeIndex, label: "Código de barras" },
        { idx: categoryIndex, label: "Categoría" },
        { idx: unitIndex, label: "Unidad" },
        { idx: minStockIndex, label: "Stock Mínimo" },
        { idx: modelsIndex, label: "Modelos Compatibles" },
      ].filter((col) => col.idx >= 0);

      // Filtrar filas completamente vacías y detectar/omitir la fila de ejemplo
      const nonEmptyEntries: { rawRow: unknown[]; sheetRowIndex: number }[] = [];
      let skippedExamples = 0;

      for (let i = 1; i < matrix.length; i++) {
        const rawRow = (matrix[i] || []) as unknown[];
        const hasAnyValue = checkedColumns.some(
          ({ idx }) => String(rawRow[idx] ?? "").trim().length > 0
        );
        if (!hasAnyValue) continue;

        const rawName = rawRow[nameIndex];
        const rawSku = skuIndex >= 0 ? rawRow[skuIndex] : "";
        if (isExampleRow(rawName, rawSku)) {
          skippedExamples += 1;
          continue;
        }

        nonEmptyEntries.push({ rawRow, sheetRowIndex: i });
      }

      if (nonEmptyEntries.length === 0) {
        toast({
          variant: "destructive",
          title: "No hay productos para importar",
          description:
            skippedExamples > 0
              ? "El archivo solo contiene la fila de ejemplo."
              : "Agrega al menos una fila con datos.",
        });
        return;
      }

      if (nonEmptyEntries.length > MAX_ROWS) {
        toast({
          variant: "destructive",
          title: "Límite de filas excedido",
          description: `El archivo tiene ${nonEmptyEntries.length} filas. El máximo permitido es ${MAX_ROWS} filas por importación.`,
        });
        return;
      }

      const parsed: ParsedRow[] = [];
      const seenFileSkus = new Set<string>();
      const seenFileNames = new Set<string>();

      for (const { rawRow, sheetRowIndex } of nonEmptyEntries) {
        const rowNumber = sheetRowIndex + 1; // Número de fila real en Excel (1-based)
        const errors: string[] = [];

        // 1. Verificar fórmulas nativas en celdas .xlsx (`cell.f`)
        for (const { idx, label } of checkedColumns) {
          const cellRef = XLSX.utils.encode_cell({ r: sheetRowIndex, c: idx });
          const cellObj = sheet[cellRef] as { f?: string } | undefined;
          if (cellObj && typeof cellObj.f === "string" && cellObj.f.trim().length > 0) {
            errors.push(`${label} contiene una fórmula de Excel no permitida`);
          }
        }

        // 2. Sanitización de textos planos y protección contra CSV/Excel Injection
        const nameRes = sanitizePlainText(rawRow[nameIndex]);
        if (nameRes.isFormula) errors.push("Nombre inicia con carácter no permitido (=, +, -, @)");
        if (!nameRes.value) errors.push("Nombre es obligatorio");
        else if (nameRes.value.length < 2) errors.push("Nombre debe tener al menos 2 caracteres");
        else if (nameRes.value.length > 160) errors.push("Nombre supera los 160 caracteres");

        const skuRes = skuIndex >= 0 ? sanitizePlainText(rawRow[skuIndex]) : { value: "", isFormula: false };
        if (skuRes.isFormula) errors.push("SKU inicia con carácter no permitido (=, +, -, @)");
        if (skuRes.value.length > 64) errors.push("SKU supera los 64 caracteres");

        const barcodeRes = barcodeIndex >= 0 ? sanitizePlainText(rawRow[barcodeIndex]) : { value: "", isFormula: false };
        if (barcodeRes.isFormula) errors.push("Código de barras inicia con carácter no permitido (=, +, -, @)");
        if (barcodeRes.value.length > 64) errors.push("Código de barras supera los 64 caracteres");

        const categoryRes = categoryIndex >= 0 ? sanitizePlainText(rawRow[categoryIndex]) : { value: "", isFormula: false };
        if (categoryRes.isFormula) errors.push("Categoría inicia con carácter no permitido (=, +, -, @)");
        const category = formatCategoryName(categoryRes.value) || "General";

        const unitRes = unitIndex >= 0 ? sanitizePlainText(rawRow[unitIndex]) : { value: "", isFormula: false };
        if (unitRes.isFormula) errors.push("Unidad inicia con carácter no permitido (=, +, -, @)");
        const parsedUnit = parseUnit(unitRes.value);
        if (parsedUnit.invalid) {
          errors.push(`Unidad inválida "${unitRes.value}" (usa: unit, kg, g, lb, liter)`);
        }

        const modelsRes = modelsIndex >= 0 ? sanitizePlainText(rawRow[modelsIndex]) : { value: "", isFormula: false };
        let compatibleModels: string[] = [];
        if (modelsRes.isFormula) {
          errors.push("Modelos Compatibles inicia con carácter no permitido (=, +, -, @)");
        } else if (modelsRes.value) {
          const rawModels = modelsRes.value.split(",").map((m) => m.trim()).filter(Boolean);
          const badModel = rawModels.find((m) => FORMULA_PREFIX_RE.test(m));
          if (badModel) {
            errors.push("Un modelo compatible inicia con carácter no permitido (=, +, -, @)");
          } else {
            compatibleModels = Array.from(new Set(rawModels)).slice(0, 30);
          }
        }

        // 3. Validación numérica estricta (>= 0, finito) y banderas opcionales
        const costRes = parseStrictNonNegativeNumber(rawRow[costIndex], { required: true });
        if (costRes.error) errors.push(`Costo USD ${costRes.error}`);

        const saleRes = parseStrictNonNegativeNumber(rawRow[salePriceIndex], { required: true });
        if (saleRes.error) errors.push(`Precio Venta USD ${saleRes.error}`);

        const stockRes = parseStrictNonNegativeNumber(rawRow[stockIndex], { required: true });
        if (stockRes.error) errors.push(`Stock ${stockRes.error}`);

        const promoRes =
          promoPriceIndex >= 0
            ? parseStrictNonNegativeNumber(rawRow[promoPriceIndex], { required: false })
            : { value: null };
        if (promoRes.error) errors.push(`Precio Oferta Divisa USD ${promoRes.error}`);

        const ivaTextRes =
          hasIvaIndex >= 0
            ? sanitizePlainText(rawRow[hasIvaIndex])
            : { value: "", isFormula: false };
        if (ivaTextRes.isFormula) errors.push("Lleva IVA inicia con carácter no permitido (=, +, -, @)");
        const parsedIva = parseBooleanFlag(ivaTextRes.value);
        if (parsedIva.invalid) {
          errors.push(`Lleva IVA inválido "${ivaTextRes.value}" (usa: Sí o No)`);
        }

        const minStockRes =
          minStockIndex >= 0
            ? parseStrictNonNegativeNumber(rawRow[minStockIndex], { required: false })
            : { value: null };
        if (minStockRes.error) errors.push(`Stock Mínimo ${minStockRes.error}`);

        // 4. Duplicados dentro del mismo archivo (evita doble escritura del mismo producto)
        const skuKey = normalizeLookupKey(skuRes.value);
        const nameKey = normalizeLookupKey(nameRes.value);
        if (errors.length === 0) {
          if (skuKey && seenFileSkus.has(skuKey)) {
            errors.push(`SKU "${skuRes.value}" está repetido dentro del mismo archivo`);
          } else if (nameKey && seenFileNames.has(nameKey)) {
            errors.push(`Nombre "${nameRes.value}" está repetido dentro del mismo archivo`);
          }
        }

        if (errors.length === 0) {
          if (skuKey) seenFileSkus.add(skuKey);
          if (nameKey) seenFileNames.add(nameKey);
        }

        const rawStock = stockRes.value ?? 0;
        const normalizedStock =
          parsedUnit.unit === "unit"
            ? Math.max(0, Math.floor(rawStock))
            : Math.max(0, Number(rawStock.toFixed(3)));

        const normalizedMinStock =
          minStockRes.value !== null
            ? Math.max(0, Math.floor(minStockRes.value))
            : 1;

        parsed.push({
          rowNumber,
          name: nameRes.value,
          costPrice: Number((costRes.value ?? 0).toFixed(6)),
          salePrice: Number((saleRes.value ?? 0).toFixed(6)),
          promoPrice: Number((promoRes.value ?? 0).toFixed(6)),
          hasIVA: parsedIva.value,
          hasPromoColumn: promoPriceIndex >= 0,
          hasIvaColumn: hasIvaIndex >= 0,
          stockLevel: normalizedStock,
          sku: skuRes.value,
          barcode: barcodeRes.value,
          category,
          unit: parsedUnit.unit,
          lowStockThreshold: normalizedMinStock,
          compatibleModels,
          error: errors.length > 0 ? errors.join(" · ") : undefined,
        });
      }

      setFileName(file.name);
      setRows(parsed);
      setIgnoredExampleCount(skippedExamples);
      setProgressCount(0);
      setTotalToWrite(0);
    } catch {
      toast({
        variant: "destructive",
        title: "No se pudo leer el archivo",
        description: "Verifica que sea un .xlsx o .csv válido y no esté dañado.",
      });
    }
  };

  const handleImport = async () => {
    // Lock síncrono anti doble clic + validación estricta de permisos y estado
    if (importingRef.current) return;
    if (!isAuthorized || !firestore || !user || operationsCount === 0) return;
    if (!ensureOnline(toast, "Importar productos")) return;

    importingRef.current = true;
    setIsImporting(true);
    setFailureReport(null);

    const timestamp = Date.now();
    const nowIso = new Date().toISOString();

    type WriteOp =
      | {
          type: "create";
          product: WithId<Product>;
        }
      | {
          type: "update";
          id: string;
          patch: {
            costPrice: number;
            isFixedPrice: boolean;
            fixedPrice: number;
            stockLevel: number;
            promoPrice?: number;
            hasIVA?: boolean;
          };
          resultProduct: WithId<Product>;
        };

    const operations: WriteOp[] = [];

    // 1. Productos nuevos
    newRows.forEach((row, index) => {
      const productRef = doc(collection(firestore, "users", user.uid, "products"));
      const finalSku = row.sku || `IMP-${timestamp}-${String(index + 1).padStart(4, "0")}`;
      const product: WithId<Product> = {
        id: productRef.id,
        name: row.name,
        category: row.category,
        sku: finalSku,
        barcode: row.barcode,
        costPrice: row.costPrice,
        stockLevel: row.stockLevel,
        reservedStock: 0,
        damagedStock: 0,
        lowStockThreshold: row.lowStockThreshold,
        compatibleModels: row.compatibleModels,
        unit: row.unit,
        isFixedPrice: row.salePrice > 0,
        fixedPrice: row.salePrice > 0 ? row.salePrice : 0,
        hasCustomMargin: false,
        customMargin: 0,
        hasIVA: row.hasIVA,
        hasDiscount: false,
        discountAmount: 0,
        promoPrice: row.promoPrice,
        isGiftable: false,
        isCombo: false,
        comboItems: [],
        isDeleted: false,
        salesCount: 0,
        searchKeywords: makeKeywords(row.name, row.category, finalSku, row.compatibleModels),
        searchTokens: buildSearchTokens([
          row.name,
          row.category,
          finalSku,
          row.barcode,
          ...row.compatibleModels,
        ]),
        searchName: normalizeText(row.name),
        createdAt: nowIso,
      };
      operations.push({ type: "create", product });
    });

    // 2. Duplicados: SOLO entran al batch si el usuario eligió explícitamente "update"
    if (duplicateMode === "update") {
      duplicateRows.forEach((row) => {
        if (!row.matchedProduct?.id) return;
        const patch: {
          costPrice: number;
          isFixedPrice: boolean;
          fixedPrice: number;
          stockLevel: number;
          promoPrice?: number;
          hasIVA?: boolean;
        } = {
          costPrice: row.costPrice,
          isFixedPrice: row.salePrice > 0,
          fixedPrice: row.salePrice > 0 ? row.salePrice : 0,
          stockLevel: row.stockLevel,
          ...(row.hasPromoColumn ? { promoPrice: row.promoPrice } : {}),
          ...(row.hasIvaColumn ? { hasIVA: row.hasIVA } : {}),
        };
        operations.push({
          type: "update",
          id: row.matchedProduct.id,
          patch,
          resultProduct: {
            ...row.matchedProduct,
            ...patch,
          },
        });
      });
    }

    const totalOps = operations.length;
    const totalBatches = Math.ceil(totalOps / BATCH_SIZE);
    setTotalToWrite(totalOps);
    setProgressCount(0);
    setTotalBatchesCount(totalBatches);

    const committedProducts: WithId<Product>[] = [];
    let createdCommitted = 0;
    let updatedCommitted = 0;
    let failedReport: BatchFailureReport | null = null;

    try {
      // Ejecución ESTRICTAMENTE secuencial en lotes <= 200 documentos (nunca Promise.all)
      for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
        setCurrentBatchNumber(batchIndex + 1);
        const start = batchIndex * BATCH_SIZE;
        const chunk = operations.slice(start, start + BATCH_SIZE);
        const batch = writeBatch(firestore);

        for (const op of chunk) {
          if (op.type === "create") {
            const { id, ...data } = op.product;
            batch.set(doc(firestore, "users", user.uid, "products", id), {
              ...data,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(doc(firestore, "users", user.uid, "products", op.id), {
              ...op.patch,
              updatedAt: serverTimestamp(),
            });
          }
        }

        try {
          await batch.commit();
          for (const op of chunk) {
            if (op.type === "create") {
              committedProducts.push(op.product);
              createdCommitted += 1;
            } else {
              committedProducts.push(op.resultProduct);
              updatedCommitted += 1;
            }
          }
          setProgressCount(committedProducts.length);
        } catch (error: any) {
          // Detener de inmediato sin reintentos en bucle
          failedReport = {
            failedBatch: batchIndex + 1,
            totalBatches,
            savedCount: committedProducts.length,
            totalCount: totalOps,
            reason: error?.message || "Error al confirmar lote en Firestore.",
          };
          break;
        }
      }

      // Un solo merge local en memoria con los lotes confirmados (0 lecturas extra)
      if (committedProducts.length > 0) {
        onImported(committedProducts);
      }

      if (failedReport) {
        setFailureReport(failedReport);
        toast({
          variant: "destructive",
          title: `Importación detenida en lote ${failedReport.failedBatch} de ${failedReport.totalBatches}`,
          description: `Se guardaron ${failedReport.savedCount} de ${failedReport.totalCount} productos antes del error.`,
        });
      } else {
        const summaryParts: string[] = [];
        if (createdCommitted > 0) summaryParts.push(`${createdCommitted} creado(s)`);
        if (updatedCommitted > 0) summaryParts.push(`${updatedCommitted} actualizado(s)`);
        if (duplicateMode === "skip" && duplicateRows.length > 0) {
          summaryParts.push(`${duplicateRows.length} duplicado(s) omitido(s)`);
        }
        if (errorRows.length > 0) {
          summaryParts.push(`${errorRows.length} fila(s) con error excluida(s)`);
        }

        toast({
          title: "Importación completada",
          description: summaryParts.join(" · "),
        });
        setOpen(false);
        resetState();
      }
    } finally {
      importingRef.current = false;
      setIsImporting(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    // Bloquear cierre mientras haya escritura activa en Firestore
    if (importingRef.current || isImporting) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      resetState();
    }
  };

  const progressPercent =
    totalToWrite > 0 ? Math.min(100, Math.round((progressCount / totalToWrite) * 100)) : 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
      <DialogContent
        onInteractOutside={(e) => {
          if (isImporting || importingRef.current) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isImporting || importingRef.current) e.preventDefault();
        }}
        className="w-[calc(100%-1.5rem)] sm:max-w-4xl max-h-[90dvh] overflow-y-auto rounded-2xl border-slate-200 bg-white gap-0 p-0 sm:p-0 shadow-2xl"
      >
        <DialogHeader className="border-b border-slate-100 p-5 text-left space-y-0.5">
          <DialogTitle className="text-base font-semibold tracking-tight text-slate-900">
            Importar inventario desde Excel / CSV
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Procesamiento local en el navegador · Máximo 500 filas y 2 MB · Lotes seguros de 200 documentos.
          </DialogDescription>
        </DialogHeader>

        {!isAuthorized ? (
          <div className="p-6">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-semibold">Permiso restringido</p>
                <p className="mt-0.5 text-amber-800">
                  Solo el dueño o administrador de la cuenta puede realizar importaciones masivas de inventario.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {/* Paso 1: Descargar plantilla y subir archivo */}
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                onClick={() => void downloadTemplate()}
                disabled={isImporting}
              >
                <Download className="mr-2 h-4 w-4 text-blue-600" />
                Descargar plantilla (.xlsx)
              </Button>
              <div>
                <Input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  disabled={isImporting}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void processFile(file);
                    event.target.value = "";
                  }}
                  className="h-10 cursor-pointer rounded-xl border-slate-200 bg-white text-xs"
                />
              </div>
            </div>

            {/* Zona de arrastre */}
            {!fileName && (
              <div
                className={cn(
                  "rounded-2xl border-2 border-dashed p-6 text-center transition-colors",
                  isDragging
                    ? "border-blue-500 bg-blue-50/50"
                    : "border-slate-200 bg-slate-50/40"
                )}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!isImporting) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDragging(false);
                  if (isImporting) return;
                  const file = event.dataTransfer.files?.[0];
                  if (file) void processFile(file);
                }}
              >
                <Upload className="mx-auto mb-2 h-6 w-6 text-blue-500" />
                <p className="text-xs font-semibold text-slate-700">
                  Arrastra tu archivo .xlsx o .csv aquí, o selecciónalo arriba
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Obligatorias: Nombre, Costo USD, Precio Venta USD y Stock · Máximo 500 filas y 2 MB
                </p>
              </div>
            )}

            {/* Archivo cargado */}
            {fileName && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-800 min-w-0">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{fileName}</span>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    ({rows.length} {rows.length === 1 ? "fila" : "filas"})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {ignoredExampleCount > 0 && (
                    <Badge
                      variant="outline"
                      className="rounded-full border-slate-200 bg-white text-[10px] font-medium text-slate-600"
                    >
                      Fila de ejemplo omitida
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isImporting}
                    onClick={resetState}
                    className="h-7 px-2 text-[11px] text-slate-500 hover:text-slate-900"
                  >
                    Cambiar archivo
                  </Button>
                </div>
              </div>
            )}

            {/* Reporte de error parcial por lote detenido */}
            {failureReport && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 space-y-1">
                <p className="font-semibold flex items-center gap-1.5 text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  Importación detenida en el lote {failureReport.failedBatch} de {failureReport.totalBatches}
                </p>
                <p>
                  Se guardaron correctamente <strong>{failureReport.savedCount}</strong> de{" "}
                  <strong>{failureReport.totalCount}</strong> productos. No se reintentó automáticamente para evitar duplicados.
                </p>
                <p className="text-[11px] text-rose-700/90">Motivo: {failureReport.reason}</p>
              </div>
            )}

            {/* Resumen obligatorio de vista previa */}
            {rows.length > 0 && (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3">
                    <p className="text-[11px] font-medium text-emerald-700">Nuevos</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-emerald-900">
                      {newRows.length}
                    </p>
                    <p className="text-[11px] text-emerald-700/80">Listos para crear</p>
                  </div>

                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-amber-800">Duplicados</p>
                      <span className="text-[10px] font-medium text-amber-700">
                        {duplicateMode === "skip" ? "Se omitirán" : "Se actualizarán"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-amber-950">
                      {duplicateRows.length}
                    </p>
                    <p className="text-[11px] text-amber-800/80">
                      Coinciden por SKU o Nombre en inventario
                    </p>
                  </div>

                  <div className="rounded-xl border border-rose-200/80 bg-rose-50/60 p-3">
                    <p className="text-[11px] font-medium text-rose-700">Con error</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-rose-900">
                      {errorRows.length}
                    </p>
                    <p className="text-[11px] text-rose-700/80">Excluidos de la subida</p>
                  </div>
                </div>

                {/* Selector de acción para duplicados */}
                {duplicateRows.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        ¿Qué hacer con los {duplicateRows.length} productos duplicados?
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Omitir no consume escrituras. Actualizar modifica solo costo, precio de venta y stock.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shrink-0 self-start sm:self-auto">
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={() => setDuplicateMode("skip")}
                        className={cn(
                          "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                          duplicateMode === "skip"
                            ? "bg-slate-900 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        )}
                      >
                        Omitir
                      </button>
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={() => setDuplicateMode("update")}
                        className={cn(
                          "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                          duplicateMode === "update"
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        )}
                      >
                        Actualizar stock/precio
                      </button>
                    </div>
                  </div>
                )}

                {/* Detalle de filas con error */}
                {errorRows.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Filas excluidas por error ({errorRows.length})
                    </p>
                    <div className="mt-2 max-h-32 overflow-y-auto space-y-1 text-xs text-rose-700">
                      {errorRows.map((row) => (
                        <p key={`err-${row.rowNumber}`}>
                          <span className="font-semibold tabular-nums">Fila {row.rowNumber}</span>
                          {row.name ? ` (${row.name})` : ""}: {row.error}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tabla de vista previa */}
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="p-2.5 w-14">Fila</th>
                        <th className="p-2.5">Estado</th>
                        <th className="p-2.5">Nombre</th>
                        <th className="p-2.5">SKU</th>
                        <th className="p-2.5 text-right">Costo</th>
                        <th className="p-2.5 text-right">Venta</th>
                        <th className="p-2.5 text-right">Oferta $</th>
                        <th className="p-2.5 text-center">IVA</th>
                        <th className="p-2.5 text-right">Stock</th>
                        <th className="p-2.5">Categoría</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classifiedRows.slice(0, 15).map((row) => (
                        <tr
                          key={`preview-${row.rowNumber}`}
                          className={cn(
                            "border-t border-slate-100",
                            row.status === "error" && "bg-rose-50/50 text-rose-700",
                            row.status === "duplicate" &&
                              duplicateMode === "skip" &&
                              "bg-slate-50/70 text-slate-400",
                            row.status === "duplicate" &&
                              duplicateMode === "update" &&
                              "bg-amber-50/40 text-slate-700"
                          )}
                        >
                          <td className="p-2.5 tabular-nums text-slate-500">#{row.rowNumber}</td>
                          <td className="p-2.5 whitespace-nowrap">
                            {row.status === "new" && (
                              <span className="inline-flex rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                Nuevo
                              </span>
                            )}
                            {row.status === "duplicate" && (
                              <span className="inline-flex rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                {duplicateMode === "skip"
                                  ? `Omitir (${row.matchReason})`
                                  : `Actualizar (${row.matchReason})`}
                              </span>
                            )}
                            {row.status === "error" && (
                              <span className="inline-flex rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                                Error
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 font-medium text-slate-900 max-w-[200px] truncate">
                            {row.name || "—"}
                          </td>
                          <td className="p-2.5 font-mono text-[11px] text-slate-500">
                            {row.sku || "Auto"}
                          </td>
                          <td className="p-2.5 text-right tabular-nums">
                            ${row.costPrice.toFixed(2)}
                          </td>
                          <td className="p-2.5 text-right tabular-nums font-medium">
                            ${row.salePrice.toFixed(2)}
                          </td>
                          <td className="p-2.5 text-right tabular-nums text-slate-600">
                            {row.promoPrice > 0 ? `$${row.promoPrice.toFixed(2)}` : "—"}
                          </td>
                          <td className="p-2.5 text-center">
                            {row.hasIVA ? (
                              <span className="inline-flex rounded-full bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                Sí
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">No</span>
                            )}
                          </td>
                          <td className="p-2.5 text-right tabular-nums">{row.stockLevel}</td>
                          <td className="p-2.5 text-slate-600">{row.category}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {classifiedRows.length > 15 && (
                    <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-2 text-[11px] text-slate-500">
                      Mostrando las primeras 15 filas de {classifiedRows.length}.
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Barra de progreso real por lote */}
            {isImporting && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-900">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    Subiendo {progressCount} de {totalToWrite}...
                  </span>
                  <span className="tabular-nums text-[11px] text-blue-700">
                    Lote {currentBatchNumber} de {totalBatchesCount} ({progressPercent}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-blue-700/80">
                  No cierres esta ventana hasta que finalice la subida.
                </p>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-slate-100 bg-slate-50/50 px-5 py-3.5 gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isImporting}
            className="h-9 rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </Button>
          {isAuthorized && (
            <Button
              type="button"
              onClick={() => void handleImport()}
              disabled={!canImport}
              className="h-9 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 text-xs font-semibold text-white shadow-2xs"
            >
              {isImporting ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Subiendo {progressCount} de {totalToWrite}...
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  {operationsCount > 0
                    ? `Importar ${operationsCount} ${operationsCount === 1 ? "producto" : "productos"}`
                    : "Nada para importar"}
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
