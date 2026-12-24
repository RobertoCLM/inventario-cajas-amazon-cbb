import React, { useState } from 'react';
import { Download, QrCode, Share2, Trash2, Upload, X } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { downloadBlobLocally } from '../../services/pdf/pdfService';

interface PaymentQrModalProps {
  open: boolean;
  onClose: () => void;
}

const SLOTS = [
  { id: 'qr-1', defaultLabel: 'QR Cobro Principal (Cuenta 1)' },
  { id: 'qr-2', defaultLabel: 'QR Cobro Socio (Cuenta 2)' },
];

export const PaymentQrModal: React.FC<PaymentQrModalProps> = ({ open, onClose }) => {
  const { state, photos, savePaymentQr, deletePaymentQr } = useInventory();
  const [labels, setLabels] = useState<Record<string, string>>({});

  if (!open) return null;

  const savedQrs = state.cloudConfig.paymentQrs ?? [];

  const handleShareQr = async (dataUrl: string, label: string) => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const safeName = `${label.replace(/[^a-zA-Z0-9_-]/g, '_') || 'QR_Cobro'}.jpg`;
    const file = new File([blob], safeName, { type: blob.type || 'image/jpeg' });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({
          title: label,
          text: `Aquí tienes mi QR para realizar el pago (${label}) — Amazing.Goldstore`,
          files: [file],
        });
        return;
      } catch {
        // fallback to download
      }
    }
    downloadBlobLocally(blob, safeName);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Mis QRs de Cobro Bancario (1 toque para WhatsApp)
              </h3>
              <p className="text-xs text-slate-500">
                Guarda hasta 2 QRs (tuyo y de tu socio). Se guardan en tu dispositivo y se sincronizan por Google Drive.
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

        <div className="grid grid-cols-1 gap-4 overflow-y-auto p-5 sm:grid-cols-2">
          {SLOTS.map((slot) => {
            const saved = savedQrs.find((q) => q.id === slot.id);
            const photo = saved ? photos.get(saved.photoKey) : undefined;
            const currentLabel = labels[slot.id] ?? saved?.label ?? slot.defaultLabel;

            return (
              <div
                key={slot.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="space-y-3">
                  <input
                    type="text"
                    value={currentLabel}
                    onChange={(e) =>
                      setLabels((prev) => ({ ...prev, [slot.id]: e.target.value }))
                    }
                    placeholder={slot.defaultLabel}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none"
                  />

                  <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
                    {photo ? (
                      <img
                        src={photo.dataUrl}
                        alt={currentLabel}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-xs text-slate-400">
                        <QrCode className="mx-auto mb-2 h-10 w-10 text-slate-300" />
                        <p>Sin QR cargado</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5 text-brand-600" />
                    <span>{photo ? 'Cambiar' : 'Subir QR'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) savePaymentQr(slot.id, currentLabel, f);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {photo && (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleShareQr(photo.dataUrl, currentLabel)}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <Share2 className="h-3.5 w-3.5" /> Enviar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const blob = await (await fetch(photo.dataUrl)).blob();
                          downloadBlobLocally(blob, `${currentLabel.replace(/\s+/g, '_')}.jpg`);
                        }}
                        title="Descargar imagen QR"
                        className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePaymentQr(slot.id)}
                        title="Quitar QR"
                        className="rounded-xl p-1.5 text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
