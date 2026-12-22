import React, { useEffect, useMemo, useState } from 'react';
import { Check, Package, Search, ShoppingBag, X } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PaymentMethod } from '../../types/inventory';
import { formatBs, formatBsCompact, round2 } from '../../utils/businessRules';

interface CreateSaleModalProps {
  open: boolean;
  initialProductIds?: string[];
  onClose: () => void;
}

export const CreateSaleModal: React.FC<CreateSaleModalProps> = ({
  open,
  initialProductIds = [],
  onClose,
}) => {
  const { state, createSale } = useInventory();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [cliente, setCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [totalVenta, setTotalVenta] = useState<number>(0);
  const [customTotalTouched, setCustomTotalTouched] = useState(false);
  const [entregado, setEntregado] = useState(true);
  const [abonoMonto, setAbonoMonto] = useState<number>(0);
  const [abonoMetodo, setAbonoMetodo] = useState<PaymentMethod>('QR');
  const [abonoNota, setAbonoNota] = useState('Pago inicial');
  const [notas, setNotas] = useState('');

  const availableProducts = useMemo(
    () => state.products.filter((p) => p.estado === 'Disponible' && !p.ventaId),
    [state.products]
  );

  const boxMap = useMemo(() => new Map(state.boxes.map((b) => [b.id, b])), [state.boxes]);

  useEffect(() => {
    if (!open) return;
    const validPreselected = initialProductIds.filter((id) =>
      availableProducts.some((p) => p.id === id)
    );
    setSelectedIds(validPreselected);
    setSearch('');
    setCliente('');
    setTelefono('');
    setFecha(new Date().toISOString().slice(0, 10));
    setCustomTotalTouched(false);
    setEntregado(true);
    setAbonoMetodo('QR');
    setAbonoNota('Pago inicial');
    setNotas('');

    const sum = validPreselected.reduce((acc, id) => {
      const p = availableProducts.find((x) => x.id === id);
      return acc + (p ? p.precioFinal * Math.max(1, p.cantidad) : 0);
    }, 0);
    setTotalVenta(round2(sum));
    setAbonoMonto(round2(sum));
  }, [availableProducts, initialProductIds, open]);

  const selectedProducts = useMemo(
    () => availableProducts.filter((p) => selectedIds.includes(p.id)),
    [availableProducts, selectedIds]
  );

  const sumLista = useMemo(
    () =>
      round2(
        selectedProducts.reduce((acc, p) => acc + p.precioFinal * Math.max(1, p.cantidad), 0)
      ),
    [selectedProducts]
  );

  useEffect(() => {
    if (!customTotalTouched) {
      setTotalVenta(sumLista);
      setAbonoMonto(sumLista);
    }
  }, [customTotalTouched, sumLista]);

  const filteredAvailable = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return availableProducts;
    return availableProducts.filter((p) =>
      `${p.codigo} ${p.nombre} ${p.categoria}`.toLowerCase().includes(q)
    );
  }, [availableProducts, search]);

  if (!open) return null;

  const toggleProduct = (id: string) => {
    setCustomTotalTouched(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const saldoPreview = round2(Math.max(0, totalVenta - abonoMonto));
  const resultingStatus =
    totalVenta > 0 && saldoPreview <= 0.01
      ? 'Vendido (100% pagado)'
      : entregado
        ? 'Entregado (Pago Parcial)'
        : 'Reservado';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedProducts.length === 0) return;

    createSale({
      fecha,
      cliente: cliente.trim() || 'Cliente Cochabamba',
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
      abonoInicial:
        abonoMonto > 0
          ? {
              montoBs: round2(abonoMonto),
              metodo: abonoMetodo,
              nota: abonoNota,
            }
          : undefined,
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
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Registrar Venta / Combo y Abono
              </h2>
              <p className="text-xs text-slate-500">
                Selecciona uno o varios productos disponibles, ajusta el precio combo y registra un abono total o parcial.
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
          {/* Left: Product Selector */}
          <div className="flex flex-col border-b border-slate-200 p-5 lg:col-span-6 lg:border-b-0 lg:border-r">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Ítems Disponibles ({availableProducts.length})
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
                placeholder="Buscar ítem disponible..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs focus:border-brand-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="max-h-80 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredAvailable.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  <Package className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                  No hay ítems disponibles que coincidan.
                </div>
              ) : (
                filteredAvailable.map((p) => {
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
                            {box?.codigo} • Cant: {p.cantidad}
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
          </div>

          {/* Right: Sale & Payment Details */}
          <div className="flex flex-col justify-between space-y-4 p-5 lg:col-span-6">
            <div className="space-y-4">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Cliente, Precio Combo y Abono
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
                    placeholder="Ej. Carlos Mendoza"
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
                    placeholder="Ej. 707-12345"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Fecha</label>
                  <input
                    type="date"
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
                    onChange={(e) => {
                      setCustomTotalTouched(true);
                      setTotalVenta(Number(e.target.value));
                    }}
                    className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-bold text-brand-900"
                  />
                  {sumLista > 0 && Math.abs(totalVenta - sumLista) > 0.01 && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Lista: {formatBsCompact(sumLista)} (Descuento combo:{' '}
                      <strong>{formatBsCompact(sumLista - totalVenta)}</strong>)
                    </p>
                  )}
                </div>
              </div>

              {/* Delivery toggle */}
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    ¿Productos ya entregados al cliente?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Si queda saldo y está entregado → "Entregado (Pago Parcial)"; si no → "Reservado".
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={entregado}
                  onChange={(e) => setEntregado(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
              </label>

              {/* Initial Payment (Abono) */}
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-900">
                    Abono Inicial (puede ser 0, parcial o 100%)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAbonoMonto(round2(totalVenta / 2))}
                      className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() => setAbonoMonto(round2(totalVenta))}
                      className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                    >
                      100%
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Monto Abonado (Bs)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={abonoMonto}
                      onChange={(e) => setAbonoMonto(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-emerald-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Método de Pago
                    </label>
                    <select
                      value={abonoMetodo}
                      onChange={(e) => setAbonoMetodo(e.target.value as PaymentMethod)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                    >
                      <option value="QR">QR</option>
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transferencia</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notas</label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej. Combo entregado en Plaza Colón, saldo el viernes"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Summary & Submit */}
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs text-white">
                <div>
                  <span className="text-slate-400">Saldo Pendiente:</span>{' '}
                  <strong className={saldoPreview > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                    {formatBs(saldoPreview)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400">Estado automático:</span>{' '}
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
                  Registrar Venta ({selectedProducts.length})
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
