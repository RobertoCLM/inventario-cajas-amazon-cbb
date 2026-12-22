import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Edit3, Plus, Trash2, X } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { Box, BoxExpense } from '../../types/inventory';
import {
  computeBoxSummary,
  createId,
  formatBs,
  formatBsCompact,
  formatPct,
  getBoxExtraExpensesTotal,
  round2,
} from '../../utils/businessRules';

const QUICK_EXPENSE_CONCEPTS = [
  'Pasaje / Taxi recojo',
  'Adaptadores UK → Bolivia',
  'Pilas / Baterías prueba',
  'Bolsas / Empaque',
  'Publicidad Facebook',
];

export const BoxesView: React.FC = () => {
  const { state, saveBox, deleteBox, setSelectedBoxId, setActiveTab } = useInventory();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Box | null>(null);

  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [fechaCompra, setFechaCompra] = useState('');
  const [costoPagadoBs, setCostoPagadoBs] = useState(1800);
  const [tipoCambioBsUsd, setTipoCambioBsUsd] = useState(11.8);
  const [estadoLote, setEstadoLote] = useState<Box['estadoLote']>('Activa');
  const [notas, setNotas] = useState('');
  const [gastos, setGastos] = useState<BoxExpense[]>([]);
  const [newExpConcept, setNewExpConcept] = useState('');
  const [newExpMonto, setNewExpMonto] = useState<number>(0);
  const [newExpFecha, setNewExpFecha] = useState(() => new Date().toISOString().slice(0, 10));

  const openModal = (box: Box | null) => {
    setEditing(box);
    if (box) {
      setCodigo(box.codigo);
      setNombre(box.nombre);
      setProveedor(box.proveedor);
      setFechaCompra(box.fechaCompra);
      setCostoPagadoBs(box.costoPagadoBs);
      setTipoCambioBsUsd(box.tipoCambioBsUsd);
      setEstadoLote(box.estadoLote);
      setNotas(box.notas);
      setGastos((box.gastosAdicionales ?? []).map((g) => ({ ...g })));
    } else {
      const nextNum = String(state.boxes.length + 1).padStart(2, '0');
      setCodigo(`CAJA-${nextNum}`);
      setNombre(`Caja ${nextNum} — Nuevo Lote Amazon`);
      setProveedor('Liquidación Amazon Cochabamba');
      setFechaCompra(new Date().toISOString().slice(0, 10));
      setCostoPagadoBs(1800);
      setTipoCambioBsUsd(11.8);
      setEstadoLote('Planificada');
      setNotas('');
      setGastos([]);
    }
    setNewExpConcept('');
    setNewExpMonto(0);
    setNewExpFecha(new Date().toISOString().slice(0, 10));
    setModalOpen(true);
  };

  const handleAddExpense = () => {
    if (!newExpConcept.trim() || newExpMonto <= 0) return;
    setGastos((prev) => [
      ...prev,
      {
        id: createId('exp'),
        fecha: newExpFecha || new Date().toISOString().slice(0, 10),
        concepto: newExpConcept.trim(),
        montoBs: round2(newExpMonto),
      },
    ]);
    setNewExpConcept('');
    setNewExpMonto(0);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codigo.trim()) return;
    saveBox({
      id: editing?.id ?? createId('box'),
      codigo: codigo.trim().toUpperCase(),
      nombre: nombre.trim() || codigo.trim().toUpperCase(),
      proveedor: proveedor.trim(),
      fechaCompra,
      costoPagadoBs: round2(costoPagadoBs),
      gastosAdicionales: gastos,
      tipoCambioBsUsd: round2(tipoCambioBsUsd || 11.8),
      estadoLote,
      notas: notas.trim(),
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    });
    setModalOpen(false);
  };

  const summaries = useMemo(
    () =>
      state.boxes.map((box) => ({
        box,
        kpi: computeBoxSummary(state.boxes, state.products, state.sales, box.id),
      })),
    [state.boxes, state.products, state.sales]
  );

  const consolidated = useMemo(
    () => computeBoxSummary(state.boxes, state.products, state.sales, 'ALL'),
    [state.boxes, state.products, state.sales]
  );

  const chartData = summaries.map(({ box, kpi }) => ({
    codigo: box.codigo,
    costoBase: kpi.costoBaseCaja,
    utilidadProyectada: kpi.utilidadNetaProyectada,
    cobradoReal: kpi.ingresoCobradoReal,
    porCobrar: kpi.porCobrarCalle,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Comparativo Multi-Caja (CAJA-01, CAJA-02-11, CAJA-03-12)
          </h1>
          <p className="text-xs text-slate-500">
            Evalúa inversión, proyecciones Rápida vs. Face vs. Final, Utilidad Neta Proyectada corregida y % de recuperación real por lote.
          </p>
        </div>
        <button
          onClick={() => openModal(null)}
          className="inline-flex items-center gap-1.5 self-start rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700 sm:self-auto"
        >
          <Plus className="h-4 w-4" /> Nueva Caja / Lote
        </button>
      </div>

      {/* Comparative Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-sm font-bold text-slate-900">
          Inversión vs. Utilidad Proyectada vs. Dinero Cobrado Real por Caja
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Utilidad Neta Proyectada calculada siempre como (Precio Final − Costo Base).
        </p>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="codigo" tick={{ fontSize: 12, fontWeight: 600, fill: '#334155' }} />
              <YAxis tick={{ fontSize: 11, fill: '#475569' }} tickFormatter={(v) => `Bs ${v}`} />
              <Tooltip
                formatter={(v: number) => formatBs(v)}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="costoBase" name="Costo Base (Bs)" fill="#64748b" radius={[4, 4, 0, 0]} />
              <Bar
                dataKey="utilidadProyectada"
                name="Utilidad Neta Proy. (Bs)"
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="cobradoReal"
                name="Cobrado Real (Bs)"
                fill="#10b981"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="porCobrar"
                name="Por Cobrar Calle (Bs)"
                fill="#f59e0b"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Detailed Multi-Box Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="px-4 py-3">Lote / Caja</th>
                <th className="px-3 py-3 text-center">Ítems</th>
                <th className="px-3 py-3 text-right">Costo Base</th>
                <th className="px-3 py-3 text-right">Proy. Rápida</th>
                <th className="px-3 py-3 text-right">Proy. Face</th>
                <th className="px-3 py-3 text-right">Proy. Final</th>
                <th className="px-3 py-3 text-right">Utilidad Proy.</th>
                <th className="px-3 py-3 text-right">Cobrado Real</th>
                <th className="px-3 py-3 text-right">Por Cobrar</th>
                <th className="px-3 py-3 text-right">% Recup. Real</th>
                <th className="px-4 py-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summaries.map(({ box, kpi }) => (
                <tr key={box.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBoxId(box.id);
                        setActiveTab('inventory');
                      }}
                      className="text-left group"
                    >
                      <span className="font-mono font-bold text-brand-700 group-hover:underline">
                        {box.codigo}
                      </span>
                      <span
                        className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          box.estadoLote === 'Activa'
                            ? 'bg-emerald-100 text-emerald-800'
                            : box.estadoLote === 'Liquidada'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {box.estadoLote}
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-500">{box.nombre}</p>
                    </button>
                  </td>
                  <td className="px-3 py-3 text-center font-semibold">
                    {kpi.totalItems}{' '}
                    <span className="text-[10px] text-slate-400">({kpi.totalUnidades} u.)</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-slate-800">
                    {formatBsCompact(kpi.costoBaseCaja)}
                    {getBoxExtraExpensesTotal(box) > 0 && (
                      <div className="text-[10px] font-normal text-amber-700">
                        Base {formatBsCompact(box.costoPagadoBs)} + Ext.{' '}
                        {formatBsCompact(getBoxExtraExpensesTotal(box))}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right text-sky-700">
                    {formatBsCompact(kpi.proyeccionVentaRapida)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right text-indigo-700">
                    {formatBsCompact(kpi.proyeccionFace)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-brand-700">
                    {formatBsCompact(kpi.proyeccionPrecioFinal)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-3 text-right font-bold ${
                      kpi.utilidadNetaProyectada >= 0 ? 'text-slate-900' : 'text-rose-600'
                    }`}
                  >
                    {formatBsCompact(kpi.utilidadNetaProyectada)}
                    <div className="text-[10px] font-normal text-slate-400">
                      ROI {formatPct(kpi.roiProyectadoPct)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-emerald-700">
                    {formatBsCompact(kpi.ingresoCobradoReal)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-amber-700">
                    {formatBsCompact(kpi.porCobrarCalle)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <span
                      className={`inline-block rounded-lg px-2 py-1 font-bold ${
                        kpi.porcentajeRecuperacionReal >= 100
                          ? 'bg-emerald-100 text-emerald-800'
                          : kpi.porcentajeRecuperacionReal > 0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {formatPct(kpi.porcentajeRecuperacionReal)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openModal(box)}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                        title="Editar parámetros de la caja"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `¿Eliminar la caja ${box.codigo} y sus ${kpi.totalItems} ítems?`
                            )
                          ) {
                            deleteBox(box.id);
                          }
                        }}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                        title="Eliminar caja"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td className="px-4 py-3 uppercase text-slate-600">TOTAL ACUMULADO</td>
                <td className="px-3 py-3 text-center">{consolidated.totalItems}</td>
                <td className="px-3 py-3 text-right">{formatBsCompact(consolidated.costoBaseCaja)}</td>
                <td className="px-3 py-3 text-right text-sky-700">
                  {formatBsCompact(consolidated.proyeccionVentaRapida)}
                </td>
                <td className="px-3 py-3 text-right text-indigo-700">
                  {formatBsCompact(consolidated.proyeccionFace)}
                </td>
                <td className="px-3 py-3 text-right text-brand-700">
                  {formatBsCompact(consolidated.proyeccionPrecioFinal)}
                </td>
                <td className="px-3 py-3 text-right">
                  {formatBsCompact(consolidated.utilidadNetaProyectada)}
                </td>
                <td className="px-3 py-3 text-right text-emerald-700">
                  {formatBsCompact(consolidated.ingresoCobradoReal)}
                </td>
                <td className="px-3 py-3 text-right text-amber-700">
                  {formatBsCompact(consolidated.porCobrarCalle)}
                </td>
                <td className="px-3 py-3 text-right">
                  {formatPct(consolidated.porcentajeRecuperacionReal)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Create/Edit Box Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? `Editar Lote ${editing.codigo}` : 'Registrar Nueva Caja'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 p-6">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Código Lote *
                  </label>
                  <input
                    type="text"
                    required
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    placeholder="CAJA-03-12"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Estado Lote
                  </label>
                  <select
                    value={estadoLote}
                    onChange={(e) => setEstadoLote(e.target.value as Box['estadoLote'])}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="Activa">Activa</option>
                    <option value="Planificada">Planificada</option>
                    <option value="Liquidada">Liquidada</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nombre / Descripción
                </label>
                <input
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Costo Pagado Caja (Bs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="10"
                    value={costoPagadoBs}
                    onChange={(e) => setCostoPagadoBs(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Cambio (Bs/USD)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.1"
                    value={tipoCambioBsUsd}
                    onChange={(e) => setTipoCambioBsUsd(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Proveedor / Tipo
                  </label>
                  <input
                    type="text"
                    value={proveedor}
                    onChange={(e) => setProveedor(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Fecha Compra
                  </label>
                  <input
                    type="date"
                    value={fechaCompra}
                    onChange={(e) => setFechaCompra(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Additional Box Expenses (pasajes, adaptadores, pilas, publicidad FB) */}
              <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-950">
                    Gastos Adicionales de la Caja ({gastos.length})
                  </span>
                  <span className="text-xs font-extrabold text-amber-900">
                    +{formatBs(round2(gastos.reduce((acc, g) => acc + g.montoBs, 0)))}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {QUICK_EXPENSE_CONCEPTS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewExpConcept(c)}
                      className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-amber-200 hover:bg-amber-100"
                    >
                      + {c}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    value={newExpConcept}
                    onChange={(e) => setNewExpConcept(e.target.value)}
                    placeholder="Concepto (ej. Taxi, adaptadores)"
                    className="col-span-5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={newExpMonto || ''}
                    onChange={(e) => setNewExpMonto(Number(e.target.value))}
                    placeholder="Bs"
                    className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right text-xs font-bold"
                  />
                  <input
                    type="date"
                    value={newExpFecha}
                    onChange={(e) => setNewExpFecha(e.target.value)}
                    className="col-span-3 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddExpense}
                    className="col-span-1 flex items-center justify-center rounded-lg bg-amber-600 text-white hover:bg-amber-700"
                    title="Agregar gasto"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {gastos.length > 0 && (
                  <ul className="max-h-28 divide-y divide-amber-200/60 overflow-y-auto rounded-lg bg-white px-2.5 text-xs">
                    {gastos.map((g) => (
                      <li key={g.id} className="flex items-center justify-between py-1.5">
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-800">{g.concepto}</span>
                          <span className="ml-1.5 text-[10px] text-slate-400">{g.fecha}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-amber-800">{formatBs(g.montoBs)}</span>
                          <button
                            type="button"
                            onClick={() => setGastos((prev) => prev.filter((x) => x.id !== g.id))}
                            className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notas</label>
                <textarea
                  rows={2}
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700"
                >
                  Guardar Caja
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
