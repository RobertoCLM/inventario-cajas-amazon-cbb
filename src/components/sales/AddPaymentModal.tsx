import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CreditCard, Loader2, Sparkles, Users, X } from 'lucide-react';
import { PaymentMethod, Sale } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import { createId, formatBs, round2 } from '../../utils/businessRules';
import {
  getSavedGeminiApiKey,
  isThirdPartyPayer,
  scanPaymentReceiptFromImage,
} from '../../services/ai/geminiService';

interface AddPaymentModalProps {
  sale: Sale | null;
  onClose: () => void;
}

export const AddPaymentModal: React.FC<AddPaymentModalProps> = ({ sale, onClose }) => {
  const {
    state,
    addPaymentToSale,
    savePaymentReceiptPhoto,
    pushToast,
    getDefaultCollectorName,
  } = useInventory();

  const collectorChips = useMemo(() => {
    const set = new Map<string, string>();
    for (const d of [getDefaultCollectorName(), 'Roberto', 'Goldien']) {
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
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [horaPago, setHoraPago] = useState('');
  const [montoBs, setMontoBs] = useState(0);
  const [metodo, setMetodo] = useState<PaymentMethod>('QR');
  const [nota, setNota] = useState('');
  const [cobradoPor, setCobradoPor] = useState('');
  const [pagadorNombre, setPagadorNombre] = useState('');
  const [esPagoTercero, setEsPagoTercero] = useState(false);
  const [bancoOrigen, setBancoOrigen] = useState('');
  const [referenciaBancaria, setReferenciaBancaria] = useState('');
  const [comprobantePhotoKey, setComprobantePhotoKey] = useState<string | undefined>(undefined);
  const [nextDueDate, setNextDueDate] = useState('');
  const [scanningReceipt, setScanningReceipt] = useState(false);

  useEffect(() => {
    if (!sale) return;
    setFecha(new Date().toISOString().slice(0, 10));
    setHoraPago('');
    setMontoBs(round2(sale.saldoPendiente));
    setMetodo('QR');
    setNota(`Pago #${sale.abonos.length + 1}`);
    setCobradoPor(getDefaultCollectorName());
    setPagadorNombre('');
    setEsPagoTercero(false);
    setBancoOrigen('');
    setReferenciaBancaria('');
    setComprobantePhotoKey(undefined);
    setNextDueDate(sale.fechaProximoPago ?? '');
  }, [getDefaultCollectorName, sale]);

  if (!sale) return null;

  const paymentNumber = sale.abonos.length + 1;
  const remainingAfter = round2(Math.max(0, sale.saldoPendiente - montoBs));

  const handleScanReceipt = async (file: File) => {
    setScanningReceipt(true);
    try {
      const saved = await savePaymentReceiptPhoto(sale.id, createId('rcp'), file);
      setComprobantePhotoKey(saved.photoKey);

      const apiKey = getSavedGeminiApiKey();
      if (!apiKey) {
        pushToast({
          type: 'warning',
          title: 'Comprobante guardado — falta Gemini API Key para leerlo solo',
          detail: 'Activa tu clave gratuita en "Asistente IA" para leer fecha, monto y pagador.',
        });
        return;
      }

      const parsed = await scanPaymentReceiptFromImage(apiKey, saved.dataUrl, sale.cliente);
      if (parsed.fecha) setFecha(parsed.fecha);
      if (parsed.horaPago) setHoraPago(parsed.horaPago);
      if (parsed.montoBs > 0) setMontoBs(parsed.montoBs);
      setMetodo(parsed.metodo);
      if (parsed.pagadorNombre) {
        setPagadorNombre(parsed.pagadorNombre);
        setEsPagoTercero(isThirdPartyPayer(sale.cliente, parsed.pagadorNombre));
      }
      if (parsed.bancoOrigen) setBancoOrigen(parsed.bancoOrigen);
      if (parsed.referenciaBancaria) setReferenciaBancaria(parsed.referenciaBancaria);
      setNota(parsed.referencia || `Pago #${paymentNumber} (${parsed.metodo})`);
      const thirdParty = isThirdPartyPayer(sale.cliente, parsed.pagadorNombre);
      pushToast({
        type: 'success',
        title: thirdParty
          ? `✨ Comprobante leído (Tercero: ${parsed.pagadorNombre})`
          : '✨ Comprobante QR / Transferencia leído',
        detail: `${parsed.fecha}${parsed.horaPago ? ` ${parsed.horaPago}` : ''} • ${formatBs(parsed.montoBs)} • ${parsed.metodo}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo leer el comprobante',
        detail: err instanceof Error ? err.message : 'Verifica la imagen e intenta nuevamente.',
      });
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (montoBs <= 0) return;
    addPaymentToSale(
      sale.id,
      {
        fecha,
        horaPago: horaPago.trim() || undefined,
        montoBs: round2(montoBs),
        metodo,
        nota: nota.trim() || `Pago #${paymentNumber} (${metodo})`,
        cobradoPor: cobradoPor.trim() || getDefaultCollectorName(),
        pagadorNombre: pagadorNombre.trim() || undefined,
        esPagoTercero: pagadorNombre.trim() ? esPagoTercero : false,
        bancoOrigen: bancoOrigen.trim() || undefined,
        referenciaBancaria: referenciaBancaria.trim() || undefined,
        comprobantePhotoKey,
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

        <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-3.5 overflow-y-auto p-5">
          {/* AI QR / Bank Receipt Reader */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2.5">
            <div className="text-[11px] text-violet-950">
              <p className="font-bold">¿Te mandaron captura de pago QR / banco?</p>
              <p className="text-violet-800/80">
                La IA extrae fecha, monto, banco, referencia y detecta si pagó un tercero.
              </p>
            </div>
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-violet-700">
              {scanningReceipt ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{scanningReceipt ? 'Leyendo...' : 'Leer QR'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={scanningReceipt}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleScanReceipt(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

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

          {(metodo === 'QR' || metodo === 'Transferencia') && (
            <div
              className={`rounded-xl border p-2.5 ${
                esPagoTercero
                  ? 'border-amber-300 bg-amber-50/60'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                  <Users className="h-3 w-3 text-slate-500" />
                  Pagado por (Titular del QR / Tercero — opcional)
                </label>
                {esPagoTercero && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-200/80 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-950">
                    <AlertTriangle className="h-2.5 w-2.5" /> Tercero
                  </span>
                )}
              </div>
              <input
                type="text"
                value={pagadorNombre}
                onChange={(e) => {
                  const val = e.target.value;
                  setPagadorNombre(val);
                  setEsPagoTercero(isThirdPartyPayer(sale.cliente, val));
                }}
                placeholder={`Nombre en el banco (si no es ${sale.cliente})`}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              {(bancoOrigen || referenciaBancaria) && (
                <p className="mt-1 text-[10px] font-medium text-slate-500">
                  {[
                    bancoOrigen,
                    referenciaBancaria ? `Ref: ${referenciaBancaria}` : '',
                    horaPago ? `Hora: ${horaPago}` : '',
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Cobrado por (Usuario)
              </label>
              <input
                type="text"
                value={cobradoPor}
                onChange={(e) => setCobradoPor(e.target.value)}
                placeholder="Ej. Roberto / Goldien"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
              />
              {collectorChips.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {collectorChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setCobradoPor(chip)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                        cobradoPor.trim().toLowerCase() === chip.toLowerCase()
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-indigo-50'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Referencia / Nota
              </label>
              <input
                type="text"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder={`Ej. Pago #${paymentNumber}`}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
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
