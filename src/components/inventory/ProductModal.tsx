import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Camera, Loader2, Minus, Plus, Sparkles, Trash2, Unlink, UserCheck, X } from 'lucide-react';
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
    uploadProductPhoto,
    removeProductPhoto,
    moveProductsToBox,
    unlinkProductFromSale,
    saveProductWithSaleSync,
    setActiveTab,
    pushToast,
  } = useInventory();
  const [targetSaleId, setTargetSaleId] = useState('');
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
  const [compradorNombre, setCompradorNombre] = useState('');
  const [compradorTelefono, setCompradorTelefono] = useState('');
  const [fotoKey, setFotoKey] = useState<string | undefined>(undefined);

  const linkedSale = useMemo(
    () => (editingProduct?.ventaId ? state.sales.find((s) => s.id === editingProduct.ventaId) ?? null : null),
    [editingProduct?.ventaId, state.sales]
  );

  // Existing sales / lotes of the typed buyer (to add this product to Lote 1 / Lote 2 instead of a new VTA)
  const buyerExistingSales = useMemo(() => {
    const q = compradorNombre.trim().toLowerCase();
    if (!q) return [];
    return state.sales.filter(
      (s) => s.cliente.trim().toLowerCase() === q && s.id !== editingProduct?.ventaId
    );
  }, [compradorNombre, editingProduct?.ventaId, state.sales]);

  useEffect(() => {
    if (targetSaleId && !buyerExistingSales.some((s) => s.id === targetSaleId)) {
      setTargetSaleId('');
    }
  }, [buyerExistingSales, targetSaleId]);

  const knownClients = useMemo(() => {
    const map = new Map<string, { nombre: string; telefono: string }>();
    for (const c of state.clients ?? []) {
      const n = c.nombre.trim();
      if (n) map.set(n.toLowerCase(), { nombre: n, telefono: c.telefono || '' });
    }
    for (const s of state.sales) {
      const n = s.cliente.trim();
      if (n && !map.has(n.toLowerCase())) {
        map.set(n.toLowerCase(), { nombre: n, telefono: s.telefono || '' });
      }
    }
    for (const p of state.products) {
      const n = (p.compradorNombre || '').trim();
      if (n && !map.has(n.toLowerCase())) {
        map.set(n.toLowerCase(), { nombre: n, telefono: p.compradorTelefono || '' });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [state.clients, state.products, state.sales]);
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
      const saleForProd = editingProduct.ventaId
        ? state.sales.find((s) => s.id === editingProduct.ventaId)
        : undefined;
      setCompradorNombre(saleForProd?.cliente ?? editingProduct.compradorNombre ?? '');
      setCompradorTelefono(saleForProd?.telefono ?? editingProduct.compradorTelefono ?? '');
      setFotoKey(editingProduct.fotoKey);
      setFotoNombre(editingProduct.fotoNombre);
      setUploadNote('');
      setTargetSaleId('');
    } else {
      setTargetSaleId('');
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
      setCompradorNombre('');
      setCompradorTelefono('');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;

    const isMovingBox = Boolean(editingProduct && boxId !== editingProduct.boxId);

    const product: Product = {
      id: editingProduct?.id ?? createId('prod'),
      boxId: isMovingBox && editingProduct ? editingProduct.boxId : boxId,
      codigo:
        isMovingBox && editingProduct
          ? editingProduct.codigo
          : codigo.trim() || createId('SKU'),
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
      compradorNombre: estado === 'Disponible' ? undefined : compradorNombre.trim() || undefined,
      compradorTelefono: estado === 'Disponible' ? undefined : compradorTelefono.trim() || undefined,
    };

    // If this product is part of a multi-item combo and the buyer changed,
    // ask whether to move ONLY this item to the new buyer or rename the whole sale.
    let moveSingleItemFromCombo = false;
    if (
      linkedSale &&
      linkedSale.items.length > 1 &&
      compradorNombre.trim() &&
      compradorNombre.trim().toLowerCase() !== linkedSale.cliente.trim().toLowerCase()
    ) {
      moveSingleItemFromCombo = window.confirm(
        `${linkedSale.id} es un combo de ${linkedSale.items.length} productos de "${linkedSale.cliente}".\n\nACEPTAR = Mover SOLO "${product.codigo}" a "${compradorNombre.trim()}" (nueva venta o lote elegido).\nCANCELAR = Cambiar el cliente de TODA la venta ${linkedSale.id}.`
      );
    }

    // Saves the product AND creates / updates its VTA-XXXX in Ventas y Abonos atomically
    saveProductWithSaleSync({
      product,
      compradorNombre: compradorNombre.trim(),
      compradorTelefono: compradorTelefono.trim(),
      targetSaleId: targetSaleId || undefined,
      moveSingleItemFromCombo,
    });

    // If box changed while editing, migrate code, photo, and linked sale references cleanly
    if (isMovingBox && editingProduct) {
      await moveProductsToBox([editingProduct.id], boxId, {
        explicitCodeByProductId: codigo.trim()
          ? { [editingProduct.id]: codigo.trim() }
          : undefined,
      });
    }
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
                onChange={(e) => {
                  const nextBoxId = e.target.value;
                  setBoxId(nextBoxId);
                  if (editingProduct && nextBoxId !== editingProduct.boxId) {
                    const targetBox = state.boxes.find((b) => b.id === nextBoxId);
                    const targetProds = state.products.filter((p) => p.boxId === nextBoxId);
                    let prefix = '';
                    for (const ep of targetProds) {
                      const m = ep.codigo.trim().match(/^([A-Z]+\d+)-/i);
                      if (m) {
                        prefix = m[1].toUpperCase();
                        break;
                      }
                    }
                    if (!prefix) {
                      const bm = (targetBox?.codigo ?? '').match(/^CAJA-(\d{1,2})/i);
                      prefix = bm
                        ? `C${bm[1].padStart(2, '0')}`
                        : (targetBox?.codigo ?? 'C01')
                            .replace(/^CAJA-/i, 'C')
                            .replace(/[^A-Z0-9]/gi, '')
                            .slice(0, 4)
                            .toUpperCase();
                    }
                    let maxSeq = 0;
                    const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
                    for (const ep of targetProds) {
                      const m = ep.codigo.trim().match(re);
                      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
                    }
                    if (codigo === editingProduct.codigo) {
                      setCodigo(`${prefix}-${String(maxSeq + 1).padStart(3, '0')}`);
                    }
                  } else if (editingProduct && nextBoxId === editingProduct.boxId) {
                    setCodigo(editingProduct.codigo);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
              >
                {state.boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.codigo}
                  </option>
                ))}
              </select>
              {editingProduct && boxId !== editingProduct.boxId && (
                <p className="mt-1 flex items-start gap-1 text-[10px] font-semibold text-indigo-700">
                  <ArrowRightLeft className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>
                    Al guardar se mudará de{' '}
                    <strong>{state.boxes.find((b) => b.id === editingProduct.boxId)?.codigo}</strong> a{' '}
                    <strong>{selectedBox?.codigo}</strong> manteniendo su foto y recalculando costos.
                  </span>
                </p>
              )}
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
              <div className="flex items-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  disabled={cantidad <= 1}
                  onClick={() => setCantidad((c) => Math.max(1, Math.round(c) - 1))}
                  aria-label="Restar cantidad"
                  className="flex h-[38px] w-9 shrink-0 items-center justify-center border-r border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={cantidad}
                  onChange={(e) => setCantidad(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                  className="h-[38px] w-full min-w-0 bg-white px-2 text-center text-sm font-bold tabular-nums text-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCantidad((c) => Math.max(1, Math.round(c) + 1))}
                  aria-label="Sumar cantidad"
                  className="flex h-[38px] w-9 shrink-0 items-center justify-center border-l border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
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
                onChange={(e) => {
                  const next = e.target.value as ProductStatus;
                  setEstado(next);
                  if (next === 'Uso Personal' && precioVendidoReal <= 0) {
                    setPrecioVendidoReal(round2(cantidad * precioFinal));
                  } else if (next === 'Regalo') {
                    setPrecioVendidoReal(0);
                  }
                }}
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
                  : estado === 'Uso Personal'
                    ? 'Monto Uso Personal (Bs)'
                    : 'Precio Vendido Real (Bs)'}
              </label>
              {estado === 'Regalo' ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800">
                  <strong>Regalo:</strong> ingreso <strong>Bs 0</strong>. Su costo prorrateado se descuenta automáticamente en negativo de la Utilidad Neta.
                </div>
              ) : estado === 'Reservado' && !isLinkedToSale ? (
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
                  {estado === 'Uso Personal' && (
                    <p className="mt-1 text-[11px] font-medium text-violet-700">
                      Monto que pagas tú mismo (suma a Utilidad Neta bajo etiqueta <strong>Personal</strong>).
                    </p>
                  )}
                  {precioVendidoReal > 0 && estado === 'Disponible' && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-700">
                      Se cambiará automáticamente a "Vendido (100% pagado)" al guardar.
                    </p>
                  )}
                  {isLinkedToSale && (
                    <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                      Monto final de este producto en {editingProduct?.ventaId}. Si lo cambias, se
                      actualiza el total y saldo de la venta.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Editable Buyer / Client Section (fixes buyer mistakes directly in Inventario) */}
          {(estado !== 'Disponible' || isLinkedToSale) && (
            <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/45 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                    <UserCheck className="h-4 w-4 text-indigo-600" />
                    ¿Quién compró este producto? (Editable)
                  </p>
                  <p className="text-[11px] text-indigo-900/75">
                    {linkedSale
                      ? `Vinculado a ${linkedSale.id}. Si hubo error de cliente, corrígelo aquí o desvincula este ítem.`
                      : 'Asigna o corrige el cliente directamente aquí (se guarda sin reemplazar a otros clientes).'}
                  </p>
                </div>
                {linkedSale && editingProduct && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `¿Desvincular "${editingProduct.codigo}" de la venta ${linkedSale.id} (${linkedSale.cliente}) para poder asignarlo a otro cliente?`
                        )
                      ) {
                        unlinkProductFromSale(editingProduct.id);
                        onClose();
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50"
                  >
                    <Unlink className="h-3.5 w-3.5" />
                    Desvincular de {linkedSale.id}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Nombre del Comprador / Cliente
                  </label>
                  <input
                    type="text"
                    value={compradorNombre}
                    onChange={(e) => setCompradorNombre(e.target.value)}
                    placeholder="Ej. Esther Miranda"
                    className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    WhatsApp / Teléfono
                  </label>
                  <input
                    type="text"
                    value={compradorTelefono}
                    onChange={(e) => setCompradorTelefono(e.target.value)}
                    placeholder="Ej. 70712345"
                    className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Live preview of what will happen in Ventas y Abonos */}
              {compradorNombre.trim() && estado !== 'Disponible' && estado !== 'Uso Personal' && estado !== 'Regalo' && (
                <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900">
                  {linkedSale ? (
                    <p>
                      Al guardar se actualiza <strong>{linkedSale.id}</strong> en Ventas y Abonos
                      (cliente: <strong>{compradorNombre.trim()}</strong>, monto de este producto:{' '}
                      <strong>{formatBs(precioVendidoReal > 0 ? precioVendidoReal : cantidad * precioFinal)}</strong>).
                    </p>
                  ) : (
                    <p>
                      Al guardar se registra automáticamente{' '}
                      <strong>{targetSaleId ? `en ${targetSaleId}` : 'una nueva venta VTA'}</strong> en
                      Ventas y Abonos para <strong>{compradorNombre.trim()}</strong> por{' '}
                      <strong>{formatBs(precioVendidoReal > 0 ? precioVendidoReal : cantidad * precioFinal)}</strong>.
                    </p>
                  )}
                  {buyerExistingSales.length > 0 && (!linkedSale || linkedSale.items.length > 1) && (
                    <select
                      value={targetSaleId}
                      onChange={(e) => setTargetSaleId(e.target.value)}
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-800"
                    >
                      <option value="">➕ Crear nueva venta para {compradorNombre.trim()}</option>
                      {buyerExistingSales.map((s) => (
                        <option key={s.id} value={s.id}>
                          📦 Sumar a {s.loteNombre ? `${s.loteNombre} (${s.id})` : s.id} • Total{' '}
                          {formatBs(s.totalVenta)} • Saldo {formatBs(s.saldoPendiente)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {knownClients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] font-bold text-slate-500">Clientes registrados:</span>
                  {knownClients.slice(0, 8).map((c) => {
                    const active =
                      compradorNombre.trim().toLowerCase() === c.nombre.toLowerCase();
                    return (
                      <button
                        key={c.nombre}
                        type="button"
                        onClick={() => {
                          setCompradorNombre(c.nombre);
                          if (c.telefono) setCompradorTelefono(c.telefono);
                        }}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-indigo-100'
                        }`}
                      >
                        {c.nombre}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
