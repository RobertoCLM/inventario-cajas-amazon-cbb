import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  CheckCircle2,
  Coins,
  CreditCard,
  MessageCircle,
  Package,
  PiggyBank,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useInventory } from '../../context/InventoryContext';
import {
  computeBoxSummary,
  computeProductMetrics,
  formatBs,
  formatBsCompact,
  formatPct,
  round2,
} from '../../utils/businessRules';
import { ProductStatus, Sale } from '../../types/inventory';
import { AddPaymentModal } from '../sales/AddPaymentModal';

const STATUS_BADGE_COLORS: Record<ProductStatus, string> = {
  Disponible: 'bg-sky-100 text-sky-800 border-sky-200',
  Reservado: 'bg-amber-100 text-amber-800 border-amber-200',
  'Entregado (Pago Parcial)': 'bg-orange-100 text-orange-800 border-orange-200',
  'Vendido (100% pagado)': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Uso Personal / Regalo': 'bg-purple-100 text-purple-800 border-purple-200',
};

export const DashboardView: React.FC = () => {
  const { state, selectedBoxId, setActiveTab, setSelectedBoxId, toggleSaleDelivered } = useInventory();
  const [quickPaySale, setQuickPaySale] = useState<Sale | null>(null);
  // Inicio always opens showing ALL boxes by default (never stuck on a single box from Inventario)
  const [dashboardBoxId, setDashboardBoxId] = useState<string | 'ALL'>('ALL');
  const prevGlobalBoxRef = useRef<string | 'ALL'>('ALL');

  useEffect(() => {
    if (selectedBoxId !== 'ALL') {
      prevGlobalBoxRef.current = 'ALL';
      setSelectedBoxId('ALL');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If the user explicitly changes the TopBar box selector while on Inicio, sync it
  useEffect(() => {
    if (prevGlobalBoxRef.current !== selectedBoxId) {
      prevGlobalBoxRef.current = selectedBoxId;
      setDashboardBoxId(selectedBoxId);
    }
  }, [selectedBoxId]);

  const handleSelectDashboardBox = (id: string | 'ALL') => {
    setDashboardBoxId(id);
    prevGlobalBoxRef.current = id;
    setSelectedBoxId(id);
  };

  // Collections & Deliveries Agenda ("Hoy toca cobrar...")
  const agendaItems = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const inSevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

    const pendingSales = state.sales.filter((s) => {
      if (s.saldoPendiente <= 0) return false;
      if (dashboardBoxId !== 'ALL') {
        const inItems = s.items.some((i) => i.boxId === dashboardBoxId);
        const inLote = s.items.length === 0 && s.boxId === dashboardBoxId;
        if (!inItems && !inLote) return false;
      }
      return true;
    });

    return pendingSales
      .map((s) => {
        const due = s.fechaProximoPago;
        let urgency: 'overdue' | 'today' | 'upcoming' | 'reserved' | 'open' = 'open';
        if (due && due < today) urgency = 'overdue';
        else if (due && due === today) urgency = 'today';
        else if (due && due <= inSevenDays) urgency = 'upcoming';
        else if (!s.entregado) urgency = 'reserved';
        return { sale: s, urgency };
      })
      .sort((a, b) => {
        const order = { overdue: 0, today: 1, upcoming: 2, reserved: 3, open: 4 };
        return order[a.urgency] - order[b.urgency];
      });
  }, [dashboardBoxId, state.sales]);

  const kpi = useMemo(
    () => computeBoxSummary(state.boxes, state.products, state.sales, dashboardBoxId),
    [dashboardBoxId, state.boxes, state.products, state.sales]
  );

  const itemCountByBox = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of state.products) {
      map.set(p.boxId, (map.get(p.boxId) ?? 0) + 1);
    }
    return map;
  }, [state.products]);

  // Projections comparison data (soft pastel palette)
  const projectionChartData = useMemo(
    () => [
      { name: 'Costo Base', monto: kpi.costoBaseCaja, fill: '#94a3b8' },
      { name: 'Venta Rápida', monto: kpi.proyeccionVentaRapida, fill: '#7dd3fc' },
      { name: 'Publicado Face', monto: kpi.proyeccionFace, fill: '#a5b4fc' },
      { name: 'Precio Final', monto: kpi.proyeccionPrecioFinal, fill: '#60a5fa' },
      { name: 'Cobrado Real', monto: kpi.ingresoCobradoReal, fill: '#6ee7b7' },
      { name: 'Por Cobrar', monto: kpi.porCobrarCalle, fill: '#fcd34d' },
    ],
    [kpi]
  );

  // Category comparative breakdown
  const categoryChartData = useMemo(() => {
    const targetBoxIds =
      dashboardBoxId === 'ALL'
        ? new Set(state.boxes.map((b) => b.id))
        : new Set([dashboardBoxId]);
    const filteredProducts = state.products.filter((p) => targetBoxIds.has(p.boxId));
    const boxMap = new Map(state.boxes.map((b) => [b.id, b]));
    const salesMap = new Map(state.sales.map((s) => [s.id, s]));
    const unitsByBox = new Map<string, number>();
    for (const p of state.products) {
      unitsByBox.set(p.boxId, (unitsByBox.get(p.boxId) ?? 0) + Math.max(0, p.cantidad));
    }

    const catMap = new Map<
      string,
      {
        categoria: string;
        items: number;
        proyeccionFinal: number;
        cobradoReal: number;
        ventaRapida: number;
        face: number;
      }
    >();

    for (const p of filteredProducts) {
      const cat = p.categoria || 'Sin Categoría';
      const m = computeProductMetrics(p, boxMap.get(p.boxId), unitsByBox.get(p.boxId) ?? 0, salesMap);
      const curr = catMap.get(cat) ?? {
        categoria: cat,
        items: 0,
        proyeccionFinal: 0,
        cobradoReal: 0,
        ventaRapida: 0,
        face: 0,
      };
      curr.items += 1;
      curr.proyeccionFinal = round2(curr.proyeccionFinal + m.totalFinal);
      curr.cobradoReal = round2(curr.cobradoReal + m.cobradoRealItem);
      curr.ventaRapida = round2(curr.ventaRapida + m.totalVentaRapida);
      curr.face = round2(curr.face + m.totalFace);
      catMap.set(cat, curr);
    }

    return Array.from(catMap.values()).sort((a, b) => b.proyeccionFinal - a.proyeccionFinal);
  }, [dashboardBoxId, state.boxes, state.products, state.sales]);

  // Multi-box comparative data (CAJA-01, CAJA-02-11, CAJA-03-12, etc.)
  const boxComparisonData = useMemo(() => {
    return state.boxes.map((b) => {
      const s = computeBoxSummary(state.boxes, state.products, state.sales, b.id);
      return {
        boxId: b.id,
        codigo: b.codigo,
        costoBase: s.costoBaseCaja,
        ventaRapida: s.proyeccionVentaRapida,
        face: s.proyeccionFace,
        precioFinal: s.proyeccionPrecioFinal,
        cobradoReal: s.ingresoCobradoReal,
        porCobrar: s.porCobrarCalle,
        utilidadProyectada: s.utilidadNetaProyectada,
        recuperacionPct: s.porcentajeRecuperacionReal,
      };
    });
  }, [state.boxes, state.products, state.sales]);

  const recoveryBarPct = Math.min(100, Math.max(0, kpi.porcentajeRecuperacionReal));
  const isCapitalRecovered = kpi.porcentajeRecuperacionReal >= 100;

  return (
    <div className="space-y-6">
      {/* Minimalist Pastel Header Banner with Direct Box Selector */}
      <div className="rounded-3xl border border-slate-200/80 bg-gradient-to-br from-sky-50/90 via-white to-violet-50/70 p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200/70">
                <Boxes className="h-3 w-3" />
                {kpi.boxCodigo}
              </span>
              <span className="text-xs font-medium text-slate-400">
                Cochabamba, Bolivia • Bs
              </span>
            </div>

            <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-800 sm:text-2xl">
              {kpi.boxNombre}
            </h1>

            <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">
              Utilidad Proyectada:{' '}
              <span className="font-semibold text-slate-700">
                {formatBsCompact(kpi.proyeccionPrecioFinal)}
              </span>{' '}
              − Costo{' '}
              <span className="font-semibold text-slate-700">
                {formatBsCompact(kpi.costoBaseCaja)}
              </span>{' '}
              ={' '}
              <span className="inline-flex items-center rounded-md bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200/70">
                {formatBsCompact(kpi.utilidadNetaProyectada)} (ROI {formatPct(kpi.roiProyectadoPct)})
              </span>
            </p>

            {/* Minimalist Pastel Box Selector inside Inicio */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectDashboardBox('ALL')}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  dashboardBoxId === 'ALL'
                    ? 'border-sky-300 bg-sky-100/90 text-sky-900 shadow-xs'
                    : 'border-slate-200/80 bg-white/80 text-slate-600 hover:border-slate-300 hover:bg-white'
                }`}
              >
                Todas las cajas ({state.boxes.length})
              </button>
              {state.boxes.map((box) => {
                const active = dashboardBoxId === box.id;
                const count = itemCountByBox.get(box.id) ?? 0;
                return (
                  <button
                    key={box.id}
                    type="button"
                    onClick={() => handleSelectDashboardBox(box.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? 'border-violet-300 bg-violet-100/90 text-violet-900 shadow-xs'
                        : 'border-slate-200/80 bg-white/80 text-slate-600 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    {box.codigo}{' '}
                    <span className="text-[10px] opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-w-[240px] rounded-2xl border border-slate-200/70 bg-white/85 p-4 shadow-xs backdrop-blur-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Recuperación Real</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                  isCapitalRecovered
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                {formatPct(kpi.porcentajeRecuperacionReal)}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isCapitalRecovered
                    ? 'bg-gradient-to-r from-emerald-300 to-teal-400'
                    : 'bg-gradient-to-r from-sky-300 via-indigo-300 to-violet-300'
                }`}
                style={{ width: `${recoveryBarPct}%` }}
              />
            </div>
            <p className="mt-2.5 text-[11px] text-slate-500">
              {isCapitalRecovered
                ? `¡Capital recuperado! Ganancia real en mano: ${formatBsCompact(kpi.utilidadRealEnMano)}`
                : `Faltan ${formatBsCompact(Math.max(0, kpi.costoBaseCaja - kpi.ingresoCobradoReal))} para punto de equilibrio`}
            </p>
          </div>
        </div>
      </div>

      {/* Collections & Reservations Agenda ("Hoy toca cobrar...") */}
      {agendaItems.length > 0 && (
        <div className="rounded-2xl border border-amber-200/90 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="rounded-xl bg-amber-100 p-2 text-amber-700">
                <CalendarClock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Agenda de Cobros y Reservas ({agendaItems.length} pendientes)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Cobra o envía recordatorio por WhatsApp en 1 toque sin salir del Dashboard.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('sales')}
              className="text-xs font-bold text-brand-600 hover:underline"
            >
              Ver todos en Ventas →
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {agendaItems.slice(0, 6).map(({ sale, urgency }) => {
              const cleanDigits = sale.telefono.replace(/\D/g, '');
              const phonePrefix =
                cleanDigits.length === 8
                  ? `591${cleanDigits}`
                  : cleanDigits.length > 8
                    ? cleanDigits
                    : '';
              const waMsg = `Hola ${sale.cliente}, te escribo amablemente para recordarte tu saldo pendiente de ${formatBs(sale.saldoPendiente)} (${sale.id}). Cuando gustes puedes pasarlo por QR o efectivo. ¡Gracias!`;
              const waUrl = `https://wa.me/${phonePrefix}?text=${encodeURIComponent(waMsg)}`;

              const badgeStyle =
                urgency === 'overdue'
                  ? 'bg-rose-100 text-rose-800'
                  : urgency === 'today'
                    ? 'bg-amber-100 text-amber-900'
                    : urgency === 'reserved'
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-600';
              const badgeText =
                urgency === 'overdue'
                  ? `Vencido (${sale.fechaProximoPago})`
                  : urgency === 'today'
                    ? 'Cobrar HOY'
                    : urgency === 'upcoming'
                      ? `Próx. ${sale.fechaProximoPago}`
                      : urgency === 'reserved'
                        ? 'Reserva por entregar'
                        : 'Saldo activo';

              return (
                <div
                  key={sale.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900">
                        {sale.cliente}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badgeStyle}`}>
                        {badgeText}
                      </span>
                      {!sale.entregado && urgency !== 'reserved' && (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                          Reserva • Sin entregar
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono font-semibold">{sale.id}</span> • Saldo:{' '}
                      <strong className="text-amber-800">{formatBs(sale.saldoPendiente)}</strong>
                    </p>
                  </div>

                  <div className="inline-flex shrink-0 items-center divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    {!sale.entregado && (
                      <button
                        type="button"
                        onClick={() => toggleSaleDelivered(sale.id, true)}
                        title="Marcar reserva como entregada al cliente"
                        className="p-1.5 text-sky-600 hover:bg-sky-50"
                      >
                        <Truck className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Recordatorio por WhatsApp"
                      className="p-1.5 text-emerald-600 hover:bg-emerald-50"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setQuickPaySale(sale)}
                      title="Registrar abono ahora"
                      className="inline-flex items-center gap-1 bg-emerald-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      <CreditCard className="h-3 w-3" /> Abonar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {/* KPI 1: Total Ítems */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Ítems / Unidades
            </span>
            <div className="rounded-xl bg-sky-50 p-2 text-sky-600">
              <Package className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{kpi.totalItems}</span>
            <span className="text-sm font-medium text-slate-500">
              ítems ({kpi.totalUnidades} u.)
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(Object.keys(kpi.conteoPorEstado) as ProductStatus[]).map((st) => {
              const cnt = kpi.conteoPorEstado[st];
              if (cnt === 0) return null;
              return (
                <span
                  key={st}
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE_COLORS[st]}`}
                >
                  {st.split(' ')[0]}: {cnt}
                </span>
              );
            })}
          </div>
        </div>

        {/* KPI 2: Costo Base Caja */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Costo Base Caja
            </span>
            <div className="rounded-xl bg-slate-100 p-2 text-slate-700">
              <PiggyBank className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-extrabold text-slate-900">
            {formatBs(kpi.costoBaseCaja)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            ≈ <strong>${kpi.costoBaseUsd.toFixed(2)} USD</strong> • Costo prom. unitario:{' '}
            <strong>{formatBs(kpi.costoUnitarioPromedio)}</strong>
            {kpi.gastosAdicionalesTotal > 0 && (
              <span className="mt-0.5 block text-[11px] font-semibold text-amber-700">
                Compra: {formatBsCompact(kpi.costoCompraPuro)} + Gastos extras:{' '}
                {formatBsCompact(kpi.gastosAdicionalesTotal)}
              </span>
            )}
          </p>
        </div>

        {/* KPI 3: Ingreso Cobrado Real (en mano) */}
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
              Ingreso Cobrado Real (En Mano)
            </span>
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
              <Wallet className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-extrabold text-emerald-800">
            {formatBs(kpi.ingresoCobradoReal)}
          </div>
          <p className="mt-2 text-xs text-emerald-800/80">
            Recuperación real: <strong>{formatPct(kpi.porcentajeRecuperacionReal)}</strong> del costo base
          </p>
        </div>

        {/* KPI 4: Por Cobrar en la Calle */}
        <div
          onClick={() => setActiveTab('sales')}
          className="cursor-pointer rounded-2xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm transition hover:border-amber-300 hover:bg-amber-50/70"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              Por Cobrar en la Calle (Saldos)
            </span>
            <div className="rounded-xl bg-amber-100 p-2 text-amber-700">
              <Coins className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-amber-900">
              {formatBs(kpi.porCobrarCalle)}
            </span>
            <ArrowUpRight className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-xs text-amber-800/80">
            Total comprometido (cobrado + calle):{' '}
            <strong>{formatBs(kpi.totalComprometidoVentas)}</strong>
          </p>
        </div>

        {/* KPI 5: Proyecciones Comparadas */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Proyección: Rápida vs. Face vs. Final
            </span>
            <div className="rounded-xl bg-brand-50 p-2 text-brand-600">
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-sky-50 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase text-sky-700">V. Rápida</p>
              <p className="mt-0.5 text-sm font-extrabold text-sky-950">
                {formatBsCompact(kpi.proyeccionVentaRapida)}
              </p>
            </div>
            <div className="rounded-xl bg-indigo-50 p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase text-indigo-700">Face</p>
              <p className="mt-0.5 text-sm font-extrabold text-indigo-950">
                {formatBsCompact(kpi.proyeccionFace)}
              </p>
            </div>
            <div className="rounded-xl bg-brand-50 p-2.5 text-center ring-1 ring-brand-200">
              <p className="text-[10px] font-semibold uppercase text-brand-700">P. Final</p>
              <p className="mt-0.5 text-sm font-extrabold text-brand-950">
                {formatBsCompact(kpi.proyeccionPrecioFinal)}
              </p>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500">
            Uso Personal / Regalo retenido: <strong>{formatBsCompact(kpi.valorUsoPersonal)}</strong>
          </p>
        </div>

        {/* KPI 6: Utilidad Neta Proyectada (Corrected) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Utilidad Neta Proyectada
            </span>
            <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
              {kpi.utilidadNetaProyectada >= 0 ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-rose-600" />
              )}
            </div>
          </div>
          <div
            className={`mt-3 text-3xl font-extrabold ${
              kpi.utilidadNetaProyectada >= 0 ? 'text-slate-900' : 'text-rose-600'
            }`}
          >
            {formatBs(kpi.utilidadNetaProyectada)}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Fórmula verificada: <span className="font-mono text-[11px]">P. Final − Costo Caja</span> • ROI:{' '}
            <strong className="text-emerald-700">{formatPct(kpi.roiProyectadoPct)}</strong>
          </p>
        </div>
      </div>

      {/* Charts Row 1: Projections + Box Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Projections Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Escenarios de Ingreso vs. Recuperación Real ({kpi.boxCodigo})
            </h2>
            <p className="text-xs text-slate-500">
              Compara Costo Base, Venta Rápida, Publicado Facebook, Precio Final, Cobrado Real y Saldos
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectionChartData} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `Bs ${v}`} />
                <Tooltip
                  formatter={(value: number) => [formatBs(value), 'Monto']}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 10px 15px -3px rgba(0,0,0,0.08)',
                  }}
                />
                <Bar dataKey="monto" radius={[8, 8, 0, 0]} maxBarSize={48}>
                  {projectionChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Multi-Box Comparative Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Comparativo entre Cajas (CAJA-01, CAJA-02-11, CAJA-03-12)
              </h2>
              <p className="text-xs text-slate-500">
                Haz clic en cualquier caja en el selector superior para filtrar el detalle
              </p>
            </div>
            <button
              onClick={() => setActiveTab('boxes')}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              Ver tabla →
            </button>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={boxComparisonData} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="codigo" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `Bs ${v}`} />
                <Tooltip
                  formatter={(value: number) => formatBs(value)}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="costoBase" name="Costo Base" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="ventaRapida" name="Venta Rápida" fill="#7dd3fc" radius={[4, 4, 0, 0]} />
                <Bar dataKey="face" name="Publicado Face" fill="#a5b4fc" radius={[4, 4, 0, 0]} />
                <Bar dataKey="precioFinal" name="Precio Final" fill="#60a5fa" radius={[4, 4, 0, 0]} />
                <Bar dataKey="cobradoReal" name="Cobrado Real" fill="#6ee7b7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Category Breakdown Chart + Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Rendimiento por Categoría de Producto
            </h2>
            <p className="text-xs text-slate-500">
              Proyección Precio Final vs. Ingreso Cobrado Real por categoría ({kpi.boxCodigo})
            </p>
          </div>
          {dashboardBoxId !== 'ALL' && (
            <button
              onClick={() => handleSelectDashboardBox('ALL')}
              className="self-start rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Ver consolidado todas las cajas
            </button>
          )}
        </div>

        {categoryChartData.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center">
            <p className="text-sm font-semibold text-slate-600">
              No hay productos cargados en este lote todavía.
            </p>
            <button
              onClick={() => setActiveTab('import_export')}
              className="mt-2 text-xs font-semibold text-brand-600 hover:underline"
            >
              Importar un archivo Excel (.xlsx) →
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="h-80 lg:col-span-7">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `Bs ${v}`} />
                  <YAxis
                    type="category"
                    dataKey="categoria"
                    width={145}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip
                    formatter={(value: number) => formatBs(value)}
                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="proyeccionFinal" name="Proyección Final (Bs)" fill="#93c5fd" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="cobradoReal" name="Cobrado Real (Bs)" fill="#6ee7b7" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto lg:col-span-5">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-2 font-semibold">Categoría</th>
                    <th className="px-2 py-2 text-right font-semibold">Ítems</th>
                    <th className="px-2 py-2 text-right font-semibold">P. Final</th>
                    <th className="pl-2 py-2 text-right font-semibold">Cobrado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categoryChartData.map((row) => (
                    <tr key={row.categoria} className="hover:bg-slate-50">
                      <td className="py-2 pr-2 font-medium text-slate-800">{row.categoria}</td>
                      <td className="px-2 py-2 text-right text-slate-600">{row.items}</td>
                      <td className="px-2 py-2 text-right font-semibold text-slate-900">
                        {formatBsCompact(row.proyeccionFinal)}
                      </td>
                      <td className="pl-2 py-2 text-right font-semibold text-emerald-700">
                        {formatBsCompact(row.cobradoReal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      <AddPaymentModal sale={quickPaySale} onClose={() => setQuickPaySale(null)} />
    </div>
  );
};
