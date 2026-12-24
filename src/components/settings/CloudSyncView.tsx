import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Share2,
  Table2,
  Upload,
  Users,
} from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { getLocalStorageUsageBytes } from '../../services/storage/localStorageRepo';
import { GOOGLE_SHEETS_SCHEMA } from '../../services/storage/googleCloudStub';
import { DEFAULT_CLOUD_CONFIG } from '../../services/seed/initialData';
import { compressImageBlob, CompressedImageResult, formatBytes } from '../../utils/imageCompressor';
import { PhotoPickerButtons } from '../common/PhotoPickerButtons';

export const CloudSyncView: React.FC = () => {
  const {
    state,
    photos,
    googleSession,
    isGoogleBusy,
    driveAutoSyncStatus,
    driveExportables,
    photoSyncProgress,
    connectGoogleDrive,
    disconnectGoogleDrive,
    refreshDriveExportables,
    pullLatestFromDrive,
    getSharedInviteLink,
    uploadExcelToDrive,
    uploadPdfToDrive,
    downloadExportableFromDrive,
    syncAllPhotosToDrive,
    saveBackupToDrive,
    restoreBackupFromDrive,
    syncGoogleSheets,
    updateCloudConfig,
    exportJsonBackup,
    importJsonBackup,
    resetAllLocalData,
  } = useInventory();

  const [googleClientId, setGoogleClientId] = useState(state.cloudConfig.googleClientId);
  const [spreadsheetId, setSpreadsheetId] = useState(state.cloudConfig.spreadsheetId);
  const [driveFolderId, setDriveFolderId] = useState(state.cloudConfig.driveFolderId);
  const [driveRootFolderName, setDriveRootFolderName] = useState(
    state.cloudConfig.driveRootFolderName
  );
  const [maxImageDimensionPx, setMaxImageDimensionPx] = useState(
    state.cloudConfig.maxImageDimensionPx
  );
  const [imageQuality, setImageQuality] = useState(state.cloudConfig.imageQuality);
  const [compressionTest, setCompressionTest] = useState<CompressedImageResult | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(!state.cloudConfig.googleClientId);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const inviteLink = getSharedInviteLink();
  const activeFolderId = googleSession?.rootFolderId || state.cloudConfig.driveFolderId;

  const copyInviteLink = () => {
    if (!inviteLink) return;
    navigator.clipboard?.writeText(inviteLink).then(() => {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2500);
    });
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

  const storageStats = useMemo(() => {
    const tabularBytes = getLocalStorageUsageBytes();
    let photosBytes = 0;
    photos.forEach((p) => {
      photosBytes += p.sizeBytes;
    });
    return {
      tabularBytes,
      photosCount: photos.size,
      photosBytes,
    };
  }, [photos, state]);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    updateCloudConfig({
      googleClientId: googleClientId.trim(),
      spreadsheetId: spreadsheetId.trim(),
      driveFolderId: driveFolderId.trim(),
      driveRootFolderName: driveRootFolderName.trim() || 'Inventario_Amazon_Cochabamba',
      maxImageDimensionPx: Number(maxImageDimensionPx) || 800,
      imageQuality: Number(imageQuality) || 0.78,
    });
  };

  const handleTestCompression = async (file: File) => {
    const res = await compressImageBlob(file, {
      maxDimension: maxImageDimensionPx,
      quality: imageQuality,
    });
    setCompressionTest(res);
  };

  const copyOrigin = () => {
    navigator.clipboard?.writeText(currentOrigin).then(() => {
      setCopiedOrigin(true);
      window.setTimeout(() => setCopiedOrigin(false), 2000);
    });
  };

  return (
    <div className="space-y-6">
      {/* Live Google Account Connection Card */}
      <div className="mac-glass rounded-3xl p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            {googleSession?.user.picture ? (
              <img
                src={googleSession.user.picture}
                alt={googleSession.user.name}
                className="h-11 w-11 rounded-full ring-2 ring-emerald-400"
              />
            ) : (
              <div className="mac-squircle rounded-2xl bg-gradient-to-br from-cyan-400 to-sky-600 p-2.5 text-white">
                <Cloud className="h-6 w-6" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold text-slate-900">
                  Google Drive y Google Sheets
                </h1>
                {googleSession ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Conectado
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    Modo Local Activo
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {googleSession
                  ? `${googleSession.user.name} (${googleSession.user.email}) — Carpetas listas: /${driveRootFolderName}/Exportables, /Fotos y /Respaldos`
                  : 'Conecta tu cuenta de Google para subir y bajar tus exportables (.xlsx y .pdf Carta), sincronizar fotos y compartir respaldo entre PC y celular.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {googleSession ? (
              <button
                type="button"
                onClick={disconnectGoogleDrive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" /> Desconectar
              </button>
            ) : (
              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={() => connectGoogleDrive(googleClientId)}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-50"
              >
                {isGoogleBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                Conectar con mi cuenta de Google
              </button>
            )}
          </div>
        </div>

        {/* Connected Quick Actions Bar */}
        {googleSession && (
          <div className="mt-5 space-y-4 border-t border-slate-100 pt-4">
            {/* Auto-Sync Status Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-emerald-950">
                <input
                  type="checkbox"
                  checked={state.cloudConfig.autoSyncDrive}
                  onChange={(e) => updateCloudConfig({ autoSyncDrive: e.target.checked })}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                />
                <span>
                  Auto-guardado en Google Drive activo (guarda cambios y fotos nuevas automáticamente)
                </span>
              </label>

              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-emerald-800">
                  {driveAutoSyncStatus === 'saving'
                    ? 'Guardando en Drive...'
                    : driveAutoSyncStatus === 'pulling'
                      ? 'Sincronizando...'
                      : driveAutoSyncStatus === 'error'
                        ? 'Error de sync'
                        : 'Al día'}
                </span>
                <button
                  type="button"
                  disabled={isGoogleBusy}
                  onClick={pullLatestFromDrive}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${isGoogleBusy ? 'animate-spin' : ''}`} />
                  Traer cambios ahora
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={() => uploadExcelToDrive()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Subir Excel a Drive
              </button>

              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={() => uploadPdfToDrive({ reportType: 'completo', includePhotos: true })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" />
                Subir PDF Carta a Drive
              </button>

              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={syncAllPhotosToDrive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <ImageIcon className="h-3.5 w-3.5 text-brand-600" />
                Sincronizar Fotos ({photos.size})
              </button>

              <button
                type="button"
                disabled={isGoogleBusy}
                onClick={syncGoogleSheets}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Table2 className="h-3.5 w-3.5 text-emerald-600" />
                Sincronizar Google Sheets
              </button>

              <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80">
                <button
                  type="button"
                  disabled={isGoogleBusy}
                  onClick={saveBackupToDrive}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50"
                  title="Guardar respaldo completo en Drive para abrirlo en otro dispositivo"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-brand-600" />
                  Guardar Respaldo
                </button>
                <button
                  type="button"
                  disabled={isGoogleBusy}
                  onClick={restoreBackupFromDrive}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50"
                  title="Traer el último respaldo guardado en Drive"
                >
                  <CloudDownload className="h-3.5 w-3.5 text-amber-600" />
                  Cargar Respaldo
                </button>
              </div>
            </div>

            {photoSyncProgress && (
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-900">
                <div className="flex justify-between font-semibold">
                  <span>
                    {photoSyncProgress.phase === 'download'
                      ? 'Descargando fotos nuevas desde Google Drive...'
                      : 'Subiendo fotos comprimidas a Google Drive...'}
                  </span>
                  <span>
                    {photoSyncProgress.done} / {photoSyncProgress.total}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-brand-200">
                  <div
                    className="h-full bg-brand-600 transition-all"
                    style={{
                      width: `${Math.round((photoSyncProgress.done / Math.max(1, photoSyncProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Drive Exportables Folder List */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-amber-600" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Exportables en tu Google Drive ({driveExportables.length})
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isGoogleBusy}
                  onClick={refreshDriveExportables}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                >
                  <RefreshCw className={`h-3 w-3 ${isGoogleBusy ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>

              {driveExportables.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Aún no hay archivos en <code>/{driveRootFolderName}/Exportables</code>. Usa los botones de arriba para subir tu primer Excel o PDF Carta.
                </p>
              ) : (
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-white">
                  {driveExportables.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {file.name.endsWith('.pdf') ? (
                          <FileText className="h-4 w-4 shrink-0 text-rose-600" />
                        ) : (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800">{file.name}</p>
                          <p className="text-[11px] text-slate-400">
                            {file.size ? formatBytes(Number(file.size)) : ''}
                            {file.modifiedTime
                              ? ` • ${new Date(file.modifiedTime).toLocaleString('es-BO')}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => downloadExportableFromDrive(file)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-brand-600"
                        >
                          <Download className="h-3 w-3" /> Bajar
                        </button>
                        {file.webViewLink && (
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-brand-600"
                          >
                            <ExternalLink className="h-3 w-3" /> Ver
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2-User Shared Google Drive Access Card */}
      <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 shadow-sm">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-indigo-100 p-2 text-indigo-700">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-indigo-950">
                Acceso Compartido para 2 Usuarios (2 Cuentas de Google Drive)
              </h2>
              <p className="mt-0.5 text-xs text-indigo-900/80">
                Ambos usuarios pueden iniciar sesión con <strong>su propia cuenta de Gmail</strong> y ver/editar exactamente el mismo inventario, ventas, abonos y fotos en la misma carpeta de Google Drive.
              </p>
            </div>
          </div>

          <div className="inline-flex shrink-0 flex-wrap items-center gap-2">
            {activeFolderId && (
              <a
                href={`https://drive.google.com/drive/folders/${activeFolderId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <Share2 className="h-3.5 w-3.5" />
                Abrir carpeta para compartir
              </a>
            )}
            <button
              type="button"
              disabled={!inviteLink}
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
              title={
                inviteLink
                  ? 'Envía este enlace por WhatsApp al Usuario 2'
                  : 'Conecta primero tu Google Drive para generar el enlace compartido'
              }
            >
              {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedInvite ? '¡Enlace copiado!' : 'Copiar Enlace para Usuario 2'}
            </button>
          </div>
        </div>

        <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-indigo-950/90">
          <li>
            <strong>Usuario 1 (Dueño):</strong> Conecta su cuenta arriba (esto crea la carpeta{' '}
            <code>/{driveRootFolderName}</code>). Luego abre la carpeta en Drive →{' '}
            <strong>Compartir</strong> → agrega el correo Gmail del <strong>Usuario 2</strong> con rol{' '}
            <strong>Editor</strong> (y agrega ese mismo correo en <em>Usuarios de prueba</em> en Google Cloud Console).
          </li>
          <li>
            <strong>Enviar acceso:</strong> Haz clic en <strong>Copiar Enlace para Usuario 2</strong> y mándaselo por WhatsApp.
          </li>
          <li>
            <strong>Usuario 2:</strong> Abre el enlace en su celular/PC y toca{' '}
            <strong>Conectar con mi cuenta de Google</strong>. La app descarga automáticamente todas las cajas, ventas, abonos y fotos compartidas, y guarda sus cambios en la misma carpeta.
          </li>
        </ol>
      </div>

      {/* Collapsible 5-Minute Google Client ID Setup Guide */}
      <div className="rounded-2xl border border-brand-200/80 bg-brand-50/40 p-4">
        <button
          type="button"
          onClick={() => setShowSetupGuide((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <span className="text-xs font-bold text-brand-950">
            Guía rápida (gratis, 5 min): Cómo obtener tu Google OAuth Client ID para conectar tu cuenta de Drive
          </span>
          {showSetupGuide ? (
            <ChevronUp className="h-4 w-4 text-brand-700" />
          ) : (
            <ChevronDown className="h-4 w-4 text-brand-700" />
          )}
        </button>

        {showSetupGuide && (
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-brand-950/90">
            <li>
              Entra a{' '}
              <a
                href="https://console.cloud.google.com/"
                target="_blank"
                rel="noreferrer"
                className="font-bold underline"
              >
                console.cloud.google.com
              </a>{' '}
              con tu cuenta de Google y crea un proyecto nuevo (ej. <em>Amazing.Goldstore</em>).
            </li>
            <li>
              En <strong>APIs y servicios → Biblioteca</strong>, habilita{' '}
              <strong>Google Drive API</strong> y <strong>Google Sheets API</strong>.
            </li>
            <li>
              En <strong>APIs y servicios → Pantalla de consentimiento de OAuth</strong>, elige{' '}
              <strong>Externo</strong>, pon el nombre de la app y agrega tu correo en{' '}
              <strong>Usuarios de prueba (Test users)</strong>.
            </li>
            <li>
              En <strong>Credenciales → Crear credenciales → ID de cliente de OAuth</strong>, elige{' '}
              <strong>Aplicación web</strong> y agrega en{' '}
              <strong>Orígenes de JavaScript autorizados</strong>:
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-white px-2.5 py-1 font-mono text-[11px] font-bold text-slate-800 ring-1 ring-brand-200">
                  {currentOrigin}
                </code>
                <button
                  type="button"
                  onClick={copyOrigin}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
                >
                  {copiedOrigin ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedOrigin ? 'Copiado' : 'Copiar origen actual'}
                </button>
                <span className="text-[11px] text-slate-600">
                  (y cuando publiques en GitHub Pages, agrega también{' '}
                  <code className="rounded bg-white px-1">https://TU-USUARIO.github.io</code>)
                </span>
              </div>
            </li>
            <li>
              Copia el <strong>Client ID</strong> (termina en{' '}
              <code>.apps.googleusercontent.com</code>), pégalo abajo y haz clic en{' '}
              <strong>Conectar con mi cuenta de Google</strong>.
            </li>
          </ol>
        )}
      </div>

      {/* Local Storage Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Tablas en localStorage</span>
            <Database className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {formatBytes(storageStats.tabularBytes)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Cajas, Productos, Ventas_y_Abonos y Auditoría
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Fotos Comprimidas (IndexedDB)</span>
            <HardDrive className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {storageStats.photosCount} fotos
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Peso total optimizado: <strong>{formatBytes(storageStats.photosBytes)}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Estructura en tu Google Drive</span>
            <FolderOpen className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 truncate font-mono text-sm font-bold text-slate-800">
            /{driveRootFolderName}/
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            Exportables/ • Fotos/ • Respaldos/
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Google Workspace Config Form */}
        <form
          onSubmit={handleSaveConfig}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7"
        >
          <h2 className="text-sm font-bold text-slate-900">
            Configuración de Google Drive, Sheets y Compresión
          </h2>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Google OAuth 2.0 Client ID *
                </label>
                {googleClientId.replace(/\s+/g, '') !== DEFAULT_CLOUD_CONFIG.googleClientId && (
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleClientId(DEFAULT_CLOUD_CONFIG.googleClientId);
                      updateCloudConfig({
                        googleClientId: DEFAULT_CLOUD_CONFIG.googleClientId,
                      });
                    }}
                    className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                  >
                    Restaurar ID oficial
                  </button>
                )}
              </div>
              <input
                type="text"
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value.replace(/\s+/g, ''))}
                placeholder="xxxxxxxxxx.apps.googleusercontent.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Google Spreadsheet ID (Opcional — se crea automático)
                </label>
                <input
                  type="text"
                  value={spreadsheetId}
                  onChange={(e) => setSpreadsheetId(e.target.value)}
                  placeholder="Dejar vacío para crear nueva hoja"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Google Drive Folder ID (Opcional — se crea automático)
                </label>
                <input
                  type="text"
                  value={driveFolderId}
                  onChange={(e) => setDriveFolderId(e.target.value)}
                  placeholder="Dejar vacío para crear carpeta raíz"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Carpeta Raíz Drive
                </label>
                <input
                  type="text"
                  value={driveRootFolderName}
                  onChange={(e) => setDriveRootFolderName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Resolución Máx. Foto (px)
                </label>
                <input
                  type="number"
                  min={320}
                  max={1920}
                  step={40}
                  value={maxImageDimensionPx}
                  onChange={(e) => setMaxImageDimensionPx(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Calidad WebP ({Math.round(imageQuality * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.45}
                  max={0.95}
                  step={0.05}
                  value={imageQuality}
                  onChange={(e) => setImageQuality(Number(e.target.value))}
                  className="mt-2 w-full accent-brand-600"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {state.cloudConfig.spreadsheetId ? (
              <a
                href={`https://docs.google.com/spreadsheets/d/${state.cloudConfig.spreadsheetId}/edit`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
              >
                Abrir hoja de Google Sheets <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <span className="text-[11px] text-slate-400">
                {state.cloudConfig.lastCloudSyncAt
                  ? `Última sync: ${new Date(state.cloudConfig.lastCloudSyncAt).toLocaleString('es-BO')}`
                  : ''}
              </span>
            )}
            <button
              type="submit"
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
            >
              Guardar Configuración
            </button>
          </div>
        </form>

        {/* Right: Compression Sandbox + JSON Backup */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-brand-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Probar Compresión Automática en el Navegador
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Prueba con una foto de tu PC o de la cámara de tu celular para ver el ahorro antes de subir a Drive.
            </p>
            <div className="mt-3">
              <PhotoPickerButtons
                desktopLabel="Seleccionar imagen del PC"
                onSelectFile={(f) => handleTestCompression(f)}
              />
            </div>

            {compressionTest && (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs">
                <img
                  src={compressionTest.dataUrl}
                  alt="Preview"
                  className="h-14 w-14 rounded-lg object-cover"
                />
                <div>
                  <p className="font-bold text-emerald-900">
                    Ahorro: -{compressionTest.savingsPercent}% ({compressionTest.mimeType})
                  </p>
                  <p className="text-emerald-800">
                    {formatBytes(compressionTest.originalSizeBytes)} →{' '}
                    <strong>{formatBytes(compressionTest.compressedSizeBytes)}</strong> (
                    {compressionTest.width}×{compressionTest.height}px)
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-bold text-slate-900">Respaldo y Restauración Local</h3>
            </div>
            <div className="mt-3 inline-flex flex-wrap items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={exportJsonBackup}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-brand-600"
              >
                <Download className="h-3.5 w-3.5" /> JSON
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white hover:text-brand-600">
                <Upload className="h-3.5 w-3.5" /> Restaurar
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    f.text().then(importJsonBackup);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      '¿Borrar todos los datos y fotos guardados en este navegador? Esta acción no borra tus archivos Excel del disco ni de Google Drive.'
                    )
                  ) {
                    resetAllLocalData();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Limpiar
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Google Sheets Schema Reference */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">
          Esquema de Hojas Sincronizadas en Google Sheets API v4
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {GOOGLE_SHEETS_SCHEMA.tabs.map((tab) => (
            <div key={tab.name} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="font-mono text-xs font-bold text-brand-700">Hoja: {tab.name}</p>
              <p className="mt-1 font-mono text-[11px] leading-relaxed text-slate-600">
                {tab.columns.join(' | ')}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
