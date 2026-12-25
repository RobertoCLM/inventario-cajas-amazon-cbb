import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Edit3,
  Flame,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Megaphone,
  Minus,
  Percent,
  PiggyBank,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { Product, ProductStatus } from '../../types/inventory';
import {
  PRODUCT_STATUSES,
  computeBoxSummary,
  computeProductMetrics,
  formatBs,
  formatBsCompact,
  formatPct,
  getDaysInStock,
  round2,
} from '../../utils/businessRules';
import { ProductModal } from './ProductModal';
import { PhotoPickerButtons, useIsMobileOrTouch } from '../common/PhotoPickerButtons';
import { AdGeneratorModal } from '../ai/AdGeneratorModal';
import { compressImageBlob } from '../../utils/imageCompressor';
import {
  getSavedGeminiApiKey,
  searchInventoryWithAI,
} from '../../services/ai/geminiService';

function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

interface InventoryViewProps {
  onStartComboSale: (preselectedProductIds: string[]) => void;
  onOpenBulkUnpack: () => void;
  onOpenPublicCatalog: () => void;
  openNewProductNonce?: number;
}

const STATUS_STYLE: Record<ProductStatus, string> = {
  Disponible: 'bg-sky-50 text-sky-800 border-sky-200',
  Reservado: 'bg-amber-50 text-amber-800 border-amber-200',
  'Entregado (Pago Parcial)': 'bg-orange-50 text-orange-800 border-orange-200',
  'Vendido (100% pagado)': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Uso Personal': 'bg-violet-50 text-violet-800 border-violet-200',
  Regalo: 'bg-rose-50 text-rose-800 border-rose-200',
};

export const InventoryView: React.FC<InventoryViewProps> = ({
  onStartComboSale,
  onOpenBulkUnpack,
  onOpenPublicCatalog,
  openNewProductNonce = 0,
}) => {
  const {
    state,
    photos,
    selectedBoxId,
    setSelectedBoxId,
    saveProduct,
    saveProductWithSaleSync,
    deleteProduct,
    moveProductsToBox,
    applyBulkDiscount,
    uploadProductPhoto,
    updateSaleItemPrice,
    setActiveTab,
    pushToast,
  } = useInventory();

  const [search, setSearch] = useState('');
  const [aiSearching, setAiSearching] = useState(false);
  const [aiSearchResult, setAiSearchResult] = useState<{
    queryLabel: string;
    summary: string;
    rankById: Map<string, number>;
    reasonById: Map<string, string>;
  } | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [publishFilter, setPublishFilter] = useState<'ALL' | 'UNPUBLISHED' | 'PUBLISHED' | 'STALE'>(
    'ALL'
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [photoSheetProduct, setPhotoSheetProduct] = useState<Product | null>(null);
  const [adModalProducts, setAdModalProducts] = useState<Product[]>([]);
  const [inlinePriceEdit, setInlinePriceEdit] = useState<{
    productId: string;
    field: 'precioMenor' | 'precioMayor' | 'precioFinal' | 'precioVendidoReal';
    draft: string;
  } | null>(null);
  const [inlineQtyEdit, setInlineQtyEdit] = useState<{
    productId: string;
    draft: string;
  } | null>(null);
  const [inlineBuyerEdit, setInlineBuyerEdit] = useState<{
    productId: string;
    draft: string;
  } | null>(null);
  const isMobile = useIsMobileOrTouch();
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table'
  );
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [moveModalProductIds, setMoveModalProductIds] = useState<string[] | null>(null);
  const [moveTargetBoxId, setMoveTargetBoxId] = useState<string>('');
  const [isMovingBox, setIsMovingBox] = useState(false);

  const updateProductQuantity = (p: Product, nextQty: number) => {
    if (p.ventaId) return;
    const safeQty = Math.max(1, Math.round(Number(nextQty) || 1));
    if (safeQty === p.cantidad) return;
    const keepPersonalSynced =
      p.estado === 'Uso Personal' &&
      p.precioFinal > 0 &&
      Math.abs(p.precioVendidoReal - round2(p.precioFinal * p.cantidad)) < 0.05;
    saveProduct({
      ...p,
      cantidad: safeQty,
      ...(keepPersonalSynced
        ? { precioVendidoReal: round2(p.precioFinal * safeQty) }
        : {}),
    });
  };

  const commitInlineQty = (p: Product) => {
    if (!inlineQtyEdit || inlineQtyEdit.productId !== p.id) return;
    const safeQty = Math.max(1, Math.round(Number(inlineQtyEdit.draft) || 1));
    setInlineQtyEdit(null);
    updateProductQuantity(p, safeQty);
  };

  const openMoveModal = (ids: string[]) => {
    if (ids.length === 0 || state.boxes.length < 2) return;
    const sourceBoxIds = new Set(
      state.products.filter((p) => ids.includes(p.id)).map((p) => p.boxId)
    );
    const defaultTarget =
      state.boxes.find((b) => !sourceBoxIds.has(b.id))?.id ??
      state.boxes[0]?.id ??
      '';
    setMoveTargetBoxId(defaultTarget);
    setMoveModalProductIds(ids);
  };

  const eligibleSelectedForLoteIds = useMemo(
    () =>
      selectedIds.filter((id) => {
        const p = state.products.find((x) => x.id === id);
        return (
          p &&
          !p.ventaId &&
          (p.estado === 'Disponible' ||
            p.estado === 'Entregado (Pago Parcial)' ||
            p.estado === 'Reservado')
        );
      }),
    [selectedIds, state.products]
  );

  const knownClientOptions = useMemo(() => {
    const map = new Map<string, { nombre: string; telefono: string }>();
    for (const c of state.clients ?? []) {
      const n = c.nombre.trim();
      if (n) map.set(n.toLowerCase(), { nombre: n, telefono: c.telefono || '' });
    }
    for (const s of state.sales) {
      const n = s.cliente.trim();
      if (n && !map.has(n.toLowerCase())) {
        map.set(n.toLowerCase(), { nombre: n, telefono: s.telefono || '' });
      }
    }
    for (const prod of state.products) {
      const n = (prod.compradorNombre || '').trim();
      if (n && !map.has(n.toLowerCase())) {
        map.set(n.toLowerCase(), { nombre: n, telefono: prod.compradorTelefono || '' });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [state.clients, state.products, state.sales]);

  const commitInlineBuyer = (p: Product) => {
    if (!inlineBuyerEdit || inlineBuyerEdit.productId !== p.id) return;
    const cleanName = inlineBuyerEdit.draft.trim();
    setInlineBuyerEdit(null);
    if (!cleanName) return;

    const linkedSale = p.ventaId ? salesMap.get(p.ventaId) : undefined;
    const matchedOpt = knownClientOptions.find(
      (c) => c.nombre.toLowerCase() === cleanName.toLowerCase()
    );
    const matchedPhone =
      matchedOpt?.telefono || linkedSale?.telefono || p.compradorTelefono || '';

    let moveSingleItemFromCombo = false;
    if (
      linkedSale &&
      linkedSale.items.length > 1 &&
      cleanName.toLowerCase() !== linkedSale.cliente.trim().toLowerCase()
    ) {
      moveSingleItemFromCombo = window.confirm(
        `${linkedSale.id} es un combo de ${linkedSale.items.length} productos de "${linkedSale.cliente}".\n\nACEPTAR = Mover SOLO "${p.codigo}" a "${cleanName}".\nCANCELAR = Cambiar el cliente de TODA la venta ${linkedSale.id}.`
      );
    }

    saveProductWithSaleSync({
      product: p,
      compradorNombre: cleanName,
      compradorTelefono: matchedPhone,
      moveSingleItemFromCombo,
    });
  };

  const renderInlineBuyerControl = (p: Product, fullWidth = false) => {
    const showControl =
      p.estado === 'Vendido (100% pagado)' ||
      p.estado === 'Entregado (Pago Parcial)' ||
      p.estado === 'Reservado' ||
      Boolean(p.ventaId);
    if (!showControl) return null;

    const linkedSale = p.ventaId ? salesMap.get(p.ventaId) : undefined;
    const buyerName = (linkedSale?.cliente || p.compradorNombre || '').trim();
    const isEditing = inlineBuyerEdit?.productId === p.id;

    if (isEditing) {
      return (
        <div className={`flex items-center gap-1 ${fullWidth ? 'w-full' : 'max-w-[200px]'}`}>
          <input
            type="text"
            list="inventory-inline-clients"
            autoFocus
            value={inlineBuyerEdit.draft}
            onChange={(e) =>
              setInlineBuyerEdit((curr) => (curr ? { ...curr, draft: e.target.value } : null))
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitInlineBuyer(p);
              } else if (e.key === 'Escape') {
                setInlineBuyerEdit(null);
              }
            }}
            placeholder="Nombre comprador..."
            className="min-w-0 flex-1 rounded-md border border-indigo-400 bg-white px-2 py-1 text-[11px] font-bold text-slate-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => commitInlineBuyer(p)}
            title="Guardar comprador y sincronizar con Ventas"
            className="shrink-0 rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setInlineBuyerEdit(null)}
            title="Cancelar"
            className="shrink-0 rounded-md bg-slate-200 p-1 text-slate-600 hover:bg-slate-300"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      );
    }

    if (buyerName) {
      return (
        <button
          type="button"
          onClick={() => setInlineBuyerEdit({ productId: p.id, draft: buyerName })}
          title="Clic para editar comprador (actualiza Ventas y Abonos)"
          className={`inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800 ring-1 ring-indigo-200/80 transition hover:bg-indigo-100 ${
            fullWidth ? 'w-fit max-w-full' : 'w-fit max-w-[195px]'
          }`}
        >
          <UserCheck className="h-3 w-3 shrink-0 text-indigo-600" />
          <span className="truncate">Comprador: {buyerName}</span>
          <Edit3 className="h-2.5 w-2.5 shrink-0 text-indigo-500" />
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setInlineBuyerEdit({ productId: p.id, draft: '' })}
        title="Clic para asignar quién compró este producto (crea VTA en Ventas)"
        className="inline-flex w-fit items-center gap-1 rounded-md border border-dashed border-indigo-300 bg-indigo-50/50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 transition hover:bg-indigo-100"
      >
        <UserCheck className="h-3 w-3 shrink-0" />
        <span>+ Comprador</span>
        <Edit3 className="h-2.5 w-2.5 shrink-0 opacity-80" />
      </button>
    );
  };

  const startInlinePrice = (
    p: Product,
    field: 'precioMenor' | 'precioMayor' | 'precioFinal' | 'precioVendidoReal'
  ) => {
    setInlinePriceEdit({
      productId: p.id,
      field,
      draft: String(p[field] ?? 0),
    });
  };

  const commitInlinePrice = (p: Product) => {
    if (!inlinePriceEdit || inlinePriceEdit.productId !== p.id) return;
    const raw = inlinePriceEdit.draft.trim().replace(',', '.');
    const parsed = round2(Math.max(0, Number(raw) || 0));
    const field = inlinePriceEdit.field;
    setInlinePriceEdit(null);

    if (field === 'precioVendidoReal' && p.ventaId) {
      if (parsed !== p.precioVendidoReal) {
        updateSaleItemPrice(p.ventaId, p.id, parsed);
      }
      return;
    }

    if (field === 'precioMenor') {
      if (parsed !== p.precioMenor) {
        saveProduct({ ...p, precioMenor: parsed, precioVentaRapida: parsed });
      }
    } else if (field === 'precioMayor') {
      if (parsed !== p.precioMayor) {
        saveProduct({ ...p, precioMayor: parsed, precioFace: parsed });
      }
    } else if (field === 'precioFinal') {
      if (parsed !== p.precioFinal) {
        saveProduct({ ...p, precioFinal: parsed });
      }
    } else if (field === 'precioVendidoReal') {
      if (parsed !== p.precioVendidoReal) {
        saveProduct({ ...p, precioVendidoReal: parsed });
      }
    }
  };

  useEffect(() => {
    if (openNewProductNonce > 0) {
      setEditingProduct(null);
      setModalOpen(true);
    }
  }, [openNewProductNonce]);

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);
  const salesMap = useMemo(() => new Map(state.sales.map((s) => [s.id, s])), [state.sales]);
  const boxSummary = useMemo(
    () => computeBoxSummary(state.boxes, state.products, state.sales, selectedBoxId),
    [selectedBoxId, state.boxes, state.products, state.sales]
  );

  const unitsByBox = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of state.products) {
      map.set(p.boxId, (map.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
    }
    return map;
  }, [state.products]);

  const boxProducts = useMemo(() => {
    return selectedBoxId === 'ALL'
      ? state.products
      : state.products.filter((p) => p.boxId === selectedBoxId);
  }, [selectedBoxId, state.products]);

  const categories = useMemo(
    () => Array.from(new Set(boxProducts.map((p) => p.categoria).filter(Boolean))).sort(),
    [boxProducts]
  );

  const quickFilterCounts = useMemo(() => {
    let unpublished = 0;
    let published = 0;
    let stale = 0;
    for (const p of boxProducts) {
      if (p.estado === 'Disponible') {
        if (p.publicado) published++;
        else unpublished++;
        const days = getDaysInStock(boxMap.get(p.boxId)?.fechaCompra);
        if (days >= 30) stale++;
      }
    }
    return { unpublished, published, stale };
  }, [boxMap, boxProducts]);

  const boxCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of state.products) {
      map.set(p.boxId, (map.get(p.boxId) ?? 0) + 1);
    }
    return map;
  }, [state.products]);

  const handleRunAiSearch = async (opts?: { photoFile?: File }) => {
    const queryText = search.trim();
    if (!queryText && !opts?.photoFile) {
      pushToast({
        type: 'info',
        title: 'Escribe una descripción o sube una foto',
        detail: 'Ej. "algo para dolor de espalda", "regalo cocina menos de 100 bs" o foto del producto.',
      });
      return;
    }

    const apiKey = getSavedGeminiApiKey();
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita en Asistente IA',
        detail: 'Activa la búsqueda semántica y por foto en tu base de datos.',
      });
      setActiveTab('ai');
      return;
    }

    setAiSearching(true);
    try {
      let imageDataUrl: string | undefined;
      if (opts?.photoFile) {
        const compressed = await compressImageBlob(opts.photoFile, {
          maxDimension: 720,
          quality: 0.78,
        });
        imageDataUrl = compressed.dataUrl;
      }

      // Search across the currently filtered box (or all boxes if ALL)
      const res = await searchInventoryWithAI({
        apiKey,
        query: queryText,
        imageDataUrl,
        boxes: state.boxes,
        products: boxProducts,
      });

      const rankById = new Map<string, number>();
      const reasonById = new Map<string, string>();
      res.matches.forEach((m, idx) => {
        rankById.set(m.productId, idx);
        reasonById.set(m.productId, m.reason);
      });

      setAiSearchResult({
        queryLabel: opts?.photoFile
          ? queryText
            ? `Foto + "${queryText}"`
            : `Foto (${opts.photoFile.name})`
          : `"${queryText}"`,
        summary: res.summary,
        rankById,
        reasonById,
      });

      pushToast({
        type: res.matches.length > 0 ? 'success' : 'info',
        title: `✨ Búsqueda IA: ${res.matches.length} coincidencia(s)`,
        detail: res.summary,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo completar la búsqueda con IA',
        detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setAiSearching(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const words = normalizeSearchText(search).trim().split(/\s+/).filter(Boolean);
    return boxProducts
      .filter((p) => {
        if (categoryFilter !== 'ALL' && p.categoria !== categoryFilter) return false;
        if (statusFilter !== 'ALL' && p.estado !== statusFilter) return false;
        if (publishFilter === 'UNPUBLISHED' && (p.estado !== 'Disponible' || p.publicado)) {
          return false;
        }
        if (publishFilter === 'PUBLISHED' && !p.publicado) return false;
        if (publishFilter === 'STALE') {
          const days = getDaysInStock(boxMap.get(p.boxId)?.fechaCompra);
          if (p.estado !== 'Disponible' || days < 30) return false;
        }
        if (aiSearchResult) {
          return aiSearchResult.rankById.has(p.id);
        }
        if (words.length > 0) {
          const boxCode = boxMap.get(p.boxId)?.codigo ?? '';
          const hay = normalizeSearchText(
            `${p.codigo} ${boxCode} ${p.nombre} ${p.especificaciones} ${p.categoria}`
          );
          if (!words.every((w) => hay.includes(w))) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (aiSearchResult) {
          return (
            (aiSearchResult.rankById.get(a.id) ?? 999) -
            (aiSearchResult.rankById.get(b.id) ?? 999)
          );
        }
        // Show active/sellable stock first (Disponible -> Reservado -> Pago Parcial), finished items at bottom
        const rank = (st: ProductStatus) =>
          st === 'Disponible'
            ? 0
            : st === 'Reservado'
              ? 1
              : st === 'Entregado (Pago Parcial)'
                ? 2
                : st === 'Vendido (100% pagado)'
                  ? 3
                  : 4;
        const diff = rank(a.estado) - rank(b.estado);
        return diff !== 0 ? diff : a.codigo.localeCompare(b.codigo);
      });
  }, [aiSearchResult, boxMap, boxProducts, categoryFilter, publishFilter, search, statusFilter]);

  const staleFilteredIds = useMemo(
    () =>
      filteredProducts
        .filter(
          (p) => p.estado === 'Disponible' && getDaysInStock(boxMap.get(p.boxId)?.fechaCompra) >= 30
        )
        .map((p) => p.id),
    [boxMap, filteredProducts]
  );

  const totals = useMemo(() => {
    let cant = 0;
    let totalMenor = 0;
    let totalMayor = 0;
    let totalFinal = 0;
    let vendidoReal = 0;
    let costoProrrateado = 0;
    let gananciaNeta = 0;

    for (const p of filteredProducts) {
      const m = computeProductMetrics(p, boxMap.get(p.boxId), unitsByBox.get(p.boxId) ?? 0, salesMap);
      cant += p.cantidad;
      totalMenor += m.totalMenor;
      totalMayor += m.totalMayor;
      totalFinal += m.totalFinal;
      vendidoReal += p.precioVendidoReal;
      costoProrrateado += m.costoProrrateado;
      gananciaNeta += m.gananciaNetaItem;
    }

    return {
      cant,
      totalMenor: round2(totalMenor),
      totalMayor: round2(totalMayor),
      totalFinal: round2(totalFinal),
      vendidoReal: round2(vendidoReal),
      costoProrrateado: round2(costoProrrateado),
      gananciaNeta: round2(gananciaNeta),
    };
  }, [boxMap, filteredProducts, salesMap, unitsByBox]);

  const unlinkedPartialIds = useMemo(
    () =>
      filteredProducts
        .filter((p) => p.estado === 'Entregado (Pago Parcial)' && !p.ventaId)
        .map((p) => p.id),
    [filteredProducts]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleQuickPhotoUpload = async (prod: Product, file: File) => {
    const box = boxMap.get(prod.boxId);
    const { record } = await uploadProductPhoto(box?.codigo ?? 'CAJA', prod.codigo, file);
    saveProduct({
      ...prod,
      fotoKey: record.key,
      fotoNombre: record.fileName,
    });
  };

  return (
    <div className="space-y-3">
      <datalist id="inventory-inline-clients">
        {knownClientOptions.map((c) => (
          <option key={c.nombre} value={c.nombre} />
        ))}
      </datalist>

      {/* Compact Collapsible Net Profit Summary — Placed at TOP so search results stay right underneath */}
      {(() => {
        const faltanteCaja = round2(Math.max(0, boxSummary.costoBaseCaja - boxSummary.ingresoCobradoReal));
        const hasCalle = boxSummary.porCobrarCalle > 0;
        const recoveryPct = Math.min(100, Math.max(0, boxSummary.porcentajeRecuperacionReal));
        const isRecovered = boxSummary.porcentajeRecuperacionReal >= 100;
        const personalCount = boxSummary.conteoPorEstado['Uso Personal'] ?? 0;
        const regaloCount = boxSummary.conteoPorEstado['Regalo'] ?? 0;

        return (
          <div className="mac-glass rounded-2xl p-3 sm:p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="mac-squircle inline-flex shrink-0 items-center gap-1 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  <Boxes className="h-3 w-3" />
                  {boxSummary.boxCodigo}
                </span>
                <h2 className="truncate text-xs font-extrabold text-slate-900">
                  Resumen — {boxSummary.totalItems} ítems ({boxSummary.totalUnidades} u.)
                </h2>
                {!summaryExpanded && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ring-1 ${
                      boxSummary.utilidadNetaVendida >= 0
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : 'bg-rose-50 text-rose-700 ring-rose-200'
                    }`}
                  >
                    Util. {formatBsCompact(boxSummary.utilidadNetaVendida)}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ring-1 ${
                    boxSummary.utilidadNetaVendida >= 0
                      ? 'bg-emerald-500/15 text-emerald-800 ring-emerald-400/50'
                      : 'bg-rose-500/15 text-rose-800 ring-rose-400/50'
                  }`}
                >
                  ROI {formatPct(boxSummary.roiVendidoPct)}
                </span>
                <span className="hidden rounded-full bg-white/75 px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200/80 sm:inline">
                  Proy. {formatPct(boxSummary.roiProyectadoPct)}
                </span>
                <button
                  type="button"
                  onClick={() => setSummaryExpanded((v) => !v)}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200/80 transition hover:bg-white"
                >
                  {summaryExpanded ? (
                    <>
                      Ocultar <ChevronUp className="h-3 w-3" />
                    </>
                  ) : (
                    <>
                      Ver <ChevronDown className="h-3 w-3" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {summaryExpanded && (
              <>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-7">
                  {/* 1. Utilidad Neta Real (Vendido + Uso Personal - Costo, regalos ya descontados) */}
                  <div
                    className={`mac-tile min-w-0 rounded-xl p-2 sm:p-2.5 ${
                      boxSummary.utilidadNetaVendida >= 0
                        ? 'border-emerald-300/85 bg-gradient-to-br from-emerald-50/90 to-teal-50/75 ring-1 ring-emerald-300/50'
                        : 'border-rose-300/85 bg-gradient-to-br from-rose-50/90 to-amber-50/65 ring-1 ring-rose-300/50'
                    }`}
                  >
                    <span
                      className={`block truncate text-[9px] font-extrabold uppercase tracking-wide ${
                        boxSummary.utilidadNetaVendida >= 0 ? 'text-emerald-800' : 'text-rose-800'
                      }`}
                    >
                      Utilidad Real
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-sm font-extrabold tabular-nums sm:text-base ${
                        boxSummary.utilidadNetaVendida >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatBs(boxSummary.utilidadNetaVendida)}
                    </span>
                    <span className="block truncate text-[9px] text-slate-600">
                      {regaloCount > 0
                        ? `Incl. Regalos −${formatBsCompact(boxSummary.costoRegalos)}`
                        : hasCalle
                          ? `En mano: ${formatBsCompact(boxSummary.utilidadRealEnMano)}`
                          : 'Vendido − Costo'}
                    </span>
                  </div>

                  {/* 2. Cobrado Caja */}
                  <div className="mac-tile min-w-0 rounded-xl p-2 sm:p-2.5">
                    <span className="block truncate text-[9px] font-extrabold uppercase tracking-wide text-emerald-700">
                      Cobrado Caja
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-extrabold tabular-nums text-slate-900 sm:text-base">
                      {formatBs(boxSummary.ingresoCobradoReal)}
                    </span>
                    <span className="block truncate text-[9px] text-emerald-700">
                      Recup. {formatPct(boxSummary.porcentajeRecuperacionReal)}
                    </span>
                  </div>

                  {/* 3. Faltante */}
                  <div className="mac-tile min-w-0 rounded-xl p-2 sm:p-2.5">
                    <span className="block truncate text-[9px] font-extrabold uppercase tracking-wide text-amber-800">
                      {hasCalle ? 'Por Cobrar' : faltanteCaja > 0 ? 'Falta Caja' : 'Faltante'}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-sm font-extrabold tabular-nums sm:text-base ${
                        hasCalle || faltanteCaja > 0 ? 'text-amber-900' : 'text-emerald-700'
                      }`}
                    >
                      {formatBs(hasCalle ? boxSummary.porCobrarCalle : faltanteCaja)}
                    </span>
                    <span className="block truncate text-[9px] text-slate-500">
                      {hasCalle
                        ? `Falta caja: ${formatBsCompact(faltanteCaja)}`
                        : faltanteCaja > 0
                          ? 'Calle: Bs 0'
                          : '100% recuperada'}
                    </span>
                  </div>

                  {/* 4. Total Vendido (clientes + Uso Personal) */}
                  <div className="mac-tile min-w-0 rounded-xl p-2 sm:p-2.5">
                    <span className="block truncate text-[9px] font-bold uppercase tracking-wide text-brand-700">
                      Total Vendido
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-extrabold tabular-nums text-slate-900 sm:text-base">
                      {formatBs(boxSummary.totalComprometidoVentas)}
                    </span>
                    <span className="block truncate text-[9px] text-slate-500">
                      Cobrado + calle
                    </span>
                  </div>

                  {/* 5. Casilla dedicada Uso Personal (suma a Utilidad) + Regalos (descuenta costo) */}
                  <div className="mac-tile min-w-0 rounded-xl border-violet-200/90 bg-gradient-to-br from-violet-50/85 to-purple-50/60 p-2 sm:p-2.5">
                    <span className="block truncate text-[9px] font-extrabold uppercase tracking-wide text-violet-800">
                      Uso Personal
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-extrabold tabular-nums text-violet-900 sm:text-base">
                      {formatBs(boxSummary.valorUsoPersonal)}
                    </span>
                    <span className="block truncate text-[9px] text-violet-700">
                      {regaloCount > 0
                        ? `Regalo: ${regaloCount} (−${formatBsCompact(boxSummary.costoRegalos)})`
                        : `${personalCount} ítem${personalCount === 1 ? '' : 's'} • Suma a util.`}
                    </span>
                  </div>

                  {/* 6. Costo Caja */}
                  <div className="mac-tile min-w-0 rounded-xl p-2 sm:p-2.5">
                    <span className="block truncate text-[9px] font-bold uppercase tracking-wide text-slate-500">
                      Costo Caja
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-extrabold tabular-nums text-slate-800 sm:text-base">
                      {formatBs(boxSummary.costoBaseCaja)}
                    </span>
                    <span className="block truncate text-[9px] text-slate-500">
                      Prom. {formatBsCompact(boxSummary.costoUnitarioPromedio)}/u.
                    </span>
                  </div>

                  {/* 7. Util. Proyectada (P. Final) */}
                  <div className="mac-tile col-span-2 min-w-0 rounded-xl p-2 sm:col-span-2 sm:p-2.5 xl:col-span-1">
                    <span className="block truncate text-[9px] font-bold uppercase tracking-wide text-sky-700">
                      Proy. (P. Final)
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-sm font-extrabold tabular-nums sm:text-base ${
                        boxSummary.utilidadNetaProyectada >= 0 ? 'text-sky-900' : 'text-rose-600'
                      }`}
                    >
                      {formatBs(boxSummary.utilidadNetaProyectada)}
                    </span>
                    <span className="block truncate text-[9px] text-slate-500">
                      P. Final {formatBsCompact(boxSummary.proyeccionPrecioFinal)}
                    </span>
                  </div>
                </div>

                {/* Slim Recovery Bar */}
                <div className="mt-2 rounded-lg bg-slate-900/[0.04] px-2.5 py-1.5 ring-1 ring-white/70">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                    <span className="text-slate-600">Recuperación Real en Caja</span>
                    <span
                      className={`truncate tabular-nums font-extrabold ${
                        isRecovered ? 'text-emerald-700' : 'text-amber-800'
                      }`}
                    >
                      {formatPct(boxSummary.porcentajeRecuperacionReal)}
                      {isRecovered
                        ? ` • +${formatBsCompact(boxSummary.utilidadRealEnMano)}`
                        : ` • Falta ${formatBsCompact(faltanteCaja)}`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isRecovered
                          ? 'bg-gradient-to-r from-emerald-400 to-teal-500'
                          : 'bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-400'
                      }`}
                      style={{ width: `${recoveryPct}%` }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* Toolbar */}
      <div className="mac-glass flex flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">
              Tabla de Productos ({filteredProducts.length} ítems)
            </h1>
            <p className="text-xs text-slate-500">
              Columnas base compatibles 100% con Excel (.xlsx). Edita precios o estados en línea o selecciona varios ítems para vender en combo.
            </p>
          </div>

          <div className="inline-flex shrink-0 flex-wrap items-center gap-1.5 self-start rounded-xl border border-slate-200/90 bg-slate-50/70 p-1 md:self-auto">
            {/* Cards vs Table view toggle */}
            <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                title="Vista de Tarjetas (ideal celular)"
                className={`rounded-md p-1.5 transition ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title="Vista de Tabla (13 columnas)"
                className={`rounded-md p-1.5 transition ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenPublicCatalog}
              title="Abrir Catálogo Público (solo disponibles, sin costos)"
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Catálogo</span>
            </button>

            <button
              type="button"
              onClick={onOpenBulkUnpack}
              title="Subir 10–30 fotos y crear productos automáticamente con IA"
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-violet-700"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Desempaque IA</span>
            </button>

            {selectedIds.length > 0 ? (
              <>
                <button
                  onClick={() => {
                    const selected = state.products.filter((p) => selectedIds.includes(p.id));
                    setAdModalProducts(selected);
                  }}
                  title="Generar anuncio combo para Facebook / WhatsApp con IA"
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-100 px-2.5 py-1.5 text-xs font-bold text-violet-800 transition hover:bg-violet-200"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Anuncio ({selectedIds.length})
                </button>
                {state.boxes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => openMoveModal(selectedIds)}
                    title="Mudar los productos seleccionados a otra caja"
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2.5 py-1.5 text-xs font-bold text-sky-900 transition hover:bg-sky-200"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Mudar Caja ({selectedIds.length})
                  </button>
                )}
                {eligibleSelectedForLoteIds.length > 0 && (
                  <button
                    onClick={() => {
                      onStartComboSale(eligibleSelectedForLoteIds);
                      setSelectedIds([]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
                  >
                    <Boxes className="h-3.5 w-3.5" />
                    Meter a Lote ({eligibleSelectedForLoteIds.length})
                  </button>
                )}
              </>
            ) : unlinkedPartialIds.length > 0 ? (
              <button
                onClick={() => onStartComboSale(unlinkedPartialIds)}
                title="Agrupa los ítems en Entregado (Pago Parcial) dentro de un Lote para cliente con seguimiento de cuotas"
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-orange-600"
              >
                <Boxes className="h-3.5 w-3.5" />
                Lote Pago Parcial ({unlinkedPartialIds.length})
              </button>
            ) : null}
            <button
              onClick={() => {
                setEditingProduct(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar Ítem
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          {/* Smart Search + AI Semantic & Photo Lookup */}
          <div className="flex items-center gap-1.5 sm:col-span-5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (aiSearchResult) setAiSearchResult(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    e.preventDefault();
                    handleRunAiSearch();
                  }
                }}
                placeholder="Buscar o describir (ej. 'para dolor de espalda', 'regalo <100 Bs')..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-7 text-xs focus:border-brand-500 focus:bg-white focus:outline-none sm:text-sm"
              />
              {(search || aiSearchResult) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setAiSearchResult(null);
                  }}
                  title="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={aiSearching}
              onClick={() => handleRunAiSearch()}
              title="Buscar en tu base de datos con IA usando descripción natural (sinónimos, uso, rango de Bs)"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-2.5 py-2 text-xs font-bold text-white shadow-sm transition hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60"
            >
              {aiSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span className="hidden xl:inline">Buscar IA</span>
              <span className="xl:hidden">IA</span>
            </button>

            <label
              title="Subir o tomar foto de un producto para buscarlo con IA en tus cajas"
              className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl border border-violet-200 bg-violet-50 p-2 text-violet-700 transition hover:bg-violet-100"
            >
              <Camera className="h-4 w-4" />
              <input
                type="file"
                accept="image/*"
                disabled={aiSearching}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleRunAiSearch({ photoFile: f });
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {/* Direct Box Filter inside Tabla de Productos */}
          <select
            aria-label="Filtrar tabla por caja"
            value={selectedBoxId}
            onChange={(e) => {
              setSelectedBoxId(e.target.value);
              setCategoryFilter('ALL');
              if (aiSearchResult) setAiSearchResult(null);
            }}
            className="h-9 rounded-xl border border-brand-200 bg-brand-50/50 px-2.5 text-xs font-bold text-brand-900 sm:col-span-2"
          >
            <option value="ALL">Todas ({state.products.length})</option>
            {state.boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.codigo} ({boxCounts.get(b.id) ?? 0})
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 sm:col-span-3"
          >
            <option value="ALL">Todas las categorías ({categories.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 sm:col-span-2"
          >
            <option value="ALL">Todos los estados</option>
            {PRODUCT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* Active AI Search Result Banner */}
        {aiSearchResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/80 px-3.5 py-2 text-xs text-violet-950">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-violet-600" />
              <div>
                <span className="font-bold">
                  Búsqueda IA ({filteredProducts.length} resultado
                  {filteredProducts.length === 1 ? '' : 's'}) para {aiSearchResult.queryLabel}:
                </span>{' '}
                <span className="text-violet-800">{aiSearchResult.summary}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAiSearchResult(null)}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-violet-800 ring-1 ring-violet-200 hover:bg-violet-100"
            >
              <X className="h-3 w-3" /> Quitar filtro IA
            </button>
          </div>
        )}

        {/* Publication & Stale Stock (+30d) Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5">
            {(
              [
                ['ALL', 'Todo el stock'],
                ['UNPUBLISHED', `Sin publicar (${quickFilterCounts.unpublished})`],
                ['PUBLISHED', `Publicados (${quickFilterCounts.published})`],
                ['STALE', `Stock frío +30d (${quickFilterCounts.stale})`],
              ] as const
            ).map(([key, lbl]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPublishFilter(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  publishFilter === key
                    ? key === 'STALE'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Bulk liquidation actions for stale or selected Disponible items */}
          {(selectedIds.length > 0 || (publishFilter === 'STALE' && staleFilteredIds.length > 0)) && (
            <div className="inline-flex items-center gap-1.5">
              <span className="hidden text-[11px] font-semibold text-slate-500 sm:inline">
                Remate rápido:
              </span>
              {[15, 20].map((pct) => {
                const targetIds = selectedIds.length > 0 ? selectedIds : staleFilteredIds;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `¿Bajar -${pct}% el Precio Final de ${targetIds.length} producto(s) disponibles?`
                        )
                      ) {
                        applyBulkDiscount(targetIds, pct);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    <Percent className="h-3 w-3" /> -{pct}%
                  </button>
                );
              })}
              {publishFilter === 'STALE' && staleFilteredIds.length > 0 && selectedIds.length === 0 && (
                <button
                  type="button"
                  onClick={() => onStartComboSale(staleFilteredIds.slice(0, 6))}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                >
                  <Flame className="h-3 w-3" /> Combo Remate
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Cards View (Mobile-first crisp cards) OR Full 13-Column Table */}
      {viewMode === 'cards' ? (
        <div className="space-y-3">
          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500">
              <p>No se encontraron productos con estos filtros.</p>
              {search.trim().length >= 2 && !aiSearchResult && (
                <button
                  type="button"
                  disabled={aiSearching}
                  onClick={() => handleRunAiSearch()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700"
                >
                  {aiSearching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Buscar "{search.trim()}" con IA en mi base de datos
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredProducts.map((p) => {
                const box = boxMap.get(p.boxId);
                const metrics = computeProductMetrics(
                  p,
                  box,
                  unitsByBox.get(p.boxId) ?? 0,
                  salesMap
                );
                const photo = p.fotoKey ? photos.get(p.fotoKey) : undefined;
                const canSelectForLote =
                  !p.ventaId &&
                  (p.estado === 'Disponible' ||
                    p.estado === 'Entregado (Pago Parcial)' ||
                    p.estado === 'Reservado');
                const isSelected = selectedIds.includes(p.id);
                const todayIso = new Date().toISOString().slice(0, 10);

                return (
                  <div
                    key={p.id}
                    className={`mac-tile flex flex-col rounded-2xl p-3.5 ${
                      isSelected ? 'border-amber-400 bg-amber-50/50 ring-1 ring-amber-400' : ''
                    }`}
                  >
                    <div className="flex gap-3">
                      {/* Large Tappable Photo */}
                      <button
                        type="button"
                        onClick={() => setPhotoSheetProduct(p)}
                        className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                      >
                        {photo ? (
                          <img
                            src={photo.dataUrl}
                            alt={p.nombre}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400">
                            <Camera className="h-5 w-5" />
                            <span className="text-[9px] font-semibold">Foto</span>
                          </div>
                        )}
                      </button>

                      {/* Header info */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-mono text-xs font-extrabold text-slate-800">
                              {p.codigo}
                            </span>
                            {box && (
                              <button
                                type="button"
                                onClick={() => openMoveModal([p.id])}
                                title="Clic para mudar este producto a otra caja"
                                className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:bg-sky-100 hover:text-sky-800"
                              >
                                {box.codigo}
                              </button>
                            )}
                            {p.rotacionTier && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                {p.rotacionTier}
                              </span>
                            )}
                          </div>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(p.id)}
                            title="Seleccionar para mudar de caja, generar anuncio o meter en lote"
                            className="h-4 w-4 rounded border-slate-300 text-brand-600"
                          />
                        </div>

                        <p className="mt-1 line-clamp-2 text-sm font-bold leading-snug text-slate-900">
                          {p.nombre}
                        </p>
                        {aiSearchResult?.reasonById.get(p.id) && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 ring-1 ring-violet-200">
                            <Sparkles className="h-2.5 w-2.5 shrink-0" />
                            {aiSearchResult.reasonById.get(p.id)}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
                          <span>{p.categoria}</span>
                          {p.ventaId ? (
                            <span
                              title={`Cantidad vinculada a ${p.ventaId}`}
                              className="tabular-nums"
                            >
                              • Cant: {p.cantidad}
                            </span>
                          ) : inlineQtyEdit?.productId === p.id ? (
                            <div
                              onBlur={(e) => {
                                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                  commitInlineQty(p);
                                }
                              }}
                              className="inline-flex items-center overflow-hidden rounded-lg border border-brand-400 bg-white shadow-xs"
                              title="Ajustar cantidad (Enter o clic afuera para guardar)"
                            >
                              <button
                                type="button"
                                disabled={(Number(inlineQtyEdit.draft) || p.cantidad) <= 1}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  const next = Math.max(
                                    1,
                                    Math.round(Number(inlineQtyEdit.draft) || p.cantidad) - 1
                                  );
                                  setInlineQtyEdit({ productId: p.id, draft: String(next) });
                                  updateProductQuantity(p, next);
                                }}
                                aria-label={`Restar cantidad ${p.codigo}`}
                                className="flex h-6 w-6 items-center justify-center bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                step={1}
                                autoFocus
                                aria-label={`Cantidad ${p.codigo}`}
                                value={inlineQtyEdit.draft}
                                onChange={(e) =>
                                  setInlineQtyEdit({ productId: p.id, draft: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlineQty(p);
                                  } else if (e.key === 'Escape') {
                                    setInlineQtyEdit(null);
                                  }
                                }}
                                onFocus={(e) => e.target.select()}
                                className="h-6 w-8 bg-white text-center text-[11px] font-extrabold tabular-nums text-brand-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  const next = Math.max(
                                    1,
                                    Math.round(Number(inlineQtyEdit.draft) || p.cantidad) + 1
                                  );
                                  setInlineQtyEdit({ productId: p.id, draft: String(next) });
                                  updateProductQuantity(p, next);
                                }}
                                aria-label={`Sumar cantidad ${p.codigo}`}
                                className="flex h-6 w-6 items-center justify-center bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => commitInlineQty(p)}
                                aria-label={`Guardar cantidad ${p.codigo}`}
                                className="flex h-6 w-6 items-center justify-center bg-brand-600 text-white transition hover:bg-brand-700"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setInlineQtyEdit({ productId: p.id, draft: String(p.cantidad) })
                              }
                              title="Clic directo para cambiar la cantidad"
                              aria-label={`Editar cantidad ${p.codigo}`}
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 transition hover:bg-brand-50 hover:text-brand-700"
                            >
                              <span>• Cant:</span>
                              <span className="font-bold tabular-nums text-slate-800 underline decoration-slate-300 decoration-dashed underline-offset-2">
                                {p.cantidad}
                              </span>
                            </button>
                          )}
                          {p.estado === 'Disponible' && (() => {
                            const days = getDaysInStock(box?.fechaCompra);
                            if (days >= 60) {
                              return (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                  <Flame className="h-2.5 w-2.5" /> {days}d
                                </span>
                              );
                            }
                            if (days >= 30) {
                              return (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  <Clock className="h-2.5 w-2.5" /> {days}d
                                </span>
                              );
                            }
                            return null;
                          })()}
                          {p.estado === 'Disponible' && (
                            <button
                              type="button"
                              onClick={() =>
                                saveProduct({
                                  ...p,
                                  publicado: !p.publicado,
                                  fechaPublicacion: !p.publicado ? todayIso : undefined,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                                p.publicado
                                  ? 'bg-sky-100 text-sky-800 ring-1 ring-sky-200'
                                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              <Megaphone className="h-2.5 w-2.5" />
                              {p.publicado ? 'Publicado' : 'Sin pub.'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Price Strip — Click directly on Rápida, Face or P. Final to edit inline */}
                    <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50/90 p-2 text-center text-[11px] sm:grid-cols-4 sm:gap-1">
                      {(
                        [
                          {
                            field: 'precioMenor' as const,
                            label: 'Rápida',
                            labelCls: 'text-slate-400',
                            valueCls: 'font-semibold text-slate-700',
                            value: p.precioMenor,
                          },
                          {
                            field: 'precioMayor' as const,
                            label: 'Face',
                            labelCls: 'text-slate-400',
                            valueCls: 'font-semibold text-slate-700',
                            value: p.precioMayor,
                          },
                          {
                            field: 'precioFinal' as const,
                            label: 'P. Final',
                            labelCls: 'text-brand-600 font-bold',
                            valueCls: 'font-extrabold text-brand-800',
                            value: p.precioFinal,
                          },
                        ] as const
                      ).map((cell) => {
                        const isEditing =
                          inlinePriceEdit?.productId === p.id &&
                          inlinePriceEdit?.field === cell.field;
                        return (
                          <div
                            key={cell.field}
                            className="flex min-w-0 flex-col items-center justify-center rounded-lg bg-white/85 px-2 py-1.5 ring-1 ring-slate-200/60 sm:rounded-none sm:bg-transparent sm:p-0 sm:ring-0"
                          >
                            <span className={`block text-[9px] uppercase ${cell.labelCls}`}>
                              {cell.label}
                            </span>
                            {isEditing ? (
                              <input
                                type="number"
                                min={0}
                                step="any"
                                autoFocus
                                value={inlinePriceEdit.draft}
                                onChange={(e) =>
                                  setInlinePriceEdit((curr) =>
                                    curr ? { ...curr, draft: e.target.value } : null
                                  )
                                }
                                onBlur={() => commitInlinePrice(p)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitInlinePrice(p);
                                  } else if (e.key === 'Escape') {
                                    setInlinePriceEdit(null);
                                  }
                                }}
                                onFocus={(e) => e.target.select()}
                                className="mt-0.5 w-full max-w-[74px] rounded-md border border-brand-400 bg-white px-1 py-0.5 text-center text-xs font-extrabold tabular-nums text-brand-900 focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => startInlinePrice(p, cell.field)}
                                title={`Clic para editar ${cell.label} directamente aquí`}
                                className={`group mt-0.5 inline-flex max-w-full items-center gap-0.5 whitespace-nowrap rounded-md px-1 py-0.5 tabular-nums transition hover:bg-brand-100/70 ${cell.valueCls}`}
                              >
                                <span className="truncate underline decoration-slate-300 decoration-dashed underline-offset-2 group-hover:decoration-brand-500">
                                  {formatBsCompact(cell.value)}
                                </span>
                                {cell.field === 'precioFinal' && (
                                  <Edit3 className="h-2.5 w-2.5 shrink-0 text-brand-400 group-hover:text-brand-700" />
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <div
                        className="flex min-w-0 flex-col items-center justify-center rounded-lg bg-white/85 px-2 py-1.5 ring-1 ring-slate-200/60 sm:rounded-none sm:bg-transparent sm:p-0 sm:ring-0"
                        title={
                          p.precioVendidoReal > 0
                            ? `Ganancia real = Vendido (${formatBs(p.precioVendidoReal)}) − Costo prorrateado (${formatBs(metrics.costoProrrateado)})`
                            : `Ganancia estimada = P. Final (${formatBs(metrics.totalFinal)}) − Costo prorrateado de caja (${formatBs(metrics.costoProrrateado)})`
                        }
                      >
                        <span className="block text-[9px] uppercase text-slate-400">Ganancia</span>
                        <span
                          className={`mt-0.5 max-w-full truncate font-extrabold tabular-nums ${
                            metrics.gananciaNetaItem >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {formatBsCompact(metrics.gananciaNetaItem)}
                        </span>
                        <span className="max-w-full truncate text-[9px] font-medium tabular-nums text-slate-400">
                          Costo {formatBsCompact(metrics.costoProrrateado)}
                        </span>
                      </div>
                    </div>

                    {/* Status + Inline Buyer + Inline Partial/Seña */}
                    <div className="mt-2.5 space-y-1.5">
                      {p.ventaId ? (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setActiveTab('sales')}
                            className={`inline-flex w-full items-center justify-between rounded-xl border px-3 py-1.5 text-xs font-bold ${STATUS_STYLE[p.estado]}`}
                          >
                            <span>{p.estado}</span>
                            <span className="font-mono text-[11px]">{p.ventaId}</span>
                          </button>
                          {renderInlineBuyerControl(p, true)}
                        </div>
                      ) : (
                        <>
                          <select
                            value={p.estado}
                            onChange={(e) => {
                              const nextStatus = e.target.value as ProductStatus;
                              saveProduct({
                                ...p,
                                estado: nextStatus,
                                compradorNombre:
                                  nextStatus === 'Uso Personal' || nextStatus === 'Regalo' || nextStatus === 'Disponible'
                                    ? undefined
                                    : p.compradorNombre,
                                compradorTelefono:
                                  nextStatus === 'Uso Personal' || nextStatus === 'Regalo' || nextStatus === 'Disponible'
                                    ? undefined
                                    : p.compradorTelefono,
                                precioVendidoReal:
                                  nextStatus === 'Disponible' || nextStatus === 'Regalo'
                                    ? 0
                                    : nextStatus === 'Uso Personal'
                                      ? p.precioVendidoReal > 0
                                        ? p.precioVendidoReal
                                        : round2(p.precioFinal * p.cantidad)
                                      : p.precioVendidoReal,
                                montoPagadoParcial:
                                  nextStatus === 'Entregado (Pago Parcial)'
                                    ? (p.montoPagadoParcial ?? 0)
                                    : 0,
                                fechaPagoParcial:
                                  nextStatus === 'Entregado (Pago Parcial)'
                                    ? p.fechaPagoParcial || todayIso
                                    : undefined,
                                montoSena: nextStatus === 'Reservado' ? (p.montoSena ?? 0) : 0,
                                fechaSena:
                                  nextStatus === 'Reservado'
                                    ? p.fechaSena || todayIso
                                    : undefined,
                              });
                            }}
                            className={`w-full rounded-xl border px-2.5 py-1.5 text-xs font-bold ${STATUS_STYLE[p.estado]}`}
                          >
                            {PRODUCT_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                          {p.estado === 'Uso Personal' && (
                            <div className="flex items-center justify-between gap-1.5 rounded-xl border border-violet-200 bg-violet-50/75 px-2.5 py-1.5 text-[11px]">
                              <span className="font-bold text-violet-900">Personal Bs:</span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={p.precioVendidoReal > 0 ? p.precioVendidoReal : round2(p.precioFinal * p.cantidad)}
                                onChange={(e) =>
                                  saveProduct({
                                    ...p,
                                    precioVendidoReal: round2(Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                title="Monto que pagas tú mismo (suma a Utilidad Neta)"
                                className="w-20 rounded border border-violet-300 bg-white px-1.5 py-0.5 text-right font-extrabold tabular-nums text-violet-900 focus:border-violet-500 focus:outline-none"
                              />
                            </div>
                          )}
                          {p.estado === 'Regalo' && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50/75 px-2.5 py-1 text-[10px] font-bold text-rose-800">
                              Regalo • Descuenta costo: −{formatBsCompact(metrics.costoProrrateado)}
                            </div>
                          )}
                          {renderInlineBuyerControl(p, true)}

                          {p.estado === 'Entregado (Pago Parcial)' && (
                            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-orange-200 bg-orange-50/70 px-2.5 py-1.5 text-[11px]">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-orange-900">Abono Bs:</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={p.montoPagadoParcial ?? 0}
                                  onChange={(e) =>
                                    saveProduct({
                                      ...p,
                                      montoPagadoParcial: round2(Number(e.target.value) || 0),
                                      fechaPagoParcial: p.fechaPagoParcial || todayIso,
                                    })
                                  }
                                  className="w-16 rounded border border-orange-300 bg-white px-1.5 py-0.5 text-right font-bold text-emerald-700"
                                />
                              </div>
                              <input
                                type="date"
                                value={p.fechaPagoParcial || todayIso}
                                onChange={(e) =>
                                  saveProduct({
                                    ...p,
                                    fechaPagoParcial: e.target.value || todayIso,
                                  })
                                }
                                className="rounded border border-orange-200 bg-white px-1.5 py-0.5 text-[10px]"
                              />
                            </div>
                          )}

                          {p.estado === 'Reservado' && (
                            <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px]">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-amber-900">Seña Bs:</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={p.montoSena ?? 0}
                                  onChange={(e) =>
                                    saveProduct({
                                      ...p,
                                      montoSena: round2(Number(e.target.value) || 0),
                                      fechaSena: p.fechaSena || todayIso,
                                    })
                                  }
                                  className="w-16 rounded border border-amber-300 bg-white px-1.5 py-0.5 text-right font-bold text-amber-950"
                                />
                              </div>
                              <input
                                type="date"
                                value={p.fechaSena || todayIso}
                                onChange={(e) =>
                                  saveProduct({
                                    ...p,
                                    fechaSena: e.target.value || todayIso,
                                  })
                                }
                                className="rounded border border-amber-200 bg-white px-1.5 py-0.5 text-[10px]"
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Minimalist Card Action Bar */}
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                      {p.precioVendidoReal > 0 || p.ventaId || p.estado !== 'Disponible' ? (
                        inlinePriceEdit?.productId === p.id &&
                        inlinePriceEdit?.field === 'precioVendidoReal' ? (
                          <div className="inline-flex items-center gap-1 text-[11px]">
                            <span className="font-bold text-emerald-700">Vendido Bs:</span>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              autoFocus
                              value={inlinePriceEdit.draft}
                              onChange={(e) =>
                                setInlinePriceEdit((curr) =>
                                  curr ? { ...curr, draft: e.target.value } : null
                                )
                              }
                              onBlur={() => commitInlinePrice(p)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlinePrice(p);
                                } else if (e.key === 'Escape') {
                                  setInlinePriceEdit(null);
                                }
                              }}
                              onFocus={(e) => e.target.select()}
                              className="w-16 rounded-md border border-emerald-400 bg-white px-1.5 py-0.5 text-right font-bold text-emerald-800 focus:outline-none"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startInlinePrice(p, 'precioVendidoReal')}
                            title="Clic para editar el monto final al que se vendió"
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                          >
                            <span>Vendido: {formatBsCompact(p.precioVendidoReal)}</span>
                            <Edit3 className="h-2.5 w-2.5 text-emerald-600" />
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500">
                          Costo: {formatBs(metrics.costoProrrateado)}
                        </span>
                      )}
                      <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => setAdModalProducts([p])}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-violet-700 hover:bg-white"
                          title="Generar anuncio IA"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </button>
                        {canSelectForLote && (
                          <button
                            type="button"
                            onClick={() => onStartComboSale([p.id])}
                            className="inline-flex items-center gap-1 bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                            title="Vender / Meter a Lote"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span>Vender</span>
                          </button>
                        )}
                        {state.boxes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => openMoveModal([p.id])}
                            className="px-2 py-1.5 text-sky-700 hover:bg-sky-50"
                            title="Mudar a otra caja"
                            aria-label={`Mudar ${p.codigo} de caja`}
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(p);
                            setModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 text-slate-600 hover:bg-white hover:text-brand-600"
                          title="Editar"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`¿Eliminar ${p.codigo} (${p.nombre})?`)) {
                              deleteProduct(p.id);
                            }
                          }}
                          className="px-2.5 py-1.5 text-rose-500 hover:bg-rose-50"
                          title="Eliminar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="mac-glass overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="w-9 px-3 py-3 text-center">
                  <CheckSquare className="mx-auto h-4 w-4 text-slate-400" />
                </th>
                <th className="px-3 py-3">Código</th>
                <th className="px-3 py-3">Foto Producto</th>
                <th className="min-w-[175px] px-3 py-3">Producto / Modelo</th>
                <th className="min-w-[150px] max-w-[190px] px-3 py-3">Especificaciones</th>
                <th className="px-3 py-3">Categoría</th>
                <th className="px-2 py-3 text-center">Cant.</th>
                <th className="px-2 py-3 text-right">P. Menor (Bs)</th>
                <th className="px-2 py-3 text-right">P. Mayor (Bs)</th>
                <th className="px-2 py-3 text-right">P. Final (Bs)</th>
                <th className="min-w-[165px] px-3 py-3">Estado</th>
                <th className="px-2 py-3 text-right">Vendido Real (Bs)</th>
                <th className="px-2 py-3 text-right">Costo Prorr. (Bs)</th>
                <th className="px-2 py-3 text-right">Ganancia Neta (Bs)</th>
                <th className="sticky right-0 z-10 bg-slate-50/95 px-2.5 py-3 text-center shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.10)] backdrop-blur-md">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={15} className="px-6 py-12 text-center text-sm text-slate-500">
                    <p>No se encontraron productos con estos filtros.</p>
                    {search.trim().length >= 2 && !aiSearchResult && (
                      <button
                        type="button"
                        disabled={aiSearching}
                        onClick={() => handleRunAiSearch()}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700"
                      >
                        {aiSearching ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        Buscar "{search.trim()}" con IA en mi base de datos
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const box = boxMap.get(p.boxId);
                  const metrics = computeProductMetrics(
                    p,
                    box,
                    unitsByBox.get(p.boxId) ?? 0,
                    salesMap
                  );
                  const photo = p.fotoKey ? photos.get(p.fotoKey) : undefined;
                  const canSelectForLote =
                    !p.ventaId &&
                    (p.estado === 'Disponible' ||
                      p.estado === 'Entregado (Pago Parcial)' ||
                      p.estado === 'Reservado');
                  const isSelected = selectedIds.includes(p.id);
                  const todayIso = new Date().toISOString().slice(0, 10);

                  return (
                    <tr
                      key={p.id}
                      className={`transition hover:bg-slate-50/90 ${
                        isSelected ? 'bg-amber-50/60' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(p.id)}
                          title="Seleccionar para mudar de caja, generar anuncio o meter en lote"
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        />
                      </td>

                      {/* 1. Código */}
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-bold text-slate-800">
                        <div>{p.codigo}</div>
                        {selectedBoxId === 'ALL' && box && (
                          <span className="text-[10px] font-sans font-semibold text-slate-400">
                            {box.codigo}
                          </span>
                        )}
                      </td>

                      {/* 2. Foto Producto */}
                      <td className="px-3 py-2">
                        <div className="group relative h-12 w-12 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                          {photo ? (
                            <button
                              type="button"
                              onClick={() => setPhotoSheetProduct(p)}
                              className="h-full w-full"
                              title="Ver o cambiar foto"
                            >
                              <img
                                src={photo.dataUrl}
                                alt={p.nombre}
                                className="h-full w-full object-cover transition group-hover:scale-105"
                              />
                            </button>
                          ) : isMobile ? (
                            <button
                              type="button"
                              onClick={() => setPhotoSheetProduct(p)}
                              title="Subir o tomar foto"
                              className="flex h-full w-full items-center justify-center text-slate-400 hover:bg-slate-200/70 hover:text-brand-600"
                            >
                              <Camera className="h-4 w-4" />
                            </button>
                          ) : (
                            <label
                              title="Elegir foto desde el PC (con compresión)"
                              className="flex h-full w-full cursor-pointer items-center justify-center text-slate-300 transition hover:bg-slate-200/70 hover:text-brand-600"
                            >
                              <ImageIcon className="h-5 w-5" />
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleQuickPhotoUpload(p, f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}

                          {/* On desktop, quick hover badge opens PC file picker directly; on mobile, tapping opens photo/camera modal */}
                          {photo && !isMobile && (
                            <label
                              title="Cambiar foto desde el PC"
                              className="absolute bottom-0 right-0 flex h-5 w-5 cursor-pointer items-center justify-center rounded-tl-md bg-slate-900/75 text-white opacity-0 transition hover:bg-brand-600 group-hover:opacity-100"
                            >
                              <Camera className="h-3 w-3" />
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleQuickPhotoUpload(p, f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </td>

                      {/* 3. Producto / Modelo */}
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900 leading-snug">{p.nombre}</p>
                        {aiSearchResult?.reasonById.get(p.id) && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 ring-1 ring-violet-200">
                            <Sparkles className="h-2.5 w-2.5 shrink-0" />
                            {aiSearchResult.reasonById.get(p.id)}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {p.rotacionTier && (
                            <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              Rotación {p.rotacionTier}
                            </span>
                          )}
                          {p.estado === 'Disponible' && (
                            <button
                              type="button"
                              onClick={() =>
                                saveProduct({
                                  ...p,
                                  publicado: !p.publicado,
                                  fechaPublicacion: !p.publicado ? todayIso : undefined,
                                })
                              }
                              title={
                                p.publicado
                                  ? `Publicado el ${p.fechaPublicacion || todayIso} (clic para desmarcar)`
                                  : 'Marcar como publicado en FB / WhatsApp / TikTok'
                              }
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                                p.publicado
                                  ? 'bg-sky-100 text-sky-800 ring-1 ring-sky-200'
                                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              <Megaphone className="h-2.5 w-2.5" />
                              {p.publicado ? 'Publicado' : 'Sin pub.'}
                            </button>
                          )}
                          {p.estado === 'Disponible' && (() => {
                            const days = getDaysInStock(box?.fechaCompra);
                            if (days >= 60) {
                              return (
                                <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                  <Flame className="h-2.5 w-2.5" /> {days}d estancado
                                </span>
                              );
                            }
                            if (days >= 30) {
                              return (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  <Clock className="h-2.5 w-2.5" /> {days}d frío
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </td>

                      {/* 4. Especificaciones */}
                      <td className="max-w-[240px] px-3 py-2.5 text-slate-600">
                        <p className="line-clamp-2 leading-relaxed" title={p.especificaciones}>
                          {p.especificaciones || '—'}
                        </p>
                      </td>

                      {/* 5. Categoría */}
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700">
                          {p.categoria}
                        </span>
                      </td>

                      {/* 6. Cant. (Click directly on the number to edit inline with − [N] +) */}
                      <td className="px-2 py-2.5 text-center">
                        {p.ventaId ? (
                          <span
                            title={`Cantidad vinculada a ${p.ventaId}`}
                            className="font-bold tabular-nums text-slate-600"
                          >
                            {p.cantidad}
                          </span>
                        ) : inlineQtyEdit?.productId === p.id ? (
                          <div
                            onBlur={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                                commitInlineQty(p);
                              }
                            }}
                            className="mx-auto inline-flex items-center overflow-hidden rounded-lg border border-brand-400 bg-white shadow-xs"
                            title="Ajustar cantidad (Enter o clic afuera para guardar)"
                          >
                            <button
                              type="button"
                              disabled={(Number(inlineQtyEdit.draft) || p.cantidad) <= 1}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                const next = Math.max(
                                  1,
                                  Math.round(Number(inlineQtyEdit.draft) || p.cantidad) - 1
                                );
                                setInlineQtyEdit({ productId: p.id, draft: String(next) });
                                updateProductQuantity(p, next);
                              }}
                              aria-label={`Restar cantidad ${p.codigo}`}
                              className="flex h-6 w-5 items-center justify-center bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
                            >
                              <Minus className="h-2.5 w-2.5" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              autoFocus
                              aria-label={`Cantidad ${p.codigo}`}
                              value={inlineQtyEdit.draft}
                              onChange={(e) =>
                                setInlineQtyEdit({ productId: p.id, draft: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineQty(p);
                                } else if (e.key === 'Escape') {
                                  setInlineQtyEdit(null);
                                }
                              }}
                              onFocus={(e) => e.target.select()}
                              className="h-6 w-8 bg-white text-center text-[11px] font-extrabold tabular-nums text-brand-900 focus:outline-none"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                const next = Math.max(
                                  1,
                                  Math.round(Number(inlineQtyEdit.draft) || p.cantidad) + 1
                                );
                                setInlineQtyEdit({ productId: p.id, draft: String(next) });
                                updateProductQuantity(p, next);
                              }}
                              aria-label={`Sumar cantidad ${p.codigo}`}
                              className="flex h-6 w-5 items-center justify-center bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setInlineQtyEdit({ productId: p.id, draft: String(p.cantidad) })
                            }
                            title="Clic directo en el número para cambiar cantidad"
                            aria-label={`Editar cantidad ${p.codigo}`}
                            className="rounded px-2 py-0.5 font-bold tabular-nums text-slate-900 underline decoration-slate-300 decoration-dashed underline-offset-2 transition hover:bg-brand-50 hover:text-brand-700 hover:decoration-brand-500"
                          >
                            {p.cantidad}
                          </button>
                        )}
                      </td>

                      {/* 7. Precio Menor (Click-to-edit inline) */}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-slate-600">
                        {inlinePriceEdit?.productId === p.id &&
                        inlinePriceEdit?.field === 'precioMenor' ? (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            autoFocus
                            value={inlinePriceEdit.draft}
                            onChange={(e) =>
                              setInlinePriceEdit((curr) =>
                                curr ? { ...curr, draft: e.target.value } : null
                              )
                            }
                            onBlur={() => commitInlinePrice(p)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitInlinePrice(p);
                              } else if (e.key === 'Escape') {
                                setInlinePriceEdit(null);
                              }
                            }}
                            onFocus={(e) => e.target.select()}
                            className="w-16 rounded-lg border border-brand-400 bg-white px-1.5 py-0.5 text-right font-bold text-slate-900 focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => startInlinePrice(p, 'precioMenor')}
                            title="Clic para editar Precio Menor / Rápida"
                            className="rounded px-1.5 py-0.5 underline decoration-slate-300 decoration-dashed underline-offset-2 transition hover:bg-slate-100 hover:text-brand-700"
                          >
                            {formatBsCompact(p.precioMenor)}
                          </button>
                        )}
                      </td>

                      {/* 8. Precio Mayor (Click-to-edit inline) */}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-slate-600">
                        {inlinePriceEdit?.productId === p.id &&
                        inlinePriceEdit?.field === 'precioMayor' ? (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            autoFocus
                            value={inlinePriceEdit.draft}
                            onChange={(e) =>
                              setInlinePriceEdit((curr) =>
                                curr ? { ...curr, draft: e.target.value } : null
                              )
                            }
                            onBlur={() => commitInlinePrice(p)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitInlinePrice(p);
                              } else if (e.key === 'Escape') {
                                setInlinePriceEdit(null);
                              }
                            }}
                            onFocus={(e) => e.target.select()}
                            className="w-16 rounded-lg border border-brand-400 bg-white px-1.5 py-0.5 text-right font-bold text-slate-900 focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => startInlinePrice(p, 'precioMayor')}
                            title="Clic para editar Precio Mayor / Face"
                            className="rounded px-1.5 py-0.5 underline decoration-slate-300 decoration-dashed underline-offset-2 transition hover:bg-slate-100 hover:text-brand-700"
                          >
                            {formatBsCompact(p.precioMayor)}
                          </button>
                        )}
                      </td>

                      {/* 9. Precio Final (Inline editable) */}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={p.precioFinal}
                          onChange={(e) =>
                            saveProduct({
                              ...p,
                              precioFinal: round2(Number(e.target.value) || 0),
                            })
                          }
                          className="w-20 rounded-lg border border-slate-200 bg-brand-50/40 px-2 py-1 text-right font-bold text-brand-900 focus:border-brand-500 focus:bg-white focus:outline-none"
                        />
                      </td>

                      {/* 10. Estado */}
                      <td className="px-3 py-2.5">
                        {p.ventaId ? (
                          <div className="flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => setActiveTab('sales')}
                              className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] font-bold ${STATUS_STYLE[p.estado]}`}
                              title="Gestionado automáticamente desde Ventas y Abonos"
                            >
                              <span>{p.estado}</span>
                              <span className="font-mono text-[10px] opacity-80">({p.ventaId})</span>
                            </button>
                            {renderInlineBuyerControl(p)}
                            {p.estado === 'Reservado' && (
                              <span
                                className={`inline-flex w-fit items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                  metrics.cobradoRealItem > 0
                                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {metrics.cobradoRealItem > 0
                                  ? `Seña: ${formatBsCompact(metrics.cobradoRealItem)}`
                                  : 'Sin seña (Bs 0)'}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <select
                              value={p.estado}
                              onChange={(e) => {
                                const nextStatus = e.target.value as ProductStatus;
                                saveProduct({
                                  ...p,
                                  estado: nextStatus,
                                  compradorNombre:
                                    nextStatus === 'Uso Personal' || nextStatus === 'Regalo' || nextStatus === 'Disponible'
                                      ? undefined
                                      : p.compradorNombre,
                                  compradorTelefono:
                                    nextStatus === 'Uso Personal' || nextStatus === 'Regalo' || nextStatus === 'Disponible'
                                      ? undefined
                                      : p.compradorTelefono,
                                  precioVendidoReal:
                                    nextStatus === 'Disponible' || nextStatus === 'Regalo'
                                      ? 0
                                      : nextStatus === 'Uso Personal'
                                        ? p.precioVendidoReal > 0
                                          ? p.precioVendidoReal
                                          : round2(p.precioFinal * p.cantidad)
                                        : p.precioVendidoReal,
                                  montoPagadoParcial:
                                    nextStatus === 'Entregado (Pago Parcial)'
                                      ? (p.montoPagadoParcial ?? 0)
                                      : 0,
                                  fechaPagoParcial:
                                    nextStatus === 'Entregado (Pago Parcial)'
                                      ? p.fechaPagoParcial || todayIso
                                      : undefined,
                                  montoSena: nextStatus === 'Reservado' ? (p.montoSena ?? 0) : 0,
                                  fechaSena:
                                    nextStatus === 'Reservado'
                                      ? p.fechaSena || todayIso
                                      : undefined,
                                });
                              }}
                              className={`w-full rounded-lg border px-2 py-1 text-[11px] font-semibold focus:outline-none ${STATUS_STYLE[p.estado]}`}
                            >
                              {PRODUCT_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                            {p.estado === 'Uso Personal' && (
                              <div className="flex items-center justify-between gap-1 rounded-lg border border-violet-200 bg-violet-50/75 px-1.5 py-1 text-[10px]">
                                <span className="font-bold text-violet-900">Personal Bs:</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={p.precioVendidoReal > 0 ? p.precioVendidoReal : round2(p.precioFinal * p.cantidad)}
                                  onChange={(e) =>
                                    saveProduct({
                                      ...p,
                                      precioVendidoReal: round2(Math.max(0, Number(e.target.value) || 0)),
                                    })
                                  }
                                  title="Monto que pagas tú mismo (suma a Utilidad Neta)"
                                  className="w-16 rounded border border-violet-300 bg-white px-1 py-0.5 text-right text-[11px] font-extrabold tabular-nums text-violet-900 focus:border-violet-500 focus:outline-none"
                                />
                              </div>
                            )}
                            {p.estado === 'Regalo' && (
                              <span className="inline-flex w-fit items-center rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 ring-1 ring-rose-200">
                                Costo desc.: −{formatBsCompact(metrics.costoProrrateado)}
                              </span>
                            )}
                            {renderInlineBuyerControl(p)}

                            {/* Inline payment + auto-today calendar date for Entregado (Pago Parcial) */}
                            {p.estado === 'Entregado (Pago Parcial)' && (
                              <div className="space-y-1 rounded-lg border border-orange-200/80 bg-orange-50/60 p-1.5">
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] font-bold text-orange-900">Abono Bs:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={p.montoPagadoParcial ?? 0}
                                    onChange={(e) =>
                                      saveProduct({
                                        ...p,
                                        montoPagadoParcial: round2(Number(e.target.value) || 0),
                                        fechaPagoParcial: p.fechaPagoParcial || todayIso,
                                      })
                                    }
                                    placeholder="0"
                                    title="Monto abonado hasta ahora (Bs)"
                                    className="w-16 rounded border border-orange-300 bg-white px-1.5 py-0.5 text-right text-[11px] font-bold text-emerald-700 focus:border-orange-500 focus:outline-none"
                                  />
                                  <span className="text-[10px] font-semibold text-amber-800">
                                    Saldo: {formatBsCompact(metrics.porCobrarItem)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1">
                                  <input
                                    type="date"
                                    value={p.fechaPagoParcial || todayIso}
                                    onChange={(e) =>
                                      saveProduct({
                                        ...p,
                                        fechaPagoParcial: e.target.value || todayIso,
                                      })
                                    }
                                    title="Fecha del pago parcial (por defecto hoy)"
                                    className="rounded border border-orange-200 bg-white px-1 py-0.5 text-[10px] font-medium text-slate-700"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => onStartComboSale([p.id])}
                                    title="Meter este artículo en un Lote de cliente para registrar varios pagos"
                                    className="rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-orange-700"
                                  >
                                    + Lote
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Inline seña + auto-today calendar date for Reservado */}
                            {p.estado === 'Reservado' && (
                              <div className="space-y-1 rounded-lg border border-amber-200/80 bg-amber-50/60 p-1.5">
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] font-bold text-amber-900">Seña Bs:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={p.montoSena ?? 0}
                                    onChange={(e) =>
                                      saveProduct({
                                        ...p,
                                        montoSena: round2(Number(e.target.value) || 0),
                                        fechaSena: p.fechaSena || todayIso,
                                      })
                                    }
                                    placeholder="0"
                                    title="Monto de seña / adelanto de reserva (Bs)"
                                    className="w-16 rounded border border-amber-300 bg-white px-1.5 py-0.5 text-right text-[11px] font-bold text-amber-950 focus:border-amber-500 focus:outline-none"
                                  />
                                  <span className="text-[10px] text-slate-500">
                                    {(p.montoSena ?? 0) > 0 ? 'con seña' : 'sin seña'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1">
                                  <input
                                    type="date"
                                    value={p.fechaSena || todayIso}
                                    onChange={(e) =>
                                      saveProduct({
                                        ...p,
                                        fechaSena: e.target.value || todayIso,
                                      })
                                    }
                                    title="Fecha de reserva / seña (por defecto hoy)"
                                    className="rounded border border-amber-200 bg-white px-1 py-0.5 text-[10px] font-medium text-slate-700"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => onStartComboSale([p.id])}
                                    title="Pasar a Lote / Reserva en Ventas y Abonos"
                                    className="rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700"
                                  >
                                    + Lote
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* 11. Precio Vendido Real (Bs) — editable inline even when linked to a sale */}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {p.ventaId ? (
                          inlinePriceEdit?.productId === p.id &&
                          inlinePriceEdit?.field === 'precioVendidoReal' ? (
                            <input
                              type="number"
                              min={0}
                              step="any"
                              autoFocus
                              value={inlinePriceEdit.draft}
                              onChange={(e) =>
                                setInlinePriceEdit((curr) =>
                                  curr ? { ...curr, draft: e.target.value } : null
                                )
                              }
                              onBlur={() => commitInlinePrice(p)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlinePrice(p);
                                } else if (e.key === 'Escape') {
                                  setInlinePriceEdit(null);
                                }
                              }}
                              onFocus={(e) => e.target.select()}
                              className="w-20 rounded-lg border border-emerald-400 bg-white px-2 py-1 text-right font-bold text-emerald-800 focus:outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => startInlinePrice(p, 'precioVendidoReal')}
                              title={`Clic para editar precio vendido en ${p.ventaId}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              <span>{formatBsCompact(p.precioVendidoReal)}</span>
                              <Edit3 className="h-3 w-3 text-emerald-600" />
                            </button>
                          )
                        ) : (
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={p.precioVendidoReal}
                            onChange={(e) =>
                              saveProduct({
                                ...p,
                                precioVendidoReal: round2(Number(e.target.value) || 0),
                              })
                            }
                            className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right font-semibold text-emerald-700 focus:border-emerald-500 focus:outline-none"
                          />
                        )}
                      </td>

                      {/* 12. Costo Prorrateado (Bs) */}
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-slate-600">
                        {formatBs(metrics.costoProrrateado)}
                      </td>

                      {/* 13. Ganancia Neta Ítem (Bs) */}
                      <td
                        className={`whitespace-nowrap px-2 py-2.5 text-right font-bold ${
                          metrics.gananciaNetaItem >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatBs(metrics.gananciaNetaItem)}
                      </td>

                      {/* Actions */}
                      <td
                        className={`sticky right-0 z-10 whitespace-nowrap px-2.5 py-2.5 text-center shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.10)] backdrop-blur-md ${
                          isSelected ? 'bg-amber-50/95' : 'bg-white/95'
                        }`}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setAdModalProducts([p])}
                            title="Generar anuncio vendedor con IA (Facebook / WhatsApp)"
                            className="rounded-lg p-1.5 text-violet-600 hover:bg-violet-50"
                          >
                            <Sparkles className="h-4 w-4" />
                          </button>
                          {canSelectForLote && (
                            <button
                              type="button"
                              onClick={() => onStartComboSale([p.id])}
                              title="Meter este producto en una venta o lote de cliente"
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                            >
                              <ShoppingBag className="h-4 w-4" />
                            </button>
                          )}
                          {state.boxes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => openMoveModal([p.id])}
                              title="Mudar producto a otra caja"
                              aria-label={`Mudar ${p.codigo} de caja`}
                              className="rounded-lg p-1.5 text-sky-600 hover:bg-sky-50"
                            >
                              <ArrowRightLeft className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(p);
                              setModalOpen(true);
                            }}
                            title="Editar producto"
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`¿Eliminar ${p.codigo} (${p.nombre})?`)) {
                                deleteProduct(p.id);
                              }
                            }}
                            title="Eliminar producto"
                            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredProducts.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                  <td colSpan={6} className="px-3 py-3 text-right uppercase tracking-wider text-slate-600">
                    Sumaria Filtrada ({filteredProducts.length} ítems)
                  </td>
                  <td className="px-2 py-3 text-center">{totals.cant}</td>
                  <td className="px-2 py-3 text-right">{formatBsCompact(totals.totalMenor)}</td>
                  <td className="px-2 py-3 text-right">{formatBsCompact(totals.totalMayor)}</td>
                  <td className="px-2 py-3 text-right text-brand-700">
                    {formatBsCompact(totals.totalFinal)}
                  </td>
                  <td className="px-3 py-3" />
                  <td className="px-2 py-3 text-right text-emerald-700">
                    {formatBsCompact(totals.vendidoReal)}
                  </td>
                  <td className="px-2 py-3 text-right">{formatBs(totals.costoProrrateado)}</td>
                  <td
                    className={`px-2 py-3 text-right ${
                      totals.gananciaNeta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatBs(totals.gananciaNeta)}
                  </td>
                  <td className="sticky right-0 z-10 bg-slate-50/95 shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.10)] backdrop-blur-md" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      )}

      {/* Move Product(s) Between Boxes Modal */}
      {moveModalProductIds && (() => {
        const targets = state.products.filter((p) => moveModalProductIds.includes(p.id));
        const sourceBoxIds = new Set(targets.map((p) => p.boxId));
        const targetBox = state.boxes.find((b) => b.id === moveTargetBoxId);
        const wouldActuallyMoveCount = targets.filter((p) => p.boxId !== moveTargetBoxId).length;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
            onClick={() => !isMovingBox && setMoveModalProductIds(null)}
          >
            <div
              className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                    <ArrowRightLeft className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Mudar a otra Caja
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {targets.length === 1
                        ? `${targets[0].codigo} — ${targets[0].nombre}`
                        : `${targets.length} productos seleccionados`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isMovingBox}
                  onClick={() => setMoveModalProductIds(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 p-5">
                <p className="text-xs text-slate-600">
                  Elige la caja destino. Se actualizarán automáticamente el{' '}
                  <strong>código secuencial</strong>, la <strong>fotografía</strong> y los{' '}
                  <strong>costos prorrateados</strong> de ambas cajas.
                </p>

                <div className="space-y-1.5">
                  {state.boxes.map((b) => {
                    const isOnlySource = sourceBoxIds.size === 1 && sourceBoxIds.has(b.id);
                    const isSelectedTarget = moveTargetBoxId === b.id;
                    const countInBox = boxCounts.get(b.id) ?? 0;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={isOnlySource}
                        onClick={() => setMoveTargetBoxId(b.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                          isOnlySource
                            ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-55'
                            : isSelectedTarget
                              ? 'border-sky-500 bg-sky-50/80 ring-1 ring-sky-400'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-slate-900">
                              {b.codigo}
                            </span>
                            {isOnlySource && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                                Caja actual
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-slate-500">{b.nombre}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                          {countInBox} ítems
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <button
                  type="button"
                  disabled={isMovingBox}
                  onClick={() => setMoveModalProductIds(null)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isMovingBox || !targetBox || wouldActuallyMoveCount === 0}
                  onClick={async () => {
                    setIsMovingBox(true);
                    try {
                      await moveProductsToBox(moveModalProductIds, moveTargetBoxId);
                      setSelectedIds([]);
                      setMoveModalProductIds(null);
                    } finally {
                      setIsMovingBox(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isMovingBox ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                  )}
                  Mudar a {targetBox?.codigo ?? 'caja'}
                  {wouldActuallyMoveCount > 1 ? ` (${wouldActuallyMoveCount})` : ''}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Product Create/Edit Modal */}
      <ProductModal
        open={modalOpen}
        editingProduct={editingProduct}
        defaultBoxId={selectedBoxId}
        onClose={() => setModalOpen(false)}
      />

      {/* AI Sales Ad Generator Modal */}
      <AdGeneratorModal
        products={adModalProducts}
        onClose={() => setAdModalProducts([])}
      />

      {/* Photo Preview & Upload / Camera Modal */}
      {photoSheetProduct && (() => {
        const liveProd =
          state.products.find((x) => x.id === photoSheetProduct.id) ?? photoSheetProduct;
        const livePhoto = liveProd.fotoKey ? photos.get(liveProd.fotoKey) : undefined;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
            onClick={() => setPhotoSheetProduct(null)}
          >
            <div
              className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-brand-700">{liveProd.codigo}</p>
                  <p className="truncate text-sm font-bold text-slate-900">{liveProd.nombre}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoSheetProduct(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {livePhoto ? (
                <img
                  src={livePhoto.dataUrl}
                  alt={liveProd.nombre}
                  className="max-h-[60vh] w-full rounded-xl bg-slate-50 object-contain"
                />
              ) : (
                <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-xs text-slate-500">
                  <ImageIcon className="mb-2 h-8 w-8 text-slate-300" />
                  <p>Este producto aún no tiene fotografía.</p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-500">
                  {isMobile
                    ? 'Usa galería interna o cámara del celular'
                    : 'Selecciona una imagen de tu PC'}
                </span>
                <PhotoPickerButtons
                  hasExistingPhoto={Boolean(livePhoto)}
                  onSelectFile={async (file) => {
                    await handleQuickPhotoUpload(liveProd, file);
                  }}
                />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
