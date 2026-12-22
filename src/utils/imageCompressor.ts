export interface CompressedImageResult {
  dataUrl: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  width: number;
  height: number;
  mimeType: string;
  savingsPercent: number;
}

/**
 * Compresses an image Blob/File directly in the browser using HTML5 Canvas.
 * Ready for both local IndexedDB storage and future Google Drive uploads.
 */
export async function compressImageBlob(
  input: Blob,
  options?: {
    maxDimension?: number;
    quality?: number;
    preferWebP?: boolean;
  }
): Promise<CompressedImageResult> {
  const maxDimension = options?.maxDimension ?? 900;
  const quality = options?.quality ?? 0.78;
  const preferWebP = options?.preferWebP ?? true;

  const originalSizeBytes = input.size;
  const objectUrl = URL.createObjectURL(input);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = (err) => reject(err);
      el.src = objectUrl;
    });

    let targetWidth = img.naturalWidth || img.width || 1;
    let targetHeight = img.naturalHeight || img.height || 1;

    if (targetWidth > maxDimension || targetHeight > maxDimension) {
      if (targetWidth >= targetHeight) {
        targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
        targetWidth = maxDimension;
      } else {
        targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
        targetHeight = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, targetWidth);
    canvas.height = Math.max(1, targetHeight);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto 2D del navegador.');
    }

    // White background for transparent PNGs converted to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const mimeType = preferWebP && supportsWebP() ? 'image/webp' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, quality);

    // Estimate byte length from base64 payload
    const base64Payload = dataUrl.split(',')[1] ?? '';
    const compressedSizeBytes = Math.round((base64Payload.length * 3) / 4);
    const savingsPercent =
      originalSizeBytes > 0
        ? Math.max(0, Math.round(((originalSizeBytes - compressedSizeBytes) / originalSizeBytes) * 100))
        : 0;

    return {
      dataUrl,
      originalSizeBytes,
      compressedSizeBytes,
      width: canvas.width,
      height: canvas.height,
      mimeType,
      savingsPercent,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

let webpSupportedCache: boolean | null = null;
function supportsWebP(): boolean {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    webpSupportedCache = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
