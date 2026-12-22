import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  CreditCard,
  Edit3,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { Sale, SalePaymentStatus } from '../../types/inventory';
import { formatBs, formatBsCompact, round2 } from '../../utils/businessRules';
import { AddPaymentModal } from './AddPaymentModal';
import { EditSaleModal } from './EditSaleModal';

interface SalesViewProps {
  onOpenNewSale: () => void;
}

const PAY_STATUS_BADGE: Record<SalePaymentStatus, string> = {
  'Pagado 100%': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Pago Parcial': 'bg-amber-100 text-amber-800 border-amber-200',
  'Sin Abonos': 'bg-rose-100 text-rose-800 border-rose-200',
};

export const SalesView: React.FC<SalesViewProps> = ({ onOpenNewSale }) => {
  const {
    state,
    selectedBoxId,
    toggleSaleDelivered,
    deletePaymentFromSale,
    deleteSale,
  } = useInventory();

  const [paymentFilter, setPaymentFilter] = useState<'ALL' | SalePaymentStatus>('ALL');
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [paymentTargetSale, setPaymentTargetSale] = useState<Sale | null>(null);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);

  const filteredSales = useMemo(() => {
    return state.sales.filter((s) => {
      if (selectedBoxId !== 'ALL' && !s.items.some((i) => i.boxId === selectedBoxId)) {
        return false;
      }
      if (paymentFilter !== 'ALL' && s.estadoPago !== paymentFilter) return false;
      return true;
    });
  }, [paymentFilter, selectedBoxId, state.sales]);

  const metrics = useMemo(() => {
    const totalVendido = round2(filteredSales.reduce((acc, s) => acc + s.totalVenta, 0));
    const totalPagado = round2(filteredSales.reduce((acc, s) => acc + s.totalPagado, 0));
    const saldoPendiente = round2(filteredSales.reduce((acc, s) => acc + s.saldoPendiente, 0));
    return { totalVendido, totalPagado, saldoPendiente };
  }, [filteredSales]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Tabla Ventas_y_Abonos (Combos y Pagos Parciales)
          </h1>
          <p className="text-xs text-slate-500">
            Cada abono actualiza automáticamente el estado de los productos: Reservado → Entregado (Pago Parcial) → Vendido (100% pagado).
          </p>
        </div>

        <button
          onClick={onOpenNewSale}
          className="inline-flex items-center gap-1.5 self-start rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700 sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Nueva Venta / Combo
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            <span>Total en Ventas Registradas</span>
            <ShoppingBag className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {formatBs(metrics.totalVendido)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{filteredSales.length} operaciones</p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-emerald-700">
            <span>Total Pagado (Abonos Cobrados)</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-800">
            {formatBs(metrics.totalPagado)}
          </p>
          <p className="mt-1 text-[11px] text-emerald-700/80">Efectivo, QR y Transferencia</p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-amber-800">
            <span>Por Cobrar en la Calle (Saldos)</span>
            <Coins className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-amber-900">
            {formatBs(metrics.saldoPendiente)}
          </p>
          <p className="mt-1 text-[11px] text-amber-800/80">
            {filteredSales.filter((s) => s.saldoPendiente > 0).length} clientes con saldo activo
          </p>
        </div>
      </div>

      {/* Minimalist Segmented Filter Bar */}
      <div className="inline-flex max-w-full items-center rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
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

      {/* Sales Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {filteredSales.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-bold text-slate-800">
              Aún no hay ventas o combos registrados en Ventas_y_Abonos
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Crea una venta individual o selecciona varios ítems de tu inventario para armar un combo con pagos parciales por Efectivo, QR o Transferencia.
            </p>
            <button
              onClick={onOpenNewSale}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" /> Registrar Primera Venta / Combo
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="px-4 py-3">ID Venta</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Ítems Incluidos</th>
                  <th className="px-3 py-3 text-right">Total Venta</th>
                  <th className="px-3 py-3 text-right">Total Pagado</th>
                  <th className="px-3 py-3 text-right">Saldo Pendiente</th>
                  <th className="px-3 py-3">Entrega / Pago</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((sale) => {
                  const isExpanded = expandedSaleId === sale.id;
                  return (
                    <React.Fragment key={sale.id}>
                      <tr className="hover:bg-slate-50/80">
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="font-mono font-bold text-slate-900">{sale.id}</span>
                          <p className="text-[11px] text-slate-500">{sale.fecha}</p>
                        </td>

                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">{sale.cliente}</p>
                          {sale.telefono && (
                            <p className="text-[11px] text-slate-500">{sale.telefono}</p>
                          )}
                        </td>

                        <td className="max-w-[280px] px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {sale.items.map((it) => (
                              <span
                                key={it.productId}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                                title={`${it.nombre} — Asignado: ${formatBsCompact(it.precioAcordado)}`}
                              >
                                <span className="font-mono font-bold">{it.codigo}</span>
                                <span className="max-w-[130px] truncate">{it.nombre}</span>
                              </span>
                            ))}
                          </div>
                          {sale.items.length > 1 && (
                            <span className="mt-1 inline-block text-[10px] font-bold uppercase text-brand-600">
                              Combo ({sale.items.length} ítems)
                            </span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-900">
                          {formatBs(sale.totalVenta)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-emerald-700">
                          {formatBs(sale.totalPagado)}
                        </td>

                        <td
                          className={`whitespace-nowrap px-3 py-3 text-right font-extrabold ${
                            sale.saldoPendiente > 0 ? 'text-amber-700' : 'text-slate-400'
                          }`}
                        >
                          {formatBs(sale.saldoPendiente)}
                        </td>

                        <td className="px-3 py-3">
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
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              <Truck className="h-3 w-3" />
                              {sale.entregado ? 'Entregado' : 'Reservado (sin entregar)'}
                            </button>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center divide-x divide-slate-200/90 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/80">
                            {sale.saldoPendiente > 0 && (
                              <button
                                type="button"
                                onClick={() => setPaymentTargetSale(sale)}
                                title="Registrar nuevo abono"
                                className="inline-flex items-center gap-1 bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                Abonar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSaleId(isExpanded ? null : sale.id)
                              }
                              title="Ver historial de abonos"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-white"
                            >
                              Abonos ({sale.abonos.length})
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSale(sale)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-slate-600 transition hover:bg-white hover:text-brand-600"
                              title="Editar venta"
                              aria-label={`Editar venta ${sale.id}`}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `¿Eliminar venta ${sale.id}? Sus productos volverán a estado "Disponible".`
                                  )
                                ) {
                                  deleteSale(sale.id);
                                }
                              }}
                              className="inline-flex items-center px-2 py-1.5 text-rose-500 transition hover:bg-rose-50 hover:text-rose-600"
                              title="Eliminar venta"
                              aria-label={`Eliminar venta ${sale.id}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Payment History + Prorated Combo Breakdown */}
                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                              {/* Historial de Abonos */}
                              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                                <div className="mb-2 flex items-center justify-between">
                                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                    Historial de Abonos ({sale.abonos.length})
                                  </h4>
                                  {sale.saldoPendiente > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setPaymentTargetSale(sale)}
                                      className="text-xs font-bold text-emerald-700 hover:underline"
                                    >
                                      + Nuevo Abono
                                    </button>
                                  )}
                                </div>

                                {sale.abonos.length === 0 ? (
                                  <p className="text-xs text-slate-400">
                                    Sin abonos registrados todavía.
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-slate-100">
                                    {sale.abonos.map((ab) => (
                                      <li
                                        key={ab.id}
                                        className="flex items-center justify-between py-2 text-xs"
                                      >
                                        <div>
                                          <span className="font-semibold text-slate-800">
                                            {ab.fecha}
                                          </span>{' '}
                                          •{' '}
                                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                                            {ab.metodo}
                                          </span>
                                          {ab.nota && (
                                            <span className="ml-2 text-slate-500">{ab.nota}</span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <span className="font-bold text-emerald-700">
                                            {formatBs(ab.montoBs)}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => deletePaymentFromSale(sale.id, ab.id)}
                                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                            title="Eliminar abono"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {/* Prorrateo de Ítems en el Combo */}
                              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                                  Prorrateo por Ítem en la Venta
                                </h4>
                                <ul className="divide-y divide-slate-100">
                                  {sale.items.map((it) => (
                                    <li
                                      key={it.productId}
                                      className="flex items-center justify-between py-2 text-xs"
                                    >
                                      <div className="min-w-0 pr-3">
                                        <span className="font-mono font-bold text-slate-800">
                                          {it.codigo}
                                        </span>{' '}
                                        <span className="text-slate-700">{it.nombre}</span>
                                      </div>
                                      <div className="shrink-0 text-right">
                                        <span className="font-bold text-slate-900">
                                          {formatBsCompact(it.precioAcordado)}
                                        </span>
                                        {Math.abs(it.precioAcordado - it.precioLista) > 0.01 && (
                                          <span className="ml-1.5 text-[10px] text-slate-400 line-through">
                                            {formatBsCompact(it.precioLista)}
                                          </span>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ul>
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
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AddPaymentModal sale={paymentTargetSale} onClose={() => setPaymentTargetSale(null)} />
      <EditSaleModal sale={editingSale} onClose={() => setEditingSale(null)} />
    </div>
  );
};
