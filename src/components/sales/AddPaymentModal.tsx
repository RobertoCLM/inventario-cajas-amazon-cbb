import React, { useEffect, useState } from 'react';
import { Calendar, CreditCard, X } from 'lucide-react';
import { PaymentMethod, Sale } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import { formatBs, round2 } from '../../utils/businessRules';

interface AddPaymentModalProps {
  sale: Sale | null;
  onClose: () => void;
}

export const AddPaymentModal: React.FC<AddPaymentModalProps> = ({ sale, onClose }) => {
  const { addPaymentToSale } = useInventory();
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [montoBs, setMontoBs] = useState(0);
  const [metodo, setMetodo] = useState<PaymentMethod>('QR');
  const [nota, setNota] = useState('');
  const [nextDueDate, setNextDueDate] = useState('');

  useEffect(() => {
    if (!sale) return;
    setFecha(new Date().toISOString().slice(0, 10));
    setMontoBs(round2(sale.saldoPendiente));
    setMetodo('QR');
    setNota(`Pago #${sale.abonos.length + 1}`);
    setNextDueDate(sale.fechaProximoPago ?? '');
  }, [sale]);

  if (!sale) return null;

  const paymentNumber = sale.abonos.length + 1;
  const remainingAfter = round2(Math.max(0, sale.saldoPendiente - montoBs));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (montoBs <= 0) return;
    addPaymentToSale(
      sale.id,
      {
        fecha,
        montoBs: round2(montoBs),
        metodo,
        nota: nota.trim() || `Pago #${paymentNumber} (${metodo})`,
      },
      remainingAfter > 0 ? nextDueDate : ''
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Registrar Pago #{paymentNumber} — {sale.id}
              </h3>
              <p className="text-xs text-slate-500">
                Cliente: <strong>{sale.cliente}</strong> • Saldo actual:{' '}
                <strong className="text-amber-700">{formatBs(sale.saldoPendiente)}</strong>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fecha de este Pago
              </label>
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Método</label>
              <select
                value={metodo}
                onChange={(e) => setMetodo(e.target.value as PaymentMethod)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="QR">QR</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
              </select>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Monto del Pago (Bs)</label>
              <button
                type="button"
                onClick={() => setMontoBs(round2(sale.saldoPendiente))}
                className="text-[11px] font-bold text-emerald-700 hover:underline"
              >
                Liquidar saldo ({formatBs(sale.saldoPendiente)})
              </button>
            </div>
            <input
              type="number"
              required
              min={0.01}
              step="any"
              value={montoBs}
              onChange={(e) => setMontoBs(Number(e.target.value))}
              className="w-full rounded-xl border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-base font-bold text-emerald-900"
            />
          </div>

          {remainingAfter > 0 && (
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-amber-800">
                <Calendar className="h-3.5 w-3.5" />
                Fecha acordada para el siguiente pago (Opcional)
              </label>
              <input
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2 text-sm text-amber-950"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Referencia / Nota
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder={`Ej. Pago #${paymentNumber} por QR`}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            Saldo después de este pago:{' '}
            <strong className={remainingAfter === 0 ? 'text-emerald-700' : 'text-amber-700'}>
              {formatBs(remainingAfter)}
            </strong>
            {remainingAfter === 0 && (
              <p className="mt-1 font-semibold text-emerald-700">
                ¡Liquidado al 100%! Todos los ítems vinculados pasarán a "Vendido (100% pagado)".
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              Guardar Pago #{paymentNumber}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
