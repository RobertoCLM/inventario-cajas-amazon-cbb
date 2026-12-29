import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Boxes,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  CreditCard,
  Edit3,
  MessageCircle,
  NotebookPen,
  Plus,
  QrCode,
  Receipt,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PaymentMethod, PaymentRecord, Sale, SalePaymentStatus } from '../../types/inventory';
import { formatBs, formatBsCompact, round2 } from '../../utils/businessRules';
import { AddPaymentModal } from './AddPaymentModal';
import { EditSaleModal } from './EditSaleModal';
import { ReceiptModal } from './ReceiptModal';
import { PaymentQrModal } from './PaymentQrModal';
import { PaymentQrReceiptModal } from './PaymentQrReceiptModal';

interface SalesViewProps {
  onOpenNewSale: (clientPrefill?: { cliente: string; telefono: string }) => void;
  onOpenHandwrittenSales: () => void;
}

const PAY_STATUS_BADGE: Record<SalePaymentStatus, string> = {
  'Pagado 100%': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Pago Parcial': 'bg-amber-100 text-amber-800 border-amber-200',
  'Sin Abonos': 'bg-rose-100 text-rose-800 border-rose-200',
};

function getDueBadge(fechaProximoPago: string | undefined, saldoPendiente: number) {
  if (!fechaProximoPago || saldoPendiente <= 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (fechaProximoPago < today) {
    return {
      label: `Vencido (${fechaProximoPago})`,
      className: 'bg-rose-100 text-rose-800 ring-1 ring-rose-200',
    };
  }
  if (fechaProximoPago === today) {
    return {
      label: `Cobrar HOY (${fechaProximoPago})`,
      className: 'bg-amber-100 text-amber-900 ring-1 ring-amber-300',
    };
  }
  return {
    label: `Próx. pago: ${fechaProximoPago}`,
    className: 'bg-slate-100 text-slate-600',
  };
}

function buildWhatsAppReminderUrl(sale: Sale): string {
  const cleanDigits = sale.telefono.replace(/\D/g, '');
  const phonePrefix =
    cleanDigits.length === 8
      ? `591${cleanDigits}`
      : cleanDigits.length > 8
        ? cleanDigits
        : '';
  const desc =
    sale.tipoVenta === 'lote_libre' || sale.items.length === 0
      ? sale.loteDescripcion || 'tu lote'
      : sale.items.map((i) => i.nombre).join(', ');
  const msg = `Hola ${sale.cliente}, ¿cómo estás? Te escribo amablemente para recordarte el saldo pendiente de ${formatBs(sale.saldoPendiente)} correspondiente a ${desc} (Total: ${formatBs(sale.totalVenta)}, Pagado hasta hoy: ${formatBs(sale.totalPagado)}).${sale.fechaProximoPago ? ` Fecha acordada: ${sale.fechaProximoPago}.` : ''} Cuando gustes puedes pasármelo por QR o efectivo. ¡Muchas gracias!`;
  return `https://wa.me/${phonePrefix}?text=${encodeURIComponent(msg)}`;
}

const CLIENT_AVATAR_PALETTES = [
  'bg-indigo-100 text-indigo-800 ring-indigo-200',
  'bg-emerald-100 text-emerald-800 ring-emerald-200',
  'bg-amber-100 text-amber-900 ring-amber-200',
  'bg-rose-100 text-rose-800 ring-rose-200',
  'bg-sky-100 text-sky-800 ring-sky-200',
  'bg-violet-100 text-violet-800 ring-violet-200',
] as const;

function getClientAvatarStyle(name: string): { initials: string; cls: string } {
  const clean = (name || '?').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  const cls = CLIENT_AVATAR_PALETTES[Math.abs(hash) % CLIENT_AVATAR_PALETTES.length];
  return { initials: initials || '?', cls };
}

const SALES_VIEW_MEM_KEY = 'amazon_cbb_sales_view_v1';

type SalesSortMode =
  | 'cliente_az'
  | 'fecha_desc'
  | 'fecha_asc'
  | 'compra_desc'
  | 'compra_asc';

const VALID_SALES_SORTS: readonly SalesSortMode[] = [
  'cliente_az',
  'fecha_desc',
  'fecha_asc',
  'compra_desc',
  'compra_asc',
];

export const SalesView: React.FC<SalesViewProps> = ({
  onOpenNewSale,
  onOpenHandwrittenSales,
}) => {
  const {
    state,
    selectedBoxId,
    setSelectedBoxId,
    toggleSaleDelivered,
    updatePaymentInSale,
    deletePaymentFromSale,
    deleteSale,
    unlinkProductFromSale,
    updateSaleTotal,
    updateSaleItemPrice,
    updateSaleLoteName,
    mergeSalesIntoLote,
    syncOrphanStockBuyersToSales,
    saveClient,
    deleteClient,
  } = useInventory();

  const orphanStockBuyersCount = useMemo(
    () =>
      state.products.filter(
        (p) =>
          !p.ventaId &&
          Boolean(p.compradorNombre?.trim()) &&
          (p.estado === 'Vendido (100% pagado)' ||
            p.estado === 'Entregado (Pago Parcial)' ||
            p.estado === 'Reservado')
      ).length,
    [state.products]
  );

  const [selectedSaleIds, setSelectedSaleIds] = useState<string[]>([]);
  const [editingTotalSaleId, setEditingTotalSaleId] = useState<string | null>(null);
  const [draftTotalBs, setDraftTotalBs] = useState<number>(0);
  const [editingItemPrice, setEditingItemPrice] = useState<{
    saleId: string;
    productId: string;
    draft: string;
  } | null>(null);
  const [loteFilter, setLoteFilter] = useState<string>('ALL');

  // Merge multiple sales into 1 Lote / Combo modal state
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeLoteNombre, setMergeLoteNombre] = useState('Lote 1');
  const [mergeCliente, setMergeCliente] = useState('');
  const [mergeTelefono, setMergeTelefono] = useState('');
  const [mergeTotalBs, setMergeTotalBs] = useState(0);
  const [mergeNextDue, setMergeNextDue] = useState('');
  const [mergeEntregado, setMergeEntregado] = useState(true);
  const [mergeNotas, setMergeNotas] = useState('');

  const commitItemPriceEdit = (saleId: string, productId: string, currentPrice: number) => {
    if (
      !editingItemPrice ||
      editingItemPrice.saleId !== saleId ||
      editingItemPrice.productId !== productId
    ) {
      return;
    }
    const parsed = round2(Math.max(0, Number(editingItemPrice.draft.replace(',', '.')) || 0));
    setEditingItemPrice(null);
    if (parsed !== currentPrice) {
      updateSaleItemPrice(saleId, productId, parsed);
    }
  };

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);
  const productBoxById = useMemo(
    () => new Map(state.products.map((p) => [p.id, p.boxId])),
    [state.products]
  );
  const getItemBoxId = (it: Sale['items'][number]) =>
    productBoxById.get(it.productId) ?? it.boxId;

  const handleQuickRemoveItem = (sale: Sale, it: Sale['items'][number]) => {
    const isLastItem = sale.items.length === 1 && sale.tipoVenta !== 'lote_libre';
    const message = isLastItem
      ? `¿Quitar "${it.nombre}" (${it.codigo}) de ${sale.id}?\n\nComo es el único ítem, la venta ${sale.id} se eliminará y el producto volverá a "Disponible".`
      : `¿Quitar "${it.nombre}" (${it.codigo}) de ${sale.id}?\n\nSe descontarán ${formatBsCompact(it.precioAcordado)} del total y el producto volverá a "Disponible".`;
    if (!window.confirm(message)) return;
    unlinkProductFromSale(it.productId);
  };

  // Shared, readable list of items inside a sale: code badge + final price on the first line,
  // full product name wrapped (up to 2 lines) underneath so prices NEVER overlap the text.
  // When filtered by a specific box, ONLY shows items belonging to that box!
  const renderSaleItems = (sale: Sale) => {
    const visibleItems =
      selectedBoxId === 'ALL'
        ? sale.items
        : sale.items.filter((it) => getItemBoxId(it) === selectedBoxId);
    const isMixedFiltered =
      selectedBoxId !== 'ALL' && visibleItems.length < sale.items.length;

    return (
      <div className="w-full min-w-0">
        {isMixedFiltered && (
          <div className="mb-1.5 inline-flex flex-wrap items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200/80">
            Solo {visibleItems.length} ítem(s) de{' '}
            {boxMap.get(selectedBoxId)?.codigo ?? 'esta caja'} (combo mixto de{' '}
            {sale.items.length} en total)
          </div>
        )}
        <ul className="flex w-full min-w-0 flex-col gap-1.5">
          {visibleItems.map((it) => {
            const isEditingChipPrice =
              editingItemPrice?.saleId === sale.id && editingItemPrice?.productId === it.productId;
            return (
              <li
                key={it.productId}
                className="min-w-0 rounded-xl bg-white/85 px-2.5 py-2 ring-1 ring-slate-200/80"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-white">
                      {it.codigo}
                    </span>
                    {it.cantidad > 1 && (
                      <span className="shrink-0 rounded bg-sky-100 px-1 py-0.5 text-[10px] font-bold text-sky-800">
                        x{it.cantidad}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isEditingChipPrice ? (
                      <input
                        type="number"
                        min={0}
                        step="any"
                        autoFocus
                        value={editingItemPrice.draft}
                        onChange={(e) =>
                          setEditingItemPrice((curr) =>
                            curr ? { ...curr, draft: e.target.value } : null
                          )
                        }
                        onBlur={() => commitItemPriceEdit(sale.id, it.productId, it.precioAcordado)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitItemPriceEdit(sale.id, it.productId, it.precioAcordado);
                          } else if (e.key === 'Escape') {
                            setEditingItemPrice(null);
                          }
                        }}
                        onFocus={(e) => e.target.select()}
                        className="w-20 shrink-0 rounded-md border border-emerald-400 bg-white px-1.5 py-0.5 text-right text-xs font-extrabold text-emerald-800 focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingItemPrice({
                            saleId: sale.id,
                            productId: it.productId,
                            draft: String(it.precioAcordado),
                          })
                        }
                        title="Toca para editar el monto final vendido de este producto"
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-extrabold tabular-nums text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                      >
                        <span>{formatBsCompact(it.precioAcordado)}</span>
                        <Edit3 className="h-3 w-3 text-emerald-600" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleQuickRemoveItem(sale, it)}
                      title={`Quitar ${it.codigo} de ${sale.id}`}
                      aria-label={`Quitar ${it.codigo} de ${sale.id}`}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 ring-1 ring-rose-200/80 transition hover:bg-rose-100 hover:text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p
                  className="mt-1 line-clamp-2 break-words text-[12px] font-semibold leading-snug text-slate-800"
                  title={it.nombre}
                >
                  {it.nombre}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const toggleSelectSale = (saleId: string) => {
    setSelectedSaleIds((prev) =>
      prev.includes(saleId) ? prev.filter((id) => id !== saleId) : [...prev, saleId]
    );
  };

  const openMergeModalForIds = (ids: string[]) => {
    const targets = state.sales.filter((s) => ids.includes(s.id));
    if (targets.length < 2) return;
    setSelectedSaleIds(targets.map((s) => s.id));
    const targetClient = targets[0].cliente || '';
    const remainingLots = state.sales
      .filter(
        (s) =>
          !ids.includes(s.id) &&
          s.cliente.trim().toLowerCase() === targetClient.trim().toLowerCase()
      )
      .map((s) => s.loteNombre || '');
    let maxNum = 0;
    for (const ln of remainingLots) {
      const m = ln.match(/lote\s*(\d+)/i);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    const existingLabel = targets.find((s) => s.loteNombre)?.loteNombre;
    setMergeLoteNombre(existingLabel || `Lote ${maxNum + 1}`);
    setMergeCliente(targetClient);
    setMergeTelefono(targets.find((s) => s.telefono)?.telefono || '');
    setMergeTotalBs(round2(targets.reduce((acc, s) => acc + s.totalVenta, 0)));
    setMergeNextDue(targets.find((s) => s.fechaProximoPago)?.fechaProximoPago || '');
    setMergeEntregado(targets.some((s) => s.entregado));
    setMergeNotas('');
    setMergeModalOpen(true);
  };

  const selectedSalesForMerge = useMemo(
    () => state.sales.filter((s) => selectedSaleIds.includes(s.id)),
    [selectedSaleIds, state.sales]
  );

  const selectedMergeTotals = useMemo(() => {
    const sumTotal = round2(selectedSalesForMerge.reduce((acc, s) => acc + s.totalVenta, 0));
    const sumPaid = round2(selectedSalesForMerge.reduce((acc, s) => acc + s.totalPagado, 0));
    const itemsCount = selectedSalesForMerge.reduce(
      (acc, s) => acc + (s.items.length > 0 ? s.items.length : s.loteCantidadAprox ?? 1),
      0
    );
    const abonosCount = selectedSalesForMerge.reduce((acc, s) => acc + s.abonos.length, 0);
    return { sumTotal, sumPaid, itemsCount, abonosCount };
  }, [selectedSalesForMerge]);

  const [newClientFormOpen, setNewClientFormOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [clientDraftName, setClientDraftName] = useState('');
  const [clientDraftPhone, setClientDraftPhone] = useState('');
  const [clientDraftNotes, setClientDraftNotes] = useState('');

  const [subTab, setSubTab] = useState<'operaciones' | 'clientes' | 'arqueo'>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SALES_VIEW_MEM_KEY) || '{}') as {
        subTab?: string;
      };
      if (
        saved.subTab === 'operaciones' ||
        saved.subTab === 'clientes' ||
        saved.subTab === 'arqueo'
      ) {
        return saved.subTab;
      }
    } catch {
      // ignore
    }
    return 'operaciones';
  });
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | SalePaymentStatus>('ALL');
  const [clientFilter, setClientFilter] = useState<string | null>(null);
  const [salesSort, setSalesSort] = useState<SalesSortMode>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SALES_VIEW_MEM_KEY) || '{}') as {
        salesSort?: string;
      };
      if (saved.salesSort && (VALID_SALES_SORTS as readonly string[]).includes(saved.salesSort)) {
        return saved.salesSort as SalesSortMode;
      }
    } catch {
      // ignore
    }
    return 'cliente_az';
  });
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SALES_VIEW_MEM_KEY) || '{}') as {
        expandedSaleId?: string | null;
      };
      return saved.expandedSaleId ?? null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SALES_VIEW_MEM_KEY,
        JSON.stringify({ subTab, expandedSaleId, salesSort })
      );
    } catch {
      // ignore
    }
  }, [expandedSaleId, salesSort, subTab]);
  const [paymentTargetSale, setPaymentTargetSale] = useState<Sale | null>(null);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrReceiptTarget, setQrReceiptTarget] = useState<{
    sale: Sale;
    payment: PaymentRecord & { numero: number };
  } | null>(null);
  const [editingPaymentKey, setEditingPaymentKey] = useState<{
    saleId: string;
    paymentId: string;
  } | null>(null);
  const [editPayDraft, setEditPayDraft] = useState<{
    fecha: string;
    metodo: PaymentMethod;
    nota: string;
    montoBs: number;
  }>({
    fecha: '',
    metodo: 'QR',
    nota: '',
    montoBs: 0,
  });

  const startEditingPayment = (saleId: string, ab: PaymentRecord) => {
    setEditingPaymentKey({ saleId, paymentId: ab.id });
    setEditPayDraft({
      fecha: ab.fecha,
      metodo: ab.metodo,
      nota: ab.nota,
      montoBs: ab.montoBs,
    });
  };

  const saveEditingPayment = () => {
    if (!editingPaymentKey) return;
    if (editPayDraft.montoBs <= 0) return;
    updatePaymentInSale(editingPaymentKey.saleId, editingPaymentKey.paymentId, editPayDraft);
    setEditingPaymentKey(null);
  };

  // Distinct clients & Lotes (Lote 1, Lote 2...) available for quick filtering in Ventas
  const saleClientsList = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of state.sales) {
      const name = s.cliente.trim();
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), name);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [state.sales]);

  const availableLotesForFilter = useMemo(() => {
    const counts = new Map<string, number>();
    let sinLoteCount = 0;
    for (const s of state.sales) {
      if (clientFilter && s.cliente.trim().toLowerCase() !== clientFilter.toLowerCase()) {
        continue;
      }
      const ln = s.loteNombre?.trim();
      if (ln) {
        counts.set(ln, (counts.get(ln) ?? 0) + 1);
      } else {
        sinLoteCount += 1;
      }
    }
    const sorted = Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'es', { numeric: true })
    );
    return { lots: sorted, sinLoteCount };
  }, [clientFilter, state.sales]);

  useEffect(() => {
    if (loteFilter === 'ALL' || loteFilter === 'SIN_LOTE') return;
    const stillExists = availableLotesForFilter.lots.some(([name]) => name === loteFilter);
    if (!stillExists) setLoteFilter('ALL');
  }, [availableLotesForFilter, loteFilter]);

  const filteredSales = useMemo(() => {
    const filtered = state.sales.filter((s) => {
      if (selectedBoxId !== 'ALL') {
        const matchesItemBox = s.items.some((i) => getItemBoxId(i) === selectedBoxId);
        const matchesLoteBox = s.items.length === 0 && s.boxId === selectedBoxId;
        if (!matchesItemBox && !matchesLoteBox) return false;
      }
      if (paymentFilter !== 'ALL' && s.estadoPago !== paymentFilter) return false;
      if (clientFilter && s.cliente.trim().toLowerCase() !== clientFilter.toLowerCase()) {
        return false;
      }
      if (loteFilter === 'SIN_LOTE' && s.loteNombre?.trim()) return false;
      if (
        loteFilter !== 'ALL' &&
        loteFilter !== 'SIN_LOTE' &&
        (s.loteNombre?.trim() || '') !== loteFilter
      ) {
        return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      switch (salesSort) {
        case 'fecha_desc':
          return b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id, 'es', { numeric: true });
        case 'fecha_asc':
          return a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id, 'es', { numeric: true });
        case 'compra_desc':
          return (
            b.totalVenta - a.totalVenta ||
            a.cliente.trim().localeCompare(b.cliente.trim(), 'es', { sensitivity: 'base' }) ||
            a.id.localeCompare(b.id, 'es', { numeric: true })
          );
        case 'compra_asc':
          return (
            a.totalVenta - b.totalVenta ||
            a.cliente.trim().localeCompare(b.cliente.trim(), 'es', { sensitivity: 'base' }) ||
            a.id.localeCompare(b.id, 'es', { numeric: true })
          );
        case 'cliente_az':
        default: {
          const cliCmp = a.cliente
            .trim()
            .localeCompare(b.cliente.trim(), 'es', { sensitivity: 'base' });
          if (cliCmp !== 0) return cliCmp;
          const lotA = (a.loteNombre || '').trim();
          const lotB = (b.loteNombre || '').trim();
          if (lotA && !lotB) return -1;
          if (!lotA && lotB) return 1;
          const lotCmp = lotA.localeCompare(lotB, 'es', { sensitivity: 'base', numeric: true });
          if (lotCmp !== 0) return lotCmp;
          return a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id, 'es', { numeric: true });
        }
      }
    });
  }, [clientFilter, loteFilter, paymentFilter, productBoxById, salesSort, selectedBoxId, state.sales]);

  const clientSummaryInFiltered = useMemo(() => {
    const map = new Map<
      string,
      { nombre: string; count: number; totalVenta: number; saldoPendiente: number }
    >();
    for (const s of filteredSales) {
      const cleanName = s.cliente.trim() || 'Sin nombre';
      const key = cleanName.toLowerCase();
      const entry = map.get(key) ?? {
        nombre: cleanName,
        count: 0,
        totalVenta: 0,
        saldoPendiente: 0,
      };
      entry.count += 1;
      entry.totalVenta = round2(entry.totalVenta + s.totalVenta);
      entry.saldoPendiente = round2(entry.saldoPendiente + s.saldoPendiente);
      map.set(key, entry);
    }
    return map;
  }, [filteredSales]);

  const metrics = useMemo(() => {
    let totalVendido = 0;
    let totalPagado = 0;
    let saldoPendiente = 0;

    for (const s of filteredSales) {
      if (selectedBoxId === 'ALL' || s.items.length === 0) {
        totalVendido += s.totalVenta;
        totalPagado += s.totalPagado;
        saldoPendiente += s.saldoPendiente;
        continue;
      }
      const boxItems = s.items.filter((i) => getItemBoxId(i) === selectedBoxId);
      if (boxItems.length === s.items.length) {
        totalVendido += s.totalVenta;
        totalPagado += s.totalPagado;
        saldoPendiente += s.saldoPendiente;
      } else {
        const allItemsSum = round2(
          s.items.reduce((acc, i) => acc + Math.max(0, i.precioAcordado), 0)
        );
        const boxItemsSum = round2(
          boxItems.reduce((acc, i) => acc + Math.max(0, i.precioAcordado), 0)
        );
        const boxShare =
          allItemsSum > 0 ? round2((boxItemsSum / allItemsSum) * s.totalVenta) : 0;
        const paidRatio =
          s.totalVenta > 0 ? Math.min(1, s.totalPagado / s.totalVenta) : 0;
        const boxPaid = round2(boxShare * paidRatio);
        const boxSaldo = round2(Math.max(0, boxShare - boxPaid));
        totalVendido += boxShare;
        totalPagado += boxPaid;
        saldoPendiente += boxSaldo;
      }
    }

    const uniqueDebtors = new Set(
      filteredSales
        .filter((s) => s.saldoPendiente > 0)
        .map((s) => s.cliente.trim().toLowerCase() || s.id)
    ).size;
    return {
      totalVendido: round2(totalVendido),
      totalPagado: round2(totalPagado),
      saldoPendiente: round2(saldoPendiente),
      uniqueDebtors,
    };
  }, [filteredSales, productBoxById, selectedBoxId]);

  // Mini-CRM Clients Aggregation (combines persistent directory + sales + direct product buyers)
  const clientProfiles = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const map = new Map<
      string,
      {
        key: string;
        directoryId?: string;
        nombre: string;
        telefono: string;
        notas?: string;
        comprasCount: number;
        totalComprado: number;
        totalPagado: number;
        deudaActual: number;
        tieneAtraso: boolean;
        ultimaFecha: string;
        sales: Sale[];
      }
    >();

    // 1. Seed all independently registered clients from state.clients
    for (const c of state.clients ?? []) {
      const cleanName = c.nombre.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      map.set(key, {
        key,
        directoryId: c.id,
        nombre: cleanName,
        telefono: c.telefono || '',
        notas: c.notas,
        comprasCount: 0,
        totalComprado: 0,
        totalPagado: 0,
        deudaActual: 0,
        tieneAtraso: false,
        ultimaFecha: c.updatedAt ? c.updatedAt.slice(0, 10) : '',
        sales: [],
      });
    }

    // 2. Merge sales data into matching client profiles (or add if not yet in directory)
    for (const s of state.sales) {
      const cleanName = s.cliente.trim() || 'Sin nombre';
      const key = cleanName.toLowerCase();
      const existing = map.get(key) ?? {
        key,
        nombre: cleanName,
        telefono: s.telefono || '',
        comprasCount: 0,
        totalComprado: 0,
        totalPagado: 0,
        deudaActual: 0,
        tieneAtraso: false,
        ultimaFecha: s.fecha,
        sales: [],
      };
      existing.comprasCount += 1;
      existing.totalComprado = round2(existing.totalComprado + s.totalVenta);
      existing.totalPagado = round2(existing.totalPagado + s.totalPagado);
      existing.deudaActual = round2(existing.deudaActual + s.saldoPendiente);
      if (s.telefono && !existing.telefono) existing.telefono = s.telefono;
      if (!existing.ultimaFecha || s.fecha > existing.ultimaFecha) existing.ultimaFecha = s.fecha;
      if (s.saldoPendiente > 0 && s.fechaProximoPago && s.fechaProximoPago < today) {
        existing.tieneAtraso = true;
      }
      existing.sales.push(s);
      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => {
      switch (salesSort) {
        case 'fecha_desc':
          return (
            (b.ultimaFecha || '').localeCompare(a.ultimaFecha || '') ||
            a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
          );
        case 'fecha_asc':
          return (
            (a.ultimaFecha || '9999-99-99').localeCompare(b.ultimaFecha || '9999-99-99') ||
            a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
          );
        case 'compra_desc':
          return (
            b.totalComprado - a.totalComprado ||
            b.deudaActual - a.deudaActual ||
            a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
          );
        case 'compra_asc':
          return (
            a.totalComprado - b.totalComprado ||
            a.deudaActual - b.deudaActual ||
            a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
          );
        case 'cliente_az':
        default:
          return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
      }
    });
  }, [salesSort, state.clients, state.sales]);

  // Cash Reconciliation (Arqueo de Caja by Collector x Payment Method)
  const arqueo = useMemo(() => {
    const byMethod: Record<PaymentMethod, number> = {
      Efectivo: 0,
      QR: 0,
      Transferencia: 0,
    };
    const byCollector = new Map<
      string,
      {
        usuario: string;
        Efectivo: number;
        QR: number;
        Transferencia: number;
        total: number;
        pagosCount: number;
      }
    >();

    for (const s of state.sales) {
      for (const ab of s.abonos) {
        const rawWho = ab.cobradoPor?.trim() || 'Principal';
        const key = rawWho.toLowerCase();
        byMethod[ab.metodo] = round2((byMethod[ab.metodo] ?? 0) + ab.montoBs);
        const row = byCollector.get(key) ?? {
          usuario: rawWho.charAt(0).toUpperCase() + rawWho.slice(1),
          Efectivo: 0,
          QR: 0,
          Transferencia: 0,
          total: 0,
          pagosCount: 0,
        };
        row[ab.metodo] = round2(row[ab.metodo] + ab.montoBs);
        row.total = round2(row.total + ab.montoBs);
        row.pagosCount += 1;
        byCollector.set(key, row);
      }
    }

    return {
      byMethod,
      totalGeneral: round2(byMethod.Efectivo + byMethod.QR + byMethod.Transferencia),
      collectors: Array.from(byCollector.values()).sort((a, b) => b.total - a.total),
    };
  }, [state.sales]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="mac-glass flex flex-col justify-between gap-3 rounded-2xl p-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Ventas, Combos y Lotes para Clientes (Cobros Parciales)
          </h1>
          <p className="text-xs text-slate-500">
            Controla ventas por ítem o <strong>Lotes para Cliente sin SKU específico</strong> con múltiples pagos (5 o más cuotas), fechas de pago y alertas de cobro.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onOpenHandwrittenSales}
            title="Sube foto de tu lista de ventas escrita a mano en papel y revísala con IA antes de guardar"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800 hover:bg-violet-100"
          >
            <NotebookPen className="h-4 w-4" />
            Hoja de Ventas IA
          </button>
          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <QrCode className="h-4 w-4" />
            Mi QR de Cobro
          </button>
          <button
            onClick={() => onOpenNewSale()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            Nueva Venta / Lote
          </button>
        </div>
      </div>

      {/* Sub-view Switcher: Operaciones | Clientes (CRM) | Arqueo de Caja */}
      <div className="mac-segment inline-flex max-w-full items-center overflow-x-auto rounded-2xl p-1">
        {(
          [
            ['operaciones', `Operaciones (${state.sales.length})`],
            ['clientes', `Clientes (${clientProfiles.length})`],
            ['arqueo', 'Arqueo de Caja'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition sm:px-3 sm:text-xs ${
              subTab === id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Box-filter visibility banner so filtering by another box never hides CAJA-01 sales silently */}
      {subTab === 'operaciones' && selectedBoxId !== 'ALL' && state.sales.length > filteredSales.length && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/85 px-4 py-2.5 text-xs text-amber-950 shadow-sm">
          <span>
            Filtrado por <strong>{boxMap.get(selectedBoxId)?.codigo ?? selectedBoxId}</strong>: mostrando{' '}
            <strong>{filteredSales.length}</strong> de <strong>{state.sales.length}</strong> operaciones (
            <strong>{state.sales.length - filteredSales.length}</strong> en otras cajas).
          </span>
          <button
            type="button"
            onClick={() => setSelectedBoxId('ALL')}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-700"
          >
            Ver todas las cajas
          </button>
        </div>
      )}

      {/* KPI Strip — compact 3-col on mobile so sales appear above the fold */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="mac-tile min-w-0 rounded-2xl p-2.5 sm:p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 sm:text-xs">
            <span className="truncate">Total Ventas</span>
            <span className="mac-squircle hidden h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white sm:flex">
              <ShoppingBag className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 truncate text-[13px] font-extrabold tabular-nums text-slate-900 sm:mt-2 sm:text-2xl">
            <span className="sm:hidden">{formatBsCompact(metrics.totalVendido)}</span>
            <span className="hidden sm:inline">{formatBs(metrics.totalVendido)}</span>
          </p>
          <p className="mt-0.5 truncate text-[10px] text-slate-500 sm:mt-1 sm:text-[11px]">
            {filteredSales.length} op.
          </p>
        </div>

        <div className="mac-tile min-w-0 rounded-2xl border-emerald-200/80 bg-gradient-to-br from-emerald-50/80 via-white/75 to-teal-50/55 p-2.5 sm:p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-emerald-700 sm:text-xs">
            <span className="truncate">Cobrado</span>
            <span className="mac-squircle hidden h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white sm:flex">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 truncate text-[13px] font-extrabold tabular-nums text-emerald-800 sm:mt-2 sm:text-2xl">
            <span className="sm:hidden">{formatBsCompact(metrics.totalPagado)}</span>
            <span className="hidden sm:inline">{formatBs(metrics.totalPagado)}</span>
          </p>
          <p className="mt-0.5 truncate text-[10px] text-emerald-700/80 sm:mt-1 sm:text-[11px]">
            Efectivo/QR/Tr.
          </p>
        </div>

        <div className="mac-tile min-w-0 rounded-2xl border-amber-200/80 bg-gradient-to-br from-amber-50/80 via-white/75 to-orange-50/55 p-2.5 sm:p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-amber-800 sm:text-xs">
            <span className="truncate">Por Cobrar</span>
            <span className="mac-squircle hidden h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white sm:flex">
              <Coins className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1 truncate text-[13px] font-extrabold tabular-nums text-amber-900 sm:mt-2 sm:text-2xl">
            <span className="sm:hidden">{formatBsCompact(metrics.saldoPendiente)}</span>
            <span className="hidden sm:inline">{formatBs(metrics.saldoPendiente)}</span>
          </p>
          <p className="mt-0.5 truncate text-[10px] text-amber-800/80 sm:mt-1 sm:text-[11px]">
            {metrics.uniqueDebtors} cliente{metrics.uniqueDebtors === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {subTab === 'clientes' ? (
        <div className="space-y-3">
          {/* Top Bar for Registering Unlimited Independent Clients */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Directorio de Clientes ({clientProfiles.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Registra todos los clientes que quieras sin sobrescribir a los existentes; aparecerán disponibles al crear ventas o editar productos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative inline-flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
                <select
                  aria-label="Ordenar clientes"
                  value={salesSort}
                  onChange={(e) => setSalesSort(e.target.value as SalesSortMode)}
                  className="h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-bold text-slate-800 shadow-sm"
                >
                  <option value="cliente_az">Orden: Clientes A–Z (agrupado)</option>
                  <option value="fecha_desc">Fecha: más reciente</option>
                  <option value="fecha_asc">Fecha: más antigua</option>
                  <option value="compra_desc">Compra: mayor a menor</option>
                  <option value="compra_asc">Compra: menor a mayor</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingClientId(null);
                  setClientDraftName('');
                  setClientDraftPhone('');
                  setClientDraftNotes('');
                  setNewClientFormOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
              >
                <Plus className="h-3.5 w-3.5" />
                {newClientFormOpen && !editingClientId ? 'Cerrar formulario' : 'Nuevo Cliente'}
              </button>
            </div>
          </div>

          {newClientFormOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!clientDraftName.trim()) return;
                saveClient({
                  id: editingClientId ?? undefined,
                  nombre: clientDraftName,
                  telefono: clientDraftPhone,
                  notas: clientDraftNotes,
                });
                setClientDraftName('');
                setClientDraftPhone('');
                setClientDraftNotes('');
                setEditingClientId(null);
                setNewClientFormOpen(false);
              }}
              className="grid grid-cols-1 gap-2.5 rounded-2xl border border-brand-200 bg-brand-50/40 p-4 shadow-sm sm:grid-cols-12"
            >
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Nombre del Cliente *
                </label>
                <input
                  type="text"
                  required
                  value={clientDraftName}
                  onChange={(e) => setClientDraftName(e.target.value)}
                  placeholder="Ej. Esther Miranda"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  WhatsApp / Teléfono
                </label>
                <input
                  type="text"
                  value={clientDraftPhone}
                  onChange={(e) => setClientDraftPhone(e.target.value)}
                  placeholder="Ej. 70712345"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                  Notas / Zona (Opcional)
                </label>
                <input
                  type="text"
                  value={clientDraftNotes}
                  onChange={(e) => setClientDraftNotes(e.target.value)}
                  placeholder="Ej. Revendedora zona norte"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-end gap-1.5 sm:col-span-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  {editingClientId ? 'Actualizar' : 'Guardar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewClientFormOpen(false);
                    setEditingClientId(null);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}

          {clientProfiles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-slate-500">
              <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              Aún no hay clientes registrados. Toca "+ Nuevo Cliente" arriba para registrar el primero.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {clientProfiles.map((c) => {
                const avatar = getClientAvatarStyle(c.nombre);
                const cleanDigits = c.telefono.replace(/\D/g, '');
                const phonePrefix =
                  cleanDigits.length === 8
                    ? `591${cleanDigits}`
                    : cleanDigits.length > 8
                      ? cleanDigits
                      : '';
                const waUrl = `https://wa.me/${phonePrefix}?text=${encodeURIComponent(
                  `Hola ${c.nombre}, ¿cómo estás? Te saludo de Amazing.Goldstore.${c.deudaActual > 0 ? ` Te recuerdo tu saldo acumulado de ${formatBs(c.deudaActual)}.` : ''}`
                )}`;
                const reliability =
                  c.comprasCount === 0
                    ? { label: 'Cliente registrado', cls: 'bg-sky-100 text-sky-800' }
                    : c.deudaActual === 0
                      ? { label: 'Puntual (100% al día)', cls: 'bg-emerald-100 text-emerald-800' }
                      : c.tieneAtraso
                        ? { label: 'Con atraso', cls: 'bg-rose-100 text-rose-800' }
                        : { label: 'Saldo activo al día', cls: 'bg-amber-100 text-amber-900' };

                return (
                  <div
                    key={c.key}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm transition hover:border-slate-300"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ring-1 ${avatar.cls}`}
                          >
                            {avatar.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-extrabold text-slate-900">{c.nombre}</p>
                            <p className="text-[11px] text-slate-500">
                              {c.telefono || 'Sin WhatsApp'}
                              {c.ultimaFecha ? ` • ${c.comprasCount > 0 ? `Última compra: ${c.ultimaFecha}` : `Registrado: ${c.ultimaFecha}`}` : ''}
                            </p>
                            {c.notas && (
                              <p className="mt-0.5 text-[10px] italic text-slate-400">{c.notas}</p>
                            )}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${reliability.cls}`}>
                          {reliability.label}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center text-xs [&>div]:min-w-0">
                        <div>
                          <span className="block truncate text-[10px] text-slate-400">Compras</span>
                          <strong className="block truncate tabular-nums text-slate-800">{c.comprasCount}</strong>
                        </div>
                        <div>
                          <span className="block truncate text-[10px] text-slate-400">Histórico</span>
                          <strong className="block truncate tabular-nums text-slate-900">{formatBsCompact(c.totalComprado)}</strong>
                        </div>
                        <div>
                          <span className="block truncate text-[10px] text-amber-700">Deuda Hoy</span>
                          <strong className={`block truncate tabular-nums ${c.deudaActual > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {formatBsCompact(c.deudaActual)}
                          </strong>
                        </div>
                      </div>

                      <div className="mt-2.5 space-y-1">
                        {c.sales.slice(0, 5).map((s) => {
                          const isEditingThisClientSale = editingTotalSaleId === s.id;
                          return (
                            <div
                              key={s.id}
                              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-slate-50/80 px-2.5 py-1.5 text-[11px]"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setClientFilter(c.nombre);
                                  setLoteFilter(s.loteNombre?.trim() || 'ALL');
                                  setPaymentFilter('ALL');
                                  setExpandedSaleId(s.id);
                                  setSubTab('operaciones');
                                }}
                                title="Ver esta venta / lote en Operaciones"
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-brand-700"
                              >
                                {s.loteNombre && (
                                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                                    {s.loteNombre}
                                  </span>
                                )}
                                <span className="truncate font-mono font-bold text-slate-700">
                                  {s.id}
                                </span>
                                <span className="hidden text-[10px] text-slate-400 sm:inline">
                                  ({s.fecha})
                                </span>
                              </button>
                              <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                {isEditingThisClientSale ? (
                                  <input
                                    type="number"
                                    min={0.01}
                                    step="any"
                                    autoFocus
                                    value={draftTotalBs}
                                    onChange={(e) => setDraftTotalBs(Number(e.target.value))}
                                    onBlur={() => {
                                      if (draftTotalBs > 0 && draftTotalBs !== s.totalVenta) {
                                        updateSaleTotal(s.id, draftTotalBs);
                                      }
                                      setEditingTotalSaleId(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        if (draftTotalBs > 0) updateSaleTotal(s.id, draftTotalBs);
                                        setEditingTotalSaleId(null);
                                      } else if (e.key === 'Escape') {
                                        setEditingTotalSaleId(null);
                                      }
                                    }}
                                    className="w-16 rounded border border-brand-400 bg-white px-1 py-0.5 text-right text-[11px] font-bold text-brand-900"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTotalSaleId(s.id);
                                      setDraftTotalBs(s.totalVenta);
                                    }}
                                    title="Clic para editar Precio Final vendido"
                                    className="font-extrabold text-slate-900 underline decoration-slate-300 decoration-dashed underline-offset-2 hover:text-brand-700"
                                  >
                                    {formatBsCompact(s.totalVenta)}
                                  </button>
                                )}
                                <span className="font-semibold text-slate-600">
                                  {s.saldoPendiente > 0 ? (
                                    <span className="text-amber-700">
                                      Debe {formatBsCompact(s.saldoPendiente)}
                                    </span>
                                  ) : (
                                    <span className="text-emerald-700">Pagado</span>
                                  )}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
                      <div className="inline-flex items-center gap-1">
                        {c.comprasCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setClientFilter(c.nombre);
                              setPaymentFilter('ALL');
                              setSubTab('operaciones');
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <ShoppingBag className="h-3.5 w-3.5 text-brand-600" />
                            Compras ({c.comprasCount})
                          </button>
                        )}
                        {c.comprasCount >= 2 && (
                          <button
                            type="button"
                            onClick={() => openMergeModalForIds(c.sales.map((s) => s.id))}
                            title="Unir todas las compras de este cliente en 1 solo Lote / Combo para pagar en cuotas"
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            <Boxes className="h-3.5 w-3.5" />
                            Agrupar ({c.comprasCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClientId(c.directoryId ?? null);
                            setClientDraftName(c.nombre);
                            setClientDraftPhone(c.telefono);
                            setClientDraftNotes(c.notas ?? '');
                            setNewClientFormOpen(true);
                          }}
                          title="Editar datos de contacto de este cliente"
                          className="rounded-xl border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-brand-600"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {c.directoryId && c.comprasCount === 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`¿Eliminar a "${c.nombre}" del directorio?`)) {
                                deleteClient(c.directoryId!);
                              }
                            }}
                            title="Eliminar cliente del directorio"
                            className="rounded-xl border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenNewSale({ cliente: c.nombre, telefono: c.telefono })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-brand-700"
                        >
                          <Plus className="h-3.5 w-3.5" /> Venta
                        </button>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subTab === 'arqueo' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase text-slate-500">Total Abonos</span>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                {formatBs(arqueo.totalGeneral)}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase text-emerald-700">Efectivo (En mano)</span>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-800">
                {formatBs(arqueo.byMethod.Efectivo)}
              </p>
            </div>
            <div className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase text-brand-700">Cobrado por QR</span>
              <p className="mt-1.5 text-2xl font-extrabold text-brand-800">
                {formatBs(arqueo.byMethod.QR)}
              </p>
            </div>
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm">
              <span className="text-[11px] font-bold uppercase text-indigo-700">Transferencia</span>
              <p className="mt-1.5 text-2xl font-extrabold text-indigo-800">
                {formatBs(arqueo.byMethod.Transferencia)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">
                Cuadre de Caja por Usuario (¿Quién cobró el efectivo y a quién entró el QR?)
              </h2>
            </div>
            {arqueo.collectors.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">
                Aún no hay pagos registrados para arquear.
              </p>
            ) : (
              <>
                {/* Mobile Arqueo Cards (zero horizontal overflow) */}
                <div className="divide-y divide-slate-100 sm:hidden">
                  {arqueo.collectors.map((row) => (
                    <div key={row.usuario} className="space-y-2 p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-extrabold text-slate-900">{row.usuario}</p>
                          <p className="text-[11px] text-slate-500">
                            {row.pagosCount} pago{row.pagosCount === 1 ? '' : 's'} cobrado
                            {row.pagosCount === 1 ? '' : 's'}
                          </p>
                        </div>
                        <span className="text-base font-extrabold text-slate-900">
                          {formatBs(row.total)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2 text-center text-[11px]">
                        <div>
                          <span className="block text-[9px] uppercase text-emerald-700">Efectivo</span>
                          <strong className="text-emerald-800">{formatBsCompact(row.Efectivo)}</strong>
                        </div>
                        <div>
                          <span className="block text-[9px] uppercase text-brand-700">QR</span>
                          <strong className="text-brand-800">{formatBsCompact(row.QR)}</strong>
                        </div>
                        <div>
                          <span className="block text-[9px] uppercase text-indigo-700">Transf.</span>
                          <strong className="text-indigo-800">
                            {formatBsCompact(row.Transferencia)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Arqueo Table */}
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                        <th className="px-5 py-3">Cobrado por</th>
                        <th className="px-4 py-3 text-center">Cant. Pagos</th>
                        <th className="px-4 py-3 text-right">Efectivo</th>
                        <th className="px-4 py-3 text-right">QR</th>
                        <th className="px-4 py-3 text-right">Transferencia</th>
                        <th className="px-5 py-3 text-right">Total Cobrado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {arqueo.collectors.map((row) => (
                        <tr key={row.usuario} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-bold text-slate-900">{row.usuario}</td>
                          <td className="px-4 py-3 text-center text-slate-600">{row.pagosCount}</td>
                          <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                            {formatBs(row.Efectivo)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-brand-700">
                            {formatBs(row.QR)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-indigo-700">
                            {formatBs(row.Transferencia)}
                          </td>
                          <td className="px-5 py-3 text-right font-extrabold text-slate-900">
                            {formatBs(row.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
      <>
      {/* 1-Click Sync Banner for older Stock items with buyer assigned but no VTA-XXXX */}
      {orphanStockBuyersCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/85 px-4 py-2.5 text-xs shadow-sm">
          <div className="text-indigo-950">
            <strong>
              {orphanStockBuyersCount} producto{orphanStockBuyersCount === 1 ? '' : 's'}
            </strong>{' '}
            en Stock tiene{orphanStockBuyersCount === 1 ? '' : 'n'} cliente asignado sin registro{' '}
            <span className="font-mono font-bold">VTA-XXXX</span> en Ventas y Abonos.
          </div>
          <button
            type="button"
            onClick={() => syncOrphanStockBuyersToSales()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Sincronizar a Ventas (VTA)
          </button>
        </div>
      )}

      {/* Minimalist Segmented Filter Bar + Client & Lote (Lote 1 / Lote 2) Selectors */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full items-center overflow-x-auto rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
            {(['ALL', 'Pago Parcial', 'Sin Abonos', 'Pagado 100%'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setPaymentFilter(st)}
                className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition sm:px-3 sm:text-xs ${
                  paymentFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {st === 'ALL' ? 'Todas' : st}
              </button>
            ))}
          </div>

          {/* Client filter dropdown */}
          {saleClientsList.length > 0 && (
            <select
              aria-label="Filtrar ventas por cliente"
              value={clientFilter ?? 'ALL'}
              onChange={(e) => {
                setClientFilter(e.target.value === 'ALL' ? null : e.target.value);
                setLoteFilter('ALL');
              }}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-800 shadow-sm"
            >
              <option value="ALL">Todos los clientes ({saleClientsList.length})</option>
              {saleClientsList.map((name) => (
                <option key={name} value={name}>
                  Cliente: {name}
                </option>
              ))}
            </select>
          )}

          {/* Lote 1 / Lote 2 selector */}
          <select
            aria-label="Seleccionar Lote del cliente"
            value={loteFilter}
            onChange={(e) => setLoteFilter(e.target.value)}
            className="h-9 rounded-xl border border-amber-300 bg-amber-50/70 px-2.5 text-xs font-bold text-amber-950 shadow-sm"
          >
            <option value="ALL">
              Todos los Lotes ({availableLotesForFilter.lots.length > 0 ? `${availableLotesForFilter.lots.length} agrup.` : 'sin filtro'})
            </option>
            {availableLotesForFilter.lots.map(([lotName, count]) => (
              <option key={lotName} value={lotName}>
                📦 {lotName} ({count})
              </option>
            ))}
            {availableLotesForFilter.sinLoteCount > 0 && (
              <option value="SIN_LOTE">
                Ventas sueltas / sin lote ({availableLotesForFilter.sinLoteCount})
              </option>
            )}
          </select>

          {/* Sort order selector */}
          <div className="relative inline-flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <select
              aria-label="Ordenar operaciones"
              value={salesSort}
              onChange={(e) => setSalesSort(e.target.value as SalesSortMode)}
              className="h-9 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs font-bold text-slate-800 shadow-sm"
            >
              <option value="cliente_az">Orden: Clientes A–Z (agrupado)</option>
              <option value="fecha_desc">Fecha: más reciente</option>
              <option value="fecha_asc">Fecha: más antigua</option>
              <option value="compra_desc">Compra: mayor a menor</option>
              <option value="compra_asc">Compra: menor a mayor</option>
            </select>
          </div>

          {clientFilter && (
            <button
              type="button"
              onClick={() => {
                setClientFilter(null);
                setLoteFilter('ALL');
              }}
              className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100"
              title="Quitar filtro de cliente"
            >
              <X className="h-3 w-3" /> Limpiar cliente
            </button>
          )}
        </div>

        {/* Quick 1-tap Lote pills (Lote 1, Lote 2...) whenever lots exist */}
        {availableLotesForFilter.lots.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">
              {clientFilter ? `Lotes de ${clientFilter}:` : 'Agrupaciones / Lotes:'}
            </span>
            <button
              type="button"
              onClick={() => setLoteFilter('ALL')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                loteFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              Todos
            </button>
            {availableLotesForFilter.lots.map(([lotName, count]) => (
              <button
                key={lotName}
                type="button"
                onClick={() => setLoteFilter(loteFilter === lotName ? 'ALL' : lotName)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  loteFilter === lotName
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100'
                }`}
              >
                <Boxes className="h-3 w-3" />
                {lotName} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Multi-Sale Group into 1 Lote / Combo Bar */}
      {selectedSalesForMerge.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-2.5 text-xs shadow-sm">
          <div className="flex flex-wrap items-center gap-2 text-amber-950">
            <Boxes className="h-4 w-4 text-amber-700" />
            <span className="font-extrabold">
              {selectedSalesForMerge.length} venta
              {selectedSalesForMerge.length === 1 ? '' : 's'} seleccionada
              {selectedSalesForMerge.length === 1 ? '' : 's'}
            </span>
            <span className="text-amber-900/80">
              • Suma: <strong>{formatBs(selectedMergeTotals.sumTotal)}</strong> • Ya abonado:{' '}
              <strong>{formatBs(selectedMergeTotals.sumPaid)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedSaleIds([])}
              className="rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
            >
              Limpiar
            </button>
            <button
              type="button"
              disabled={selectedSalesForMerge.length < 2}
              onClick={() => openMergeModalForIds(selectedSalesForMerge.map((s) => s.id))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Boxes className="h-3.5 w-3.5" />
              Agrupar en 1 Lote / Combo ({selectedSalesForMerge.length})
            </button>
          </div>
        </div>
      )}

      {/* Sales Cards (Mobile: independent spaced cards) & Compact Table (Desktop) */}
      <div className="md:mac-glass md:overflow-hidden md:rounded-2xl">
        {filteredSales.length === 0 ? (
          <div className="mac-glass rounded-2xl px-6 py-14 text-center md:rounded-none md:bg-transparent md:shadow-none">
            <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-bold text-slate-800">
              {clientFilter
                ? `No hay operaciones para "${clientFilter}" con este filtro`
                : 'Aún no hay ventas ni lotes para clientes registrados'}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Puedes vender artículos específicos en combo o crear un <strong>Lote para Cliente</strong> sin SKU específico y llevar el control de 5 o más pagos parciales con fechas.
            </p>
            <button
              onClick={() => onOpenNewSale()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" /> Registrar Venta o Lote Cliente
            </button>
          </div>
        ) : (
          <>
            {/* Mobile-first Independent Cards View (clear separation between clients!) */}
            <div className="space-y-3.5 md:hidden">
              {filteredSales.map((sale, idx) => {
                const currClientKey = (sale.cliente.trim() || 'Sin nombre').toLowerCase();
                const prevClientKey =
                  idx > 0 ? (filteredSales[idx - 1].cliente.trim() || 'Sin nombre').toLowerCase() : '';
                const showClientGroupHeader =
                  salesSort === 'cliente_az' && !clientFilter && currClientKey !== prevClientKey;
                const groupSummary = showClientGroupHeader
                  ? clientSummaryInFiltered.get(currClientKey)
                  : undefined;
                const isExpanded = expandedSaleId === sale.id;
                const isLoteLibre = sale.tipoVenta === 'lote_libre' || sale.items.length === 0;
                const loteBox = sale.boxId ? boxMap.get(sale.boxId) : undefined;
                const dueBadge = getDueBadge(sale.fechaProximoPago, sale.saldoPendiente);
                const paidPct =
                  sale.totalVenta > 0
                    ? Math.min(100, Math.round((sale.totalPagado / sale.totalVenta) * 100))
                    : 0;
                const sortedAbonos = [...sale.abonos].sort((a, b) =>
                  a.fecha.localeCompare(b.fecha)
                );
                let runningPaid = 0;
                const abonosWithBalance = sortedAbonos.map((ab, idx) => {
                  runningPaid = round2(runningPaid + ab.montoBs);
                  return {
                    ...ab,
                    numero: idx + 1,
                    saldoDespues: round2(Math.max(0, sale.totalVenta - runningPaid)),
                  };
                });

                const isSelectedForMerge = selectedSaleIds.includes(sale.id);
                const isEditingTotal = editingTotalSaleId === sale.id;
                const avatar = getClientAvatarStyle(sale.cliente);

                return (
                  <React.Fragment key={sale.id}>
                    {showClientGroupHeader && groupSummary && (
                      <div
                        className={`flex items-center justify-between gap-2 rounded-xl border border-slate-300/80 bg-slate-100/90 px-3 py-2 text-xs shadow-sm ${
                          idx > 0 ? 'mt-5' : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ring-1 ${avatar.cls}`}
                          >
                            {avatar.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-extrabold text-slate-900">
                              {groupSummary.nombre}
                            </p>
                            <p className="text-[10px] font-semibold text-slate-500">
                              {groupSummary.count}{' '}
                              {groupSummary.count === 1 ? 'compra' : 'compras'}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-xs font-extrabold text-slate-900">
                            {formatBsCompact(groupSummary.totalVenta)}
                          </p>
                          {groupSummary.saldoPendiente > 0 && (
                            <p className="text-[10px] font-bold text-amber-800">
                              Saldo {formatBsCompact(groupSummary.saldoPendiente)}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  <div
                    className={`overflow-hidden rounded-2xl border shadow-sm transition ${
                      isSelectedForMerge
                        ? 'border-amber-400 bg-amber-50/40 ring-1 ring-amber-300'
                        : 'border-slate-200/90 bg-white/95'
                    }`}
                  >
                    {/* Distinct Client Header Strip */}
                    <div
                      className={`flex items-start justify-between gap-2 border-b px-3.5 py-2.5 ${
                        isSelectedForMerge
                          ? 'border-amber-200 bg-amber-50/90'
                          : 'border-slate-200/80 bg-slate-50/90'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <input
                          type="checkbox"
                          checked={isSelectedForMerge}
                          onChange={() => toggleSelectSale(sale.id)}
                          title="Seleccionar para agrupar en 1 solo Lote / Combo"
                          className="mt-2 h-4 w-4 shrink-0 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                        />
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ring-1 ${avatar.cls}`}
                        >
                          {avatar.initials}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-extrabold text-slate-900">
                            {sale.cliente}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold text-slate-600">
                              {sale.id}
                            </span>
                            <select
                              aria-label={`Lote para ${sale.id}`}
                              value={sale.loteNombre || ''}
                              onChange={(e) => updateSaleLoteName(sale.id, e.target.value)}
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                sale.loteNombre
                                  ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                                  : 'bg-white text-slate-500 ring-1 ring-slate-200'
                              }`}
                            >
                              <option value="">Sin lote</option>
                              <option value="Lote 1">Lote 1</option>
                              <option value="Lote 2">Lote 2</option>
                              <option value="Lote 3">Lote 3</option>
                              <option value="Lote 4">Lote 4</option>
                              <option value="Lote 5">Lote 5</option>
                              {sale.loteNombre &&
                                !['Lote 1', 'Lote 2', 'Lote 3', 'Lote 4', 'Lote 5'].includes(
                                  sale.loteNombre
                                ) && <option value={sale.loteNombre}>{sale.loteNombre}</option>}
                            </select>
                            <span className="text-[10px] text-slate-400">• {sale.fecha}</span>
                          </div>
                          {sale.telefono && (
                            <p className="text-[10px] text-slate-500">{sale.telefono}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${PAY_STATUS_BADGE[sale.estadoPago]}`}
                        >
                          {sale.estadoPago}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSaleDelivered(sale.id, !sale.entregado)}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            sale.entregado
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                          }`}
                        >
                          <Truck className="h-3 w-3" />
                          {sale.entregado ? 'Entregado' : 'Reservado'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 p-3.5">

                    {/* Items / Lote summary */}
                    <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-xs">
                      {isLoteLibre ? (
                        <div>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center gap-1 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                              <Boxes className="h-3 w-3" /> Lote Cliente
                            </span>
                            {loteBox && (
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                                {loteBox.codigo}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 break-words font-semibold leading-snug text-slate-800">
                            {sale.loteDescripcion || 'Lote surtido'}
                          </p>
                        </div>
                      ) : (
                        renderSaleItems(sale)
                      )}
                      {dueBadge && (
                        <span
                          className={`mt-1.5 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${dueBadge.className}`}
                        >
                          <Calendar className="h-3 w-3" /> {dueBadge.label}
                        </span>
                      )}
                    </div>

                    {/* Financial Strip (Total Final editable inline!) */}
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-100 bg-white p-2 text-center text-[11px] sm:text-xs [&>div]:min-w-0 [&>div]:overflow-hidden">
                      <div>
                        <span className="block truncate text-[9px] uppercase text-slate-400">
                          Precio Final
                        </span>
                        {isEditingTotal ? (
                          <div className="mt-0.5 flex items-center justify-center gap-1">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              autoFocus
                              value={draftTotalBs}
                              onChange={(e) => setDraftTotalBs(Number(e.target.value))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && draftTotalBs > 0) {
                                  updateSaleTotal(sale.id, draftTotalBs);
                                  setEditingTotalSaleId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingTotalSaleId(null);
                                }
                              }}
                              className="w-14 rounded border border-brand-400 bg-white px-1 py-0.5 text-center text-xs font-bold tabular-nums text-brand-900"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (draftTotalBs > 0) updateSaleTotal(sale.id, draftTotalBs);
                                setEditingTotalSaleId(null);
                              }}
                              className="rounded bg-emerald-600 p-0.5 text-white"
                              title="Guardar Precio Final"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTotalSaleId(sale.id);
                              setDraftTotalBs(sale.totalVenta);
                            }}
                            title="Toca para editar el Precio Final acordado"
                            className="inline-flex max-w-full items-center justify-center gap-0.5 whitespace-nowrap text-[11px] font-extrabold tabular-nums text-slate-900 underline decoration-slate-300 decoration-dashed underline-offset-2 hover:text-brand-700 sm:text-xs"
                          >
                            <span className="truncate">{formatBsCompact(sale.totalVenta)}</span>
                            <Edit3 className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                          </button>
                        )}
                      </div>
                      <div>
                        <span className="block truncate text-[9px] uppercase text-emerald-700">
                          Pagado ({paidPct}%)
                        </span>
                        <strong className="block truncate tabular-nums text-emerald-700">{formatBsCompact(sale.totalPagado)}</strong>
                      </div>
                      <div>
                        <span className="block truncate text-[9px] uppercase text-amber-700">Saldo</span>
                        <strong
                          className={`block truncate tabular-nums ${
                            sale.saldoPendiente > 0 ? 'text-amber-700' : 'text-slate-400'
                          }`}
                        >
                          {formatBsCompact(sale.saldoPendiente)}
                        </strong>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="inline-flex items-center gap-1.5">
                        {sale.saldoPendiente > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPaymentTargetSale(sale)}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                            >
                              <CreditCard className="h-3.5 w-3.5" /> Abonar
                            </button>
                            <a
                              href={buildWhatsAppReminderUrl(sale)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center rounded-xl border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700"
                              title="WhatsApp"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Pagos ({sale.abonos.length})
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => setReceiptSale(sale)}
                          className="p-2 text-slate-600 hover:bg-white hover:text-amber-600"
                          title="Recibo PNG/PDF"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSale(sale)}
                          className="p-2 text-slate-600 hover:bg-white hover:text-brand-600"
                          title="Editar"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                `¿Eliminar ${sale.id}?${isLoteLibre ? '' : ' Sus productos volverán a "Disponible".'}`
                              )
                            ) {
                              deleteSale(sale.id);
                            }
                          }}
                          className="p-2 text-rose-500 hover:bg-rose-50"
                          title="Eliminar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Mobile Expanded Payments + Editable Sold Price per Item */}
                    {isExpanded && (
                      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                        {!isLoteLibre && sale.items.length > 0 && (
                          <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                            <p className="mb-1.5 text-[10px] font-bold uppercase text-slate-500">
                              Ítems vendidos (toca el monto para editar)
                            </p>
                            <div className="divide-y divide-slate-100">
                              {sale.items.map((it) => {
                                const isEditingThisItem =
                                  editingItemPrice?.saleId === sale.id &&
                                  editingItemPrice?.productId === it.productId;
                                return (
                                  <div
                                    key={it.productId}
                                    className="flex items-start justify-between gap-2 py-2 text-xs"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="inline-block rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                        {it.codigo}
                                      </span>
                                      <p className="mt-0.5 line-clamp-2 break-words text-[11px] leading-snug text-slate-700">
                                        {it.nombre}
                                      </p>
                                    </div>
                                    {isEditingThisItem ? (
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        autoFocus
                                        value={editingItemPrice.draft}
                                        onChange={(e) =>
                                          setEditingItemPrice((curr) =>
                                            curr ? { ...curr, draft: e.target.value } : null
                                          )
                                        }
                                        onBlur={() =>
                                          commitItemPriceEdit(sale.id, it.productId, it.precioAcordado)
                                        }
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            commitItemPriceEdit(
                                              sale.id,
                                              it.productId,
                                              it.precioAcordado
                                            );
                                          } else if (e.key === 'Escape') {
                                            setEditingItemPrice(null);
                                          }
                                        }}
                                        onFocus={(e) => e.target.select()}
                                        className="w-16 shrink-0 rounded border border-brand-400 bg-white px-1.5 py-0.5 text-right text-xs font-extrabold tabular-nums text-brand-900"
                                      />
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingItemPrice({
                                            saleId: sale.id,
                                            productId: it.productId,
                                            draft: String(it.precioAcordado),
                                          })
                                        }
                                        className="shrink-0 whitespace-nowrap rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                      >
                                        {formatBsCompact(it.precioAcordado)}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase text-slate-600">
                            Pagos ({abonosWithBalance.length})
                          </span>
                          {sale.saldoPendiente > 0 && (
                            <button
                              type="button"
                              onClick={() => setPaymentTargetSale(sale)}
                              className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white"
                            >
                              + Pago #{sale.abonos.length + 1}
                            </button>
                          )}
                        </div>
                        {abonosWithBalance.length === 0 ? (
                          <p className="text-xs text-slate-400">Sin pagos registrados.</p>
                        ) : (
                          <div className="space-y-2">
                            {abonosWithBalance.map((ab) => (
                              <div
                                key={ab.id}
                                className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-bold text-slate-400">
                                      #{ab.numero}
                                    </span>
                                    <span className="font-semibold text-slate-800">
                                      {ab.fecha}
                                      {ab.horaPago ? ` ${ab.horaPago}` : ''}
                                    </span>
                                    {ab.metodo === 'QR' || ab.metodo === 'Transferencia' ? (
                                      <button
                                        type="button"
                                        onClick={() => setQrReceiptTarget({ sale, payment: ab })}
                                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                          ab.comprobantePhotoKey || ab.pagadorNombre
                                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                            : 'bg-violet-50 text-violet-700 ring-1 ring-violet-200'
                                        }`}
                                      >
                                        {ab.comprobantePhotoKey || ab.pagadorNombre ? (
                                          <CheckCircle2 className="h-3 w-3" />
                                        ) : (
                                          <Sparkles className="h-3 w-3" />
                                        )}
                                        {ab.metodo}
                                      </button>
                                    ) : (
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                        {ab.metodo}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-600">{ab.nota || '—'}</p>
                                  <div className="flex flex-wrap gap-x-2 text-[10px]">
                                    {ab.cobradoPor && (
                                      <span className="font-semibold text-indigo-600">
                                        Cobró: {ab.cobradoPor}
                                      </span>
                                    )}
                                    {ab.pagadorNombre && (
                                      <span
                                        className={`font-semibold ${
                                          ab.esPagoTercero ? 'text-amber-700' : 'text-emerald-700'
                                        }`}
                                      >
                                        Pagó: {ab.pagadorNombre}
                                        {ab.esPagoTercero ? ' (Tercero)' : ''}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="font-extrabold text-emerald-700">
                                    {formatBs(ab.montoBs)}
                                  </p>
                                  <p className="text-[10px] font-semibold text-amber-700">
                                    Resta {formatBsCompact(ab.saldoDespues)}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => deletePaymentFromSale(sale.id, ab.id)}
                                    className="mt-1 text-[10px] text-rose-500 hover:underline"
                                  >
                                    Eliminar
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    </div>
                  </div>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Desktop Compact Table (fits cleanly at 1280px without clipping actions) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="w-7 px-1.5 py-2.5 text-center" title="Selecciona 2 o más ventas para agruparlas en 1 solo Lote / Combo">
                      <Boxes className="mx-auto h-3.5 w-3.5 text-slate-400" />
                    </th>
                    <th className="px-1.5 py-2.5">ID / Fecha</th>
                    <th className="px-1.5 py-2.5">Cliente</th>
                    <th className="px-2 py-2.5">Ítems o Lote</th>
                    <th className="px-1.5 py-2.5 text-right">Precio</th>
                    <th className="px-1.5 py-2.5 text-right">Pagado</th>
                    <th className="px-1.5 py-2.5 text-right">Saldo</th>
                    <th className="px-1.5 py-2.5">Estado</th>
                    <th className="sticky right-0 z-10 bg-slate-50/95 px-2 py-2.5 text-right backdrop-blur-md shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.1)]">Acciones</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-slate-100">
                {(() => {
                  let clientGroupIdx = 0;
                  let prevClientKey = '';
                  return filteredSales.map((sale, rowIdx) => {
                  const currClientKey = (sale.cliente.trim() || 'Sin nombre').toLowerCase();
                  const isNewClientBoundary = rowIdx > 0 && currClientKey !== prevClientKey;
                  const showClientGroupHeader =
                    salesSort === 'cliente_az' &&
                    !clientFilter &&
                    (rowIdx === 0 || currClientKey !== prevClientKey);
                  const groupSummary = showClientGroupHeader
                    ? clientSummaryInFiltered.get(currClientKey)
                    : undefined;
                  if (isNewClientBoundary) clientGroupIdx++;
                  prevClientKey = currClientKey;
                  const rowAltBg = clientGroupIdx % 2 === 1;
                  const avatar = getClientAvatarStyle(sale.cliente);

                  const isExpanded = expandedSaleId === sale.id;
                  const isLoteLibre = sale.tipoVenta === 'lote_libre' || sale.items.length === 0;
                  const loteBox = sale.boxId ? boxMap.get(sale.boxId) : undefined;
                  const dueBadge = getDueBadge(sale.fechaProximoPago, sale.saldoPendiente);
                  const paidPct =
                    sale.totalVenta > 0
                      ? Math.min(100, Math.round((sale.totalPagado / sale.totalVenta) * 100))
                      : 0;

                  // Precompute running balance for payment timeline
                  const sortedAbonos = [...sale.abonos].sort((a, b) =>
                    a.fecha.localeCompare(b.fecha)
                  );
                  let runningPaid = 0;
                  const abonosWithBalance = sortedAbonos.map((ab, idx) => {
                    runningPaid = round2(runningPaid + ab.montoBs);
                    return {
                      ...ab,
                      numero: idx + 1,
                      saldoDespues: round2(Math.max(0, sale.totalVenta - runningPaid)),
                    };
                  });

                  const isSelectedForMerge = selectedSaleIds.includes(sale.id);
                  const isEditingTotal = editingTotalSaleId === sale.id;

                  return (
                    <React.Fragment key={sale.id}>
                      {showClientGroupHeader && groupSummary && (
                        <tr className="border-t-2 border-slate-300 bg-slate-100/85">
                          <td colSpan={9} className="px-3 py-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ring-1 ${avatar.cls}`}
                                >
                                  {avatar.initials}
                                </span>
                                <span className="font-extrabold text-slate-900">
                                  {groupSummary.nombre}
                                </span>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                                  {groupSummary.count}{' '}
                                  {groupSummary.count === 1 ? 'compra' : 'compras'}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 tabular-nums">
                                <span className="text-[11px] font-semibold text-slate-600">
                                  Total:{' '}
                                  <strong className="text-slate-900">
                                    {formatBsCompact(groupSummary.totalVenta)}
                                  </strong>
                                </span>
                                {groupSummary.saldoPendiente > 0 && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-200">
                                    Saldo: {formatBsCompact(groupSummary.saldoPendiente)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr
                        className={`transition hover:bg-sky-50/45 ${
                          isNewClientBoundary && !showClientGroupHeader
                            ? 'border-t-2 border-slate-300'
                            : ''
                        } ${
                          isSelectedForMerge
                            ? 'bg-amber-50/70'
                            : rowAltBg
                              ? 'bg-slate-50/65'
                              : 'bg-white'
                        }`}
                      >
                        <td className="px-1.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelectedForMerge}
                            onChange={() => toggleSelectSale(sale.id)}
                            title="Seleccionar para agrupar en 1 solo Lote / Combo"
                            className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                          />
                        </td>
                        <td className="whitespace-nowrap px-1.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{sale.id}</span>
                          </div>
                          <p className="text-[10px] text-slate-500">{sale.fecha}</p>
                          <select
                            aria-label={`Asignar Lote para ${sale.id}`}
                            value={sale.loteNombre || ''}
                            onChange={(e) => updateSaleLoteName(sale.id, e.target.value)}
                            title="Asignar o cambiar a Lote 1, Lote 2..."
                            className={`mt-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold transition ${
                              sale.loteNombre
                                ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            <option value="">+ Lote...</option>
                            <option value="Lote 1">Lote 1</option>
                            <option value="Lote 2">Lote 2</option>
                            <option value="Lote 3">Lote 3</option>
                            <option value="Lote 4">Lote 4</option>
                            <option value="Lote 5">Lote 5</option>
                            {sale.loteNombre &&
                              !['Lote 1', 'Lote 2', 'Lote 3', 'Lote 4', 'Lote 5'].includes(
                                sale.loteNombre
                              ) && <option value={sale.loteNombre}>{sale.loteNombre}</option>}
                          </select>
                        </td>

                        <td className="max-w-[125px] px-1.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ring-1 ${avatar.cls}`}
                            >
                              {avatar.initials}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-bold text-slate-900">{sale.cliente}</p>
                              {sale.telefono && (
                                <p className="truncate text-[10px] text-slate-500">{sale.telefono}</p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="min-w-[205px] max-w-[265px] px-2 py-2.5">
                          {isLoteLibre ? (
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-800">
                                  <Boxes className="h-3 w-3" /> Lote Cliente
                                </span>
                                {loteBox && (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                                    {loteBox.codigo}
                                  </span>
                                )}
                                {sale.loteCantidadAprox && (
                                  <span className="text-[10px] text-slate-500">
                                    ~{sale.loteCantidadAprox} pzas
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 break-words font-semibold leading-snug text-slate-800">
                                {sale.loteDescripcion || 'Lote surtido para cliente'}
                              </p>
                            </div>
                          ) : (
                            <>
                              {(() => {
                                const visibleCount =
                                  selectedBoxId === 'ALL'
                                    ? sale.items.length
                                    : sale.items.filter(
                                        (it) => getItemBoxId(it) === selectedBoxId
                                      ).length;
                                return visibleCount > 1 ? (
                                  <span className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-700 ring-1 ring-brand-200/70">
                                    <Boxes className="h-3 w-3" /> Combo • {visibleCount} ítems
                                  </span>
                                ) : null;
                              })()}
                              {renderSaleItems(sale)}
                            </>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-1.5 py-2.5 text-right text-[11px] font-bold tabular-nums text-slate-900">
                          {isEditingTotal ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min={0.01}
                                step="any"
                                autoFocus
                                value={draftTotalBs}
                                onChange={(e) => setDraftTotalBs(Number(e.target.value))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && draftTotalBs > 0) {
                                    updateSaleTotal(sale.id, draftTotalBs);
                                    setEditingTotalSaleId(null);
                                  } else if (e.key === 'Escape') {
                                    setEditingTotalSaleId(null);
                                  }
                                }}
                                className="w-20 rounded-md border border-brand-400 bg-white px-1.5 py-1 text-right text-xs font-extrabold text-brand-900"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (draftTotalBs > 0) updateSaleTotal(sale.id, draftTotalBs);
                                  setEditingTotalSaleId(null);
                                }}
                                title="Guardar Precio Final"
                                className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTotalSaleId(null)}
                                title="Cancelar"
                                className="rounded bg-slate-200 p-1 text-slate-600 hover:bg-slate-300"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTotalSaleId(sale.id);
                                setDraftTotalBs(sale.totalVenta);
                              }}
                              title="Clic para editar el Precio Final directamente"
                              className="group inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-slate-900 transition hover:bg-brand-50 hover:text-brand-700"
                            >
                              <span>{formatBsCompact(sale.totalVenta)}</span>
                              <Edit3 className="h-3 w-3 text-slate-300 transition group-hover:text-brand-600" />
                            </button>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-1.5 py-2.5 text-right text-[11px] tabular-nums">
                          <div className="font-bold text-emerald-700">
                            {formatBsCompact(sale.totalPagado)}
                          </div>
                          <div className="ml-auto mt-1 h-1.5 w-12 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${paidPct}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-slate-400">
                            {paidPct}% ({sale.abonos.length})
                          </span>
                        </td>

                        <td
                          className={`whitespace-nowrap px-1.5 py-2.5 text-right text-[11px] font-extrabold tabular-nums ${
                            sale.saldoPendiente > 0 ? 'text-amber-700' : 'text-slate-400'
                          }`}
                        >
                          {formatBsCompact(sale.saldoPendiente)}
                        </td>

                        <td className="px-1.5 py-2.5">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${PAY_STATUS_BADGE[sale.estadoPago]}`}
                            >
                              {sale.estadoPago === 'Pagado 100%' ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                              {sale.estadoPago}
                            </span>

                            <button
                              type="button"
                              onClick={() => toggleSaleDelivered(sale.id, !sale.entregado)}
                              className={`inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                                sale.entregado
                                  ? 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              <Truck className="h-3 w-3" />
                              {sale.entregado ? 'Entregado' : 'Reservado'}
                            </button>

                            {!sale.entregado && sale.saldoPendiente > 0 && (
                              <span
                                className={`inline-flex w-fit items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  sale.totalPagado > 0
                                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {sale.totalPagado > 0
                                  ? `Con seña: ${formatBsCompact(sale.totalPagado)}`
                                  : 'Sin seña (Bs 0)'}
                              </span>
                            )}

                            {dueBadge && (
                              <span
                                className={`inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${dueBadge.className}`}
                              >
                                <Calendar className="h-3 w-3" />
                                {dueBadge.label}
                              </span>
                            )}
                          </div>
                        </td>

                        <td
                          className={`sticky right-0 z-10 whitespace-nowrap px-1.5 py-2.5 text-right backdrop-blur-md shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.1)] ${
                            isSelectedForMerge
                              ? 'bg-amber-50/95'
                              : rowAltBg
                                ? 'bg-slate-50/95'
                                : 'bg-white/95'
                          }`}
                        >
                          <div className="inline-flex items-center divide-x divide-slate-200/90 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/80">
                            {sale.saldoPendiente > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPaymentTargetSale(sale)}
                                  title="Registrar siguiente pago / abono"
                                  className="inline-flex items-center gap-1 bg-emerald-600 px-1.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-emerald-700"
                                >
                                  <CreditCard className="h-3 w-3" />
                                  Abonar
                                </button>
                                <a
                                  href={buildWhatsAppReminderUrl(sale)}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Enviar recordatorio amable de saldo por WhatsApp"
                                  className="inline-flex items-center px-1.5 py-1.5 text-emerald-600 transition hover:bg-emerald-50"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSaleId(isExpanded ? null : sale.id)
                              }
                              title="Ver historial completo de pagos y fechas"
                              className="inline-flex items-center gap-0.5 px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 transition hover:bg-white"
                            >
                              {sale.abonos.length}p
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setReceiptSale(sale)}
                              className="inline-flex items-center px-1.5 py-1.5 text-slate-600 transition hover:bg-white hover:text-amber-600"
                              title="Generar Recibo / Nota de Entrega (PNG WhatsApp o PDF)"
                              aria-label={`Recibo ${sale.id}`}
                            >
                              <Receipt className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSale(sale)}
                              className="inline-flex items-center gap-1 px-1.5 py-1.5 text-slate-600 transition hover:bg-white hover:text-brand-600"
                              title="Editar venta o lote"
                              aria-label={`Editar ${sale.id}`}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `¿Eliminar ${sale.id}?${isLoteLibre ? '' : ' Sus productos volverán a estado "Disponible".'}`
                                  )
                                ) {
                                  deleteSale(sale.id);
                                }
                              }}
                              className="inline-flex items-center px-1.5 py-1.5 text-rose-500 transition hover:bg-rose-50 hover:text-rose-600"
                              title="Eliminar registro"
                              aria-label={`Eliminar ${sale.id}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Chronological Payment Schedule (#1, #2, #3, #4, #5...) */}
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={9} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                              <div className="rounded-xl border border-slate-200 bg-white p-3.5 lg:col-span-7">
                                <div className="mb-2.5 flex items-center justify-between">
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                    Historial Cronológico de Pagos ({sale.abonos.length})
                                  </h4>
                                  {sale.saldoPendiente > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setPaymentTargetSale(sale)}
                                      className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                    >
                                      + Registrar Pago #{sale.abonos.length + 1}
                                    </button>
                                  )}
                                </div>

                                {abonosWithBalance.length === 0 ? (
                                  <p className="text-xs text-slate-400">
                                    Sin abonos registrados todavía.
                                  </p>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400">
                                          <th className="py-1.5 pr-2">#</th>
                                          <th className="px-2 py-1.5">Fecha Pago</th>
                                          <th className="px-2 py-1.5">Método</th>
                                          <th className="px-2 py-1.5">Nota</th>
                                          <th className="px-2 py-1.5 text-right">Monto</th>
                                          <th className="px-2 py-1.5 text-right">Saldo Rest.</th>
                                          <th className="py-1.5 pl-2" />
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {abonosWithBalance.map((ab) => {
                                          const isEditingThis =
                                            editingPaymentKey?.saleId === sale.id &&
                                            editingPaymentKey?.paymentId === ab.id;

                                          if (isEditingThis) {
                                            return (
                                              <tr key={ab.id} className="bg-brand-50/40">
                                                <td className="py-2 pr-2 font-mono font-bold text-brand-700">
                                                  #{ab.numero}
                                                </td>
                                                <td className="px-1.5 py-1.5">
                                                  <input
                                                    type="date"
                                                    value={editPayDraft.fecha}
                                                    onChange={(e) =>
                                                      setEditPayDraft((d) => ({
                                                        ...d,
                                                        fecha: e.target.value,
                                                      }))
                                                    }
                                                    className="w-full rounded-md border border-brand-300 bg-white px-1.5 py-1 text-[11px] font-semibold"
                                                  />
                                                </td>
                                                <td className="px-1.5 py-1.5">
                                                  <select
                                                    value={editPayDraft.metodo}
                                                    onChange={(e) =>
                                                      setEditPayDraft((d) => ({
                                                        ...d,
                                                        metodo: e.target.value as PaymentMethod,
                                                      }))
                                                    }
                                                    className="rounded-md border border-brand-300 bg-white px-1.5 py-1 text-[11px] font-semibold"
                                                  >
                                                    <option value="QR">QR</option>
                                                    <option value="Efectivo">Efectivo</option>
                                                    <option value="Transferencia">Transferencia</option>
                                                  </select>
                                                </td>
                                                <td className="px-1.5 py-1.5">
                                                  <input
                                                    type="text"
                                                    value={editPayDraft.nota}
                                                    onChange={(e) =>
                                                      setEditPayDraft((d) => ({
                                                        ...d,
                                                        nota: e.target.value,
                                                      }))
                                                    }
                                                    placeholder="Nota del pago"
                                                    className="w-full min-w-[110px] rounded-md border border-brand-300 bg-white px-2 py-1 text-[11px]"
                                                  />
                                                </td>
                                                <td className="px-1.5 py-1.5 text-right">
                                                  <input
                                                    type="number"
                                                    min={0.01}
                                                    step="any"
                                                    value={editPayDraft.montoBs}
                                                    onChange={(e) =>
                                                      setEditPayDraft((d) => ({
                                                        ...d,
                                                        montoBs: Number(e.target.value),
                                                      }))
                                                    }
                                                    className="w-20 rounded-md border border-emerald-400 bg-white px-2 py-1 text-right text-xs font-bold text-emerald-700"
                                                  />
                                                </td>
                                                <td className="px-2 py-1.5 text-right text-[11px] text-slate-400">
                                                  Auto
                                                </td>
                                                <td className="whitespace-nowrap py-1.5 pl-2 text-right">
                                                  <div className="inline-flex items-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={saveEditingPayment}
                                                      title="Guardar cambios del pago"
                                                      className="rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                                                    >
                                                      <Check className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => setEditingPaymentKey(null)}
                                                      title="Cancelar edición"
                                                      className="rounded-md bg-slate-200 p-1 text-slate-600 hover:bg-slate-300"
                                                    >
                                                      <X className="h-3.5 w-3.5" />
                                                    </button>
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          }

                                          return (
                                            <tr key={ab.id} className="hover:bg-slate-50/70">
                                              <td className="py-2 pr-2 font-mono font-bold text-slate-400">
                                                #{ab.numero}
                                              </td>
                                              <td className="whitespace-nowrap px-2 py-2 font-semibold text-slate-800">
                                                <div>{ab.fecha}</div>
                                                {ab.horaPago && (
                                                  <span className="text-[10px] font-medium text-slate-400">
                                                    {ab.horaPago}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="px-2 py-2">
                                                {ab.metodo === 'QR' ||
                                                ab.metodo === 'Transferencia' ? (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setQrReceiptTarget({ sale, payment: ab })
                                                    }
                                                    title={
                                                      ab.comprobantePhotoKey || ab.pagadorNombre
                                                        ? `Ver comprobante ${ab.metodo} guardado y datos del pagador`
                                                        : `Subir captura ${ab.metodo} y leer fecha, monto y pagador con IA`
                                                    }
                                                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                                                      ab.comprobantePhotoKey || ab.pagadorNombre
                                                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
                                                        : 'bg-violet-50 text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100'
                                                    }`}
                                                  >
                                                    {ab.comprobantePhotoKey || ab.pagadorNombre ? (
                                                      <CheckCircle2 className="h-3 w-3" />
                                                    ) : (
                                                      <Sparkles className="h-3 w-3" />
                                                    )}
                                                    <span>{ab.metodo}</span>
                                                  </button>
                                                ) : (
                                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                                    {ab.metodo}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="px-2 py-2 text-slate-500">
                                                <div>{ab.nota || '—'}</div>
                                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                                                  {ab.cobradoPor && (
                                                    <span className="font-semibold text-indigo-600">
                                                      Cobró: {ab.cobradoPor}
                                                    </span>
                                                  )}
                                                  {ab.pagadorNombre && (
                                                    <span
                                                      className={`inline-flex items-center gap-1 font-semibold ${
                                                        ab.esPagoTercero
                                                          ? 'text-amber-700'
                                                          : 'text-emerald-700'
                                                      }`}
                                                    >
                                                      Pagó: {ab.pagadorNombre}
                                                      {ab.esPagoTercero && (
                                                        <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-extrabold text-amber-900 ring-1 ring-amber-300">
                                                          Tercero
                                                        </span>
                                                      )}
                                                    </span>
                                                  )}
                                                  {(ab.bancoOrigen || ab.referenciaBancaria) && (
                                                    <span className="text-slate-400">
                                                      {[
                                                        ab.bancoOrigen,
                                                        ab.referenciaBancaria
                                                          ? `Ref: ${ab.referenciaBancaria}`
                                                          : '',
                                                      ]
                                                        .filter(Boolean)
                                                        .join(' • ')}
                                                    </span>
                                                  )}
                                                </div>
                                              </td>
                                              <td className="whitespace-nowrap px-2 py-2 text-right font-bold text-emerald-700">
                                                {formatBs(ab.montoBs)}
                                              </td>
                                              <td className="whitespace-nowrap px-2 py-2 text-right font-semibold text-amber-700">
                                                {formatBs(ab.saldoDespues)}
                                              </td>
                                              <td className="whitespace-nowrap py-2 pl-2 text-right">
                                                <div className="inline-flex items-center gap-0.5">
                                                  <button
                                                    type="button"
                                                    onClick={() => startEditingPayment(sale.id, ab)}
                                                    className="rounded p-1 text-slate-400 hover:bg-brand-50 hover:text-brand-600"
                                                    title="Editar fecha, monto, método o nota de este pago"
                                                  >
                                                    <Edit3 className="h-3.5 w-3.5" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      deletePaymentFromSale(sale.id, ab.id)
                                                    }
                                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                                    title="Eliminar pago"
                                                  >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                  </button>
                                                </div>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>

                              {/* Right detail card */}
                              <div className="rounded-xl border border-slate-200 bg-white p-3.5 lg:col-span-5">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                    {isLoteLibre
                                      ? 'Resumen del Lote Cliente'
                                      : 'Monto Vendido por Ítem (clic para editar)'}
                                  </h4>
                                  <span className="text-[11px] font-extrabold text-brand-700">
                                    Final: {formatBs(sale.totalVenta)}
                                  </span>
                                </div>
                                {isLoteLibre ? (
                                  <div className="space-y-1.5 text-xs text-slate-700">
                                    <p>
                                      <strong>Descripción:</strong> {sale.loteDescripcion}
                                    </p>
                                    {loteBox && (
                                      <p>
                                        <strong>Caja origen:</strong> {loteBox.codigo} ({loteBox.nombre})
                                      </p>
                                    )}
                                    {sale.loteCantidadAprox && (
                                      <p>
                                        <strong>Piezas referenciales:</strong> ~{sale.loteCantidadAprox}
                                      </p>
                                    )}
                                    <p>
                                      <strong>Fecha entrega/venta:</strong> {sale.fecha}
                                    </p>
                                    {sale.fechaProximoPago && sale.saldoPendiente > 0 && (
                                      <p>
                                        <strong>Próxima fecha de cobro:</strong>{' '}
                                        <span className="font-bold text-amber-700">
                                          {sale.fechaProximoPago}
                                        </span>
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <ul className="divide-y divide-slate-100">
                                    {sale.items.map((it) => {
                                      const isEditingThisItem =
                                        editingItemPrice?.saleId === sale.id &&
                                        editingItemPrice?.productId === it.productId;
                                      return (
                                        <li
                                          key={it.productId}
                                          className="flex items-center justify-between py-2 text-xs"
                                        >
                                          <div className="min-w-0 pr-3">
                                            <span className="font-mono font-bold text-slate-800">
                                              {it.codigo}
                                            </span>{' '}
                                            <span className="text-slate-700">{it.nombre}</span>
                                            {Math.abs(it.precioLista - it.precioAcordado) > 0.01 && (
                                              <span className="ml-1.5 text-[10px] text-slate-400 line-through">
                                                Lista {formatBsCompact(it.precioLista)}
                                              </span>
                                            )}
                                          </div>
                                          <div className="shrink-0 text-right">
                                            {isEditingThisItem ? (
                                              <input
                                                type="number"
                                                min={0}
                                                step="any"
                                                autoFocus
                                                value={editingItemPrice.draft}
                                                onChange={(e) =>
                                                  setEditingItemPrice((curr) =>
                                                    curr ? { ...curr, draft: e.target.value } : null
                                                  )
                                                }
                                                onBlur={() =>
                                                  commitItemPriceEdit(
                                                    sale.id,
                                                    it.productId,
                                                    it.precioAcordado
                                                  )
                                                }
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    commitItemPriceEdit(
                                                      sale.id,
                                                      it.productId,
                                                      it.precioAcordado
                                                    );
                                                  } else if (e.key === 'Escape') {
                                                    setEditingItemPrice(null);
                                                  }
                                                }}
                                                onFocus={(e) => e.target.select()}
                                                className="w-20 rounded-md border border-brand-400 bg-white px-1.5 py-0.5 text-right text-xs font-extrabold text-brand-900"
                                              />
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setEditingItemPrice({
                                                    saleId: sale.id,
                                                    productId: it.productId,
                                                    draft: String(it.precioAcordado),
                                                  })
                                                }
                                                title="Clic para editar el monto final vendido de este producto"
                                                className="group inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-bold text-slate-900 underline decoration-slate-300 decoration-dashed underline-offset-2 transition hover:bg-brand-50 hover:text-brand-700"
                                              >
                                                <span>{formatBsCompact(it.precioAcordado)}</span>
                                                <Edit3 className="h-2.5 w-2.5 text-slate-400 group-hover:text-brand-600" />
                                              </button>
                                            )}
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )}
                                {sale.notas && (
                                  <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                                    <strong>Nota:</strong> {sale.notas}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                });
                })()}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
      </>
      )}

      {/* Consolidate / Group Multiple Sales into 1 Single Lote / Combo Modal */}
      {mergeModalOpen && selectedSalesForMerge.length >= 2 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-amber-100 p-2 text-amber-800">
                  <Boxes className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Agrupar {selectedSalesForMerge.length} Ventas en 1 Solo Lote / Combo
                  </h3>
                  <p className="text-xs text-slate-500">
                    Une todos los productos y todos los abonos previos en una sola cuenta a cuotas.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMergeModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mergeTotalBs <= 0) return;
                const created = mergeSalesIntoLote({
                  saleIds: selectedSalesForMerge.map((s) => s.id),
                  loteNombre: mergeLoteNombre.trim() || 'Lote 1',
                  cliente: mergeCliente,
                  telefono: mergeTelefono,
                  totalVenta: mergeTotalBs,
                  fechaProximoPago: mergeNextDue,
                  entregado: mergeEntregado,
                  notas: mergeNotas,
                });
                setMergeModalOpen(false);
                setSelectedSaleIds([]);
                if (created) {
                  setSubTab('operaciones');
                  setExpandedSaleId(created.id);
                }
              }}
              className="space-y-3.5 p-5"
            >
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-bold text-slate-700">
                  Operaciones a unir ({selectedSalesForMerge.length}):
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {selectedSalesForMerge.map((s) => (
                    <span
                      key={s.id}
                      className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700 ring-1 ring-slate-200"
                    >
                      {s.id} ({formatBsCompact(s.totalVenta)})
                    </span>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  Total ítems/piezas: <strong>{selectedMergeTotals.itemsCount}</strong> • Pagos ya
                  registrados que se conservarán:{' '}
                  <strong className="text-emerald-700">
                    {selectedMergeTotals.abonosCount} ({formatBs(selectedMergeTotals.sumPaid)})
                  </strong>
                </p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-amber-900">
                    Nombre / Número de Lote del Cliente
                  </label>
                  <div className="flex gap-1">
                    {['Lote 1', 'Lote 2', 'Lote 3', 'Lote 4'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMergeLoteNombre(preset)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                          mergeLoteNombre === preset
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 text-slate-600 hover:bg-amber-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  value={mergeLoteNombre}
                  onChange={(e) => setMergeLoteNombre(e.target.value)}
                  placeholder="Ej. Lote 1, Lote 2..."
                  className="w-full rounded-xl border border-amber-300 bg-amber-50/40 px-3 py-2 text-xs font-extrabold text-amber-950"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cliente del Lote *
                  </label>
                  <input
                    type="text"
                    required
                    value={mergeCliente}
                    onChange={(e) => setMergeCliente(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    WhatsApp / Teléfono
                  </label>
                  <input
                    type="text"
                    value={mergeTelefono}
                    onChange={(e) => setMergeTelefono(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-brand-800">
                      Precio Final Lote (Bs) *
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setMergeTotalBs(round2(selectedMergeTotals.sumTotal * 0.9))
                      }
                      className="text-[10px] font-bold text-amber-700 hover:underline"
                    >
                      -10% combo
                    </button>
                  </div>
                  <input
                    type="number"
                    required
                    min={0.01}
                    step="any"
                    value={mergeTotalBs}
                    onChange={(e) => setMergeTotalBs(Number(e.target.value))}
                    className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-extrabold text-brand-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-amber-800">
                    Próx. Fecha de Pago
                  </label>
                  <input
                    type="date"
                    value={mergeNextDue}
                    onChange={(e) => setMergeNextDue(e.target.value)}
                    className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2 text-xs font-semibold text-amber-950"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-800">¿Lote ya entregado al cliente?</span>
                <input
                  type="checkbox"
                  checked={mergeEntregado}
                  onChange={(e) => setMergeEntregado(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nota de acuerdo de cuotas (Opcional)
                </label>
                <input
                  type="text"
                  value={mergeNotas}
                  onChange={(e) => setMergeNotas(e.target.value)}
                  placeholder="Ej. Paga el saldo en 4 cuotas semanales"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-2.5 text-xs text-white">
                <span>
                  Ya pagado:{' '}
                  <strong className="text-emerald-300">
                    {formatBs(selectedMergeTotals.sumPaid)}
                  </strong>
                </span>
                <span>
                  Saldo a cobrar:{' '}
                  <strong className="text-amber-300">
                    {formatBs(round2(Math.max(0, mergeTotalBs - selectedMergeTotals.sumPaid)))}
                  </strong>
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMergeModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm hover:bg-amber-400"
                >
                  <Boxes className="h-4 w-4" />
                  Agrupar en 1 Solo Lote
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AddPaymentModal sale={paymentTargetSale} onClose={() => setPaymentTargetSale(null)} />
      <EditSaleModal sale={editingSale} onClose={() => setEditingSale(null)} />
      <ReceiptModal sale={receiptSale} onClose={() => setReceiptSale(null)} />
      <PaymentQrModal open={qrModalOpen} onClose={() => setQrModalOpen(false)} />
      <PaymentQrReceiptModal
        sale={qrReceiptTarget?.sale ?? null}
        payment={qrReceiptTarget?.payment ?? null}
        onClose={() => setQrReceiptTarget(null)}
      />
    </div>
  );
};
