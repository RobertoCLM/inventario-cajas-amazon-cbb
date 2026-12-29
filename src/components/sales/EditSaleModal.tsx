import React, { useEffect, useMemo, useState } from 'react';
import { Boxes, Calendar, Check, Edit3, Package, Plus, Search, Trash2, X } from 'lucide-react';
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
  const [itemBoxFilter, setItemBoxFilter] = useState<string | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [loteBoxId, setLoteBoxId] = useState('');
  const [loteDescripcion, setLoteDescripcion] = useState('');
  const [loteCantidadAprox, setLoteCantidadAprox] = useState<number>(1);
  const [cliente, setCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [loteNombre, setLoteNombre] = useState('');
  const [fecha, setFecha] = useState('');
  const [fechaProximoPago, setFechaProximoPago] = useState('');
  const [totalVenta, setTotalVenta] = useState<number>(0);
  const [entregado, setEntregado] = useState(true);
  const [notas, setNotas] = useState('');
  const [abonos, setAbonos] = useState<PaymentRecord[]>([]);

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);
  const isLoteLibre = Boolean(sale && (sale.tipoVenta === 'lote_libre' || sale.items.length === 0));

  const selectableProducts = useMemo(() => {
    if (!sale || isLoteLibre) return [];
    const saleItemIds = new Set(sale.items.map((i) => i.productId));
    return state.products.filter(
      (p) => saleItemIds.has(p.id) || (p.estado === 'Disponible' && !p.ventaId)
    );
  }, [isLoteLibre, sale, state.products]);

  useEffect(() => {
    if (!sale) return;
    setSelectedIds(sale.items.map((i) => i.productId));
    setItemBoxFilter('ALL');
    setSearch('');
    setLoteBoxId(sale.boxId ?? '');
    setLoteDescripcion(sale.loteDescripcion ?? '');
    setLoteCantidadAprox(sale.loteCantidadAprox ?? 1);
    setCliente(sale.cliente);
    setTelefono(sale.telefono);
    setLoteNombre(sale.loteNombre ?? '');
    setFecha(sale.fecha);
    setFechaProximoPago(sale.fechaProximoPago ?? '');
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

  const existingPriceById = useMemo(
    () => new Map((sale?.items ?? []).map((i) => [i.productId, i.precioAcordado])),
    [sale]
  );

  const getItemSoldPrice = (p: (typeof selectableProducts)[number]): number => {
    if (existingPriceById.has(p.id)) {
      return round2(existingPriceById.get(p.id)!);
    }
    if (p.precioVendidoReal > 0) {
      return round2(p.precioVendidoReal);
    }
    return round2(p.precioFinal * Math.max(1, p.cantidad));
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return selectableProducts
      .filter((p) => {
        if (itemBoxFilter !== 'ALL' && p.boxId !== itemBoxFilter) return false;
        if (q && !`${p.codigo} ${p.nombre} ${p.categoria}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort(
        (a, b) =>
          a.nombre.trim().localeCompare(b.nombre.trim(), 'es', { sensitivity: 'base', numeric: true }) ||
          a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
      );
  }, [itemBoxFilter, selectableProducts, search]);

  if (!sale) return null;

  const toggleProduct = (id: string) => {
    const nextIds = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    setSelectedIds(nextIds);

    const nextSum = round2(
      selectableProducts
        .filter((p) => nextIds.includes(p.id))
        .reduce((acc, p) => acc + getItemSoldPrice(p), 0)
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
    const nextNum = abonos.length + 1;
    setAbonos((prev) => [
      ...prev,
      {
        id: createId('abn'),
        fecha: new Date().toISOString().slice(0, 10),
        montoBs: saldoPreview > 0 ? saldoPreview : 0,
        metodo: 'QR',
        nota: `Pago #${nextNum}`,
      },
    ]);
  };

  const handleRemoveAbono = (id: string) => {
    setAbonos((prev) => prev.filter((a) => a.id !== id));
  };

  const canSave = isLoteLibre
    ? totalVenta > 0 && loteDescripcion.trim().length > 0
    : selectedProducts.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;

    updateSale(sale.id, {
      tipoVenta: isLoteLibre ? 'lote_libre' : 'articulos',
      loteNombre: loteNombre.trim(),
      boxId: isLoteLibre ? loteBoxId || null : selectedProducts[0]?.boxId ?? null,
      loteDescripcion: isLoteLibre ? loteDescripcion.trim() : undefined,
      loteCantidadAprox: isLoteLibre ? loteCantidadAprox : undefined,
      fecha,
      fechaProximoPago: saldoPreview > 0 ? fechaProximoPago : undefined,
      cliente,
      telefono,
      items: isLoteLibre
        ? []
        : selectedProducts.map((p) => ({
            productId: p.id,
            boxId: p.boxId,
            codigo: p.codigo,
            nombre: p.nombre,
            cantidad: Math.max(1, p.cantidad),
            precioLista: round2(p.precioFinal * Math.max(1, p.cantidad)),
            precioAcordado: getItemSoldPrice(p),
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
              {isLoteLibre ? <Boxes className="h-5 w-5" /> : <Edit3 className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Editar {isLoteLibre ? 'Lote para Cliente' : 'Venta'} — {sale.id}
              </h2>
              <p className="text-xs text-slate-500">
                Modifica cliente, fechas de cobro, total acordado o cualquier pago del historial (sin límite de abonos).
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
          {/* Left: Lote config OR Product selector */}
          <div className="flex flex-col border-b border-slate-200 p-5 lg:col-span-5 lg:border-b-0 lg:border-r">
            {isLoteLibre ? (
              <div className="space-y-4">
                <span className="block text-xs font-bold uppercase tracking-wider text-indigo-600">
                  1. Detalles del Lote Cliente
                </span>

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
                    <option value="">General</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Descripción del Lote *
                  </label>
                  <input
                    type="text"
                    required
                    value={loteDescripcion}
                    onChange={(e) => setLoteDescripcion(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Cantidad aprox. de piezas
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
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Ítems Incluidos
                  </span>
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-700">
                    {selectedIds.length} seleccionados
                  </span>
                </div>

                {selectedProducts.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5 rounded-xl border border-brand-100 bg-brand-50/40 p-2">
                    {[...selectedProducts]
                      .sort(
                        (a, b) =>
                          a.nombre
                            .trim()
                            .localeCompare(b.nombre.trim(), 'es', {
                              sensitivity: 'base',
                              numeric: true,
                            }) || a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
                      )
                      .map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex max-w-full items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 shadow-sm ring-1 ring-slate-200/80"
                        >
                          <span className="shrink-0 font-mono text-[10px] font-bold text-slate-900">
                            {p.codigo}
                          </span>
                          <span className="max-w-[140px] truncate text-slate-600">{p.nombre}</span>
                          <span className="shrink-0 font-bold text-emerald-700">
                            {formatBsCompact(getItemSoldPrice(p))}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleProduct(p.id)}
                            title={`Quitar ${p.codigo} de la venta`}
                            aria-label={`Quitar ${p.codigo} de la venta`}
                            className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-600 transition hover:bg-rose-100 hover:text-rose-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                  </div>
                )}

                <div className="mb-3 grid grid-cols-12 gap-1.5">
                  <select
                    aria-label="Filtrar ítems por caja en edición"
                    value={itemBoxFilter}
                    onChange={(e) => setItemBoxFilter(e.target.value)}
                    className="col-span-5 rounded-xl border border-brand-200 bg-brand-50/50 px-2 py-2 text-[11px] font-bold text-brand-900"
                  >
                    <option value="ALL">Todas ({selectableProducts.length})</option>
                    {state.boxes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.codigo}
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
                            {formatBsCompact(getItemSoldPrice(p))}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  Si desmarcas un ítem, volverá automáticamente al estado "Disponible".
                </p>
              </>
            )}
          </div>

          {/* Right: Details + Multi-Payment Editor */}
          <div className="flex flex-col justify-between space-y-4 p-5 lg:col-span-7">
            <div className="space-y-3.5">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Cliente, Fechas y Pagos ({abonos.length})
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

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2">
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-amber-700" />
                  <span className="text-xs font-bold text-amber-950">Lote del Cliente:</span>
                  <input
                    type="text"
                    value={loteNombre}
                    onChange={(e) => setLoteNombre(e.target.value)}
                    placeholder="Ej. Lote 1, Lote 2"
                    className="w-28 rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs font-bold text-amber-950"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {['', 'Lote 1', 'Lote 2', 'Lote 3'].map((preset) => (
                    <button
                      key={preset || 'none'}
                      type="button"
                      onClick={() => setLoteNombre(preset)}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                        loteNombre === preset
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white text-slate-600 ring-1 ring-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      {preset || 'Sin lote'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Fecha Entrega / Venta
                  </label>
                  <input
                    type="date"
                    required
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold"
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
                    className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-2.5 py-2 text-xs font-semibold text-amber-950"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="text-xs font-semibold text-brand-800">
                      Precio Final (Bs)
                    </label>
                    {!isLoteLibre && sumLista > 0 && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setTotalVenta(round2(sumLista * 0.9))}
                          className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          -10%
                        </button>
                        <button
                          type="button"
                          onClick={() => setTotalVenta(sumLista)}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 hover:bg-slate-200"
                        >
                          Lista
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={totalVenta}
                    onChange={(e) => setTotalVenta(Number(e.target.value))}
                    className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-bold text-brand-900"
                  />
                  {!isLoteLibre && sumLista > 0 && Math.abs(totalVenta - sumLista) > 0.01 && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Lista: {formatBsCompact(sumLista)}
                    </p>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    ¿Ya entregado al cliente?
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={entregado}
                  onChange={(e) => setEntregado(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
              </label>

              {/* Unlimited Editable Abonos List */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Cronograma de Pagos ({abonos.length} registrados)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddBlankAbono}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-slate-200 hover:bg-emerald-50"
                  >
                    <Plus className="h-3 w-3" /> Añadir Pago #{abonos.length + 1}
                  </button>
                </div>

                {abonos.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Sin pagos registrados todavía.</p>
                ) : (
                  <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                    {abonos.map((ab, idx) => (
                      <div
                        key={ab.id}
                        className="grid grid-cols-12 items-center gap-1.5 rounded-lg bg-white p-2 ring-1 ring-slate-200/80"
                      >
                        <span className="col-span-1 text-center font-mono text-[10px] font-bold text-slate-400">
                          #{idx + 1}
                        </span>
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
                          className="col-span-3 rounded-md border border-slate-200 px-1.5 py-1 text-[11px]"
                        >
                          <option value="QR">QR</option>
                          <option value="Efectivo">Efectivo</option>
                          <option value="Transferencia">Transf.</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveAbono(ab.id)}
                          title="Quitar pago"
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

            <div className="space-y-3 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs text-white">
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
                  disabled={!canSave}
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
