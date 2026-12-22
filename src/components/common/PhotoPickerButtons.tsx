import React, { useEffect, useState } from 'react';
import { Camera, FolderOpen, Upload } from 'lucide-react';

/**
 * Detects mobile / touch devices (phones & tablets) vs desktop PCs.
 * - Desktop PC: shows a direct file-explorer picker ("Elegir archivo").
 * - Mobile / Touch: shows a minimalist 2-way bar ("Galería / Archivos" | "Cámara")
 *   where "Cámara" uses capture="environment" to open the rear camera directly.
 */
export function useIsMobileOrTouch(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(max-width: 767px)').matches
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const mqWidth = window.matchMedia('(max-width: 767px)');

    const update = () => setIsMobile(mqCoarse.matches || mqWidth.matches);
    update();

    mqCoarse.addEventListener('change', update);
    mqWidth.addEventListener('change', update);
    return () => {
      mqCoarse.removeEventListener('change', update);
      mqWidth.removeEventListener('change', update);
    };
  }, []);

  return isMobile;
}

interface PhotoPickerButtonsProps {
  onSelectFile: (file: File) => void;
  disabled?: boolean;
  loading?: boolean;
  hasExistingPhoto?: boolean;
  compact?: boolean;
  desktopLabel?: string;
}

export const PhotoPickerButtons: React.FC<PhotoPickerButtonsProps> = ({
  onSelectFile,
  disabled = false,
  loading = false,
  hasExistingPhoto = false,
  compact = false,
  desktopLabel,
}) => {
  const isMobile = useIsMobileOrTouch();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
    }
    // Reset so selecting/capturing the same file name again triggers onChange
    e.target.value = '';
  };

  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
        Comprimiendo foto...
      </span>
    );
  }

  // Mobile / Touch view: minimalist 2-option segmented bar (Internal Storage/Gallery | Camera)
  if (isMobile) {
    return (
      <div className="inline-flex items-center divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <label
          className={`inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 transition hover:bg-slate-50 active:bg-slate-100 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          } ${disabled ? 'pointer-events-none opacity-50' : ''}`}
        >
          <FolderOpen className="h-3.5 w-3.5 text-brand-600" />
          <span>{compact ? 'Archivos' : 'Galería / Archivos'}</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={disabled}
            onChange={handleInputChange}
          />
        </label>

        <label
          className={`inline-flex cursor-pointer items-center gap-1.5 bg-brand-600 font-semibold text-white transition hover:bg-brand-700 active:bg-brand-800 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          } ${disabled ? 'pointer-events-none opacity-50' : ''}`}
        >
          <Camera className="h-3.5 w-3.5" />
          <span>{compact ? 'Cámara' : 'Tomar foto'}</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={disabled}
            onChange={handleInputChange}
          />
        </label>
      </div>
    );
  }

  // Desktop PC view: direct OS file explorer picker
  return (
    <label
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand-600 font-semibold text-white shadow-sm transition hover:bg-brand-700 ${
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
      } ${disabled ? 'pointer-events-none opacity-50' : ''}`}
    >
      <Upload className="h-3.5 w-3.5" />
      <span>
        {desktopLabel ?? (hasExistingPhoto ? 'Cambiar foto desde PC' : 'Elegir foto del PC')}
      </span>
      <input
        type="file"
        accept="image/*"
        className="hidden"
        disabled={disabled}
        onChange={handleInputChange}
      />
    </label>
  );
};
