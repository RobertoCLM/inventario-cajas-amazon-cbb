import { AppState, Box, ClientRecord, PaymentMethod, PaymentRecord, Product, Sale, SaleItem } from '../../types/inventory';
import { recalculateSale, round2 } from '../../utils/businessRules';
import { StoredPhotoRecord } from './interfaces';
import { buildCanonicalPhotoKey } from './indexedDbPhotos';
import { GOOGLE_SHEETS_SCHEMA } from './googleCloudStub';

export interface GoogleUserProfile {
  name: string;
  email: string;
  picture?: string;
}

export interface GoogleSession {
  accessToken: string;
  expiresAt: number;
  user: GoogleUserProfile;
  rootFolderId?: string;
  rootFolderUrl?: string;
  exportablesFolderId?: string;
  fotosFolderId?: string;
  respaldosFolderId?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveRevisionSummary {
  fileId: string;
  fileName: string;
  revisionId: string;
  modifiedTime: string;
  sizeBytes: number;
  modifiedByEmail?: string;
  modifiedByName?: string;
  boxesCount: number;
  productsCount: number;
  salesCount: number;
  clientsCount: number;
  caja01SoldCount: number;
  caja01BuyersCount: number;
  clientNamesPreview: string[];
  totalSoldRealBs: number;
  isCurrent: boolean;
}

export interface SheetsRecoveryResult {
  sales: Sale[];
  clients: ClientRecord[];
  productSnapshots: Array<{
    boxId: string;
    codigo: string;
    estado: string;
    precioVendidoReal: number;
    ventaId: string | null;
  }>;
}

export interface SharedInvitePayload {
  clientId: string;
  driveFolderId: string;
  spreadsheetId?: string;
  driveRootFolderName?: string;
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const GOOGLE_SESSION_STORAGE_KEY = 'amazon_cbb_google_session_v1';
const GOOGLE_LAST_EMAIL_KEY = 'amazon_cbb_google_last_email_v1';

export function savePersistedGoogleSession(session: GoogleSession): void {
  try {
    localStorage.setItem(GOOGLE_SESSION_STORAGE_KEY, JSON.stringify(session));
    if (session.user?.email) {
      localStorage.setItem(GOOGLE_LAST_EMAIL_KEY, session.user.email);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadPersistedGoogleSession(): GoogleSession | null {
  try {
    const raw = localStorage.getItem(GOOGLE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleSession;
    if (!parsed?.accessToken || !parsed?.expiresAt) {
      localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
      return null;
    }
    // Keep 60s safety margin before token expiry
    if (Date.now() >= parsed.expiresAt - 60_000) {
      localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getLastGoogleEmail(): string | null {
  try {
    return localStorage.getItem(GOOGLE_LAST_EMAIL_KEY) || null;
  } catch {
    return null;
  }
}

export function clearPersistedGoogleSession(clearEmail = false): void {
  try {
    localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
    if (clearEmail) {
      localStorage.removeItem(GOOGLE_LAST_EMAIL_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * Full `drive` + `spreadsheets` scopes allow 2+ Google accounts to read & write
 * the EXACT SAME shared Google Drive folder (Usuario 1 shares the folder as Editor
 * with Usuario 2, and both access the same Exportables/, Fotos/, Respaldos/ and Sheet).
 */
const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (cfg: {
        client_id: string;
        scope: string;
        hint?: string;
        callback: (resp: GoogleTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => {
        requestAccessToken: (opts?: { prompt?: string; hint?: string }) => void;
      };
      revoke?: (token: string, done?: () => void) => void;
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

/** Dynamically loads Google Identity Services script in the browser */
export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No hay navegador activo.'));
  const w = window as unknown as { google?: GoogleGlobal };
  if (w.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () =>
        reject(new Error('No se pudo cargar Google Identity Services. Verifica tu conexión.'))
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('No se pudo cargar Google Identity Services. Verifica tu conexión a internet.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function googleFetch(url: string, accessToken: string, init?: RequestInit) {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Google API (${res.status}): ${errText.slice(0, 220)}`);
  }
  return res;
}

/** Authenticates the user with their Google Account via OAuth 2.0 popup (no backend required) */
export async function signInWithGoogle(
  clientId: string,
  rootFolderName: string,
  configuredRootFolderId?: string,
  opts?: { loginHint?: string; forceAccountSelect?: boolean }
): Promise<GoogleSession> {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) {
    throw new Error(
      'Primero ingresa tu Google OAuth 2.0 Client ID (sigue la guía rápida de 5 minutos aquí abajo).'
    );
  }

  await loadGoogleIdentityScript();
  const w = window as unknown as { google?: GoogleGlobal };
  const oauth2 = w.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services no se inicializó correctamente.');
  }

  const useFastHint = Boolean(opts?.loginHint && !opts?.forceAccountSelect);

  const tokenResp = await new Promise<GoogleTokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: cleanClientId,
      scope: OAUTH_SCOPES,
      ...(useFastHint && opts?.loginHint ? { hint: opts.loginHint } : {}),
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || resp.error));
        } else if (!resp.access_token) {
          reject(new Error('Google no devolvió un token de acceso.'));
        } else {
          resolve(resp);
        }
      },
      error_callback: (err) => {
        reject(
          new Error(
            err?.type === 'popup_closed'
              ? 'Se cerró la ventana de inicio de sesión de Google.'
              : err?.message || 'No se pudo abrir la ventana de Google.'
          )
        );
      },
    });
    client.requestAccessToken({
      prompt: useFastHint ? '' : 'select_account',
      ...(useFastHint && opts?.loginHint ? { hint: opts.loginHint } : {}),
    });
  });

  const accessToken = tokenResp.access_token!;
  const expiresAt = Date.now() + ((tokenResp.expires_in ?? 3500) - 60) * 1000;

  // Fetch user profile
  const userRes = await googleFetch(
    'https://www.googleapis.com/oauth2/v3/userinfo',
    accessToken
  );
  const userJson = (await userRes.json()) as {
    name?: string;
    email?: string;
    picture?: string;
  };

  // Use shared/configured root folder ID if provided, otherwise find or create root folder
  const rootFolderId = configuredRootFolderId?.trim()
    ? configuredRootFolderId.trim()
    : await ensureDriveFolder(accessToken, rootFolderName || 'Inventario_Amazon_Cochabamba');

  const [exportablesFolderId, fotosFolderId, respaldosFolderId] = await Promise.all([
    ensureDriveFolder(accessToken, 'Exportables', rootFolderId),
    ensureDriveFolder(accessToken, 'Fotos', rootFolderId),
    ensureDriveFolder(accessToken, 'Respaldos', rootFolderId),
  ]);

  return {
    accessToken,
    expiresAt,
    user: {
      name: userJson.name || 'Cuenta Google',
      email: userJson.email || '',
      picture: userJson.picture,
    },
    rootFolderId,
    rootFolderUrl: `https://drive.google.com/drive/folders/${rootFolderId}`,
    exportablesFolderId,
    fotosFolderId,
    respaldosFolderId,
  };
}

export function revokeGoogleSession(accessToken: string) {
  try {
    const w = window as unknown as { google?: GoogleGlobal };
    w.google?.accounts?.oauth2?.revoke?.(accessToken);
  } catch {
    // ignore revoke errors
  }
}

/** Finds an existing Drive folder by name (supports Shared Folders & My Drive) or creates it */
export async function ensureDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const escapedName = folderName.replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escapedName}' and trashed=false${parentClause}`;

  const searchRes = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&includeItemsFromAllDrives=true&supportsAllDrives=true`,
    accessToken
  );
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await googleFetch(
    `${DRIVE_API}/files?fields=id&supportsAllDrives=true`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/** Uploads any Blob (Excel .xlsx, PDF .pdf, JSON, or WebP photo) to Google Drive */
export async function uploadBlobToDrive(
  accessToken: string,
  params: {
    blob: Blob;
    fileName: string;
    mimeType: string;
    folderId: string;
    overwriteExisting?: boolean;
  }
): Promise<DriveFileItem> {
  let existingFileId: string | null = null;

  if (params.overwriteExisting) {
    const escaped = params.fileName.replace(/'/g, "\\'");
    const q = `name='${escaped}' and '${params.folderId}' in parents and trashed=false`;
    const findRes = await googleFetch(
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&includeItemsFromAllDrives=true&supportsAllDrives=true`,
      accessToken
    );
    const found = (await findRes.json()) as { files?: Array<{ id: string }> };
    if (found.files && found.files.length > 0) {
      existingFileId = found.files[0].id;
    }
  }

  const boundary = `-------cajas_amazon_cbb_${Date.now()}`;
  const metadata = existingFileId
    ? { name: params.fileName }
    : { name: params.fileName, parents: [params.folderId] };

  const multipartBody = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
      params.blob,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  const endpoint = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime,webViewLink`;

  const res = await googleFetch(endpoint, accessToken, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipartBody,
  });

  return (await res.json()) as DriveFileItem;
}

/** Lists files inside a Drive folder ordered by newest first */
export async function listDriveFolderFiles(
  accessToken: string,
  folderId: string
): Promise<DriveFileItem[]> {
  const q = `'${folderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=100&includeItemsFromAllDrives=true&supportsAllDrives=true&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)`,
    accessToken
  );
  const json = (await res.json()) as { files?: DriveFileItem[] };
  return json.files ?? [];
}

/** Lists subfolders inside a Drive folder (e.g., box folders inside Fotos/) */
async function listDriveSubfolders(
  accessToken: string,
  parentFolderId: string
): Promise<Array<{ id: string; name: string }>> {
  const q = `'${parentFolderId}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'`;
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&pageSize=100&includeItemsFromAllDrives=true&supportsAllDrives=true&fields=files(id,name)`,
    accessToken
  );
  const json = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return json.files ?? [];
}

/** Downloads a binary file directly from Google Drive */
export async function downloadDriveFileBlob(
  accessToken: string,
  fileId: string
): Promise<Blob> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${fileId}?alt=media&supportsAllDrives=true`,
    accessToken
  );
  return await res.blob();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result ?? ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** Uploads a single compressed product photo immediately to /{RootFolder}/Fotos/{boxCode}/{fileName} */
export async function uploadSinglePhotoToDrive(
  accessToken: string,
  fotosRootFolderId: string,
  record: StoredPhotoRecord
): Promise<DriveFileItem> {
  const boxFolderId = await ensureDriveFolder(accessToken, record.boxCode, fotosRootFolderId);
  const blob = await (await fetch(record.dataUrl)).blob();
  return uploadBlobToDrive(accessToken, {
    blob,
    fileName: record.fileName || `${record.productCode}.webp`,
    mimeType: blob.type || 'image/webp',
    folderId: boxFolderId,
    overwriteExisting: true,
  });
}

export function isDriveQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return lower.includes('storage quota has been exceeded') || lower.includes('storagequotaexceeded');
}

export function formatDriveErrorMessage(err: unknown, fallback: string): string {
  if (isDriveQuotaExceededError(err)) {
    return 'El almacenamiento gratuito (15 GB) de esta cuenta de Google Drive está lleno. Libera espacio en drive.google.com/quota (vacía la Papelera de Drive/Fotos) para poder subir archivos o fotos nuevas desde esta cuenta.';
  }
  return err instanceof Error ? err.message : fallback;
}

/**
 * Bidirectional photo sync between local IndexedDB and Google Drive /Fotos/{boxCode}/:
 * 1. Downloads any photos present in Drive that are missing locally (e.g., snapped on phone or by Usuario 2).
 * 2. Uploads any local photos that are missing in Drive (gracefully tolerates storageQuotaExceeded on Usuario 2).
 */
export async function syncPhotosBidirectionalWithDrive(
  accessToken: string,
  fotosRootFolderId: string,
  localPhotos: Map<string, StoredPhotoRecord>,
  onSaveLocalPhoto: (rec: StoredPhotoRecord) => Promise<void>,
  onProgress?: (done: number, total: number, phase: 'download' | 'upload') => void
): Promise<{ downloaded: number; uploaded: number; skippedUploads: number; quotaExceeded: boolean }> {
  const boxFolders = await listDriveSubfolders(accessToken, fotosRootFolderId);
  const remoteTimeMap = new Map<string, number>();
  const toDownload: Array<{
    boxCode: string;
    productCode: string;
    key: string;
    file: DriveFileItem;
  }> = [];

  for (const bf of boxFolders) {
    const files = await listDriveFolderFiles(accessToken, bf.id);
    for (const f of files) {
      const productCode = f.name.replace(/\.(webp|jpg|jpeg|png)$/i, '');
      const key = buildCanonicalPhotoKey(bf.name, productCode);
      const remoteTs = f.modifiedTime ? Date.parse(f.modifiedTime) || 0 : 0;
      remoteTimeMap.set(key, remoteTs);
      const localRec = localPhotos.get(key);
      const localTs = localRec?.updatedAt ? Date.parse(localRec.updatedAt) || 0 : 0;
      // Download if missing locally OR if Drive has a significantly newer replacement photo (>60s)
      if (!localRec || (remoteTs > 0 && remoteTs > localTs + 60_000)) {
        toDownload.push({ boxCode: bf.name, productCode, key, file: f });
      }
    }
  }

  let downloaded = 0;
  for (let i = 0; i < toDownload.length; i++) {
    const item = toDownload[i];
    try {
      const blob = await downloadDriveFileBlob(accessToken, item.file.id);
      const dataUrl = await blobToDataUrl(blob);
      const rec: StoredPhotoRecord = {
        key: item.key,
        boxCode: item.boxCode,
        productCode: item.productCode,
        fileName: item.file.name,
        dataUrl,
        sizeBytes: blob.size,
        width: 0,
        height: 0,
        updatedAt: item.file.modifiedTime || new Date().toISOString(),
      };
      await onSaveLocalPhoto(rec);
      downloaded++;
      onProgress?.(downloaded, toDownload.length, 'download');
    } catch (err) {
      console.warn(`No se pudo descargar foto ${item.key} desde Drive:`, err);
    }
  }

  // Upload local photos that don't yet exist in Drive OR are significantly newer locally (>60s)
  const toUpload = Array.from(localPhotos.values()).filter((rec) => {
    const remoteTs = remoteTimeMap.get(rec.key);
    if (remoteTs === undefined) return true;
    const localTs = rec.updatedAt ? Date.parse(rec.updatedAt) || 0 : 0;
    return localTs > remoteTs + 60_000;
  });
  const boxFolderCache = new Map<string, string>(boxFolders.map((bf) => [bf.name, bf.id]));
  let uploaded = 0;
  let skippedUploads = 0;
  let quotaExceeded = false;

  for (let i = 0; i < toUpload.length; i++) {
    const rec = toUpload[i];
    try {
      let boxFolderId = boxFolderCache.get(rec.boxCode);
      if (!boxFolderId) {
        boxFolderId = await ensureDriveFolder(accessToken, rec.boxCode, fotosRootFolderId);
        boxFolderCache.set(rec.boxCode, boxFolderId);
      }
      const blob = await (await fetch(rec.dataUrl)).blob();
      await uploadBlobToDrive(accessToken, {
        blob,
        fileName: rec.fileName || `${rec.productCode}.webp`,
        mimeType: blob.type || 'image/webp',
        folderId: boxFolderId,
        overwriteExisting: true,
      });
      uploaded++;
      onProgress?.(uploaded, toUpload.length, 'upload');
    } catch (err) {
      if (isDriveQuotaExceededError(err)) {
        quotaExceeded = true;
        skippedUploads = toUpload.length - i;
        break;
      }
      skippedUploads++;
      console.warn(`No se pudo subir foto ${rec.key} a Drive:`, err);
    }
  }

  return { downloaded, uploaded, skippedUploads, quotaExceeded };
}

const SYNC_STATE_FILENAME = 'cajas_amazon_cbb_sync.json';

/** Saves full app tabular state snapshot to /{RootFolder}/Respaldos/cajas_amazon_cbb_sync.json */
export async function saveAppStateToDrive(
  accessToken: string,
  respaldosFolderId: string,
  state: AppState
): Promise<DriveFileItem> {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  return uploadBlobToDrive(accessToken, {
    blob,
    fileName: SYNC_STATE_FILENAME,
    mimeType: 'application/json',
    folderId: respaldosFolderId,
    overwriteExisting: true,
  });
}

/** Loads the latest app state snapshot, its fileId & modifiedTime from Google Drive */
export async function loadAppStateFromDrive(
  accessToken: string,
  respaldosFolderId: string
): Promise<{ fileId: string; jsonText: string; modifiedTime?: string } | null> {
  const q = `name='${SYNC_STATE_FILENAME}' and '${respaldosFolderId}' in parents and trashed=false`;
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,modifiedTime)&pageSize=1&includeItemsFromAllDrives=true&supportsAllDrives=true`,
    accessToken
  );
  const json = (await res.json()) as { files?: Array<{ id: string; modifiedTime?: string }> };
  if (!json.files || json.files.length === 0) return null;

  const fileId = json.files[0].id;
  const blob = await downloadDriveFileBlob(accessToken, fileId);
  return {
    fileId,
    jsonText: await blob.text(),
    modifiedTime: json.files[0].modifiedTime,
  };
}

interface RawDriveRevision {
  id: string;
  modifiedTime: string;
  size?: string;
  lastModifyingUser?: {
    displayName?: string;
    emailAddress?: string;
  };
}

/** Downloads and parses a specific historical revision of a Drive backup JSON file */
export async function downloadDriveBackupRevision(
  accessToken: string,
  fileId: string,
  revisionId: string
): Promise<AppState> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${fileId}/revisions/${revisionId}?alt=media`,
    accessToken
  );
  const text = await res.text();
  const parsed = JSON.parse(text) as AppState;
  if (!parsed || !Array.isArray(parsed.boxes) || !Array.isArray(parsed.products)) {
    throw new Error('La revisión seleccionada no tiene un formato de respaldo válido.');
  }
  return parsed;
}

/**
 * Lists and summarizes historical revisions of `cajas_amazon_cbb_sync*.json` in Drive's Respaldos/ folder.
 * Lets the user inspect sales, clients (e.g. Esther Miranda), and CAJA-01 status across past backups.
 */
export async function listDriveBackupRevisions(
  accessToken: string,
  respaldosFolderId: string,
  maxRevisionsToInspect = 25
): Promise<DriveRevisionSummary[]> {
  const q = `name contains 'cajas_amazon_cbb_sync' and '${respaldosFolderId}' in parents and trashed=false`;
  const filesRes = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=10&includeItemsFromAllDrives=true&supportsAllDrives=true&fields=files(id,name,modifiedTime)`,
    accessToken
  );
  const filesJson = (await filesRes.json()) as {
    files?: Array<{ id: string; name: string; modifiedTime?: string }>;
  };
  const files = filesJson.files ?? [];
  if (files.length === 0) return [];

  const primaryFileId =
    files.find((f) => f.name === SYNC_STATE_FILENAME)?.id ?? files[0].id;

  const candidates: Array<{
    fileId: string;
    fileName: string;
    revision: RawDriveRevision;
    isCurrent: boolean;
  }> = [];

  for (const file of files) {
    try {
      const revRes = await googleFetch(
        `${DRIVE_API}/files/${file.id}/revisions?pageSize=100&fields=revisions(id,modifiedTime,size,lastModifyingUser(displayName,emailAddress))`,
        accessToken
      );
      const revJson = (await revRes.json()) as { revisions?: RawDriveRevision[] };
      const sorted = [...(revJson.revisions ?? [])].sort((a, b) =>
        b.modifiedTime.localeCompare(a.modifiedTime)
      );
      sorted.forEach((revision, idx) => {
        candidates.push({
          fileId: file.id,
          fileName: file.name,
          revision,
          isCurrent: file.id === primaryFileId && idx === 0,
        });
      });
    } catch (err) {
      console.warn(`No se pudieron listar revisiones de ${file.name}:`, err);
    }
  }

  candidates.sort((a, b) => b.revision.modifiedTime.localeCompare(a.revision.modifiedTime));
  const selected = candidates.slice(0, maxRevisionsToInspect);
  const summaries: DriveRevisionSummary[] = [];

  // Fetch & inspect revisions in parallel batches of 5
  const BATCH_SIZE = 5;
  for (let i = 0; i < selected.length; i += BATCH_SIZE) {
    const batch = selected.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        const parsed = await downloadDriveBackupRevision(
          accessToken,
          item.fileId,
          item.revision.id
        );
        const caja01Ids = new Set(
          (parsed.boxes ?? [])
            .filter(
              (b) =>
                b.codigo?.toUpperCase() === 'CAJA-01' || b.id === 'box-caja-01'
            )
            .map((b) => b.id)
        );
        let caja01SoldCount = 0;
        let caja01BuyersCount = 0;
        let totalSoldRealBs = 0;
        const uniqueClients = new Map<string, string>();

        for (const c of parsed.clients ?? []) {
          const clean = (c?.nombre ?? '').trim();
          if (clean) uniqueClients.set(clean.toLowerCase(), clean);
        }
        for (const s of parsed.sales ?? []) {
          const clean = (s?.cliente ?? '').trim();
          if (clean) uniqueClients.set(clean.toLowerCase(), clean);
        }
        for (const p of parsed.products ?? []) {
          totalSoldRealBs += Number(p?.precioVendidoReal) || 0;
          const buyer = (p?.compradorNombre ?? '').trim();
          if (buyer) uniqueClients.set(buyer.toLowerCase(), buyer);
          if (caja01Ids.has(p.boxId)) {
            if (p.estado !== 'Disponible' && p.estado !== 'Regalo') {
              caja01SoldCount++;
            }
            if (buyer || p.ventaId) {
              caja01BuyersCount++;
            }
          }
        }

        const clientNamesPreview = Array.from(uniqueClients.values())
          .sort((a, b) => a.localeCompare(b, 'es'))
          .slice(0, 40);

        const summary: DriveRevisionSummary = {
          fileId: item.fileId,
          fileName: item.fileName,
          revisionId: item.revision.id,
          modifiedTime: item.revision.modifiedTime,
          sizeBytes: Number(item.revision.size) || 0,
          modifiedByEmail: item.revision.lastModifyingUser?.emailAddress,
          modifiedByName: item.revision.lastModifyingUser?.displayName,
          boxesCount: (parsed.boxes ?? []).length,
          productsCount: (parsed.products ?? []).length,
          salesCount: (parsed.sales ?? []).length,
          clientsCount: uniqueClients.size,
          caja01SoldCount,
          caja01BuyersCount,
          clientNamesPreview,
          totalSoldRealBs: round2(totalSoldRealBs),
          isCurrent: item.isCurrent,
        };
        return summary;
      })
    );

    for (const result of settled) {
      if (result.status === 'fulfilled') {
        summaries.push(result.value);
      }
    }
  }

  return summaries.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
}

function parseSheetNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/Bs\.?/gi, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

/** Reads Ventas_y_Abonos, Historial_Abonos and Productos from Google Sheets for emergency recovery */
export async function loadRecoveryDataFromGoogleSheets(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetsRecoveryResult> {
  const cleanId = spreadsheetId.trim();
  if (!cleanId) {
    throw new Error('No hay un Google Spreadsheet ID configurado para recuperar datos.');
  }

  const ranges = [
    encodeURIComponent('Ventas_y_Abonos!A1:Z5000'),
    encodeURIComponent('Historial_Abonos!A1:Z5000'),
    encodeURIComponent('Productos!A1:Z5000'),
  ].join('&ranges=');

  const res = await googleFetch(
    `${SHEETS_API}/${cleanId}/values:batchGet?ranges=${ranges}`,
    accessToken
  );
  const json = (await res.json()) as {
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  };

  const vr = json.valueRanges ?? [];
  const ventasRows = vr[0]?.values ?? [];
  const abonosRows = vr[1]?.values ?? [];
  const prodRows = vr[2]?.values ?? [];

  // Map Historial_Abonos by ID Venta
  const abonosBySaleId = new Map<string, PaymentRecord[]>();
  for (let i = 1; i < abonosRows.length; i++) {
    const r = abonosRows[i] ?? [];
    const id = String(r[0] ?? '').trim();
    const saleId = String(r[1] ?? '').trim();
    if (!saleId) continue;
    const metodoRaw = String(r[4] ?? 'Efectivo').trim();
    const metodo: PaymentMethod =
      metodoRaw === 'QR' || metodoRaw === 'Transferencia' ? metodoRaw : 'Efectivo';
    const rec: PaymentRecord = {
      id: id || `abn-sheet-${i}`,
      fecha: String(r[2] ?? new Date().toISOString().slice(0, 10)).trim(),
      montoBs: round2(parseSheetNumber(r[3])),
      metodo,
      nota: String(r[5] ?? '').trim(),
    };
    const list = abonosBySaleId.get(saleId) ?? [];
    list.push(rec);
    abonosBySaleId.set(saleId, list);
  }

  const nowIso = new Date().toISOString();
  const sales: Sale[] = [];
  const clientMap = new Map<string, ClientRecord>();

  for (let i = 1; i < ventasRows.length; i++) {
    const r = ventasRows[i] ?? [];
    const saleId = String(r[0] ?? '').trim();
    if (!saleId) continue;
    const fecha = String(r[1] ?? nowIso.slice(0, 10)).trim();
    const cliente = String(r[2] ?? 'Cliente').trim() || 'Cliente';
    const telefono = String(r[3] ?? '').trim();
    let items: SaleItem[] = [];
    try {
      const parsedItems = JSON.parse(String(r[4] ?? '[]'));
      if (Array.isArray(parsedItems)) items = parsedItems as SaleItem[];
    } catch {
      items = [];
    }
    const totalVenta = round2(parseSheetNumber(r[5]));
    const entregadoRaw = String(r[8] ?? '').trim().toLowerCase();
    const entregado = entregadoRaw === 'sí' || entregadoRaw === 'si' || entregadoRaw === 'true';
    const notas = String(r[10] ?? '').trim();
    const abonos = abonosBySaleId.get(saleId) ?? [];

    sales.push(
      recalculateSale({
        id: saleId,
        tipoVenta: items.length > 0 ? 'articulos' : 'lote_libre',
        boxId: items[0]?.boxId ?? null,
        fecha,
        cliente,
        telefono,
        items,
        totalVenta,
        totalPagado: 0,
        saldoPendiente: totalVenta,
        entregado,
        estadoPago: 'Sin Abonos',
        abonos,
        notas,
        updatedAt: nowIso,
      })
    );

    const key = cliente.toLowerCase();
    if (!clientMap.has(key)) {
      clientMap.set(key, {
        id: `cli-sheet-${key.replace(/[^a-z0-9]+/g, '-')}`,
        nombre: cliente,
        telefono,
        updatedAt: nowIso,
      });
    }
  }

  const productSnapshots: SheetsRecoveryResult['productSnapshots'] = [];
  for (let i = 1; i < prodRows.length; i++) {
    const r = prodRows[i] ?? [];
    const boxId = String(r[1] ?? '').trim();
    const codigo = String(r[2] ?? '').trim();
    if (!codigo) continue;
    productSnapshots.push({
      boxId,
      codigo,
      estado: String(r[15] ?? 'Disponible').trim(),
      precioVendidoReal: round2(parseSheetNumber(r[16])),
      ventaId: String(r[17] ?? '').trim() || null,
    });
  }

  return {
    sales,
    clients: Array.from(clientMap.values()),
    productSnapshots,
  };
}

/**
 * Generates a shareable invite link (#sync=...) so Usuario 2 can open the app on their phone/PC
 * and connect their own Google account directly to the same shared Drive folder & Sheet.
 */
export function buildSharedInviteUrl(payload: SharedInvitePayload): string {
  const json = JSON.stringify(payload);
  const encoded = btoa(unescape(encodeURIComponent(json)));
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#sync=${encoded}`;
}

/** Parses a #sync=... invite hash if present in the URL */
export function parseSharedInviteFromHash(): SharedInvitePayload | null {
  try {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    if (!hash.startsWith('#sync=')) return null;
    const raw = hash.slice('#sync='.length);
    const json = decodeURIComponent(escape(atob(raw)));
    const parsed = JSON.parse(json) as SharedInvitePayload;
    if (!parsed || !parsed.clientId || !parsed.driveFolderId) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Syncs Cajas, Productos, Ventas_y_Abonos, and Historial_Abonos into Google Sheets API v4.
 * If spreadsheetId is empty, creates a new Spreadsheet automatically with the 4 required tabs.
 */
export async function syncTablesToGoogleSheets(
  accessToken: string,
  existingSpreadsheetId: string,
  payload: { boxes: Box[]; products: Product[]; sales: Sale[] }
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; rowsWritten: number }> {
  let spreadsheetId = existingSpreadsheetId.trim();

  if (!spreadsheetId) {
    const createRes = await googleFetch(SHEETS_API, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title: 'Inventario Amazing.Goldstore (Bs)' },
        sheets: GOOGLE_SHEETS_SCHEMA.tabs.map((t) => ({ properties: { title: t.name } })),
      }),
    });
    const created = (await createRes.json()) as { spreadsheetId: string };
    spreadsheetId = created.spreadsheetId;
  } else {
    const metaRes = await googleFetch(
      `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties.title`,
      accessToken
    );
    const meta = (await metaRes.json()) as {
      sheets?: Array<{ properties?: { title?: string } }>;
    };
    const existingTitles = new Set(
      (meta.sheets ?? []).map((s) => s.properties?.title).filter(Boolean)
    );
    const missingTabs = GOOGLE_SHEETS_SCHEMA.tabs.filter((t) => !existingTitles.has(t.name));
    if (missingTabs.length > 0) {
      await googleFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, accessToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: missingTabs.map((t) => ({
            addSheet: { properties: { title: t.name } },
          })),
        }),
      });
    }
  }

  const boxRows = [
    [...GOOGLE_SHEETS_SCHEMA.tabs[0].columns],
    ...payload.boxes.map((b) => [
      b.id,
      b.codigo,
      b.nombre,
      b.proveedor,
      b.fechaCompra,
      b.costoPagadoBs,
      b.tipoCambioBsUsd,
      b.estadoLote,
      b.notas,
    ]),
  ];

  const productRows = [
    [...GOOGLE_SHEETS_SCHEMA.tabs[1].columns],
    ...payload.products.map((p) => [
      p.id,
      p.boxId,
      p.codigo,
      p.fotoKey ?? '',
      p.fotoNombre ?? '',
      p.nombre,
      p.especificaciones,
      p.categoria,
      p.rotacionTier ?? '',
      p.cantidad,
      p.precioMenor,
      p.precioMayor,
      p.precioVentaRapida,
      p.precioFace,
      p.precioFinal,
      p.estado,
      p.precioVendidoReal,
      p.ventaId ?? '',
    ]),
  ];

  const saleRows = [
    [...GOOGLE_SHEETS_SCHEMA.tabs[2].columns],
    ...payload.sales.map((s) => [
      s.id,
      s.fecha,
      s.cliente,
      s.telefono,
      JSON.stringify(s.items),
      s.totalVenta,
      s.totalPagado,
      s.saldoPendiente,
      s.entregado ? 'Sí' : 'No',
      s.estadoPago,
      s.notas,
    ]),
  ];

  const abonoRows = [
    [...GOOGLE_SHEETS_SCHEMA.tabs[3].columns],
    ...payload.sales.flatMap((s) =>
      s.abonos.map((a) => [a.id, s.id, a.fecha, a.montoBs, a.metodo, a.nota])
    ),
  ];

  await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchClear`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ranges: [
        'Cajas!A1:Z5000',
        'Productos!A1:Z5000',
        'Ventas_y_Abonos!A1:Z5000',
        'Historial_Abonos!A1:Z5000',
      ],
    }),
  });

  await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        { range: 'Cajas!A1', values: boxRows },
        { range: 'Productos!A1', values: productRows },
        { range: 'Ventas_y_Abonos!A1', values: saleRows },
        { range: 'Historial_Abonos!A1', values: abonoRows },
      ],
    }),
  });

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    rowsWritten: boxRows.length + productRows.length + saleRows.length + abonoRows.length,
  };
}
