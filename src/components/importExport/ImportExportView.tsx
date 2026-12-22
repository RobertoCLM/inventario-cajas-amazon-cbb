import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { ExcelImportResult } from '../../services/excel/excelService';
import { PdfReportType } from '../../services/pdf/pdfService';
import { formatBytes } from '../../utils/imageCompressor';

export const ImportExportView: React.FC = () => {
  const {
    state,
    selectedBoxId,
    isImporting,
    isExportingPdf,
    isGoogleBusy,
    googleSession,
    importExcelFile,
    loadWorkspaceSamples,
    exportExcel,
    exportPdf,
    uploadExcelToDrive,
    uploadPdfToDrive,
    clearAuditLogs,
    setSelectedBoxId,
    setActiveTab,
  } = useInventory();

  const [overrideBoxCode, setOverrideBoxCode] = useState('');
  const [overrideCostoBs, setOverrideCostoBs] = useState('');
  const [replaceExistingBox, setReplaceExistingBox] = useState(true);
  const [lastResult, setLastResult] = useState<ExcelImportResult | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // PDF Carta Vertical options
  const [pdfReportType, setPdfReportType] = useState<PdfReportType>('completo');
  const [pdfBoxId, setPdfBoxId] = useState<string | 'ALL'>(selectedBoxId);
  const [pdfIncludePhotos, setPdfIncludePhotos] = useState(true);

  const handleFile = async (file: File) => {
    const res = await importExcelFile(file, {
      overrideBoxCode: overrideBoxCode.trim() || undefined,
      overrideCostoBs: overrideCostoBs ? Number(overrideCostoBs) : undefined,
      replaceExistingBox,
    });
    setLastResult(res);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-lg font-extrabold text-slate-900">
          Importar Excel (.xlsx) y Exportables (Excel, PDF Carta Vertical y Google Drive)
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Importa tus libros de inventario con auditoría automática, descarga o imprime reportes en{' '}
          <strong>PDF Tamaño Carta Vertical (215,9 × 279,4 mm)</strong> o súbelos directo a tu carpeta{' '}
          <code className="rounded bg-slate-100 px-1">Exportables/</code> en Google Drive.
        </p>
      </div>

      {/* PDF Carta Vertical Export Card */}
      <div className="rounded-2xl border border-rose-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-rose-100 p-2.5 text-rose-700">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Exportar PDF para Impresión — Tamaño Carta Vertical
                </h2>
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                  US Letter • 21,6 × 27,9 cm
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Listo para imprimir con encabezados repetidos, numeración de páginas, fotos en miniatura y totales en Bs.
              </p>
            </div>
          </div>

          {/* Minimalist Action Bar for PDF */}
          <div className="inline-flex shrink-0 flex-wrap items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80 self-start lg:self-auto">
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() =>
                exportPdf({
                  boxId: pdfBoxId,
                  reportType: pdfReportType,
                  mode: 'download',
                  includePhotos: pdfIncludePhotos,
                })
              }
              className="inline-flex items-center gap-1.5 bg-rose-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {isExportingPdf ? 'Generando...' : 'Descargar PDF'}
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() =>
                exportPdf({
                  boxId: pdfBoxId,
                  reportType: pdfReportType,
                  mode: 'print',
                  includePhotos: pdfIncludePhotos,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-slate-950 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" />
              Imprimir
            </button>

            <button
              type="button"
              disabled={isGoogleBusy || isExportingPdf}
              onClick={() =>
                uploadPdfToDrive({
                  boxId: pdfBoxId,
                  reportType: pdfReportType,
                  includePhotos: pdfIncludePhotos,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-brand-700 transition hover:bg-white disabled:opacity-50"
              title={
                googleSession
                  ? 'Guardar este PDF en Google Drive /Exportables'
                  : 'Conectar Google Drive para subir este PDF'
              }
            >
              <CloudUpload className="h-3.5 w-3.5" />
              Guardar en Drive
            </button>
          </div>
        </div>

        {/* PDF Options */}
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3.5 sm:grid-cols-12 sm:items-center">
          <div className="sm:col-span-5">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Tipo de Reporte
            </label>
            <select
              value={pdfReportType}
              onChange={(e) => setPdfReportType(e.target.value as PdfReportType)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="completo">Reporte Completo (KPIs + Inventario + Ventas)</option>
              <option value="catalogo">Catálogo para Clientes (Solo Disponibles y Precio Final)</option>
              <option value="cobranza">Cobranza (Ventas_y_Abonos + Saldos + Historial)</option>
            </select>
          </div>

          <div className="sm:col-span-4">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Caja / Alcance
            </label>
            <select
              value={pdfBoxId}
              onChange={(e) => setPdfBoxId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="ALL">Todas las Cajas ({state.boxes.length} lotes)</option>
              {state.boxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codigo} — {b.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 sm:pt-4">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={pdfIncludePhotos}
                onChange={(e) => setPdfIncludePhotos(e.target.checked)}
                disabled={pdfReportType === 'cobranza'}
                className="h-4 w-4 rounded border-slate-300 text-rose-600"
              />
              Incluir fotos en PDF
            </label>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Importer Card */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-brand-100 p-2 text-brand-700">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Importar Archivo Excel (.xlsx)</h2>
              <p className="text-xs text-slate-500">
                Detecta columnas, extrae fotos incrustadas y corrige fórmulas/estados automáticamente.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Código de Caja (Opcional)
              </label>
              <input
                type="text"
                value={overrideBoxCode}
                onChange={(e) => setOverrideBoxCode(e.target.value)}
                placeholder="Auto-detectar (ej. CAJA-03-12)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Costo Pagado Caja Bs (Opcional)
              </label>
              <input
                type="number"
                value={overrideCostoBs}
                onChange={(e) => setOverrideCostoBs(e.target.value)}
                placeholder="Auto-detectar (ej. 1800)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={replaceExistingBox}
              onChange={(e) => setReplaceExistingBox(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
            />
            Si el código de caja ya existe, reemplazar sus ítems con los del Excel importado
          </label>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFile(file);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition ${
              dragActive
                ? 'border-brand-500 bg-brand-50'
                : 'border-slate-300 bg-slate-50/70 hover:border-brand-400 hover:bg-brand-50/30'
            }`}
          >
            <FileSpreadsheet className="h-9 w-9 text-brand-600" />
            <p className="mt-2.5 text-sm font-bold text-slate-800">
              {isImporting
                ? 'Procesando Excel y comprimiendo fotos incrustadas...'
                : 'Arrastra tu archivo .xlsx aquí o haz clic para seleccionar'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Soporta Caja 01, Caja 02-11 (v4) y cualquier libro exportado desde esta app.
            </p>
            <input
              type="file"
              accept=".xlsx,.xls"
              disabled={isImporting}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = '';
              }}
            />
          </label>

          {lastResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Importado: {lastResult.box.codigo} ({lastResult.products.length} ítems)
                </span>
                <button
                  onClick={() => {
                    setSelectedBoxId(lastResult.box.id);
                    setActiveTab('inventory');
                  }}
                  className="font-bold text-emerald-800 underline"
                >
                  Ver Inventario →
                </button>
              </div>
              <p className="mt-1 text-emerald-800">
                Fotos extraídas y comprimidas: <strong>{lastResult.photosExtracted}</strong> (ahorro:{' '}
                {formatBytes(lastResult.photoSavingsBytes)})
              </p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs font-bold text-slate-800">
                  Recargar archivos Excel de referencia
                </p>
                <p className="text-[11px] text-slate-500">
                  Caja 01 + Caja 02-11 con sus fotos incrustadas
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => loadWorkspaceSamples(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isImporting ? 'animate-spin' : ''}`} />
                Re-importar
              </button>
            </div>
          </div>
        </div>

        {/* Excel Exporter Card */}
        <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
                <Download className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Exportar Excel (.xlsx)</h2>
                <p className="text-xs text-slate-500">
                  13 columnas base obligatorias + Resumen + Ventas_y_Abonos + Comparativo.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600">
              <p className="font-bold text-slate-800">Columnas base garantizadas en "Inventario":</p>
              <p className="mt-1 leading-relaxed text-[11px]">
                Código • Foto Producto • Producto / Modelo • Especificaciones • Categoría • Cant. •
                Precio Menor (Bs) • Precio Mayor (Bs) • Precio Final (Bs) • Estado • Precio Vendido
                Real (Bs) • Costo Prorrateado (Bs) • Ganancia Neta Ítem (Bs)
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => exportExcel('ALL')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" />
                Descargar Excel
              </button>
              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={() => uploadExcelToDrive('ALL')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs font-bold text-brand-700 hover:bg-brand-100 disabled:opacity-50"
              >
                <CloudUpload className="h-4 w-4" />
                Guardar en Drive
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {state.boxes.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => exportExcel(b.id)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Solo {b.codigo} (.xlsx)
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Audit Log Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Registro de Auditoría y Correcciones Automáticas ({state.auditLogs.length})
            </h2>
          </div>
          {state.auditLogs.length > 0 && (
            <button
              type="button"
              onClick={clearAuditLogs}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              <Trash2 className="h-3.5 w-3.5" /> Limpiar log
            </button>
          )}
        </div>

        {state.auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">
            No hay alertas ni correcciones pendientes en el historial.
          </p>
        ) : (
          <div className="space-y-2">
            {state.auditLogs.map((log) => (
              <div
                key={log.id}
                className={`flex items-start gap-3 rounded-xl border p-3 text-xs ${
                  log.tipo === 'correccion_formula' || log.tipo === 'correccion_estado'
                    ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                    : log.tipo === 'advertencia'
                      ? 'border-orange-200 bg-orange-50/70 text-orange-950'
                      : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {log.tipo === 'importacion' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                )}
                <div className="flex-1">
                  <p className="font-semibold">{log.mensaje}</p>
                  {log.detalle && <p className="mt-0.5 opacity-85">{log.detalle}</p>}
                </div>
                <span className="shrink-0 text-[10px] opacity-60">
                  {new Date(log.timestamp).toLocaleTimeString('es-BO')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
