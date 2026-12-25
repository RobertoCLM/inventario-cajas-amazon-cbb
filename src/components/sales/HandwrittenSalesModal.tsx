import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PaymentMethod } from '../../types/inventory';
import { formatBs, formatBsCompact, round2 } from '../../utils/businessRules';
import { compressImageBlob } from '../../utils/imageCompressor';
import { PhotoPickerButtons } from '../common/PhotoPickerButtons';
import {
  getSavedGeminiApiKey,
  HandwrittenSaleDraft,
  parseHandwrittenSalesSheet,
} from '../../services/ai/geminiService';

interface HandwrittenSalesModalProps {
  open: boolean;
  onClose: () => void;
}

export const HandwrittenSalesModal: React.FC<HandwrittenSalesModalProps> = ({ open, onClose }) => {
  const {
    state,
    photos,
    selectedBoxId,
    createSale,
    getDefaultCollectorName,
    pushToast,
    setActiveTab,
  } = useInventory();

  const [paperPreviewUrl, setPaperPreviewUrl] = useState<string | null>(null);
  const [showPaperImage, setShowPaperImage] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [summaryText, setSummaryText] = useState('');
  const [drafts, setDrafts] = useState<HandwrittenSaleDraft[]>([]);
  const [collectorName, setCollectorName] = useState(() => getDefaultCollectorName());
  const [fallbackBoxId, setFallbackBoxId] = useState<string>(() =>
    selectedBoxId !== 'ALL'
      ? selectedBoxId
      : state.boxes.find((b) => b.estadoLote === 'Activa')?.id ?? state.boxes[0]?.id ?? ''
  );

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);
  const productMap = useMemo(() => new Map(state.products.map((p) => [p.id, p])), [state.products]);

  const sortedInventoryOptions = useMemo(() => {
    const rank = (st: string) =>
      st === 'Disponible'
        ? 0
        : st === 'Reservado'
          ? 1
          : st === 'Entregado (Pago Parcial)'
            ? 2
            : 3;
    return [...state.products].sort(
      (a, b) => rank(a.estado) - rank(b.estado) || a.codigo.localeCompare(b.codigo)
    );
  }, [state.products]);

  const collectorChips = useMemo(() => {
    const set = new Map<string, string>();
    for (const d of [getDefaultCollectorName(), 'Roberto', 'Goldien']) {
      const clean = d.trim();
      if (clean && !set.has(clean.toLowerCase())) set.set(clean.toLowerCase(), clean);
    }
    for (const s of state.sales) {
      for (const a of s.abonos) {
        const clean = (a.cobradoPor || '').trim();
        if (clean && !set.has(clean.toLowerCase())) set.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(set.values()).slice(0, 5);
  }, [getDefaultCollectorName, state.sales]);

  // Detect duplicate productId usage across selected drafts
  const productUsageCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of drafts) {
      if (!d.selected) continue;
      for (const it of d.items) {
        if (it.productId) {
          counts.set(it.productId, (counts.get(it.productId) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [drafts]);

  const approvalStats = useMemo(() => {
    const approved = drafts.filter((d) => d.selected && d.totalVenta > 0);
    const totalVenta = round2(approved.reduce((acc, d) => acc + d.totalVenta, 0));
    const totalPagado = round2(approved.reduce((acc, d) => acc + d.montoPagado, 0));
    const saldo = round2(Math.max(0, totalVenta - totalPagado));
    let matchedItems = 0;
    let unmatchedItems = 0;
    for (const d of approved) {
      for (const it of d.items) {
        if (it.productId) matchedItems++;
        else unmatchedItems++;
      }
    }
    return {
      count: approved.length,
      totalVenta,
      totalPagado,
      saldo,
      matchedItems,
      unmatchedItems,
    };
  }, [drafts]);

  if (!open) return null;

  const hasApiKey = Boolean(getSavedGeminiApiKey());

  const handleAnalyzeSheet = async (file: File) => {
    const apiKey = getSavedGeminiApiKey();
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita en Asistente IA',
        detail: 'Es necesaria para leer hojas de ventas escritas a mano y cruzarlas con tu stock.',
      });
      onClose();
      setActiveTab('ai');
      return;
    }

    setParsing(true);
    try {
      const compressed = await compressImageBlob(file, {
        maxDimension: 1400,
        quality: 0.85,
        preferWebP: false, // Crisp JPEG preserves handwriting strokes best
      });
      setPaperPreviewUrl(compressed.dataUrl);
      setCollectorName(getDefaultCollectorName());

      const res = await parseHandwrittenSalesSheet({
        apiKey,
        imageDataUrl: compressed.dataUrl,
        boxes: state.boxes,
        products: state.products,
      });

      setSummaryText(res.resumenLectura);
      setDrafts(res.ventas);
      pushToast({
        type: res.ventas.length > 0 ? 'success' : 'info',
        title: `📝 Hoja analizada: ${res.ventas.length} venta(s) detectada(s)`,
        detail: 'Revisa las coincidencias con tu inventario y dale visto bueno antes de incorporar.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo leer la hoja de ventas',
        detail: err instanceof Error ? err.message : 'Intenta con una foto más nítida y con buena luz.',
      });
    } finally {
      setParsing(false);
    }
  };

  const updateDraft = (draftId: string, patch: Partial<HandwrittenSaleDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === draftId ? { ...d, ...patch } : d)));
  };

  const updateDraftItem = (
    draftId: string,
    itemIndex: number,
    patch: Partial<HandwrittenSaleDraft['items'][number]>
  ) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== draftId) return d;
        const nextItems = d.items.map((it, idx) => (idx === itemIndex ? { ...it, ...patch } : it));
        return { ...d, items: nextItems };
      })
    );
  };

  const removeDraftItem = (draftId: string, itemIndex: number) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.id !== draftId) return d;
        if (d.items.length <= 1) return d;
        return { ...d, items: d.items.filter((_, idx) => idx !== itemIndex) };
      })
    );
  };

  const addDraftItem = (draftId: string) => {
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? {
              ...d,
              items: [
                ...d.items,
                {
                  textoPapel: 'Artículo adicional',
                  cantidad: 1,
                  productId: null,
                  confianza: 'ninguna',
                  motivoCoincidencia: 'Agregado manualmente',
                },
              ],
            }
          : d
      )
    );
  };

  const removeDraftRow = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
  };

  const handleReset = () => {
    setPaperPreviewUrl(null);
    setDrafts([]);
    setSummaryText('');
  };

  const handleApproveAndImport = () => {
    const approved = drafts.filter((d) => d.selected && d.totalVenta > 0);
    if (approved.length === 0) return;

    const usedInThisBatch = new Set<string>();
    let importedCount = 0;

    for (const draft of approved) {
      // Collect valid eligible inventory items (available/reserved/partial and not already consumed)
      const validSkuItems: Array<{
        productId: string;
        boxId: string;
        codigo: string;
        nombre: string;
        cantidad: number;
        precioLista: number;
      }> = [];
      const unmatchedLabels: string[] = [];

      for (const it of draft.items) {
        const prod = it.productId ? productMap.get(it.productId) : undefined;
        const canLink =
          prod &&
          !prod.ventaId &&
          !usedInThisBatch.has(prod.id) &&
          (prod.estado === 'Disponible' ||
            prod.estado === 'Reservado' ||
            prod.estado === 'Entregado (Pago Parcial)');

        if (canLink && prod) {
          const sellQty = Math.min(Math.max(1, prod.cantidad), Math.max(1, it.cantidad));
          validSkuItems.push({
            productId: prod.id,
            boxId: prod.boxId,
            codigo: prod.codigo,
            nombre: prod.nombre,
            cantidad: sellQty,
            precioLista: round2(prod.precioFinal * sellQty),
          });
          if (sellQty >= Math.max(1, prod.cantidad)) {
            usedInThisBatch.add(prod.id);
          }
        } else {
          unmatchedLabels.push(`${it.textoPapel}${it.cantidad > 1 ? ` (x${it.cantidad})` : ''}`);
        }
      }

      const isLoteLibre = validSkuItems.length === 0;
      const extraNoteParts = [
        draft.notas,
        !isLoteLibre && unmatchedLabels.length > 0
          ? `Extras sin SKU: ${unmatchedLabels.join(', ')}`
          : '',
        'Importado desde hoja manuscrita IA',
      ].filter(Boolean);

      createSale({
        tipoVenta: isLoteLibre ? 'lote_libre' : 'articulos',
        boxId: isLoteLibre ? fallbackBoxId || null : validSkuItems[0].boxId,
        loteDescripcion: isLoteLibre
          ? unmatchedLabels.join(' + ') || draft.textoOriginalLinea || 'Venta en hoja manuscrita'
          : undefined,
        loteCantidadAprox: isLoteLibre
          ? draft.items.reduce((acc, it) => acc + Math.max(1, it.cantidad), 0)
          : undefined,
        fecha: draft.fecha,
        cliente: draft.cliente.trim() || 'Cliente Mostrador',
        telefono: draft.telefono.trim(),
        items: isLoteLibre ? [] : validSkuItems,
        totalVenta: round2(draft.totalVenta),
        entregado: draft.entregado,
        abonoInicial:
          draft.montoPagado > 0
            ? {
                montoBs: round2(draft.montoPagado),
                metodo: draft.metodo,
                nota: draft.entregado ? 'Pago #1 (Hoja manuscrita)' : 'Seña reserva (Hoja manuscrita)',
                fecha: draft.fecha,
                cobradoPor: collectorName.trim() || getDefaultCollectorName(),
              }
            : undefined,
        notas: extraNoteParts.join(' • '),
      });
      importedCount++;
    }

    pushToast({
      type: 'success',
      title: `✅ ${importedCount} venta(s) incorporadas con visto bueno`,
      detail: `Total: ${formatBs(approvalStats.totalVenta)} • Cobrado: ${formatBs(approvalStats.totalPagado)} • Inventario actualizado automáticamente.`,
    });

    handleReset();
    onClose();
    setActiveTab('sales');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-2.5 backdrop-blur-sm sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 p-2 text-white shadow-sm">
              <NotebookPen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
                Leer Lista de Ventas en Papel con IA (Visto Bueno Previo)
              </h2>
              <p className="text-[11px] text-slate-500">
                Saca foto a tu cuaderno u hoja escrita a mano: la IA cruza cada artículo con tu inventario y te muestra este cuadro previo para aprobar antes de guardar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {drafts.length === 0 ? (
            <div className="mx-auto max-w-xl space-y-4 py-4">
              <div className="rounded-2xl border-2 border-dashed border-violet-200 bg-violet-50/40 p-6 text-center">
                {parsing ? (
                  <div className="flex flex-col items-center gap-3 py-6">
                    <Loader2 className="h-10 w-10 animate-spin text-violet-600" />
                    <div>
                      <p className="text-sm font-extrabold text-violet-950">
                        Leyendo tu letra y cruzando con tus {state.products.length} productos...
                      </p>
                      <p className="mt-1 text-xs text-violet-800/80">
                        Esto toma unos 5–10 segundos. Nada se guardará todavía hasta que tú des el visto bueno.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                      <Sparkles className="h-7 w-7" />
                    </div>
                    <h3 className="mt-3 text-base font-extrabold text-slate-900">
                      Sube o toma foto a tu lista de ventas escrita a mano
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Puedes anotar en cuaderno o papel cosas como:{' '}
                      <em>"Carla: vaso térmico 45 Bs QR"</em>,{' '}
                      <em>"Juan: destapador + tabla = 120 (dio 50 efec, debe 70)"</em> o{' '}
                      <em>"María: pelota masaje 55 (reservado seña 20)"</em>.
                    </p>

                    <div className="mt-5 flex justify-center">
                      <PhotoPickerButtons
                        onSelectFile={handleAnalyzeSheet}
                        desktopLabel="Elegir foto de hoja de ventas (PC)"
                        loading={parsing}
                      />
                    </div>

                    {!hasApiKey && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          setActiveTab('ai');
                        }}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Primero configura tu Gemini API Key gratuita en Asistente IA
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <p className="font-bold text-slate-800">1. Lectura manuscrita</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Detecta cliente, artículos, combos, pagos parciales, señas y método (QR/Efectivo).
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <p className="font-bold text-slate-800">2. Cruce con inventario</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Te muestra la foto y código exacto encontrado en tus cajas y marca en verde/ámbar/rojo.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <p className="font-bold text-slate-800">3. Tu visto bueno</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Editas o corriges cualquier fila antes de aprobar; recién al confirmar se descuentan del stock.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Top Review Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50/70 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Cuadro Previo ({drafts.length} fila{drafts.length === 1 ? '' : 's'})
                    </span>
                    <span className="text-xs font-semibold text-violet-950">{summaryText}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                    <span className="font-semibold text-emerald-700">
                      ✓ {approvalStats.matchedItems} ítem(s) con coincidencia en stock
                    </span>
                    {approvalStats.unmatchedItems > 0 && (
                      <span className="font-semibold text-amber-800">
                        ⚠ {approvalStats.unmatchedItems} sin SKU (entrarán como Lote Libre)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {paperPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => setShowPaperImage((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-100"
                    >
                      {showPaperImage ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      {showPaperImage ? 'Ocultar foto' : 'Ver hoja'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Escanear otra hoja
                  </button>
                </div>
              </div>

              {/* Collector & Default Box bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-700">Cobrado por:</span>
                  <input
                    type="text"
                    value={collectorName}
                    onChange={(e) => setCollectorName(e.target.value)}
                    className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                  />
                  <div className="flex flex-wrap gap-1">
                    {collectorChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setCollectorName(chip)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                          collectorName.trim().toLowerCase() === chip.toLowerCase()
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-indigo-50'
                        }`}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-600">Caja para ítems sin SKU:</span>
                  <select
                    value={fallbackBoxId}
                    onChange={(e) => setFallbackBoxId(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                  >
                    {state.boxes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.codigo}
                      </option>
                    ))}
                    <option value="">General</option>
                  </select>
                </div>
              </div>

              {/* Collapsible Paper Photo Preview for Side-by-Side Comparison */}
              {paperPreviewUrl && showPaperImage && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5 p-2">
                  <img
                    src={paperPreviewUrl}
                    alt="Hoja de ventas manuscrita"
                    className="mx-auto max-h-60 rounded-lg object-contain"
                  />
                </div>
              )}

              {/* Detected Sales Review List */}
              <div className="space-y-3">
                {drafts.map((draft, rowIdx) => {
                  const saldo = round2(Math.max(0, draft.totalVenta - draft.montoPagado));
                  return (
                    <div
                      key={draft.id}
                      className={`rounded-2xl border p-3.5 transition ${
                        draft.selected
                          ? 'border-slate-200 bg-white shadow-sm'
                          : 'border-slate-200/60 bg-slate-50/70 opacity-60'
                      }`}
                    >
                      {/* Row Top Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={draft.selected}
                            onChange={(e) => updateDraft(draft.id, { selected: e.target.checked })}
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                            Venta #{rowIdx + 1}
                          </span>
                          {draft.textoOriginalLinea && (
                            <span className="truncate text-[11px] italic text-slate-500">
                              Papel: "{draft.textoOriginalLinea}"
                            </span>
                          )}
                        </label>

                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              saldo <= 0.01
                                ? 'bg-emerald-100 text-emerald-800'
                                : draft.entregado
                                  ? 'bg-orange-100 text-orange-800'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {saldo <= 0.01
                              ? 'Pagado 100%'
                              : draft.entregado
                                ? `Pago Parcial (Saldo ${formatBsCompact(saldo)})`
                                : `Reservado (Saldo ${formatBsCompact(saldo)})`}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeDraftRow(draft.id)}
                            title="Quitar fila"
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Inventory Matching Block (Visto Bueno) */}
                      <div className="mt-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Coincidencia en tu Inventario ({draft.items.length} ítem
                            {draft.items.length === 1 ? '' : 's'})
                          </span>
                          <button
                            type="button"
                            onClick={() => addDraftItem(draft.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold text-brand-600 hover:bg-brand-50"
                          >
                            <Plus className="h-3 w-3" /> Añadir artículo a este combo
                          </button>
                        </div>

                        {draft.items.map((it, itemIdx) => {
                          const matchedProd = it.productId ? productMap.get(it.productId) : undefined;
                          const matchedBox = matchedProd ? boxMap.get(matchedProd.boxId) : undefined;
                          const photo = matchedProd?.fotoKey
                            ? photos.get(matchedProd.fotoKey)
                            : undefined;
                          const alreadySold =
                            matchedProd &&
                            (Boolean(matchedProd.ventaId) ||
                              matchedProd.estado === 'Vendido (100% pagado)' ||
                              matchedProd.estado === 'Uso Personal' ||
                              matchedProd.estado === 'Regalo');
                          const duplicatedInSheet =
                            it.productId && (productUsageCount.get(it.productId) ?? 0) > 1;

                          const confBadge =
                            it.productId && !alreadySold
                              ? it.confianza === 'alta'
                                ? {
                                    text: '✓ Coincidencia Alta',
                                    cls: 'bg-emerald-100 text-emerald-800',
                                  }
                                : {
                                    text: '⚠ Revisar coincidencia',
                                    cls: 'bg-amber-100 text-amber-900',
                                  }
                              : alreadySold
                                ? {
                                    text: '⚠ Ya vendido / en otra venta',
                                    cls: 'bg-rose-100 text-rose-800',
                                  }
                                : {
                                    text: 'Sin coincidencia (Lote Libre)',
                                    cls: 'bg-slate-200 text-slate-700',
                                  };

                          return (
                            <div
                              key={`${draft.id}-it-${itemIdx}`}
                              className={`flex flex-col gap-2 rounded-xl border p-2.5 lg:flex-row lg:items-center ${
                                alreadySold || duplicatedInSheet
                                  ? 'border-rose-200 bg-rose-50/40'
                                  : it.productId
                                    ? it.confianza === 'alta'
                                      ? 'border-emerald-200/90 bg-emerald-50/30'
                                      : 'border-amber-200 bg-amber-50/30'
                                    : 'border-slate-200 bg-slate-50/60'
                              }`}
                            >
                              {/* Left: Handwritten text */}
                              <div className="flex min-w-0 items-center gap-2 lg:w-52 lg:shrink-0">
                                <div className="min-w-0 flex-1">
                                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                                    Escrito en papel
                                  </span>
                                  <input
                                    type="text"
                                    value={it.textoPapel}
                                    onChange={(e) =>
                                      updateDraftItem(draft.id, itemIdx, {
                                        textoPapel: e.target.value,
                                      })
                                    }
                                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                                  />
                                </div>
                                <div className="w-12 shrink-0">
                                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                                    Cant.
                                  </span>
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    value={it.cantidad}
                                    onChange={(e) =>
                                      updateDraftItem(draft.id, itemIdx, {
                                        cantidad: Math.max(1, Math.round(Number(e.target.value) || 1)),
                                      })
                                    }
                                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-center text-xs font-bold"
                                  />
                                </div>
                              </div>

                              <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-400 lg:block" />

                              {/* Right: Matched Inventory Product Selector + Photo + Confidence */}
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                                  {photo ? (
                                    <img
                                      src={photo.dataUrl}
                                      alt={matchedProd?.nombre}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-slate-300">
                                      <ImageIcon className="h-4 w-4" />
                                    </div>
                                  )}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${confBadge.cls}`}
                                    >
                                      {confBadge.text}
                                    </span>
                                    {matchedBox && (
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                                        {matchedBox.codigo}
                                      </span>
                                    )}
                                    {it.motivoCoincidencia && (
                                      <span className="truncate text-[10px] text-slate-500">
                                        {it.motivoCoincidencia}
                                      </span>
                                    )}
                                  </div>

                                  <select
                                    value={it.productId ?? ''}
                                    onChange={(e) => {
                                      const nextId = e.target.value || null;
                                      updateDraftItem(draft.id, itemIdx, {
                                        productId: nextId,
                                        confianza: nextId ? 'alta' : 'ninguna',
                                        motivoCoincidencia: nextId
                                          ? 'Confirmado manualmente'
                                          : 'Sin SKU (Lote Libre)',
                                      });
                                    }}
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                                  >
                                    <option value="">
                                      — Sin coincidencia en stock (Guardar como Lote Libre) —
                                    </option>
                                    {sortedInventoryOptions.map((p) => {
                                      const bx = boxMap.get(p.boxId)?.codigo ?? '';
                                      const soldTag =
                                        p.ventaId || p.estado === 'Vendido (100% pagado)'
                                          ? ' [YA VENDIDO]'
                                          : '';
                                      return (
                                        <option key={p.id} value={p.id}>
                                          [{bx}] {p.codigo} — {p.nombre} ({formatBsCompact(p.precioFinal)} • {p.estado}){soldTag}
                                        </option>
                                      );
                                    })}
                                  </select>

                                  {duplicatedInSheet && (
                                    <p className="mt-1 text-[10px] font-bold text-rose-700">
                                      ⚠ Este mismo producto está seleccionado en otra fila de esta hoja.
                                    </p>
                                  )}
                                </div>

                                {draft.items.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => removeDraftItem(draft.id, itemIdx)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Quitar ítem"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Sale Details: Client, Date, Total, Paid, Method, Delivered */}
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-6">
                        <div className="col-span-2 sm:col-span-2">
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            Cliente
                          </label>
                          <input
                            type="text"
                            value={draft.cliente}
                            onChange={(e) => updateDraft(draft.id, { cliente: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            Fecha
                          </label>
                          <input
                            type="date"
                            value={draft.fecha}
                            onChange={(e) => updateDraft(draft.id, { fecha: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            Total (Bs)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={draft.totalVenta}
                            onChange={(e) =>
                              updateDraft(draft.id, { totalVenta: Number(e.target.value) })
                            }
                            className="w-full rounded-lg border border-brand-200 bg-brand-50/30 px-2 py-1.5 text-xs font-extrabold text-brand-900"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-emerald-700">
                            Pagado (Bs)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={draft.montoPagado}
                            onChange={(e) =>
                              updateDraft(draft.id, { montoPagado: Number(e.target.value) })
                            }
                            className="w-full rounded-lg border border-emerald-200 bg-emerald-50/40 px-2 py-1.5 text-xs font-extrabold text-emerald-800"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            Método / Entrega
                          </label>
                          <div className="flex gap-1">
                            <select
                              value={draft.metodo}
                              onChange={(e) =>
                                updateDraft(draft.id, {
                                  metodo: e.target.value as PaymentMethod,
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 px-1.5 py-1.5 text-[11px] font-semibold"
                            >
                              <option value="QR">QR</option>
                              <option value="Efectivo">Efectivo</option>
                              <option value="Transferencia">Transf.</option>
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(draft.id, { entregado: !draft.entregado })
                              }
                              title={
                                draft.entregado
                                  ? 'Entregado (clic para cambiar a Reservado)'
                                  : 'Reservado (clic para cambiar a Entregado)'
                              }
                              className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${
                                draft.entregado
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {draft.entregado ? 'Entr.' : 'Res.'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Approval Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3">
          {drafts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-bold text-slate-900">
                <FileSpreadsheet className="mr-1 inline h-4 w-4 text-emerald-600" />
                {approvalStats.count} venta(s) aprobadas
              </span>
              <span className="text-slate-600">
                Total: <strong className="text-slate-900">{formatBs(approvalStats.totalVenta)}</strong>
              </span>
              <span className="text-emerald-700">
                Cobrado: <strong>{formatBs(approvalStats.totalPagado)}</strong>
              </span>
              {approvalStats.saldo > 0 && (
                <span className="text-amber-700">
                  Por cobrar: <strong>{formatBs(approvalStats.saldo)}</strong>
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-500">
              Ningún dato se modifica hasta que tú revises y apruebes el cuadro previo.
            </span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancelar
            </button>
            {drafts.length > 0 && (
              <button
                type="button"
                disabled={approvalStats.count === 0}
                onClick={handleApproveAndImport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Dar Visto Bueno e Incorporar ({approvalStats.count})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
