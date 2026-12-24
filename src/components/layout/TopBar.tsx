import React from 'react';
import {
  Boxes,
  ChevronDown,
  Cloud,
  Download,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';

interface TopBarProps {
  onOpenQuickSale: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenQuickSale }) => {
  const {
    state,
    selectedBoxId,
    setSelectedBoxId,
    activeTab,
    setActiveTab,
    exportExcel,
    exportPdf,
    isExportingPdf,
    googleSession,
    lastGoogleEmail,
    driveAutoSyncStatus,
    isGoogleBusy,
    pullLatestFromDrive,
    connectGoogleDrive,
  } = useInventory();

  return (
    <header className="mac-topbar sticky top-0 z-30">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
        {/* Left: Compact brand mark (mobile) + minimalist box selector bar */}
        <div className="flex min-w-0 items-center gap-2">
          <div
            className="mac-squircle flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-600 text-slate-950 lg:hidden"
            title="Amazing.Goldstore"
          >
            <Boxes className="h-4 w-4 stroke-[2.3]" />
          </div>
          <span className="hidden text-xs font-extrabold tracking-tight text-slate-900 sm:inline lg:hidden">
            Amazing.Goldstore
          </span>

          <div className="mac-glass-subtle relative flex min-w-0 items-center rounded-xl transition focus-within:border-brand-400 focus-within:bg-white/90">
            <span className="hidden pl-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 md:inline">
              Lote
            </span>
            <select
              id="global-box-select"
              aria-label="Seleccionar lote activo"
              value={selectedBoxId}
              onChange={(e) => setSelectedBoxId(e.target.value)}
              className="w-full max-w-[140px] appearance-none truncate bg-transparent py-1.5 pl-2.5 pr-6 text-xs font-semibold text-slate-800 focus:outline-none sm:max-w-[230px] sm:pr-7 sm:text-sm"
            >
              <option value="ALL">Todas ({state.boxes.length} cajas)</option>
              {state.boxes.map((box) => {
                const count = state.products.filter((p) => p.boxId === box.id).length;
                return (
                  <option key={box.id} value={box.id}>
                    {box.codigo} ({count})
                  </option>
                );
              })}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
          </div>

          {googleSession ? (
            <div className="hidden items-center divide-x divide-emerald-200 overflow-hidden rounded-full bg-emerald-50 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 md:inline-flex">
              <button
                type="button"
                onClick={() => setActiveTab('cloud')}
                title={`Conectado a Google Drive (${googleSession.user.email})`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 hover:bg-emerald-100/60"
              >
                {driveAutoSyncStatus === 'saving' || driveAutoSyncStatus === 'pulling' ? (
                  <Loader2 className="h-3 w-3 animate-spin text-emerald-600" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                )}
                <span>
                  {driveAutoSyncStatus === 'saving'
                    ? 'Guardando...'
                    : driveAutoSyncStatus === 'pulling'
                      ? 'Sincronizando...'
                      : 'Drive auto-sync'}
                </span>
              </button>
              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={() => pullLatestFromDrive()}
                title="Traer últimos cambios y fotos desde Google Drive (otro dispositivo o Usuario 2)"
                className="px-2 py-1 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isGoogleBusy ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : state.cloudConfig.googleClientId ? (
            <button
              type="button"
              disabled={isGoogleBusy}
              onClick={() => connectGoogleDrive()}
              title={
                lastGoogleEmail
                  ? `Reconectar rápidamente con ${lastGoogleEmail} (sin volver a elegir cuenta)`
                  : 'Conectar tu cuenta de Google Drive y sincronizar datos + fotos'
              }
              className="hidden items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200 transition hover:bg-amber-100 md:inline-flex"
            >
              <Cloud className="h-3 w-3" />
              <span>{lastGoogleEmail ? 'Reconectar Drive' : 'Conectar Drive'}</span>
            </button>
          ) : null}
        </div>

        {/* Right: Minimalist unified action bar */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Quick AI Assistant button (always 1 tap on mobile & desktop) */}
          <button
            type="button"
            onClick={() => setActiveTab('ai')}
            title="Asistente IA (Escáner, Anuncios y Chat)"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-bold transition sm:px-2.5 ${
              activeTab === 'ai'
                ? 'border-violet-400 bg-violet-600 text-white shadow-sm'
                : 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden md:inline">IA</span>
          </button>

          {/* Segmented Import / Excel / PDF utility bar */}
          <div className="mac-glass-subtle inline-flex items-center divide-x divide-slate-900/[0.07] overflow-hidden rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('import_export')}
              title="Importar Excel / Opciones de exportación"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-brand-600 sm:px-2.5"
            >
              <Upload className="h-3.5 w-3.5 text-brand-600" />
              <span className="hidden md:inline">Importar</span>
            </button>

            <button
              type="button"
              onClick={() => exportExcel()}
              title="Descargar Excel (.xlsx)"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-emerald-600 sm:px-2.5"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Excel</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => exportPdf({ reportType: 'completo', mode: 'download' })}
              title="Exportar PDF Carta Vertical"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-white hover:text-rose-600 disabled:opacity-50 sm:px-2.5"
            >
              <FileText className="h-3.5 w-3.5 text-rose-600" />
              <span className="hidden sm:inline">{isExportingPdf ? 'PDF...' : 'PDF'}</span>
            </button>
          </div>

          {/* Compact Primary CTA */}
          <button
            type="button"
            onClick={onOpenQuickSale}
            title="Registrar Nueva Venta o Combo"
            className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-brand-600/20 transition hover:bg-brand-700 sm:gap-1.5 sm:px-3.5"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span className="sm:hidden">Venta</span>
            <span className="hidden sm:inline">Nueva Venta</span>
          </button>
        </div>
      </div>
    </header>
  );
};
