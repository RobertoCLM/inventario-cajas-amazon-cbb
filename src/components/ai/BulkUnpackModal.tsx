import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { Product, RotationTier } from '../../types/inventory';
import {
  DEFAULT_CATEGORIES,
  createId,
  formatBsCompact,
  round2,
} from '../../utils/businessRules';
import { compressImageBlob } from '../../utils/imageCompressor';
import {
  getSavedGeminiApiKey,
  scanProductFromImage,
} from '../../services/ai/geminiService';

interface BulkUnpackModalProps {
  open: boolean;
  onClose: () => void;
}

interface UnpackDraftItem {
  tempId: string;
  file: File;
  previewDataUrl: string;
  codigo: string;
  status: 'queued' | 'scanning' | 'ready' | 'error';
  errorMsg?: string;
  nombre: string;
  especificaciones: string;
  categoria: string;
  rotacionTier: RotationTier;
  precioMenor: number;
  precioMayor: number;
  precioFinal: number;
}

export const BulkUnpackModal: React.FC<BulkUnpackModalProps> = ({ open, onClose }) => {
  const {
    state,
    selectedBoxId,
    saveProduct,
    uploadProductPhoto,
    setActiveTab,
    setSelectedBoxId,
    pushToast,
  } = useInventory();

  const defaultBox = useMemo(() => {
    if (selectedBoxId !== 'ALL') return selectedBoxId;
    const planned = state.boxes.find((b) => b.estadoLote === 'Planificada');
    return planned?.id ?? state.boxes[0]?.id ?? '';
  }, [selectedBoxId, state.boxes]);

  const [targetBoxId, setTargetBoxId] = useState(defaultBox);
  const [items, setItems] = useState<UnpackDraftItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const abortRef = useRef(false);

  if (!open) return null;

  const activeBox = state.boxes.find((b) => b.id === (targetBoxId || defaultBox)) ?? state.boxes[0];

  const handleSelectFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeBox) return;

    const apiKey = getSavedGeminiApiKey();
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita primero',
        detail: 'La pestaña Asistente IA te permite pegarla en 30 segundos.',
      });
      onClose();
      setActiveTab('ai');
      return;
    }

    const files = Array.from(fileList).slice(0, 30);
    const existingCount =
      state.products.filter((p) => p.boxId === activeBox.id).length + items.length;
    const prefix = activeBox.codigo
      .replace(/^CAJA-/i, 'C')
      .replace(/[^A-Z0-9]/gi, '')
      .slice(0, 5)
      .toUpperCase();

    abortRef.current = false;
    setIsProcessing(true);
    setProgress({ done: 0, total: files.length });

    // Pre-compress previews so UI shows cards immediately
    const initialDrafts: UnpackDraftItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const compressed = await compressImageBlob(f, {
        maxDimension: state.cloudConfig.maxImageDimensionPx || 800,
        quality: state.cloudConfig.imageQuality || 0.76,
      });
      const code = `${prefix}-${String(existingCount + i + 1).padStart(3, '0')}`;
      initialDrafts.push({
        tempId: createId('unp'),
        file: f,
        previewDataUrl: compressed.dataUrl,
        codigo: code,
        status: 'queued',
        nombre: f.name.replace(/\.[^.]+$/, ''),
        especificaciones: '',
        categoria: DEFAULT_CATEGORIES[0],
        rotacionTier: 'B',
        precioMenor: 60,
        precioMayor: 100,
        precioFinal: 80,
      });
    }

    setItems((prev) => [...prev, ...initialDrafts]);

    // Scan sequentially with gentle pacing for Gemini free tier
    for (let i = 0; i < initialDrafts.length; i++) {
      if (abortRef.current) break;
      const draft = initialDrafts[i];
      setItems((prev) =>
        prev.map((it) => (it.tempId === draft.tempId ? { ...it, status: 'scanning' } : it))
      );

      try {
        const res = await scanProductFromImage(
          apiKey,
          draft.previewDataUrl,
          activeBox.tipoCambioBsUsd || 11.8
        );
        setItems((prev) =>
          prev.map((it) =>
            it.tempId === draft.tempId
              ? {
                  ...it,
                  status: 'ready',
                  nombre: res.nombre,
                  especificaciones: res.especificaciones,
                  categoria: res.categoria,
                  rotacionTier: res.rotacionTier,
                  precioMenor: res.precioMenor,
                  precioMayor: res.precioMayor,
                  precioFinal: res.precioFinal,
                }
              : it
          )
        );
      } catch (err) {
        setItems((prev) =>
          prev.map((it) =>
            it.tempId === draft.tempId
              ? {
                  ...it,
                  status: 'error',
                  errorMsg: err instanceof Error ? err.message : 'Error analizando foto',
                }
              : it
          )
        );
      }

      setProgress({ done: i + 1, total: files.length });
      if (i < initialDrafts.length - 1) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    }

    setIsProcessing(false);
  };

  const updateDraft = (tempId: string, patch: Partial<UnpackDraftItem>) => {
    setItems((prev) => prev.map((it) => (it.tempId === tempId ? { ...it, ...patch } : it)));
  };

  const removeDraft = (tempId: string) => {
    setItems((prev) => prev.filter((it) => it.tempId !== tempId));
  };

  const handleSaveAll = async () => {
    if (!activeBox || items.length === 0) return;
    setIsSaving(true);
    try {
      for (const draft of items) {
        const { record } = await uploadProductPhoto(activeBox.codigo, draft.codigo, draft.file);
        const prod: Product = {
          id: `${activeBox.id}-${draft.codigo.toLowerCase()}-${createId('p').slice(-4)}`,
          boxId: activeBox.id,
          codigo: draft.codigo,
          fotoKey: record.key,
          fotoNombre: record.fileName,
          nombre: draft.nombre.trim() || `Producto ${draft.codigo}`,
          especificaciones: draft.especificaciones.trim(),
          categoria: draft.categoria,
          rotacionTier: draft.rotacionTier,
          cantidad: 1,
          precioMenor: round2(draft.precioMenor),
          precioMayor: round2(draft.precioMayor),
          precioVentaRapida: round2(draft.precioMenor),
          precioFace: round2(draft.precioMayor),
          precioFinal: round2(draft.precioFinal),
          estado: 'Disponible',
          precioVendidoReal: 0,
          ventaId: null,
        };
        saveProduct(prod);
      }

      setSelectedBoxId(activeBox.id);
      pushToast({
        type: 'success',
        title: `¡${items.length} productos guardados en ${activeBox.codigo}!`,
        detail: 'Todas las fotos fueron comprimidas y guardadas automáticamente.',
      });
      setItems([]);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const totalProjectedFinal = round2(items.reduce((acc, it) => acc + (it.precioFinal || 0), 0));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 p-2.5 text-white">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Modo Desempaque Rápido con IA (Carga Masiva de Fotos)
              </h2>
              <p className="text-xs text-slate-500">
                Sube hasta 30 fotos de golpe desde tu celular o carpeta <code>fotos/</code> y Gemini identifica cada producto con precios para Cochabamba (Bs).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current = true;
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-slate-600">Caja destino:</label>
            <select
              value={activeBox?.id ?? ''}
              disabled={isProcessing || isSaving}
              onChange={(e) => setTargetBoxId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {state.boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codigo} — {b.nombre}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-violet-700">
            <Upload className="h-4 w-4" />
            <span>{items.length > 0 ? 'Agregar más fotos' : 'Seleccionar 10–30 fotos'}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={isProcessing || isSaving}
              className="hidden"
              onChange={(e) => {
                handleSelectFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {/* Live Progress Strip */}
        {isProcessing && (
          <div className="border-b border-violet-200 bg-violet-50 px-5 py-2.5 text-xs text-violet-950">
            <div className="flex items-center justify-between font-bold">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600" />
                Analizando foto {Math.min(progress.done + 1, progress.total)} de {progress.total} con Gemini...
              </span>
              <button
                type="button"
                onClick={() => {
                  abortRef.current = true;
                }}
                className="text-rose-600 underline"
              >
                Detener cola
              </button>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-violet-200">
              <div
                className="h-full bg-violet-600 transition-all"
                style={{
                  width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Draft Items Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 py-14 text-center">
              <Sparkles className="h-10 w-10 text-violet-400" />
              <h3 className="mt-3 text-sm font-bold text-slate-800">
                Listo para desempacar {activeBox?.codigo ?? 'tu nueva caja'}
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Selecciona varias fotos a la vez. La IA generará código correlativo, nombre, especificaciones, categoría y precios sugeridos (Venta Rápida, Face y Precio Final en Bs) para que revises y guardes todo en 1 clic.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {items.map((item) => (
                <div
                  key={item.tempId}
                  className={`flex gap-3 rounded-xl border p-3 transition ${
                    item.status === 'scanning'
                      ? 'border-violet-300 bg-violet-50/40'
                      : item.status === 'error'
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                    <img
                      src={item.previewDataUrl}
                      alt={item.nombre}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute left-1 top-1 rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {item.codigo}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      {item.status === 'scanning' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700">
                          <Loader2 className="h-3 w-3 animate-spin" /> Identificando...
                        </span>
                      ) : item.status === 'ready' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Listo ({item.rotacionTier || 'B'})
                        </span>
                      ) : item.status === 'error' ? (
                        <span className="truncate text-[11px] font-semibold text-rose-600">
                          Manual ({item.errorMsg?.slice(0, 36)})
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">En cola...</span>
                      )}

                      <button
                        type="button"
                        onClick={() => removeDraft(item.tempId)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={item.nombre}
                      onChange={(e) => updateDraft(item.tempId, { nombre: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-900"
                    />

                    <select
                      value={item.categoria}
                      onChange={(e) => updateDraft(item.tempId, { categoria: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700"
                    >
                      {DEFAULT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <span className="block text-[9px] font-semibold uppercase text-slate-400">
                          Rápida
                        </span>
                        <input
                          type="number"
                          step="any"
                          value={item.precioMenor}
                          onChange={(e) =>
                            updateDraft(item.tempId, { precioMenor: Number(e.target.value) })
                          }
                          className="w-full rounded border border-slate-200 px-1.5 py-0.5 text-xs"
                        />
                      </div>
                      <div>
                        <span className="block text-[9px] font-semibold uppercase text-slate-400">
                          Face
                        </span>
                        <input
                          type="number"
                          step="any"
                          value={item.precioMayor}
                          onChange={(e) =>
                            updateDraft(item.tempId, { precioMayor: Number(e.target.value) })
                          }
                          className="w-full rounded border border-slate-200 px-1.5 py-0.5 text-xs"
                        />
                      </div>
                      <div>
                        <span className="block text-[9px] font-semibold uppercase text-brand-600">
                          P. Final
                        </span>
                        <input
                          type="number"
                          step="any"
                          value={item.precioFinal}
                          onChange={(e) =>
                            updateDraft(item.tempId, { precioFinal: Number(e.target.value) })
                          }
                          className="w-full rounded border border-brand-300 bg-brand-50/40 px-1.5 py-0.5 text-xs font-bold text-brand-900"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-xs text-slate-600">
            <strong>{items.length}</strong> productos en lote • Proyección P. Final:{' '}
            <strong className="text-brand-700">{formatBsCompact(totalProjectedFinal)}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
                onClose();
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={items.length === 0 || isProcessing || isSaving}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {isSaving
                ? 'Guardando productos y fotos...'
                : `Guardar ${items.length} en ${activeBox?.codigo ?? 'Caja'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
