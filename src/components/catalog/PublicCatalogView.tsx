import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Boxes,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  MessageCircle,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { formatBsCompact, round2 } from '../../utils/businessRules';
import { downloadBlobLocally } from '../../services/pdf/pdfService';

interface PublicCatalogViewProps {
  isExternalClientMode?: boolean;
  externalWhatsapp?: string;
  onExitCatalog: () => void;
}

/** Strips internal seller notes (box cost, rotation tiers, rápida/face ranges, seller tips) for customer-facing catalog */
function sanitizePublicSpecs(raw: string | undefined): string {
  if (!raw) return 'Artículo importado de Amazon • Entrega en Cochabamba.';
  const cleaned = raw
    .split(/\s*•\s*/)
    .filter(
      (part) =>
        !/^(costo\s+base|rotaci[oó]n|r[aá]pida|face|tip):/i.test(part.trim()) &&
        !/costo\s+base\s+caja/i.test(part)
    )
    .join(' • ')
    .trim();
  return cleaned || 'Artículo importado de Amazon • Entrega en Cochabamba.';
}

export const PublicCatalogView: React.FC<PublicCatalogViewProps> = ({
  isExternalClientMode = false,
  externalWhatsapp,
  onExitCatalog,
}) => {
  const { state, photos, selectedBoxId, updateCloudConfig, pushToast } = useInventory();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [cartIds, setCartIds] = useState<string[]>([]);
  const [waNumber, setWaNumber] = useState(
    externalWhatsapp || state.cloudConfig.whatsappNumber || ''
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const availableProducts = useMemo(() => {
    return state.products.filter((p) => {
      if (p.estado !== 'Disponible') return false;
      if (selectedBoxId !== 'ALL' && p.boxId !== selectedBoxId) return false;
      return true;
    });
  }, [selectedBoxId, state.products]);

  const categories = useMemo(
    () => Array.from(new Set(availableProducts.map((p) => p.categoria).filter(Boolean))).sort(),
    [availableProducts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableProducts
      .filter((p) => {
        if (category !== 'ALL' && p.categoria !== category) return false;
        if (q && !`${p.codigo} ${p.nombre} ${p.especificaciones} ${p.categoria}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          a.nombre.trim().localeCompare(b.nombre.trim(), 'es', { sensitivity: 'base', numeric: true }) ||
          a.codigo.localeCompare(b.codigo, 'es', { numeric: true })
      );
  }, [availableProducts, category, search]);

  const cleanWaDigits = (waNumber || '').replace(/\D/g, '');
  const waPrefix =
    cleanWaDigits.length === 8
      ? `591${cleanWaDigits}`
      : cleanWaDigits.length > 8
        ? cleanWaDigits
        : '';

  const buildSingleWaLink = (nombre: string, codigo: string, precio: number) => {
    const text = `Hola! Me interesa este producto del catálogo Amazing.Goldstore:\n• ${nombre} (${codigo}) — ${formatBsCompact(precio)}\n¿Sigue disponible en Cochabamba?`;
    return `https://wa.me/${waPrefix}?text=${encodeURIComponent(text)}`;
  };

  const cartProducts = useMemo(
    () => availableProducts.filter((p) => cartIds.includes(p.id)),
    [availableProducts, cartIds]
  );
  const cartTotal = round2(cartProducts.reduce((acc, p) => acc + p.precioFinal, 0));

  const buildCartWaLink = () => {
    const lines = cartProducts
      .map((p) => `• ${p.nombre} (${p.codigo}) — ${formatBsCompact(p.precioFinal)}`)
      .join('\n');
    const text = `Hola! Quisiera consultar por estos ${cartProducts.length} productos del catálogo Amazing.Goldstore:\n${lines}\nTotal ref: ${formatBsCompact(cartTotal)}\n¿Podríamos coordinar precio combo y entrega en Cochabamba?`;
    return `https://wa.me/${waPrefix}?text=${encodeURIComponent(text)}`;
  };

  const toggleCart = (id: string) => {
    setCartIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCopyCatalogUrl = () => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}?catalogo=1${waPrefix ? `&wa=${waPrefix}` : ''}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  const handleExportStandaloneHtml = () => {
    const cardsHtml = filtered
      .map((p) => {
        const photo = p.fotoKey ? photos.get(p.fotoKey)?.dataUrl : '';
        const waUrl = buildSingleWaLink(p.nombre, p.codigo, p.precioFinal);
        const esc = (s: string) =>
          s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        return `<div class="card">
          ${photo ? `<img src="${photo}" alt="${esc(p.nombre)}" />` : `<div class="noimg">Sin foto</div>`}
          <div class="body">
            <div class="meta"><span>${esc(p.categoria)}</span><span>${esc(p.codigo)}</span></div>
            <h3>${esc(p.nombre)}</h3>
            <p>${esc(sanitizePublicSpecs(p.especificaciones))}</p>
            <div class="foot">
              <strong>${formatBsCompact(p.precioFinal)}</strong>
              <a href="${waUrl}" target="_blank">Pedir por WhatsApp</a>
            </div>
          </div>
        </div>`;
      })
      .join('\n');

    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Catálogo Disponible — Amazing.Goldstore</title>
<style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a}
header{background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fff;padding:24px 16px;text-align:center}
header h1{margin:0;font-size:22px}header p{margin:6px 0 0;color:#cbd5e1;font-size:13px}
.grid{max-width:1100px;margin:20px auto;padding:0 14px 40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
.card img,.noimg{width:100%;height:210px;object-fit:cover;background:#f1f5f9;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:13px}
.body{padding:14px;display:flex;flex-direction:column;flex:1}.meta{display:flex;justify-content:space-between;font-size:11px;color:#64748b;margin-bottom:6px}
h3{margin:0 0 6px;font-size:15px;line-height:1.3}p{margin:0 0 12px;font-size:12px;color:#475569;flex:1}
.foot{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #f1f5f9;padding-top:10px}
.foot strong{font-size:18px;color:#1d4ed8}.foot a{background:#16a34a;color:#fff;text-decoration:none;padding:8px 12px;border-radius:10px;font-size:12px;font-weight:700}</style>
</head><body><header><h1>Catálogo Disponible — Amazing.Goldstore</h1><p>Cochabamba, Bolivia • Precios en Bs • Pago en efectivo o QR</p></header><div class="grid">${cardsHtml}</div></body></html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadBlobLocally(blob, `Catalogo_Cajas_Amazon_CBB_${new Date().toISOString().slice(0, 10)}.html`);
    pushToast({
      type: 'success',
      title: 'Catálogo HTML exportado',
      detail: 'Puedes enviarlo por WhatsApp o abrirlo en cualquier navegador sin conexión.',
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Storefront Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            {!isExternalClientMode && (
              <button
                type="button"
                onClick={onExitCatalog}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Volver
              </button>
            )}
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-sm">
              <Boxes className="h-5 w-5 stroke-[2.2]" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-slate-900 sm:text-base">
                Catálogo Disponible — Amazing.Goldstore
              </h1>
              <p className="text-[11px] text-slate-500">
                Cochabamba, Bolivia • {availableProducts.length} artículos disponibles • Moneda: Bs
              </p>
            </div>
          </div>

          {/* Seller Share Bar (hidden for external client links) */}
          {!isExternalClientMode && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={waNumber}
                onChange={(e) => {
                  setWaNumber(e.target.value);
                  updateCloudConfig({ whatsappNumber: e.target.value.trim() });
                }}
                placeholder="Tu WhatsApp (ej. 70712345)"
                className="w-40 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
              <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <button
                  type="button"
                  onClick={handleCopyCatalogUrl}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                  title="Copiar enlace al modo catálogo"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">{copiedLink ? 'Copiado' : 'Enlace'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportStandaloneHtml}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-white"
                  title="Descargar catálogo HTML interactivo con fotos para enviar por WhatsApp"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">HTML</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Search & Categories */}
        <div className="mx-auto max-w-6xl space-y-2.5 border-t border-slate-100 px-4 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto en el catálogo disponible..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-brand-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategory('ALL')}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                category === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Todos ({availableProducts.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  category === cat
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Catalog Grid */}
      <main className="mx-auto max-w-6xl px-4 py-6">
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-sm text-slate-500">
            No hay productos disponibles en esta categoría.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => {
              const photo = p.fotoKey ? photos.get(p.fotoKey) : undefined;
              const inCart = cartIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition hover:shadow-md ${
                    inCart ? 'border-emerald-400 ring-1 ring-emerald-400' : 'border-slate-200'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    {photo ? (
                      <img
                        src={photo.dataUrl}
                        alt={p.nombre}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-300">
                        <ImageIcon className="h-10 w-10" />
                      </div>
                    )}
                    <span className="absolute left-2.5 top-2.5 rounded-lg bg-slate-900/75 px-2 py-0.5 font-mono text-[10px] font-bold text-white backdrop-blur-sm">
                      {p.codigo}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleCart(p.id)}
                      className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold shadow-sm transition ${
                        inCart
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/90 text-slate-700 hover:bg-white'
                      }`}
                    >
                      <ShoppingCart className="h-3 w-3" />
                      {inCart ? 'En lista' : '+ Combo'}
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600">
                      {p.categoria}
                    </span>
                    <h2 className="mt-1 text-sm font-bold leading-snug text-slate-900">
                      {p.nombre}
                    </h2>
                    <p className="mt-1.5 line-clamp-3 flex-1 text-xs leading-relaxed text-slate-500">
                      {sanitizePublicSpecs(p.especificaciones)}
                    </p>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <div>
                        <span className="block text-[10px] text-slate-400">Precio</span>
                        <span className="text-lg font-extrabold text-brand-700">
                          {formatBsCompact(p.precioFinal)}
                        </span>
                      </div>
                      <a
                        href={buildSingleWaLink(p.nombre, p.codigo, p.precioFinal)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Pedir
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Floating Customer Combo Cart Bar */}
      {cartProducts.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-xl px-4">
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-2xl">
            <div className="min-w-0">
              <p className="text-xs font-bold">
                {cartProducts.length} producto{cartProducts.length > 1 ? 's' : ''} en tu consulta
              </p>
              <p className="text-[11px] text-emerald-300">
                Total ref: <strong>{formatBsCompact(cartTotal)}</strong> (consulta precio combo)
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCartIds([])}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Vaciar lista"
              >
                <X className="h-4 w-4" />
              </button>
              <a
                href={buildCartWaLink()}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                <MessageCircle className="h-4 w-4" />
                Pedir por WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
