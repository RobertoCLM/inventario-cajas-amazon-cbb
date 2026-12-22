import React, { useEffect, useState } from 'react';
import { Camera, Loader2, Sparkles, Trash2, X } from 'lucide-react';
import { Product, ProductStatus, RotationTier } from '../../types/inventory';
import { useInventory } from '../../context/InventoryContext';
import {
  DEFAULT_CATEGORIES,
  PRODUCT_STATUSES,
  createId,
  formatBs,
  round2,
} from '../../utils/businessRules';
import { formatBytes } from '../../utils/imageCompressor';
import { PhotoPickerButtons, useIsMobileOrTouch } from '../common/PhotoPickerButtons';
import { getSavedGeminiApiKey, scanProductFromImage } from '../../services/ai/geminiService';

interface ProductModalProps {
  open: boolean;
  editingProduct: Product | null;
  defaultBoxId: string;
  onClose: () => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  open,
  editingProduct,
  defaultBoxId,
  onClose,
}) => {
  const {
    state,
    photos,
    saveProduct,
    uploadProductPhoto,
    removeProductPhoto,
    setActiveTab,
    pushToast,
  } = useInventory();
  const isMobile = useIsMobileOrTouch();
  const [scanningAi, setScanningAi] = useState(false);

  const [boxId, setBoxId] = useState(defaultBoxId);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [especificaciones, setEspecificaciones] = useState('');
  const [categoria, setCategoria] = useState(DEFAULT_CATEGORIES[0]);
  const [rotacionTier, setRotacionTier] = useState<RotationTier>('');
  const [cantidad, setCantidad] = useState(1);
  const [precioMenor, setPrecioMenor] = useState(0);
  const [precioMayor, setPrecioMayor] = useState(0);
  const [precioFinal, setPrecioFinal] = useState(0);
  const [estado, setEstado] = useState<ProductStatus>('Disponible');
  const [precioVendidoReal, setPrecioVendidoReal] = useState(0);
  const [montoPagadoParcial, setMontoPagadoParcial] = useState(0);
  const [fechaPagoParcial, setFechaPagoParcial] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [montoSena, setMontoSena] = useState(0);
  const [fechaSena, setFechaSena] = useState(() => new Date().toISOString().slice(0, 10));
  const [fotoKey, setFotoKey] = useState<string | undefined>(undefined);
  const [fotoNombre, setFotoNombre] = useState<string | undefined>(undefined);
  const [uploadNote, setUploadNote] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setBoxId(editingProduct.boxId);
      setCodigo(editingProduct.codigo);
      setNombre(editingProduct.nombre);
      setEspecificaciones(editingProduct.especificaciones);
      setCategoria(editingProduct.categoria || DEFAULT_CATEGORIES[0]);
      setRotacionTier(editingProduct.rotacionTier ?? '');
      setCantidad(editingProduct.cantidad);
      setPrecioMenor(editingProduct.precioMenor);
      setPrecioMayor(editingProduct.precioMayor);
      setPrecioFinal(editingProduct.precioFinal);
      const today = new Date().toISOString().slice(0, 10);
      setEstado(editingProduct.estado);
      setPrecioVendidoReal(editingProduct.precioVendidoReal);
      setMontoPagadoParcial(editingProduct.montoPagadoParcial ?? 0);
      setFechaPagoParcial(editingProduct.fechaPagoParcial || today);
      setMontoSena(editingProduct.montoSena ?? 0);
      setFechaSena(editingProduct.fechaSena || today);
      setFotoKey(editingProduct.fotoKey);
      setFotoNombre(editingProduct.fotoNombre);
      setUploadNote('');
    } else {
      const targetBoxId =
        defaultBoxId !== 'ALL' ? defaultBoxId : state.boxes[0]?.id ?? 'box-caja-01';
      const box = state.boxes.find((b) => b.id === targetBoxId);
      const countInBox = state.products.filter((p) => p.boxId === targetBoxId).length;
      const prefix = (box?.codigo ?? 'C01')
        .replace(/^CAJA-/i, 'C')
        .replace(/[^A-Z0-9]/gi, '')
        .slice(0, 4);
      setBoxId(targetBoxId);
      setCodigo(`${prefix}-${String(countInBox + 1).padStart(3, '0')}`);
      setNombre('');
      setEspecificaciones('');
      setCategoria(DEFAULT_CATEGORIES[0]);
      setRotacionTier('');
      setCantidad(1);
      setPrecioMenor(0);
      setPrecioMayor(0);
      setPrecioFinal(0);
      const today = new Date().toISOString().slice(0, 10);
      setEstado('Disponible');
      setPrecioVendidoReal(0);
      setMontoPagadoParcial(0);
      setFechaPagoParcial(today);
      setMontoSena(0);
      setFechaSena(today);
      setFotoKey(undefined);
      setFotoNombre(undefined);
      setUploadNote('');
    }
  }, [defaultBoxId, editingProduct, open, state.boxes, state.products]);

  if (!open) return null;

  const selectedBox = state.boxes.find((b) => b.id === boxId);
  const currentPhoto = fotoKey ? photos.get(fotoKey) : undefined;
  const isLinkedToSale = Boolean(editingProduct?.ventaId);

  const handlePhotoFile = async (file: File) => {
    setUploading(true);
    try {
      const boxCode = selectedBox?.codigo ?? 'CAJA';
      const prodCode = codigo.trim() || createId('ITEM');
      const { record, stats } = await uploadProductPhoto(boxCode, prodCode, file);
      setFotoKey(record.key);
      setFotoNombre(record.fileName);
      setUploadNote(
        `Comprimida: ${formatBytes(stats.originalSizeBytes)} → ${formatBytes(stats.compressedSizeBytes)} (-${stats.savingsPercent}%)`
      );
    } finally {
      setUploading(false);
    }
  };

  const handleAiScanPhoto = async () => {
    const photoRec = fotoKey ? photos.get(fotoKey) : undefined;
    if (!photoRec) {
      pushToast({
        type: 'warning',
        title: 'Primero sube o toma una foto del producto',
      });
      return;
    }
    const apiKey = getSavedGeminiApiKey();
    if (!apiKey) {
      pushToast({
        type: 'warning',
        title: 'Configura tu Gemini API Key gratuita en Asistente IA',
        detail: 'Solo toma 30 segundos y activa el escáner con cámara.',
      });
      onClose();
      setActiveTab('ai');
      return;
    }

    setScanningAi(true);
    try {
      const suggestion = await scanProductFromImage(
        apiKey,
        photoRec.dataUrl,
        selectedBox?.tipoCambioBsUsd ?? 11.8
      );
      setNombre(suggestion.nombre);
      setEspecificaciones(suggestion.especificaciones);
      setCategoria(suggestion.categoria);
      setRotacionTier(suggestion.rotacionTier);
      setPrecioMenor(suggestion.precioMenor);
      setPrecioMayor(suggestion.precioMayor);
      setPrecioFinal(suggestion.precioFinal);
      pushToast({
        type: 'success',
        title: '✨ Producto identificado por IA',
        detail: `Precios sugeridos Cochabamba: Rápida Bs ${suggestion.precioMenor} • Face Bs ${suggestion.precioMayor} • Final Bs ${suggestion.precioFinal}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'No se pudo analizar la foto con IA',
        detail: err instanceof Error ? err.message : 'Verifica tu Gemini API Key.',
      });
    } finally {
      setScanningAi(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;

    const product: Product = {
      id: editingProduct?.id ?? createId('prod'),
      boxId,
      codigo: codigo.trim() || createId('SKU'),
      fotoKey,
      fotoNombre,
      nombre: nombre.trim(),
      especificaciones: especificaciones.trim(),
      categoria: categoria.trim() || 'Accesorios y Varios',
      rotacionTier,
      cantidad: Math.max(0, Number(cantidad) || 0),
      precioMenor: round2(precioMenor),
      precioMayor: round2(precioMayor),
      precioVentaRapida: round2(precioMenor),
      precioFace: round2(precioMayor),
      precioFinal: round2(precioFinal),
      estado,
      precioVendidoReal: round2(precioVendidoReal),
      montoPagadoParcial:
        estado === 'Entregado (Pago Parcial)' ? round2(montoPagadoParcial) : 0,
      fechaPagoParcial:
        estado === 'Entregado (Pago Parcial)'
          ? fechaPagoParcial || new Date().toISOString().slice(0, 10)
          : undefined,
      montoSena: estado === 'Reservado' ? round2(montoSena) : 0,
      fechaSena:
        estado === 'Reservado'
          ? fechaSena || new Date().toISOString().slice(0, 10)
          : undefined,
      ventaId: editingProduct?.ventaId ?? null,
    };

    saveProduct(product);
    onClose();
  };

  const allCategories = Array.from(
    new Set([...DEFAULT_CATEGORIES, ...state.products.map((p) => p.categoria).filter(Boolean)])
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {editingProduct ? `Editar Producto — ${editingProduct.codigo}` : 'Nuevo Producto'}
            </h2>
            <p className="text-xs text-slate-500">
              Si ingresas Precio Vendido Real &gt; 0, el estado no podrá quedar como "Disponible".
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {/* Photo Upload + Compression Preview */}
          <div className="flex flex-col items-start gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
              {currentPhoto ? (
                <img
                  src={currentPhoto.dataUrl}
                  alt={nombre}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Camera className="h-8 w-8 text-slate-300" />
              )}
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-slate-800">Foto del Producto</p>
              <p className="text-xs text-slate-500">
                {isMobile
                  ? 'Elige una foto de tu almacenamiento interno o tómala directo con la cámara.'
                  : 'Selecciona una imagen desde los archivos de tu PC.'}{' '}
                Se comprime automáticamente (WebP) como{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[11px]">
                  {selectedBox?.codigo ?? 'CAJA'}/{codigo || 'CODIGO'}.webp
                </code>
                .
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <PhotoPickerButtons
                  onSelectFile={handlePhotoFile}
                  loading={uploading}
                  disabled={uploading || scanningAi}
                  hasExistingPhoto={Boolean(currentPhoto)}
                />
                {currentPhoto && (
                  <button
                    type="button"
                    disabled={scanningAi || uploading}
                    onClick={handleAiScanPhoto}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50"
                  >
                    {scanningAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {scanningAi ? 'Analizando foto...' : 'Autocompletar con IA'}
                  </button>
                )}
                {currentPhoto && editingProduct && (
                  <button
                    type="button"
                    onClick={async () => {
                      await removeProductPhoto(editingProduct.id);
                      setFotoKey(undefined);
                      setFotoNombre(undefined);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Quitar
                  </button>
                )}
              </div>
              {uploadNote && <p className="mt-1.5 text-xs font-semibold text-emerald-700">{uploadNote}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Caja / Lote</label>
              <select
                value={boxId}
                onChange={(e) => setBoxId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              >
                {state.boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.codigo}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Código</label>
              <input
                type="text"
                required
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="C01-041"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-brand-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Cantidad</label>
              <input
                type="number"
                min={0}
                step={1}
                value={cantidad}
                onChange={(e) => setCantidad(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Producto / Modelo *
            </label>
            <input
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Cámara de Seguridad Wi-Fi 2K"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Categoría</label>
              <input
                list="categories-datalist"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              />
              <datalist id="categories-datalist">
                {allCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Rotación (Opcional)
              </label>
              <select
                value={rotacionTier}
                onChange={(e) => setRotacionTier(e.target.value as RotationTier)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              >
                <option value="">Sin clasificar</option>
                <option value="A">A (Muy rápida)</option>
                <option value="A/B">A/B</option>
                <option value="B">B (Media)</option>
                <option value="B/C">B/C</option>
                <option value="C">C (Nicho)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Especificaciones y Detalles
            </label>
            <textarea
              rows={2}
              value={especificaciones}
              onChange={(e) => setEspecificaciones(e.target.value)}
              placeholder="Voltaje, accesorios incluidos, tips de venta..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Precio Menor / Rápida (Bs)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={precioMenor}
                onChange={(e) => setPrecioMenor(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Precio Mayor / Face (Bs)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={precioMayor}
                onChange={(e) => setPrecioMayor(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-brand-700">
                Precio Final (Bs)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={precioFinal}
                onChange={(e) => setPrecioFinal(Number(e.target.value))}
                className="w-full rounded-xl border border-brand-300 bg-brand-50/40 px-3 py-2 text-sm font-bold text-brand-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Estado</label>
              <select
                value={estado}
                disabled={isLinkedToSale}
                onChange={(e) => setEstado(e.target.value as ProductStatus)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60"
              >
                {PRODUCT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              {isLinkedToSale && (
                <p className="mt-1 text-[11px] text-amber-700">
                  Controlado automáticamente por la venta <strong>{editingProduct?.ventaId}</strong>.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {estado === 'Reservado' && !isLinkedToSale
                  ? 'Monto de Seña / Reserva (Bs)'
                  : 'Precio Vendido Real (Bs)'}
              </label>
              {estado === 'Reservado' && !isLinkedToSale ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={montoSena}
                      onChange={(e) => setMontoSena(Number(e.target.value))}
                      placeholder="Seña Bs"
                      className="w-full rounded-xl border border-amber-300 bg-amber-50/40 px-3 py-2 text-sm font-bold text-amber-900"
                    />
                    <input
                      type="date"
                      value={fechaSena}
                      onChange={(e) => setFechaSena(e.target.value)}
                      title="Fecha de reserva / seña"
                      className="w-full rounded-xl border border-amber-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
                    />
                  </div>
                  <p className="text-[11px] text-amber-800">
                    {montoSena > 0
                      ? `Seña: ${formatBs(montoSena)} • Saldo al entregar: ${formatBs(Math.max(0, cantidad * precioFinal - montoSena))}`
                      : 'Deja en 0 si reservó sin adelanto / seña.'}
                  </p>
                </div>
              ) : (
                <>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    disabled={isLinkedToSale}
                    value={precioVendidoReal}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPrecioVendidoReal(val);
                      if (val > 0 && estado === 'Disponible') {
                        setEstado('Vendido (100% pagado)');
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-700 disabled:opacity-60"
                  />
                  {estado === 'Entregado (Pago Parcial)' && !isLinkedToSale && (
                    <div className="mt-2.5 space-y-1.5 rounded-xl border border-orange-200 bg-orange-50/60 p-2.5">
                      <span className="block text-[11px] font-bold text-orange-900">
                        Pago Parcial Recibido (Bs) y Fecha
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={montoPagadoParcial}
                          onChange={(e) => setMontoPagadoParcial(Number(e.target.value))}
                          placeholder="Abonado Bs"
                          className="w-full rounded-lg border border-orange-300 bg-white px-2.5 py-1.5 text-sm font-bold text-emerald-700"
                        />
                        <input
                          type="date"
                          value={fechaPagoParcial}
                          onChange={(e) => setFechaPagoParcial(e.target.value)}
                          title="Fecha del pago parcial"
                          className="w-full rounded-lg border border-orange-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
                        />
                      </div>
                      <p className="text-[11px] text-orange-900/80">
                        Saldo pendiente:{' '}
                        <strong>
                          {formatBs(
                            Math.max(
                              0,
                              (precioVendidoReal > 0 ? precioVendidoReal : cantidad * precioFinal) -
                                montoPagadoParcial
                            )
                          )}
                        </strong>
                      </p>
                    </div>
                  )}
                  {precioVendidoReal > 0 && estado === 'Disponible' && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-700">
                      Se cambiará automáticamente a "Vendido (100% pagado)" al guardar.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="text-xs text-slate-500">
              Total Proyectado: <strong>{formatBs(cantidad * precioFinal)}</strong>
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
              >
                Guardar Producto
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
