import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  Package,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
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
import { ProductStatus } from '../../types/inventory';

const STATUS_BADGE_COLORS: Record<ProductStatus, string> = {
  Disponible: 'bg-sky-100 text-sky-800 border-sky-200',
  Reservado: 'bg-amber-100 text-amber-800 border-amber-200',
  'Entregado (Pago Parcial)': 'bg-orange-100 text-orange-800 border-orange-200',
  'Vendido (100% pagado)': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Uso Personal / Regalo': 'bg-purple-100 text-purple-800 border-purple-200',
};

export const DashboardView: React.FC = () => {
  const { state, selectedBoxId, setActiveTab, setSelectedBoxId } = useInventory();

  const kpi = useMemo(
    () => computeBoxSummary(state.boxes, state.products, state.sales, selectedBoxId),
    [selectedBoxId, state.boxes, state.products, state.sales]
  );

  // Projections comparison data
  const projectionChartData = useMemo(
    () => [
      { name: 'Costo Base', monto: kpi.costoBaseCaja, fill: '#64748b' },
      { name: 'Venta Rápida', monto: kpi.proyeccionVentaRapida, fill: '#0ea5e9' },
      { name: 'Publicado Face', monto: kpi.proyeccionFace, fill: '#6366f1' },
      { name: 'Precio Final', monto: kpi.proyeccionPrecioFinal, fill: '#2563eb' },
      { name: 'Cobrado Real', monto: kpi.ingresoCobradoReal, fill: '#10b981' },
      { name: 'Por Cobrar', monto: kpi.porCobrarCalle, fill: '#f59e0b' },
    ],
    [kpi]
  );

  // Category comparative breakdown
  const categoryChartData = useMemo(() => {
    const targetBoxIds =
      selectedBoxId === 'ALL'
        ? new Set(state.boxes.map((b) => b.id))
        : new Set([selectedBoxId]);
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
  }, [selectedBoxId, state.boxes, state.products, state.sales]);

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

  const recentAuditCorrections = state.auditLogs.filter(
    (a) => a.tipo === 'correccion_formula' || a.tipo === 'correccion_estado'
  );

  const recoveryBarPct = Math.min(100, Math.max(0, kpi.porcentajeRecuperacionReal));
  const isCapitalRecovered = kpi.porcentajeRecuperacionReal >= 100;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-brand-900 p-6 text-white shadow-lg sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-300 ring-1 ring-amber-400/30">
              {kpi.boxCodigo}
            </span>
            <span className="text-xs text-slate-300">Cochabamba, Bolivia • Moneda: Bs</span>
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight">{kpi.boxNombre}</h1>
          <p className="mt-1 text-sm text-slate-300">
            Utilidad Neta Proyectada = Precio Final ({formatBsCompact(kpi.proyeccionPrecioFinal)}) − Costo Base ({formatBsCompact(kpi.costoBaseCaja)}) ={' '}
            <span className="font-bold text-emerald-300">
              {formatBsCompact(kpi.utilidadNetaProyectada)} (ROI {formatPct(kpi.roiProyectadoPct)})
            </span>
          </p>
        </div>

        <div className="min-w-[230px] rounded-xl bg-white/10 p-4 backdrop-blur-sm ring-1 ring-white/15">
          <div className="flex items-center justify-between text-xs font-medium text-slate-200">
            <span>Recuperación Real de Caja</span>
            <span className={`font-bold ${isCapitalRecovered ? 'text-emerald-300' : 'text-amber-300'}`}>
              {formatPct(kpi.porcentajeRecuperacionReal)}
            </span>
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-950/60">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isCapitalRecovered
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
                  : 'bg-gradient-to-r from-amber-400 to-brand-400'
              }`}
              style={{ width: `${recoveryBarPct}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-300">
            {isCapitalRecovered
              ? `¡Capital recuperado! Ganancia real en mano: ${formatBsCompact(kpi.utilidadRealEnMano)}`
              : `Faltan ${formatBsCompact(Math.max(0, kpi.costoBaseCaja - kpi.ingresoCobradoReal))} para punto de equilibrio`}
          </p>
        </div>
      </div>

      {/* Automatic Business Rule Audit Banner */}
      {recentAuditCorrections.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-amber-100 p-2 text-amber-700">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-amber-950">
                  Corrección automática de lógica aplicada ({recentAuditCorrections.length} registros)
                </h3>
                <ul className="mt-1 space-y-1 text-xs text-amber-900">
                  {recentAuditCorrections.slice(0, 3).map((entry) => (
                    <li key={entry.id} className="flex items-start gap-1.5">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                      <span>
                        <strong>{entry.mensaje}</strong> {entry.detalle}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              onClick={() => setActiveTab('import_export')}
              className="shrink-0 self-start rounded-lg bg-amber-200/70 px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-200"
            >
              Ver auditoría completa
            </button>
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
                <Bar dataKey="costoBase" name="Costo Base" fill="#64748b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="ventaRapida" name="Venta Rápida" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="face" name="Publicado Face" fill="#818cf8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="precioFinal" name="Precio Final" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="cobradoReal" name="Cobrado Real" fill="#10b981" radius={[4, 4, 0, 0]} />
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
          {selectedBoxId !== 'ALL' && (
            <button
              onClick={() => setSelectedBoxId('ALL')}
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
                  <Bar dataKey="proyeccionFinal" name="Proyección Final (Bs)" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="cobradoReal" name="Cobrado Real (Bs)" fill="#10b981" radius={[0, 4, 4, 0]} />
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
    </div>
  );
};
