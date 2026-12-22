import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Megaphone,
  Sparkles,
  X,
} from 'lucide-react';
import { Product } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import {
  AdChannel,
  generateSalesAd,
  getSavedGeminiApiKey,
} from '../../services/ai/geminiService';
import { formatBsCompact, round2 } from '../../utils/businessRules';

interface AdGeneratorModalProps {
  products: Product[];
  onClose: () => void;
}

export const AdGeneratorModal: React.FC<AdGeneratorModalProps> = ({ products, onClose }) => {
  const { setActiveTab, pushToast } = useInventory();
  const [channel, setChannel] = useState<AdChannel>(
    products.length > 1 ? 'oferta_combo' : 'facebook'
  );
  const [customPrice, setCustomPrice] = useState<number>(0);
  const [extraNote, setExtraNote] = useState('');
  const [generatedText, setGeneratedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const open = products.length > 0;
  const apiKey = getSavedGeminiApiKey();

  useEffect(() => {
    if (!open) return;
    const sum = round2(
      products.reduce((acc, p) => acc + p.precioFinal * Math.max(1, p.cantidad), 0)
    );
    setCustomPrice(sum);
    setChannel(products.length > 1 ? 'oferta_combo' : 'facebook');
    setExtraNote('');
    setGeneratedText('');
    setCopied(false);
  }, [open, products]);

  if (!open) return null;

  const handleGenerate = async () => {
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita primero',
        detail: 'Te llevamos a la pestaña Asistente IA para pegarla en 10 segundos.',
      });
      onClose();
      setActiveTab('ai');
      return;
    }

    setLoading(true);
    try {
      const text = await generateSalesAd({
        apiKey,
        products,
        channel,
        customPriceBs: customPrice,
        extraNote,
      });
      setGeneratedText(text);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo generar el anuncio',
        detail: err instanceof Error ? err.message : 'Intenta nuevamente.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!generatedText) return;
    navigator.clipboard?.writeText(generatedText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  const whatsappUrl = generatedText
    ? `https://wa.me/?text=${encodeURIComponent(generatedText)}`
    : '#';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-violet-100 p-2 text-violet-700">
              <Megaphone className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Generador de Anuncios con IA ({products.length}{' '}
                {products.length === 1 ? 'producto' : 'productos'})
              </h3>
              <p className="text-xs text-slate-500">
                Listo para copiar y publicar en Facebook Marketplace o WhatsApp (Cochabamba, Bs).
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

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Selected products preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-bold text-slate-700">
              {products.length === 1 ? products[0].nombre : `Combo de ${products.length} productos:`}
            </p>
            {products.length > 1 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                {products.map((p) => (
                  <li key={p.id}>
                    <span className="font-mono font-semibold">{p.codigo}</span> — {p.nombre} (
                    {formatBsCompact(p.precioFinal)})
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Channel Segmented Selector */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Formato del anuncio
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1">
              {(
                [
                  ['facebook', 'FB Marketplace'],
                  ['whatsapp', 'WhatsApp'],
                  ['oferta_combo', 'Oferta / Combo'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChannel(id)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    channel === id
                      ? 'bg-white text-violet-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Precio a publicar (Bs)
              </label>
              <input
                type="number"
                min={1}
                step="any"
                value={customPrice}
                onChange={(e) => setCustomPrice(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Dato extra (Opcional)
              </label>
              <input
                type="text"
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                placeholder="Ej. Entrega gratis zona Norte / Nuevo sellado"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGenerate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Redactando anuncio con Gemini...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {generatedText ? 'Regenerar Anuncio' : 'Generar Anuncio con IA'}
              </>
            )}
          </button>

          {generatedText && (
            <div className="space-y-2">
              <textarea
                rows={9}
                value={generatedText}
                onChange={(e) => setGeneratedText(e.target.value)}
                className="w-full rounded-xl border border-violet-200 bg-violet-50/30 p-3 text-xs leading-relaxed text-slate-800 focus:border-violet-500 focus:bg-white focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? '¡Copiado!' : 'Copiar anuncio'}
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  Enviar a WhatsApp <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
