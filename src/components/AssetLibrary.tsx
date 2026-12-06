import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Trash2, Upload } from 'lucide-react';
import { STRINGS } from '../i18n/strings';
import type { ImageAsset, ImageAssetSource } from '../types';

interface AssetLibraryProps {
  assets: ImageAsset[];
  packageId?: string;
  compact?: boolean;
  defaultUploadSource?: ImageAssetSource;
  selectedPhotoId?: string;
  selectedLogoId?: string;
  onUploadAssets: (
    files: FileList | File[],
    source: ImageAssetSource,
    packageId?: string
  ) => Promise<ImageAsset[]>;
  onUpdateAsset: (
    id: string,
    patch: Partial<Pick<ImageAsset, 'source' | 'altText' | 'name' | 'packageId'>>
  ) => Promise<void>;
  onRemoveAsset: (id: string) => Promise<void>;
  onSelectPhoto?: (asset: ImageAsset) => void;
  onSelectLogo?: (asset: ImageAsset) => void;
}

const SOURCE_OPTIONS: ImageAssetSource[] = ['owner_photo', 'logo', 'ai_generated', 'stock'];

export function AssetLibrary({
  assets,
  packageId,
  compact = false,
  defaultUploadSource = 'owner_photo',
  selectedPhotoId,
  selectedLogoId,
  onUploadAssets,
  onUpdateAsset,
  onRemoveAsset,
  onSelectPhoto,
  onSelectLogo,
}: AssetLibraryProps) {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadSource, setUploadSource] = useState<ImageAssetSource>(defaultUploadSource);
  const [uploading, setUploading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});

  // Create object URLs for each blob thumbnail and strictly revoke on change / unmount.
  const thumbUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const asset of assets) {
      if (asset.blob) {
        map.set(asset.id, URL.createObjectURL(asset.blob));
      }
    }
    return map;
  }, [assets]);

  useEffect(() => {
    return () => {
      for (const url of thumbUrls.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [thumbUrls]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const added = await onUploadAssets(files, uploadSource, packageId);
      if (added.length === 1) {
        if (uploadSource === 'logo' && onSelectLogo) {
          onSelectLogo(added[0]);
        } else if (uploadSource !== 'logo' && onSelectPhoto) {
          onSelectPhoto(added[0]);
        }
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${fileInputId}-source`} className="sr-only">
          Upload image source type
        </label>
        <select
          id={`${fileInputId}-source`}
          value={uploadSource}
          onChange={(e) => setUploadSource(e.target.value as ImageAssetSource)}
          className="min-h-[44px] px-3 py-2 text-xs font-medium rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
        >
          {SOURCE_OPTIONS.map((src) => (
            <option key={src} value={src}>
              {STRINGS.media.sourceLabels[src]}
            </option>
          ))}
        </select>

        <input
          ref={fileInputRef}
          id={fileInputId}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-50"
        >
          <Upload className="w-4 h-4" />
          <span>{uploading ? 'Importing…' : STRINGS.media.uploadButton}</span>
        </button>
      </div>

      {assets.length === 0 ? (
        <div className="p-4 rounded-[18px] bg-[var(--surface-muted)] border border-dashed border-[var(--border)] text-xs text-[var(--text-muted)] flex items-start gap-2.5">
          <ImagePlus className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-faint)]" />
          <span>{STRINGS.media.emptyLibrary}</span>
        </div>
      ) : (
        <div
          className={
            compact
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
          }
        >
          {assets.map((asset) => {
            const url = thumbUrls.get(asset.id);
            const isSelectedPhoto = selectedPhotoId === asset.id;
            const isSelectedLogo = selectedLogoId === asset.id;
            const currentAlt = altDrafts[asset.id] ?? asset.altText ?? '';
            const isConfirmingDelete = confirmDeleteId === asset.id;

            return (
              <div
                key={asset.id}
                className={`p-3 rounded-[18px] bg-[var(--surface-muted)] border flex flex-col gap-2.5 transition-colors ${
                  isSelectedPhoto || isSelectedLogo
                    ? 'border-[var(--lime)] ring-1 ring-[var(--lime)]'
                    : 'border-[var(--border)]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-20 h-20 rounded-[12px] overflow-hidden bg-[var(--bg)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                    {url ? (
                      <img
                        src={url}
                        alt={asset.altText || asset.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="w-5 h-5 text-[var(--text-faint)]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-xs font-medium text-[var(--text)] truncate" title={asset.name}>
                      {asset.name}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-faint)]">
                      {asset.width}×{asset.height} · {asset.mime === 'image/png' ? 'PNG' : 'JPEG'}
                    </div>
                    <select
                      aria-label={`Source category for ${asset.name}`}
                      value={asset.source}
                      onChange={(e) =>
                        void onUpdateAsset(asset.id, {
                          source: e.target.value as ImageAssetSource,
                        })
                      }
                      className="w-full min-h-[36px] px-2 py-1 text-[11px] rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                    >
                      {SOURCE_OPTIONS.map((src) => (
                        <option key={src} value={src}>
                          {STRINGS.media.sourceLabels[src]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!compact && (
                  <input
                    type="text"
                    aria-label={`${STRINGS.media.altTextLabel} for ${asset.name}`}
                    value={currentAlt}
                    onChange={(e) =>
                      setAltDrafts((prev) => ({ ...prev, [asset.id]: e.target.value }))
                    }
                    onBlur={() => {
                      const trimmed = currentAlt.trim();
                      if (trimmed !== (asset.altText ?? '')) {
                        void onUpdateAsset(asset.id, { altText: trimmed });
                      }
                    }}
                    placeholder={STRINGS.media.altTextPlaceholder}
                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onSelectPhoto && asset.source !== 'logo' && (
                      <button
                        type="button"
                        onClick={() => onSelectPhoto(asset)}
                        className={`min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                          isSelectedPhoto
                            ? 'bg-[var(--lime)] text-[#181817]'
                            : 'bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {isSelectedPhoto && <Check className="w-3.5 h-3.5" />}
                        <span>{STRINGS.media.usePhoto}</span>
                      </button>
                    )}

                    {onSelectLogo && (
                      <button
                        type="button"
                        onClick={() => onSelectLogo(asset)}
                        className={`min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                          isSelectedLogo
                            ? 'bg-[var(--lime)] text-[#181817]'
                            : 'bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {isSelectedLogo && <Check className="w-3.5 h-3.5" />}
                        <span>{STRINGS.media.useLogo}</span>
                      </button>
                    )}
                  </div>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onRemoveAsset(asset.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[40px] px-3 py-1 text-xs font-semibold rounded-full bg-[var(--danger)] text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[40px] px-2.5 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--text-muted)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(asset.id)}
                      aria-label={`${STRINGS.media.deleteAsset} ${asset.name}`}
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
