import React, { useEffect, useState } from 'react';
import {
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  QrCode,
  Receipt,
  Share2,
  X,
} from 'lucide-react';
import { Sale } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import { downloadBlobLocally } from '../../services/pdf/pdfService';
import {
  generateSaleReceiptPdf,
  generateSaleReceiptPng,
} from '../../services/pdf/receiptService';

interface ReceiptModalProps {
  sale: Sale | null;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ sale, onClose }) => {
  const { state, photos } = useInventory();
  const [pngUrl, setPngUrl] = useState<string>('');
  const [pngBlob, setPngBlob] = useState<Blob | null>(null);
  const [pngName, setPngName] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const primaryQr = (state.cloudConfig.paymentQrs ?? [])
    .map((q) => ({ ...q, photo: photos.get(q.photoKey) }))
    .find((q) => Boolean(q.photo));

  useEffect(() => {
    if (!sale) return;
    let active = true;
    setLoading(true);
    generateSaleReceiptPng(sale)
      .then((res) => {
        if (!active) return;
        setPngUrl(res.dataUrl);
        setPngBlob(res.blob);
        setPngName(res.fileName);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sale]);

  if (!sale) return null;

  const handleShareNative = async () => {
    if (!pngBlob) return;
    const file = new File([pngBlob], pngName, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({
          title: `Recibo ${sale.id} — Amazing.Goldstore`,
          text: `Recibo de ${sale.cliente} (${sale.id})`,
          files: [file],
        });
        return;
      } catch {
        // user cancelled or unsupported -> fallback to download
      }
    }
    downloadBlobLocally(pngBlob, pngName);
  };

  const handleDownloadPdf = () => {
    const { blob, fileName } = generateSaleReceiptPdf(sale);
    downloadBlobLocally(blob, fileName);
  };

  const handleShareQr = async () => {
    if (!primaryQr?.photo) return;
    const blob = await (await fetch(primaryQr.photo.dataUrl)).blob();
    const fileName = `${primaryQr.label.replace(/\s+/g, '_')}.jpg`;
    const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ title: primaryQr.label, files: [file] });
        return;
      } catch {
        // fallback to download
      }
    }
    downloadBlobLocally(blob, fileName);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-slate-900 p-2 text-amber-400">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Nota de Entrega y Recibo — {sale.id}
              </h3>
              <p className="text-[11px] text-slate-500">
                Listo para enviar como imagen PNG por WhatsApp o imprimir en PDF Carta.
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

        <div className="flex-1 overflow-y-auto bg-slate-100 p-4">
          {loading || !pngUrl ? (
            <div className="flex h-64 items-center justify-center gap-2 text-xs font-semibold text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
              Generando recibo...
            </div>
          ) : (
            <img
              src={pngUrl}
              alt={`Recibo ${sale.id}`}
              className="mx-auto w-full rounded-xl border border-slate-200 bg-white shadow-md"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3.5">
          {primaryQr?.photo && (
            <button
              type="button"
              onClick={handleShareQr}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <QrCode className="h-3.5 w-3.5" />
              Enviar QR Pago
            </button>
          )}
          <button
            type="button"
            disabled={!pngBlob}
            onClick={handleShareNative}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            <Share2 className="h-3.5 w-3.5" />
            Compartir / WhatsApp
          </button>

          <button
            type="button"
            disabled={!pngBlob}
            onClick={() => pngBlob && downloadBlobLocally(pngBlob, pngName)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ImageIcon className="h-3.5 w-3.5 text-brand-600" />
            Descargar PNG
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
          >
            <FileText className="h-3.5 w-3.5" />
            PDF Carta
          </button>

          <button
            type="button"
            onClick={() => pngBlob && downloadBlobLocally(pngBlob, pngName)}
            className="hidden"
            aria-hidden="true"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
