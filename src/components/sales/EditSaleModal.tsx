import React, { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, Package, Plus, Search, Trash2, X } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PaymentMethod, PaymentRecord, Sale } from '../../types/inventory';
import { createId, formatBs, formatBsCompact, round2 } from '../../utils/businessRules';

interface EditSaleModalProps {
  sale: Sale | null;
  onClose: () => void;
}

export const EditSaleModal: React.FC<EditSaleModalProps> = ({ sale, onClose }) => {
  const { state, updateSale } = useInventory();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [cliente, setCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [fecha, setFecha] = useState('');
  const [totalVenta, setTotalVenta] = useState<number>(0);
  const [entregado, setEntregado] = useState(true);
  const [notas, setNotas] = useState('');
  const [abonos, setAbonos] = useState<PaymentRecord[]>([]);

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);

  // Selectable products = products currently in this sale + any other Disponible products
  const selectableProducts = useMemo(() => {
    if (!sale) return [];
    const saleItemIds = new Set(sale.items.map((i) => i.productId));
    return state.products.filter(
      (p) => saleItemIds.has(p.id) || (p.estado === 'Disponible' && !p.ventaId)
    );
  }, [sale, state.products]);

  useEffect(() => {
    if (!sale) return;
    setSelectedIds(sale.items.map((i) => i.productId));
    setSearch('');
    setCliente(sale.cliente);
    setTelefono(sale.telefono);
    setFecha(sale.fecha);
    setTotalVenta(sale.totalVenta);
    setEntregado(sale.entregado);
    setNotas(sale.notas);
    setAbonos(sale.abonos.map((a) => ({ ...a })));
  }, [sale]);

  const selectedProducts = useMemo(
    () => selectableProducts.filter((p) => selectedIds.includes(p.id)),
    [selectableProducts, selectedIds]
  );

  const sumLista = useMemo(
    () =>
      round2(
        selectedProducts.reduce((acc, p) => acc + p.precioFinal * Math.max(1, p.cantidad), 0)
      ),
    [selectedProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return selectableProducts;
    return selectableProducts.filter((p) =>
      `${p.codigo} ${p.nombre} ${p.categoria}`.toLowerCase().includes(q)
    );
  }, [selectableProducts, search]);

  if (!sale) return null;

  const toggleProduct = (id: string) => {
    const nextIds = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    setSelectedIds(nextIds);

    // Recalculate suggested total if user adds/removes items
    const nextSum = round2(
      selectableProducts
        .filter((p) => nextIds.includes(p.id))
        .reduce((acc, p) => acc + p.precioFinal * Math.max(1, p.cantidad), 0)
    );
    setTotalVenta(nextSum);
  };

  const totalPagadoPreview = round2(
    abonos.reduce((acc, a) => acc + Math.max(0, Number(a.montoBs) || 0), 0)
  );
  const saldoPreview = round2(Math.max(0, totalVenta - totalPagadoPreview));
  const resultingStatus =
    totalVenta > 0 && saldoPreview <= 0.01
      ? 'Vendido (100% pagado)'
      : entregado
        ? 'Entregado (Pago Parcial)'
        : 'Reservado';

  const handleUpdateAbono = (id: string, patch: Partial<PaymentRecord>) => {
    setAbonos((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const handleAddBlankAbono = () => {
    setAbonos((prev) => [
      ...prev,
      {
        id: createId('abn'),
        fecha: new Date().toISOString().slice(0, 10),
        montoBs: saldoPreview > 0 ? saldoPreview : 0,
        metodo: 'QR',
        nota: 'Abono',
      },
    ]);
  };

  const handleRemoveAbono = (id: string) => {
    setAbonos((prev) => prev.filter((a) => a.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedProducts.length === 0) return;

    updateSale(sale.id, {
      fecha,
      cliente,
      telefono,
      items: selectedProducts.map((p) => ({
        productId: p.id,
        boxId: p.boxId,
        codigo: p.codigo,
        nombre: p.nombre,
        cantidad: Math.max(1, p.cantidad),
        precioLista: round2(p.precioFinal * Math.max(1, p.cantidad)),
      })),
      totalVenta: round2(totalVenta),
      entregado,
      abonos,
      notas,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-brand-100 p-2 text-brand-700">
              <Edit3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Editar Venta — {sale.id}
              </h2>
              <p className="text-xs text-slate-500">
                Modifica cliente, ítems del combo, precio acordado, entrega o abonos. Los estados de inventario se recalculan automáticamente.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left: Product Selector (current items + available items) */}
          <div className="flex flex-col border-b border-slate-200 p-5 lg:col-span-5 lg:border-b-0 lg:border-r">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Ítems Incluidos
              </span>
              <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-700">
                {selectedIds.length} seleccionados
              </span>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar ítem..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs focus:border-brand-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="max-h-80 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  <Package className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                  No hay ítems para mostrar.
                </div>
              ) : (
                filteredProducts.map((p) => {
                  const checked = selectedIds.includes(p.id);
                  const box = boxMap.get(p.boxId);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProduct(p.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                        checked
                          ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500/30'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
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
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-slate-800">
                        {formatBsCompact(p.precioFinal * Math.max(1, p.cantidad))}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              Si desmarcas un ítem, volverá automáticamente al estado "Disponible".
            </p>
          </div>

          {/* Right: Details + Abonos Editor */}
          <div className="flex flex-col justify-between space-y-4 p-5 lg:col-span-7">
            <div className="space-y-4">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Datos de la Venta y Abonos
              </span>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    value={cliente}
                    onChange={(e) => setCliente(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    WhatsApp / Teléfono
                  </label>
                  <input
                    type="text"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Fecha</label>
                  <input
                    type="date"
                    required
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Total Venta Acordado (Bs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={totalVenta}
                    onChange={(e) => setTotalVenta(Number(e.target.value))}
                    className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-bold text-brand-900"
                  />
                  {sumLista > 0 && Math.abs(totalVenta - sumLista) > 0.01 && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Lista: {formatBsCompact(sumLista)}
                    </p>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    ¿Productos ya entregados al cliente?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Controla si un saldo pendiente figura como "Entregado (Pago Parcial)" o "Reservado".
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={entregado}
                  onChange={(e) => setEntregado(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
              </label>

              {/* Editable Abonos list */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Abonos registrados ({abonos.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddBlankAbono}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-slate-200 hover:bg-emerald-50"
                  >
                    <Plus className="h-3 w-3" /> Añadir abono
                  </button>
                </div>

                {abonos.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Sin abonos registrados.</p>
                ) : (
                  <div className="space-y-2">
                    {abonos.map((ab) => (
                      <div
                        key={ab.id}
                        className="grid grid-cols-12 items-center gap-1.5 rounded-lg bg-white p-2 ring-1 ring-slate-200/80"
                      >
                        <input
                          type="date"
                          value={ab.fecha}
                          onChange={(e) => handleUpdateAbono(ab.id, { fecha: e.target.value })}
                          className="col-span-4 rounded-md border border-slate-200 px-1.5 py-1 text-[11px]"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={ab.montoBs}
                          onChange={(e) =>
                            handleUpdateAbono(ab.id, { montoBs: Number(e.target.value) })
                          }
                          placeholder="Bs"
                          className="col-span-3 rounded-md border border-slate-200 px-2 py-1 text-right text-xs font-bold text-emerald-700"
                        />
                        <select
                          value={ab.metodo}
                          onChange={(e) =>
                            handleUpdateAbono(ab.id, {
                              metodo: e.target.value as PaymentMethod,
                            })
                          }
                          className="col-span-4 rounded-md border border-slate-200 px-1.5 py-1 text-[11px]"
                        >
                          <option value="QR">QR</option>
                          <option value="Efectivo">Efectivo</option>
                          <option value="Transferencia">Transferencia</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveAbono(ab.id)}
                          title="Quitar abono"
                          className="col-span-1 flex justify-center rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notas</label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs text-white">
                <div>
                  <span className="text-slate-400">Pagado:</span>{' '}
                  <strong className="text-emerald-300">{formatBs(totalPagadoPreview)}</strong>
                  <span className="mx-2 text-slate-600">|</span>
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
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={selectedProducts.length === 0}
                  className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Guardar Cambios
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
