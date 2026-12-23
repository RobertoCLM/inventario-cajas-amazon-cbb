import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Hash,
  Image as ImageIcon,
  Loader2,
  QrCode,
  Sparkles,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { PaymentMethod, PaymentRecord, Sale } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import { formatBs, round2 } from '../../utils/businessRules';
import {
  getSavedGeminiApiKey,
  isThirdPartyPayer,
  scanPaymentReceiptFromImage,
} from '../../services/ai/geminiService';

interface PaymentQrReceiptModalProps {
  sale: Sale | null;
  payment: (PaymentRecord & { numero: number }) | null;
  onClose: () => void;
}

export const PaymentQrReceiptModal: React.FC<PaymentQrReceiptModalProps> = ({
  sale,
  payment,
  onClose,
}) => {
  const {
    photos,
    savePaymentReceiptPhoto,
    updatePaymentInSale,
    pushToast,
    setActiveTab,
    getDefaultCollectorName,
  } = useInventory();

  const [fecha, setFecha] = useState('');
  const [horaPago, setHoraPago] = useState('');
  const [montoBs, setMontoBs] = useState(0);
  const [metodo, setMetodo] = useState<PaymentMethod>('QR');
  const [pagadorNombre, setPagadorNombre] = useState('');
  const [esPagoTercero, setEsPagoTercero] = useState(false);
  const [bancoOrigen, setBancoOrigen] = useState('');
  const [referenciaBancaria, setReferenciaBancaria] = useState('');
  const [nota, setNota] = useState('');
  const [cobradoPor, setCobradoPor] = useState('');
  const [comprobantePhotoKey, setComprobantePhotoKey] = useState<string | undefined>(undefined);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | undefined>(undefined);
  const [scanning, setScanning] = useState(false);
  const [aiScannedJustNow, setAiScannedJustNow] = useState(false);

  useEffect(() => {
    if (!sale || !payment) return;
    setFecha(payment.fecha);
    setHoraPago(payment.horaPago ?? '');
    setMontoBs(payment.montoBs);
    setMetodo(payment.metodo);
    setPagadorNombre(payment.pagadorNombre ?? '');
    setEsPagoTercero(
      payment.esPagoTercero ?? isThirdPartyPayer(sale.cliente, payment.pagadorNombre)
    );
    setBancoOrigen(payment.bancoOrigen ?? '');
    setReferenciaBancaria(payment.referenciaBancaria ?? '');
    setNota(payment.nota ?? '');
    setCobradoPor(payment.cobradoPor || getDefaultCollectorName());
    setComprobantePhotoKey(payment.comprobantePhotoKey);
    const existingPhoto = payment.comprobantePhotoKey
      ? photos.get(payment.comprobantePhotoKey)?.dataUrl
      : undefined;
    setPreviewDataUrl(existingPhoto);
    setAiScannedJustNow(false);
  }, [getDefaultCollectorName, payment, photos, sale]);

  if (!sale || !payment) return null;

  const handleUploadAndScan = async (file: File) => {
    setScanning(true);
    try {
      // 1. Always compress & save the receipt image locally + Drive (Fotos/COMPROBANTES/)
      const saved = await savePaymentReceiptPhoto(sale.id, payment.id, file);
      setComprobantePhotoKey(saved.photoKey);
      setPreviewDataUrl(saved.dataUrl);

      // 2. Read with Gemini AI if API Key is configured
      const apiKey = getSavedGeminiApiKey();
      if (!apiKey) {
        pushToast({
          type: 'warning',
          title: 'Captura guardada — falta Gemini API Key para leerla sola',
          detail: 'Configura tu clave gratuita en "Asistente IA" para extraer fecha, monto y pagador automáticamente.',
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
      if (parsed.referencia) {
        setNota(parsed.referencia);
      }
      setAiScannedJustNow(true);

      const thirdParty = isThirdPartyPayer(sale.cliente, parsed.pagadorNombre);
      pushToast({
        type: 'success',
        title: thirdParty
          ? `✨ Comprobante leído (Pago de tercero: ${parsed.pagadorNombre})`
          : '✨ Comprobante QR leído con IA',
        detail: `${parsed.fecha}${parsed.horaPago ? ` ${parsed.horaPago}` : ''} • ${formatBs(parsed.montoBs)}${parsed.bancoOrigen ? ` • ${parsed.bancoOrigen}` : ''}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo leer el comprobante con IA',
        detail: err instanceof Error ? err.message : 'Verifica la imagen e intenta nuevamente.',
      });
    } finally {
      setScanning(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (montoBs <= 0) return;
    updatePaymentInSale(sale.id, payment.id, {
      fecha,
      horaPago: horaPago.trim() || undefined,
      montoBs: round2(montoBs),
      metodo,
      nota: nota.trim() || `Pago #${payment.numero} (${metodo})`,
      cobradoPor: cobradoPor.trim() || getDefaultCollectorName(),
      pagadorNombre: pagadorNombre.trim() || undefined,
      esPagoTercero: pagadorNombre.trim() ? esPagoTercero : false,
      bancoOrigen: bancoOrigen.trim() || undefined,
      referenciaBancaria: referenciaBancaria.trim() || undefined,
      comprobantePhotoKey,
    });
    onClose();
  };

  const hasApiKey = Boolean(getSavedGeminiApiKey());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-violet-100 p-2 text-violet-700">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">
                Comprobante {metodo} con IA — Pago #{payment.numero} ({sale.id})
              </h3>
              <p className="text-xs text-slate-500">
                Cliente de la venta: <strong className="text-slate-800">{sale.cliente}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-12">
          {/* Left column: Upload & Preview Receipt */}
          <div className="space-y-3 md:col-span-5">
            <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3">
              <p className="text-xs font-bold text-violet-950">
                Leer captura de pago QR / Banco
              </p>
              <p className="mt-0.5 text-[11px] text-violet-800/90">
                La IA detecta <strong>fecha, hora, monto Bs, banco, N° referencia</strong> y{' '}
                <strong>quién pagó realmente</strong> (aunque sea un tercero).
              </p>

              <div className="mt-2.5 flex flex-wrap gap-2">
                <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-violet-700">
                  {scanning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>
                    {scanning
                      ? 'Leyendo con IA...'
                      : previewDataUrl
                        ? 'Cambiar y Re-leer IA'
                        : 'Subir Captura QR'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={scanning}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAndScan(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {!hasApiKey && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setActiveTab('ai');
                  }}
                  className="mt-2 w-full rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Configura tu Gemini API Key gratuita en Asistente IA
                </button>
              )}
            </div>

            {previewDataUrl ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5">
                <img
                  src={previewDataUrl}
                  alt={`Comprobante Pago #${payment.numero}`}
                  className="max-h-72 w-full object-contain"
                />
                <div className="flex items-center justify-between border-t border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-emerald-700">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Respaldado en app y Drive
                  </span>
                  <a
                    href={previewDataUrl}
                    download={`Comprobante_${sale.id}_Pago${payment.numero}.webp`}
                    className="text-brand-600 hover:underline"
                  >
                    Descargar
                  </a>
                </div>
              </div>
            ) : (
              <label className="flex h-44 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500 transition hover:border-violet-300 hover:bg-violet-50/30">
                <Upload className="mb-2 h-6 w-6 text-slate-400" />
                <span className="font-semibold text-slate-700">
                  Sin comprobante adjunto todavía
                </span>
                <span className="mt-0.5 text-[11px] text-slate-400">
                  Toca aquí para subir la captura de WhatsApp o banco
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={scanning}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAndScan(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          {/* Right column: Extracted & Editable Payment Details */}
          <div className="space-y-3 md:col-span-7">
            {aiScannedJustNow && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Datos leídos automáticamente del comprobante. Verifica y guarda.</span>
              </div>
            )}

            {/* Payer Name & 3rd-party alert */}
            <div
              className={`rounded-xl border p-3 ${
                esPagoTercero
                  ? 'border-amber-300 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1 text-xs font-bold text-slate-800">
                  {esPagoTercero ? (
                    <Users className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  Pagado por (Titular real en el comprobante)
                </label>
                {esPagoTercero && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                    <AlertTriangle className="h-3 w-3" />
                    Pago de Tercero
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
                placeholder={`Ej. Familiar o tercero que pagó por ${sale.cliente}`}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:outline-none"
              />
              {pagadorNombre.trim() && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={esPagoTercero}
                    onChange={(e) => setEsPagoTercero(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>
                    Marcar como <strong>Pago de Tercero</strong> (no coincide con{' '}
                    <strong>{sale.cliente}</strong>)
                  </span>
                </label>
              )}
            </div>

            {/* Date, Time & Amount */}
            <div className="grid grid-cols-12 gap-2.5">
              <div className="col-span-6 sm:col-span-5">
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Calendar className="h-3 w-3" /> Fecha Pago
                </label>
                <input
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Clock className="h-3 w-3" /> Hora
                </label>
                <input
                  type="text"
                  value={horaPago}
                  onChange={(e) => setHoraPago(e.target.value)}
                  placeholder="14:35"
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
              <div className="col-span-12 sm:col-span-4">
                <label className="mb-1 block text-[11px] font-semibold text-emerald-700">
                  Monto (Bs)
                </label>
                <input
                  type="number"
                  required
                  min={0.01}
                  step="any"
                  value={montoBs}
                  onChange={(e) => setMontoBs(Number(e.target.value))}
                  className="w-full rounded-xl border border-emerald-300 bg-emerald-50/50 px-2.5 py-1.5 text-sm font-extrabold text-emerald-900"
                />
              </div>
            </div>

            {/* Bank & Reference */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Building2 className="h-3 w-3" /> Banco / Billetera
                </label>
                <input
                  type="text"
                  value={bancoOrigen}
                  onChange={(e) => setBancoOrigen(e.target.value)}
                  placeholder="Ej. Banco Unión, BNB, Yape"
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Hash className="h-3 w-3" /> N° Referencia / Operación
                </label>
                <input
                  type="text"
                  value={referenciaBancaria}
                  onChange={(e) => setReferenciaBancaria(e.target.value)}
                  placeholder="Ej. OP-849201"
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </div>

            {/* Method, Collector & Note */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Método
                </label>
                <select
                  value={metodo}
                  onChange={(e) => setMetodo(e.target.value as PaymentMethod)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="QR">QR</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Efectivo">Efectivo</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Cobrado por (Usuario)
                </label>
                <input
                  type="text"
                  value={cobradoPor}
                  onChange={(e) => setCobradoPor(e.target.value)}
                  placeholder="Ej. Roberto / Goldien"
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Nota / Detalle del Pago
              </label>
              <input
                type="text"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                placeholder={`Pago #${payment.numero}`}
                className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>

            {/* Footer buttons */}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={scanning}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Guardar en Pago #{payment.numero}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
