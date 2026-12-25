import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PaymentMethod, SaleType } from '../../types/inventory';
import { formatBs, formatBsCompact, round2 } from '../../utils/businessRules';
import { compressImageBlob } from '../../utils/imageCompressor';
import {
  ClientOrderImportDraft,
  getSavedGeminiApiKey,
  parseClientOrderFromFile,
} from '../../services/ai/geminiService';

interface CreateSaleModalProps {
  open: boolean;
  initialProductIds?: string[];
  initialClient?: { cliente: string; telefono: string } | null;
  onClose: () => void;
}

export const CreateSaleModal: React.FC<CreateSaleModalProps> = ({
  open,
  initialProductIds = [],
  initialClient = null,
  onClose,
}) => {
  const {
    state,
    photos,
    selectedBoxId,
    createSale,
    appendItemsToExistingSale,
    getDefaultCollectorName,
    pushToast,
    setActiveTab,
  } = useInventory();
  const wasOpenRef = useRef(false);
  const [aiParsingOrder, setAiParsingOrder] = useState(false);
  const [aiOrderDraft, setAiOrderDraft] = useState<ClientOrderImportDraft | null>(null);
  const [aiDraftPreviewImg, setAiDraftPreviewImg] = useState<string | null>(null);

  const [saleMode, setSaleMode] = useState<SaleType>('articulos');
  const [itemBoxFilter, setItemBoxFilter] = useState<string | 'ALL'>('ALL');
  const [itemStatusFilter, setItemStatusFilter] = useState<
    'ALL' | 'Entregado (Pago Parcial)' | 'Disponible' | 'Reservado' | 'VENDIDO_SIN_CLIENTE'
  >('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [qtyByProductId, setQtyByProductId] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [cobradoPor, setCobradoPor] = useState('');

  // Lote para cliente (sin SKU específico)
  const [loteBoxId, setLoteBoxId] = useState<string>('');
  const [loteDescripcion, setLoteDescripcion] = useState('');
  const [loteCantidadAprox, setLoteCantidadAprox] = useState<number>(5);

  const [cliente, setCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [loteNombre, setLoteNombre] = useState('');
  const [appendTargetSaleId, setAppendTargetSaleId] = useState<string>('');
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [fechaProximoPago, setFechaProximoPago] = useState('');
  const [totalVenta, setTotalVenta] = useState<number>(0);
  const [customTotalTouched, setCustomTotalTouched] = useState(false);
  const [abonoCustomTouched, setAbonoCustomTouched] = useState(false);
  const [entregado, setEntregado] = useState(true);
  const [abonoMonto, setAbonoMonto] = useState<number>(0);
  const [abonoFecha, setAbonoFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [abonoMetodo, setAbonoMetodo] = useState<PaymentMethod>('QR');
  const [abonoNota, setAbonoNota] = useState('Pago #1 (Inicial)');
  const [notas, setNotas] = useState('');

  // Known clients for instant autocomplete (combines persistent clients directory + sales history)
  const knownClients = useMemo(() => {
    const map = new Map<
      string,
      { cliente: string; telefono: string; compras: number; deuda: number }
    >();
    for (const c of state.clients ?? []) {
      const name = (c.nombre || '').trim();
      if (!name) continue;
      map.set(name.toLowerCase(), {
        cliente: name,
        telefono: c.telefono || '',
        compras: 0,
        deuda: 0,
      });
    }
    for (const s of state.sales) {
      const name = (s.cliente || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.compras += 1;
        prev.deuda = round2(prev.deuda + s.saldoPendiente);
        if (!prev.telefono && s.telefono) prev.telefono = s.telefono;
      } else {
        map.set(key, {
          cliente: name,
          telefono: s.telefono || '',
          compras: 1,
          deuda: round2(s.saldoPendiente),
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.compras - a.compras || a.cliente.localeCompare(b.cliente)
    );
  }, [state.clients, state.sales]);

  const matchingClients = useMemo(() => {
    const q = cliente.trim().toLowerCase();
    if (!q) return knownClients.slice(0, 5);
    return knownClients
      .filter(
        (c) =>
          c.cliente.toLowerCase().includes(q) || c.telefono.replace(/\D/g, '').includes(q)
      )
      .slice(0, 5);
  }, [cliente, knownClients]);

  const matchedExistingClient = useMemo(
    () => knownClients.find((c) => c.cliente.toLowerCase() === cliente.trim().toLowerCase()) ?? null,
    [cliente, knownClients]
  );

  // Existing sales/lotes for the typed/selected client so the seller can select Lote 1 / Lote 2 directly
  const existingClientSales = useMemo(() => {
    const q = cliente.trim().toLowerCase();
    if (!q) return [];
    return state.sales.filter((s) => s.cliente.trim().toLowerCase() === q);
  }, [cliente, state.sales]);

  useEffect(() => {
    if (appendTargetSaleId && !existingClientSales.some((s) => s.id === appendTargetSaleId)) {
      setAppendTargetSaleId('');
    }
  }, [appendTargetSaleId, existingClientSales]);

  // Quick collector chips (avoids typos splitting Arqueo de Caja)
  const collectorChips = useMemo(() => {
    const set = new Map<string, string>();
    const defaults = [getDefaultCollectorName(), 'Roberto', 'Goldien'];
    for (const d of defaults) {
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

  const eligibleProducts = useMemo(
    () =>
      state.products.filter((p) => {
        if (p.ventaId) return false;
        return (
          p.estado === 'Entregado (Pago Parcial)' ||
          p.estado === 'Disponible' ||
          p.estado === 'Reservado' ||
          p.estado === 'Vendido (100% pagado)'
        );
      }),
    [state.products]
  );

  const boxEligibleCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of eligibleProducts) {
      if (itemStatusFilter === 'VENDIDO_SIN_CLIENTE') {
        if (p.estado !== 'Vendido (100% pagado)') continue;
      } else if (itemStatusFilter === 'ALL') {
        if (p.estado === 'Vendido (100% pagado)') continue;
      } else if (p.estado !== itemStatusFilter) {
        continue;
      }
      map.set(p.boxId, (map.get(p.boxId) ?? 0) + 1);
    }
    return map;
  }, [eligibleProducts, itemStatusFilter]);

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);

  // Initialize modal state ONLY on open transition (prevents resetting loteBoxId/fields on re-renders)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const today = new Date().toISOString().slice(0, 10);
    const validPreselected = initialProductIds.filter((id) =>
      state.products.some((p) => p.id === id && !p.ventaId)
    );
    const preselectedItems = state.products.filter((p) => validPreselected.includes(p.id));
    const allReservedOnly =
      preselectedItems.length > 0 && preselectedItems.every((p) => p.estado === 'Reservado');

    setSaleMode('articulos');
    setItemBoxFilter(selectedBoxId);
    setItemStatusFilter('ALL');
    setSelectedIds(validPreselected);
    const initQtys: Record<string, number> = {};
    for (const p of preselectedItems) {
      initQtys[p.id] = Math.max(1, p.cantidad);
    }
    setQtyByProductId(initQtys);
    setCobradoPor(getDefaultCollectorName());
    setSearch('');
    const defaultActiveBox =
      selectedBoxId !== 'ALL'
        ? selectedBoxId
        : state.boxes.find((b) => b.estadoLote === 'Activa')?.id ?? state.boxes[0]?.id ?? '';
    setLoteBoxId(defaultActiveBox);
    setLoteDescripcion('');
    setLoteCantidadAprox(5);
    setCliente(initialClient?.cliente ?? '');
    setTelefono(initialClient?.telefono ?? '');
    setLoteNombre('');
    setAppendTargetSaleId('');
    setShowClientSuggestions(false);
    setFecha(today);
    setFechaProximoPago('');
    setCustomTotalTouched(false);
    setEntregado(!allReservedOnly);

    const sumTarget = round2(
      preselectedItems.reduce((acc, p) => {
        const linePrice =
          p.precioVendidoReal > 0 ? p.precioVendidoReal : p.precioFinal * Math.max(1, p.cantidad);
        return acc + linePrice;
      }, 0)
    );

    const existingPaidSum = round2(
      preselectedItems.reduce((acc, p) => {
        if (p.estado === 'Entregado (Pago Parcial)') return acc + (p.montoPagadoParcial ?? 0);
        if (p.estado === 'Reservado') return acc + (p.montoSena ?? 0);
        return acc;
      }, 0)
    );

    const existingDate =
      preselectedItems.find((p) => p.fechaPagoParcial || p.fechaSena)?.fechaPagoParcial ||
      preselectedItems.find((p) => p.fechaSena)?.fechaSena ||
      today;

    setAbonoFecha(existingDate);
    setAbonoMetodo('QR');
    setAbonoNota(allReservedOnly ? 'Seña de reserva' : 'Pago #1 (Inicial)');
    setNotas('');
    setTotalVenta(sumTarget);
    const hasCarriedPayment = preselectedItems.some(
      (p) => p.estado === 'Entregado (Pago Parcial)' || p.estado === 'Reservado'
    );
    setAbonoCustomTouched(hasCarriedPayment);
    // If items already had partial payments / señas recorded, carry them over automatically!
    setAbonoMonto(hasCarriedPayment ? existingPaidSum : sumTarget);
    setAiOrderDraft(null);
    setAiDraftPreviewImg(null);
  }, [getDefaultCollectorName, initialClient, initialProductIds, open, selectedBoxId, state.boxes, state.products]);

  const selectedProducts = useMemo(
    () => eligibleProducts.filter((p) => selectedIds.includes(p.id)),
    [eligibleProducts, selectedIds]
  );

  const sumLista = useMemo(
    () =>
      round2(
        selectedProducts.reduce((acc, p) => {
          const sellQty = Math.min(
            Math.max(1, p.cantidad),
            Math.max(1, qtyByProductId[p.id] ?? Math.max(1, p.cantidad))
          );
          const unitPrice =
            p.precioVendidoReal > 0 && p.cantidad > 0
              ? p.precioVendidoReal / p.cantidad
              : p.precioFinal;
          return acc + unitPrice * sellQty;
        }, 0)
      ),
    [qtyByProductId, selectedProducts]
  );

  useEffect(() => {
    if (saleMode === 'articulos' && !customTotalTouched && selectedProducts.length > 0) {
      setTotalVenta(sumLista);
      const hasPartialOrReserved = selectedProducts.some(
        (p) => p.estado === 'Entregado (Pago Parcial)' || p.estado === 'Reservado'
      );
      if (hasPartialOrReserved) {
        const carriedPaid = round2(
          selectedProducts.reduce((acc, p) => {
            if (p.estado === 'Entregado (Pago Parcial)') return acc + (p.montoPagadoParcial ?? 0);
            if (p.estado === 'Reservado') return acc + (p.montoSena ?? 0);
            return acc;
          }, 0)
        );
        setAbonoMonto(carriedPaid);
      } else if (!abonoCustomTouched) {
        setAbonoMonto(sumLista);
      }
    }
  }, [abonoCustomTouched, customTotalTouched, saleMode, selectedProducts, sumLista]);

  const filteredAvailable = useMemo(() => {
    const q = search.trim().toLowerCase();
    return eligibleProducts
      .filter((p) => {
        if (itemBoxFilter !== 'ALL' && p.boxId !== itemBoxFilter) return false;
        if (itemStatusFilter === 'VENDIDO_SIN_CLIENTE') {
          if (p.estado !== 'Vendido (100% pagado)') return false;
        } else if (itemStatusFilter === 'ALL') {
          // By default hide already-sold items unless explicitly switching to "Vendidos sin cliente"
          if (p.estado === 'Vendido (100% pagado)' && !selectedIds.includes(p.id)) return false;
        } else if (p.estado !== itemStatusFilter) {
          return false;
        }
        if (q && !`${p.codigo} ${p.nombre} ${p.categoria}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort(
        (a, b) =>
          a.nombre.trim().localeCompare(b.nombre.trim(), 'es', { sensitivity: 'base', numeric: true }) ||
          a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
      );
  }, [eligibleProducts, itemBoxFilter, itemStatusFilter, search, selectedIds]);

  if (!open) return null;

  const toggleProduct = (id: string) => {
    setCustomTotalTouched(false);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      const found = eligibleProducts.find((p) => p.id === id);
      if (found) {
        setQtyByProductId((q) => ({ ...q, [id]: Math.max(1, found.cantidad) }));
      }
      return [...prev, id];
    });
  };

  const saldoPreview = round2(Math.max(0, totalVenta - abonoMonto));
  const resultingStatus =
    totalVenta > 0 && saldoPreview <= 0.01
      ? 'Vendido (100% pagado)'
      : entregado
        ? 'Entregado (Pago Parcial)'
        : 'Reservado';

  const handleAiImportOrderFile = async (file: File) => {
    const apiKey = getSavedGeminiApiKey();
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita en Asistente IA',
        detail: 'Necesaria para leer fotos manuscritas, capturas o Excel con IA.',
      });
      onClose();
      setActiveTab('ai');
      return;
    }

    setAiParsingOrder(true);
    try {
      const lowerName = file.name.toLowerCase();
      const isSpreadsheet =
        lowerName.endsWith('.xlsx') ||
        lowerName.endsWith('.xls') ||
        lowerName.endsWith('.csv') ||
        file.type.includes('spreadsheet') ||
        file.type.includes('excel') ||
        file.type === 'text/csv';

      let imageDataUrl: string | undefined;
      let spreadsheetText: string | undefined;

      if (isSpreadsheet) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetDump: string[] = [];
        for (const name of wb.SheetNames.slice(0, 3)) {
          const sheet = wb.Sheets[name];
          const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
          if (csv.trim()) sheetDump.push(`--- HOJA: ${name} ---\n${csv}`);
        }
        spreadsheetText = sheetDump.join('\n\n');
        if (!spreadsheetText.trim()) {
          throw new Error('El archivo Excel/CSV parece estar vacío.');
        }
        setAiDraftPreviewImg(null);
      } else {
        const compressed = await compressImageBlob(file, {
          maxDimension: 1400,
          quality: 0.85,
          preferWebP: false,
        });
        imageDataUrl = compressed.dataUrl;
        setAiDraftPreviewImg(compressed.dataUrl);
      }

      const draft = await parseClientOrderFromFile({
        apiKey,
        sourceLabel: file.name,
        imageDataUrl,
        spreadsheetText,
        boxes: state.boxes,
        eligibleProducts,
        knownClients: knownClients.map((c) => ({ cliente: c.cliente, telefono: c.telefono })),
      });

      // Preserve currently typed client if AI didn't detect one on the paper/Excel
      if (!draft.clienteDetectado && cliente.trim()) {
        draft.clienteDetectado = cliente.trim();
        draft.telefonoDetectado = telefono.trim();
      }

      setAiOrderDraft(draft);
      pushToast({
        type: 'success',
        title: `✨ Lista leída: ${draft.items.length} ítem(s) detectados`,
        detail: 'Elige o confirma el cliente y dale visto bueno para llenar esta venta.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo leer el archivo con IA',
        detail: err instanceof Error ? err.message : 'Intenta con otra imagen o archivo Excel.',
      });
    } finally {
      setAiParsingOrder(false);
    }
  };

  const handleApplyAiOrderDraft = () => {
    if (!aiOrderDraft) return;
    const chosenItems = aiOrderDraft.items.filter((it) => it.selected);
    const matchedIds: string[] = [];
    const nextQtys: Record<string, number> = { ...qtyByProductId };
    const unmatchedTexts: string[] = [];

    for (const it of chosenItems) {
      if (it.productId && eligibleProducts.some((p) => p.id === it.productId)) {
        if (!matchedIds.includes(it.productId)) {
          matchedIds.push(it.productId);
        }
        const prod = eligibleProducts.find((p) => p.id === it.productId);
        const maxQty = Math.max(1, prod?.cantidad ?? 1);
        nextQtys[it.productId] = Math.min(maxQty, Math.max(1, it.cantidad));
      } else {
        unmatchedTexts.push(`${it.textoOrigen}${it.cantidad > 1 ? ` (x${it.cantidad})` : ''}`);
      }
    }

    if (aiOrderDraft.clienteDetectado.trim()) {
      setCliente(aiOrderDraft.clienteDetectado.trim());
    }
    if (aiOrderDraft.telefonoDetectado.trim()) {
      setTelefono(aiOrderDraft.telefonoDetectado.trim());
    }
    if (aiOrderDraft.fechaDetectada) {
      setFecha(aiOrderDraft.fechaDetectada);
      setAbonoFecha(aiOrderDraft.fechaDetectada);
    }
    setEntregado(aiOrderDraft.entregadoDetectado);
    setAbonoMetodo(aiOrderDraft.metodoDetectado);
    setAbonoNota(
      aiOrderDraft.entregadoDetectado ? 'Pago #1 (Inicial)' : 'Seña de reserva'
    );

    const extraNotes = [
      aiOrderDraft.notasDetectadas,
      matchedIds.length > 0 && unmatchedTexts.length > 0
        ? `Sin SKU: ${unmatchedTexts.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join(' • ');
    if (extraNotes) setNotas(extraNotes);

    if (matchedIds.length > 0) {
      setSaleMode('articulos');
      setSelectedIds(matchedIds);
      setQtyByProductId(nextQtys);

      const computedSum = round2(
        matchedIds.reduce((acc, id) => {
          const p = eligibleProducts.find((x) => x.id === id);
          if (!p) return acc;
          const q = nextQtys[id] ?? 1;
          const unitP =
            p.precioVendidoReal > 0 && p.cantidad > 0
              ? p.precioVendidoReal / p.cantidad
              : p.precioFinal;
          return acc + unitP * q;
        }, 0)
      );

      const finalTotal = aiOrderDraft.totalDetectado > 0 ? aiOrderDraft.totalDetectado : computedSum;
      setCustomTotalTouched(aiOrderDraft.totalDetectado > 0);
      setTotalVenta(finalTotal);

      if (aiOrderDraft.abonoDetectado !== null) {
        setAbonoMonto(aiOrderDraft.abonoDetectado);
        setAbonoCustomTouched(true);
      } else {
        setAbonoMonto(finalTotal);
        setAbonoCustomTouched(false);
      }
    } else {
      setSaleMode('lote_libre');
      setLoteDescripcion(
        unmatchedTexts.join(' + ') || aiOrderDraft.resumen || `Lote desde ${aiOrderDraft.sourceLabel}`
      );
      setLoteCantidadAprox(
        Math.max(1, chosenItems.reduce((acc, it) => acc + Math.max(1, it.cantidad), 0))
      );
      setCustomTotalTouched(true);
      const finalTotal = aiOrderDraft.totalDetectado > 0 ? aiOrderDraft.totalDetectado : totalVenta;
      setTotalVenta(finalTotal);
      if (aiOrderDraft.abonoDetectado !== null) {
        setAbonoMonto(aiOrderDraft.abonoDetectado);
        setAbonoCustomTouched(true);
      } else {
        setAbonoMonto(finalTotal);
        setAbonoCustomTouched(false);
      }
    }

    setAiOrderDraft(null);
    pushToast({
      type: 'success',
      title: '✅ Formulario rellenado con visto bueno',
      detail:
        matchedIds.length > 0
          ? `${matchedIds.length} artículo(s) seleccionados para ${aiOrderDraft.clienteDetectado || 'tu cliente'}.`
          : `Lote Libre cargado para ${aiOrderDraft.clienteDetectado || 'tu cliente'}.`,
    });
  };

  const canSubmit =
    saleMode === 'lote_libre'
      ? totalVenta > 0 && loteDescripcion.trim().length > 0
      : selectedProducts.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const mappedItems =
      saleMode === 'lote_libre'
        ? []
        : selectedProducts.map((p) => {
            const sellQty = Math.min(
              Math.max(1, p.cantidad),
              Math.max(1, qtyByProductId[p.id] ?? Math.max(1, p.cantidad))
            );
            const unitPrice =
              p.precioVendidoReal > 0 && p.cantidad > 0
                ? p.precioVendidoReal / p.cantidad
                : p.precioFinal;
            return {
              productId: p.id,
              boxId: p.boxId,
              codigo: p.codigo,
              nombre: p.nombre,
              cantidad: sellQty,
              precioLista: round2(p.precioFinal * sellQty),
              precioAcordado: round2(unitPrice * sellQty),
            };
          });

    const initialPaymentPayload =
      abonoMonto > 0
        ? {
            montoBs: round2(abonoMonto),
            metodo: abonoMetodo,
            nota: abonoNota,
            fecha: abonoFecha || fecha,
            cobradoPor: cobradoPor.trim() || getDefaultCollectorName(),
          }
        : undefined;

    if (appendTargetSaleId && saleMode === 'articulos') {
      appendItemsToExistingSale(appendTargetSaleId, {
        items: mappedItems,
        addedTotalVenta: round2(totalVenta),
        fechaProximoPago: saldoPreview > 0 ? fechaProximoPago : undefined,
        entregado,
        abonoInicial: initialPaymentPayload,
        notas,
      });
      onClose();
      return;
    }

    createSale({
      tipoVenta: saleMode,
      loteNombre: loteNombre.trim() || undefined,
      boxId: saleMode === 'lote_libre' ? loteBoxId || null : selectedProducts[0]?.boxId ?? null,
      loteDescripcion: saleMode === 'lote_libre' ? loteDescripcion.trim() : undefined,
      loteCantidadAprox: saleMode === 'lote_libre' ? loteCantidadAprox : undefined,
      fecha,
      fechaProximoPago: saldoPreview > 0 ? fechaProximoPago : undefined,
      cliente: cliente.trim() || 'Cliente Cochabamba',
      telefono,
      items: mappedItems,
      totalVenta: round2(totalVenta),
      entregado,
      abonoInicial: initialPaymentPayload,
      notas,
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header + Minimalist Mode Switcher */}
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-brand-100 p-2 text-brand-700">
              {saleMode === 'lote_libre' ? (
                <Boxes className="h-5 w-5" />
              ) : (
                <ShoppingBag className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Registrar Venta / Combo o Lote para Cliente
              </h2>
              <p className="text-xs text-slate-500">
                Soporta múltiples pagos parciales (5, 10 o más cuotas) con control de fechas de cobro.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            {/* AI Order Import Button: Photo (handwritten / WhatsApp) OR Excel (.xlsx/.csv) */}
            <label
              title="Subir foto de lista escrita a mano, captura de imagen o archivo Excel (.xlsx/.csv) para cruzar con tu inventario y llenar esta venta con IA"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:from-violet-700 hover:to-indigo-700"
            >
              {aiParsingOrder ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{aiParsingOrder ? 'Leyendo IA...' : 'IA Foto / Excel'}</span>
              <input
                type="file"
                accept="image/*,.xlsx,.xls,.csv"
                disabled={aiParsingOrder}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleAiImportOrderFile(f);
                  e.target.value = '';
                }}
              />
            </label>

            <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setSaleMode('articulos')}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  saleMode === 'articulos'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Lote de Artículos
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleMode('lote_libre');
                  setCustomTotalTouched(true);
                  if (totalVenta === 0) {
                    setTotalVenta(500);
                    setAbonoMonto(100);
                    setAbonoCustomTouched(true);
                  }
                }}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  saleMode === 'lote_libre'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Lote Libre (Sin SKU)
              </button>
            </div>

            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Inline AI Review & Client Selection Pre-Approval Panel */}
        {aiOrderDraft ? (
          <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-violet-600 p-1.5 text-white">
                  <ClipboardCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-violet-950">
                    Cuadro Previo de Visto Bueno — {aiOrderDraft.sourceLabel}
                  </p>
                  <p className="text-[11px] text-violet-800">{aiOrderDraft.resumen}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiOrderDraft(null)}
                className="rounded-lg border border-violet-200 bg-white px-2.5 py-1 text-xs font-semibold text-violet-800 hover:bg-violet-100"
              >
                Volver sin aplicar
              </button>
            </div>

            {/* Step A: Pick or Confirm Client to fill */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                1. Selecciona o confirma el Cliente que llenaremos
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Cliente *
                  </label>
                  <input
                    type="text"
                    value={aiOrderDraft.clienteDetectado}
                    onChange={(e) =>
                      setAiOrderDraft((prev) =>
                        prev ? { ...prev, clienteDetectado: e.target.value } : null
                      )
                    }
                    placeholder="Nombre del cliente..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    WhatsApp / Teléfono
                  </label>
                  <input
                    type="text"
                    value={aiOrderDraft.telefonoDetectado}
                    onChange={(e) =>
                      setAiOrderDraft((prev) =>
                        prev ? { ...prev, telefonoDetectado: e.target.value } : null
                      )
                    }
                    placeholder="Ej. 70712345"
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
              {knownClients.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Clientes registrados:
                  </span>
                  {knownClients.slice(0, 8).map((c) => {
                    const isPicked =
                      aiOrderDraft.clienteDetectado.trim().toLowerCase() ===
                      c.cliente.toLowerCase();
                    return (
                      <button
                        key={c.cliente}
                        type="button"
                        onClick={() =>
                          setAiOrderDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  clienteDetectado: c.cliente,
                                  telefonoDetectado: c.telefono || prev.telefonoDetectado,
                                }
                              : null
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                          isPicked
                            ? 'bg-brand-600 text-white shadow-sm'
                            : 'bg-slate-100 text-slate-700 hover:bg-brand-50 hover:text-brand-700'
                        }`}
                      >
                        <UserCheck className="h-3 w-3" />
                        {c.cliente}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {aiDraftPreviewImg && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
                <img
                  src={aiDraftPreviewImg}
                  alt="Lista cargada"
                  className="mx-auto max-h-44 rounded-lg object-contain"
                />
              </div>
            )}

            {/* Step B: Review matched products against inventory */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  2. Coincidencia de artículos con tu Inventario ({aiOrderDraft.items.length})
                </p>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {aiOrderDraft.items.filter((i) => i.selected && i.productId).length} coinciden con SKU
                </span>
              </div>

              {aiOrderDraft.items.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No se detectaron líneas de productos en este archivo.
                </p>
              ) : (
                <div className="space-y-2">
                  {aiOrderDraft.items.map((it, idx) => {
                    const matchedProd = it.productId
                      ? eligibleProducts.find((p) => p.id === it.productId)
                      : undefined;
                    const photo = matchedProd?.fotoKey
                      ? photos.get(matchedProd.fotoKey)
                      : undefined;
                    const badgeCls = it.productId
                      ? it.confianza === 'alta'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                      : 'bg-slate-200 text-slate-700';

                    return (
                      <div
                        key={`ord-it-${idx}`}
                        className={`flex flex-col gap-2 rounded-xl border p-2.5 lg:flex-row lg:items-center ${
                          !it.selected
                            ? 'border-slate-200 bg-slate-50 opacity-55'
                            : it.productId
                              ? 'border-emerald-200 bg-emerald-50/25'
                              : 'border-amber-200 bg-amber-50/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 lg:w-56 lg:shrink-0">
                          <input
                            type="checkbox"
                            checked={it.selected}
                            onChange={(e) =>
                              setAiOrderDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((row, rIdx) =>
                                        rIdx === idx ? { ...row, selected: e.target.checked } : row
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-800">
                              {it.textoOrigen}
                            </p>
                            <span className={`inline-block rounded-full px-1.5 py-0.5 text-[9px] font-bold ${badgeCls}`}>
                              {it.productId
                                ? it.confianza === 'alta'
                                  ? '✓ Coincide'
                                  : '⚠ Revisar'
                                : 'Sin SKU'}
                            </span>
                          </div>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={it.cantidad}
                            onChange={(e) =>
                              setAiOrderDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((row, rIdx) =>
                                        rIdx === idx
                                          ? {
                                              ...row,
                                              cantidad: Math.max(
                                                1,
                                                Math.round(Number(e.target.value) || 1)
                                              ),
                                            }
                                          : row
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="w-12 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-center text-xs font-bold"
                            title="Cantidad"
                          />
                        </div>

                        <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-400 lg:block" />

                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                            {photo ? (
                              <img
                                src={photo.dataUrl}
                                alt={matchedProd?.nombre}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-300">
                                <ImageIcon className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                          <select
                            value={it.productId ?? ''}
                            onChange={(e) => {
                              const nextId = e.target.value || null;
                              setAiOrderDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      items: prev.items.map((row, rIdx) =>
                                        rIdx === idx
                                          ? {
                                              ...row,
                                              productId: nextId,
                                              confianza: nextId ? 'alta' : 'ninguna',
                                            }
                                          : row
                                      ),
                                    }
                                  : null
                              );
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"
                          >
                            <option value="">— Sin coincidencia SKU (solo texto / Lote Libre) —</option>
                            {eligibleProducts.map((p) => {
                              const bx = boxMap.get(p.boxId)?.codigo ?? '';
                              return (
                                <option key={p.id} value={p.id}>
                                  [{bx}] {p.codigo} — {p.nombre} ({formatBsCompact(p.precioFinal)})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setAiOrderDraft(null)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  onClick={handleApplyAiOrderDraft}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Dar Visto Bueno y Llenar esta Venta
                </button>
              </div>
            </div>
          </div>
        ) : (
        <form
          id="create-sale-form"
          onSubmit={handleSubmit}
          className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12"
        >
          {/* Left Column: Either SKU selector OR Client Lote builder */}
          <div className="flex flex-col border-b border-slate-200 p-5 lg:col-span-5 lg:border-b-0 lg:border-r">
            {saleMode === 'lote_libre' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs text-indigo-950">
                  <p className="font-bold">Modo Lote para Cliente (sin ítem específico)</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-indigo-900/80">
                    Ideal cuando un cliente o revendedor te compra un lote/paquete general y va pagando en varias cuotas (3, 5 o más pagos) con fechas de cobro. Sus abonos y saldos se suman automáticamente a la caja seleccionada.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Caja / Lote de Origen
                  </label>
                  <select
                    value={loteBoxId}
                    onChange={(e) => setLoteBoxId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                  >
                    {state.boxes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.codigo} — {b.nombre}
                      </option>
                    ))}
                    <option value="">General (Sin asignar a caja específica)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Descripción del Lote Vendido *
                  </label>
                  <input
                    type="text"
                    required
                    value={loteDescripcion}
                    onChange={(e) => setLoteDescripcion(e.target.value)}
                    placeholder="Ej. Lote 10 artículos surtidos / Media Caja 02"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cantidad aprox. de piezas (referencial)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    value={loteCantidadAprox}
                    onChange={(e) => setLoteCantidadAprox(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Ítems ({filteredAvailable.length})
                  </span>
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-700">
                    {selectedIds.length} seleccionados
                  </span>
                </div>

                {/* Direct Box Filter inside CreateSaleModal */}
                <div className="mb-2 grid grid-cols-12 gap-1.5">
                  <select
                    aria-label="Filtrar ítems por caja"
                    value={itemBoxFilter}
                    onChange={(e) => setItemBoxFilter(e.target.value)}
                    className="col-span-5 rounded-xl border border-brand-200 bg-brand-50/50 px-2 py-2 text-[11px] font-bold text-brand-900 focus:border-brand-500 focus:outline-none"
                  >
                    <option value="ALL">
                      Todas cajas (
                      {Array.from(boxEligibleCounts.values()).reduce((a, b) => a + b, 0)})
                    </option>
                    {state.boxes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.codigo} ({boxEligibleCounts.get(b.id) ?? 0})
                      </option>
                    ))}
                  </select>

                  <div className="relative col-span-7">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar ítem..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-2.5 text-xs focus:border-brand-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mb-2.5 flex flex-wrap gap-1">
                  {(
                    [
                      ['ALL', 'Disponibles/Activos'],
                      ['Disponible', 'Disponibles'],
                      ['Entregado (Pago Parcial)', 'Pago Parcial'],
                      ['Reservado', 'Reservados'],
                      ['VENDIDO_SIN_CLIENTE', 'Vendidos sin cliente'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setItemStatusFilter(val)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                        itemStatusFilter === val
                          ? val === 'VENDIDO_SIN_CLIENTE'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="max-h-72 flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {filteredAvailable.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                      <Package className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                      No hay ítems disponibles que coincidan.
                    </div>
                  ) : (
                    filteredAvailable.map((p) => {
                      const checked = selectedIds.includes(p.id);
                      const box = boxMap.get(p.boxId);
                      const maxQty = Math.max(1, p.cantidad);
                      const chosenQty = Math.min(maxQty, Math.max(1, qtyByProductId[p.id] ?? maxQty));
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl border p-2.5 transition ${
                            checked
                              ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500/30'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleProduct(p.id)}
                            className="flex w-full items-center justify-between gap-2 text-left"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <div
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                  checked
                                    ? 'border-brand-600 bg-brand-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="h-3.5 w-3.5" />}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-slate-900">
                                  {p.nombre}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  <span className="font-mono font-semibold">{p.codigo}</span> •{' '}
                                  {box?.codigo}
                                  {maxQty > 1 && (
                                    <span className="ml-1 rounded bg-sky-100 px-1 py-0.5 text-[9px] font-bold text-sky-800">
                                      Stock: {maxQty} u.
                                    </span>
                                  )}
                                  {p.estado === 'Entregado (Pago Parcial)' && (
                                    <span className="ml-1 rounded bg-orange-100 px-1 py-0.5 text-[9px] font-bold text-orange-800">
                                      Pago Parcial
                                    </span>
                                  )}
                                  {p.estado === 'Reservado' && (
                                    <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800">
                                      Reservado
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 whitespace-nowrap text-xs font-bold tabular-nums text-slate-800">
                              {formatBsCompact(
                                p.precioVendidoReal > 0 && p.cantidad > 0
                                  ? (p.precioVendidoReal / p.cantidad) * chosenQty
                                  : p.precioFinal * chosenQty
                              )}
                            </span>
                          </button>

                          {checked && maxQty > 1 && (
                            <div className="mt-2 flex items-center justify-between border-t border-brand-200/70 pt-1.5 text-[11px]">
                              <span className="font-semibold text-brand-900">
                                Unidades a vender (de {maxQty}):
                              </span>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={maxQty}
                                  step={1}
                                  value={chosenQty}
                                  onChange={(e) => {
                                    const next = Math.min(
                                      maxQty,
                                      Math.max(1, Math.round(Number(e.target.value) || 1))
                                    );
                                    setCustomTotalTouched(false);
                                    setQtyByProductId((q) => ({ ...q, [p.id]: next }));
                                  }}
                                  className="w-14 rounded-md border border-brand-300 bg-white px-2 py-0.5 text-center font-bold text-brand-900"
                                />
                                {chosenQty < maxQty && (
                                  <span className="text-[10px] font-semibold text-emerald-700">
                                    (quedan {maxQty - chosenQty} en stock)
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right Column: Client, Dates, Total & Payment #1 */}
          <div className="flex flex-col justify-between space-y-4 p-5 lg:col-span-7">
            <div className="space-y-3.5">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Cliente, Fechas de Control y Pago #1
              </span>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="relative">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    value={cliente}
                    onFocus={() => setShowClientSuggestions(true)}
                    onBlur={() => window.setTimeout(() => setShowClientSuggestions(false), 160)}
                    onChange={(e) => {
                      setCliente(e.target.value);
                      setShowClientSuggestions(true);
                    }}
                    placeholder="Escribe o elige cliente frecuente..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                  {showClientSuggestions && matchingClients.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                      <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Clientes registrados (1 clic rellena WhatsApp)
                      </p>
                      {matchingClients.map((c) => (
                        <button
                          key={c.cliente}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setCliente(c.cliente);
                            if (c.telefono) setTelefono(c.telefono);
                            setShowClientSuggestions(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-brand-50"
                        >
                          <span className="truncate font-semibold text-slate-800">
                            <UserCheck className="mr-1 inline h-3 w-3 text-brand-600" />
                            {c.cliente}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {c.telefono || `${c.compras} compra(s)`}
                            {c.deuda > 0 ? ` • Debe ${formatBsCompact(c.deuda)}` : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {matchedExistingClient && matchedExistingClient.deuda > 0 && (
                    <p className="mt-1 flex items-center gap-1 text-[10px] font-bold text-amber-700">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      Este cliente ya tiene {formatBs(matchedExistingClient.deuda)} por cobrar en otra venta.
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    WhatsApp / Teléfono
                  </label>
                  <input
                    type="text"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="Ej. 70712345"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Agrupación / Lote del Cliente (Crear Lote 1 / Lote 2 o sumar a uno existente) */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-950">
                    <Boxes className="h-3.5 w-3.5 text-amber-700" />
                    Lote / Agrupación del Cliente
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {['', 'Lote 1', 'Lote 2', 'Lote 3'].map((preset) => {
                      const active = !appendTargetSaleId && loteNombre === preset;
                      return (
                        <button
                          key={preset || 'none'}
                          type="button"
                          onClick={() => {
                            setAppendTargetSaleId('');
                            setLoteNombre(preset);
                          }}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                            active
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'bg-white text-slate-600 ring-1 ring-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          {preset || 'Sin lote'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {saleMode === 'articulos' && existingClientSales.length > 0 && (
                  <div className="mt-2">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-amber-900">
                      O sumar directo a un lote existente de {cliente.trim()}:
                    </label>
                    <select
                      value={appendTargetSaleId}
                      onChange={(e) => {
                        setAppendTargetSaleId(e.target.value);
                        if (e.target.value) setLoteNombre('');
                      }}
                      className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                    >
                      <option value="">➕ Crear nueva venta / nuevo lote</option>
                      {existingClientSales.map((s) => (
                        <option key={s.id} value={s.id}>
                          📦 Sumar a {s.loteNombre ? `${s.loteNombre} (${s.id})` : s.id} • Total{' '}
                          {formatBsCompact(s.totalVenta)} • Saldo {formatBsCompact(s.saldoPendiente)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Fecha Venta / Entrega
                  </label>
                  <input
                    type="date"
                    required
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-amber-800">
                    <Calendar className="h-3 w-3" /> Próx. Fecha Pago
                  </label>
                  <input
                    type="date"
                    value={fechaProximoPago}
                    onChange={(e) => setFechaProximoPago(e.target.value)}
                    className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2 text-xs font-semibold text-amber-950"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-brand-800">
                    Precio Final Vendido (Bs) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={totalVenta}
                    onChange={(e) => {
                      const nextTotal = Number(e.target.value);
                      setCustomTotalTouched(true);
                      setTotalVenta(nextTotal);
                      if (!abonoCustomTouched) {
                        setAbonoMonto(round2(Math.max(0, nextTotal)));
                      }
                    }}
                    className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-bold text-brand-900"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    ¿Ya entregado al cliente?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Si desmarcas esta casilla queda como <strong>Reservado</strong> y el monto abajo se registra como <strong>Seña / Adelanto de Reserva</strong>.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={entregado}
                  onChange={(e) => {
                    const nextEntregado = e.target.checked;
                    setEntregado(nextEntregado);
                    setAbonoNota(nextEntregado ? 'Pago #1 (Inicial)' : 'Seña de reserva');
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
              </label>

              {/* Initial Payment or Reservation Deposit (Seña) */}
              <div
                className={`space-y-2.5 rounded-xl border p-3.5 ${
                  entregado
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-amber-200 bg-amber-50/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`text-xs font-bold ${
                      entregado ? 'text-emerald-900' : 'text-amber-950'
                    }`}
                  >
                    {entregado
                      ? 'Pago #1 / Abono Inicial (luego puedes sumar 5 o más pagos)'
                      : 'Seña / Adelanto de Reserva (Bs 0 si reservó sin seña)'}
                  </span>
                  <div className="flex gap-1">
                    {(
                      [
                        { label: 'Sin seña', target: 0, isFull: false },
                        { label: '20%', target: round2(totalVenta / 5), isFull: false },
                        { label: '50%', target: round2(totalVenta / 2), isFull: false },
                        { label: '100%', target: round2(totalVenta), isFull: true },
                      ] as const
                    ).map((preset) => {
                      const isActive =
                        preset.label === 'Sin seña'
                          ? abonoMonto <= 0.009
                          : totalVenta > 0 && Math.abs(abonoMonto - preset.target) <= 0.05;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setAbonoMonto(preset.target);
                            setAbonoCustomTouched(!preset.isFull);
                          }}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                            isActive
                              ? preset.isFull
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'bg-slate-900 text-white shadow-sm'
                              : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {entregado ? 'Monto (Bs)' : 'Seña (Bs)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={abonoMonto}
                      onChange={(e) => {
                        setAbonoCustomTouched(true);
                        setAbonoMonto(Number(e.target.value));
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-bold text-emerald-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Fecha
                    </label>
                    <input
                      type="date"
                      value={abonoFecha}
                      onChange={(e) => setAbonoFecha(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Método
                    </label>
                    <select
                      value={abonoMetodo}
                      onChange={(e) => setAbonoMetodo(e.target.value as PaymentMethod)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold"
                    >
                      <option value="QR">QR</option>
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transf.</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Cobrado por
                    </label>
                    <input
                      type="text"
                      value={cobradoPor}
                      onChange={(e) => setCobradoPor(e.target.value)}
                      placeholder="Ej. Roberto"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                    />
                  </div>
                </div>
                {collectorChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="text-[10px] font-semibold text-slate-400">Cobrador rápido:</span>
                    {collectorChips.map((chip) => {
                      const active = cobradoPor.trim().toLowerCase() === chip.toLowerCase();
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setCobradoPor(chip)}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                            active
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-indigo-50'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notas</label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej. Paga en 5 cuotas semanales cada viernes"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>
        </form>
        )}

        {/* Sticky Footer: always reachable on mobile & desktop without scrolling past items */}
        <div className="shrink-0 space-y-2.5 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs text-white">
            <div>
              <span className="text-slate-400">Saldo:</span>{' '}
              <strong className={saldoPreview > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                {formatBs(saldoPreview)}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">Estado:</span>{' '}
              <strong className="text-sky-300">{resultingStatus}</strong>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="create-sale-form"
              disabled={!canSubmit}
              className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 sm:px-5 sm:text-sm ${
                saleMode === 'lote_libre'
                  ? 'bg-indigo-600 hover:bg-indigo-700'
                  : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {appendTargetSaleId
                ? `Sumar a Lote Existente (+${selectedProducts.length})`
                : saleMode === 'lote_libre'
                  ? 'Registrar Lote para Cliente'
                  : `Registrar Venta (${selectedProducts.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
