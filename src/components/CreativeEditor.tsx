import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { AdVariantItem } from '../campaign/schemas';
import { STRINGS } from '../i18n/strings';
import { AD_FORMATS, getAdFormatDefinition } from '../media/formats';
import {
  BRAND_DNA_SWATCHES,
  buildVariantCreativesZip,
  clamp,
  clampCropRect,
  computeCoverCrop,
  computeZoomedCrop,
  createDefaultCreativeSpec,
  lintCreativeTextLayers,
  renderCreative,
  renderCreativeToCanvas,
  syncCreativeLayersFromAdVariant,
} from '../media/renderCreative';
import type {
  AdFormatId,
  BusinessProfile,
  CampaignDeliverable,
  CampaignPackage,
  CreativeSpec,
  Guardrails,
  ImageAsset,
  ImageAssetSource,
  TextLayer,
} from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';
import { AssetLibrary } from './AssetLibrary';

type EditorTab = 'photo' | 'text' | 'check';
type DragTarget = 'photo' | 'text' | 'logo';

const MAX_UNDO_STEPS = 20;

interface CreativeEditorProps {
  open: boolean;
  pkg: CampaignPackage;
  adDeliverable: CampaignDeliverable;
  variantIndex: number;
  variant: AdVariantItem;
  formats: AdFormatId[];
  assets: ImageAsset[];
  businessProfile: BusinessProfile;
  guardrails: Guardrails;
  defaultLang: 'sv' | 'en';
  onSaveSpec: (pkgId: string, spec: CreativeSpec) => Promise<void>;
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
  onNotify: (msg: string, variant?: 'info' | 'success' | 'danger') => void;
  onClose: () => void;
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function CreativeEditor({
  open,
  pkg,
  adDeliverable,
  variantIndex,
  variant,
  formats,
  assets,
  businessProfile,
  guardrails,
  defaultLang,
  onSaveSpec,
  onUploadAssets,
  onUpdateAsset,
  onRemoveAsset,
  onNotify,
  onClose,
}: CreativeEditorProps) {
  const availableFormats: AdFormatId[] = useMemo(
    () => (formats.length > 0 ? formats : ['ig_feed_4x5', 'tiktok_9x16', 'ig_story_9x16', 'fb_link_1_91x1']),
    [formats]
  );

  const [activeFormat, setActiveFormat] = useState<AdFormatId>(availableFormats[0]);
  const [tab, setTab] = useState<EditorTab>('photo');
  const [dragTarget, setDragTarget] = useState<DragTarget>('photo');
  const [textLang, setTextLang] = useState<'sv' | 'en'>(defaultLang);
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [exporting, setExporting] = useState<'single' | 'zip' | null>(null);

  const assetsById = useMemo(() => {
    const map = new Map<string, ImageAsset>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  const buildSpecForFormat = useCallback(
    (fmt: AdFormatId, fallbackAsset?: ImageAsset): CreativeSpec => {
      const existing = pkg.creatives?.find(
        (c) =>
          c.adDeliverableId === adDeliverable.id &&
          c.variantIndex === variantIndex &&
          c.format === fmt
      );
      if (existing) {
        return {
          ...existing,
          lintIssues: lintCreativeTextLayers(
            existing,
            pkg.intake,
            businessProfile,
            guardrails
          ),
        };
      }
      return createDefaultCreativeSpec({
        packageId: pkg.id,
        adDeliverableId: adDeliverable.id,
        variantIndex,
        format: fmt,
        variant,
        lang: defaultLang,
        asset: fallbackAsset,
        intake: pkg.intake,
        businessProfile,
        guardrails,
      });
    },
    [adDeliverable.id, businessProfile, defaultLang, guardrails, pkg.creatives, pkg.id, pkg.intake, variant, variantIndex]
  );

  const [specsByFormat, setSpecsByFormat] = useState<Partial<Record<AdFormatId, CreativeSpec>>>(() => {
    const initialFmt = availableFormats[0];
    return { [initialFmt]: buildSpecForFormat(initialFmt) };
  });
  const [activeLayerId, setActiveLayerId] = useState<string>(
    () => specsByFormat[availableFormats[0]]?.textLayers[0]?.id ?? ''
  );
  const [past, setPast] = useState<CreativeSpec[]>([]);
  const [future, setFuture] = useState<CreativeSpec[]>([]);

  const activeSpec = useMemo(() => {
    const cached = specsByFormat[activeFormat];
    if (cached) return cached;
    return buildSpecForFormat(activeFormat);
  }, [activeFormat, buildSpecForFormat, specsByFormat]);

  const selectedAsset = activeSpec.assetId ? assetsById.get(activeSpec.assetId) : undefined;
  const selectedLogoAsset = activeSpec.logoOverlay?.assetId
    ? assetsById.get(activeSpec.logoOverlay.assetId)
    : undefined;

  const activeFormatDef = getAdFormatDefinition(activeFormat);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    rectW: number;
    rectH: number;
    initialSpec: CreativeSpec;
  } | null>(null);

  // Sync activeLayerId if format changes or active layer gets removed
  useEffect(() => {
    if (!activeSpec.textLayers.some((l) => l.id === activeLayerId)) {
      setActiveLayerId(activeSpec.textLayers[0]?.id ?? '');
    }
  }, [activeLayerId, activeSpec.textLayers]);

  // Escape key handler
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void onSaveSpec(pkg.id, activeSpec).then(onClose);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSpec, onClose, onSaveSpec, open, pkg.id]);

  // Render live Canvas preview
  useEffect(() => {
    if (!open || !canvasRef.current) return;
    let cancelled = false;
    void renderCreativeToCanvas(canvasRef.current, activeSpec, selectedAsset, activeFormatDef, {
      logoAsset: selectedLogoAsset,
      showSafeZone,
    }).catch((err) => {
      if (!cancelled) {
        console.error('Canvas preview error:', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeFormatDef, activeSpec, open, selectedAsset, selectedLogoAsset, showSafeZone]);

  const commitSpec = useCallback(
    (nextRaw: CreativeSpec, options?: { recordHistory?: boolean; persist?: boolean }) => {
      const recordHistory = options?.recordHistory ?? true;
      const persist = options?.persist ?? true;
      const withLint: CreativeSpec = {
        ...nextRaw,
        lintIssues: lintCreativeTextLayers(nextRaw, pkg.intake, businessProfile, guardrails),
        updatedAt: nowIso(),
      };

      if (recordHistory) {
        setPast((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), activeSpec]);
        setFuture([]);
      }
      setSpecsByFormat((prev) => ({
        ...prev,
        [withLint.format]: withLint,
      }));
      if (persist) {
        void onSaveSpec(pkg.id, withLint);
      }
    },
    [activeSpec, businessProfile, guardrails, onSaveSpec, pkg.id, pkg.intake]
  );

  const handleUndo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [activeSpec, ...prev].slice(0, MAX_UNDO_STEPS));
    setSpecsByFormat((prev) => ({ ...prev, [previous.format]: previous }));
    void onSaveSpec(pkg.id, previous);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), activeSpec]);
    setSpecsByFormat((prev) => ({ ...prev, [next.format]: next }));
    void onSaveSpec(pkg.id, next);
  };

  const handleSwitchFormat = (fmt: AdFormatId) => {
    if (fmt === activeFormat) return;
    void onSaveSpec(pkg.id, activeSpec);
    const existing = specsByFormat[fmt] ?? buildSpecForFormat(fmt, selectedAsset);
    // Carry over chosen photo/logo when initializing a fresh format tab
    const initialized =
      !specsByFormat[fmt] &&
      !pkg.creatives?.some(
        (c) =>
          c.adDeliverableId === adDeliverable.id &&
          c.variantIndex === variantIndex &&
          c.format === fmt
      ) &&
      (activeSpec.assetId || activeSpec.logoOverlay)
        ? {
            ...existing,
            ...(activeSpec.assetId ? { assetId: activeSpec.assetId } : {}),
            ...(activeSpec.logoOverlay ? { logoOverlay: { ...activeSpec.logoOverlay } } : {}),
            ...(selectedAsset
              ? {
                  crop: computeCoverCrop(
                    selectedAsset.width,
                    selectedAsset.height,
                    AD_FORMATS[fmt].width,
                    AD_FORMATS[fmt].height
                  ),
                }
              : {}),
          }
        : existing;

    setSpecsByFormat((prev) => ({ ...prev, [fmt]: initialized }));
    setPast([]);
    setFuture([]);
    setActiveFormat(fmt);
  };

  const activeLayer: TextLayer | undefined =
    activeSpec.textLayers.find((l) => l.id === activeLayerId) ?? activeSpec.textLayers[0];

  const updateActiveLayer = (patch: Partial<TextLayer>, recordHistory = true) => {
    if (!activeLayer) return;
    const nextLayers = activeSpec.textLayers.map((l) =>
      l.id === activeLayer.id ? { ...l, ...patch } : l
    );
    commitSpec({ ...activeSpec, textLayers: nextLayers }, { recordHistory });
  };

  const handleSelectPhotoAsset = (asset: ImageAsset) => {
    const baseCrop = computeCoverCrop(
      asset.width,
      asset.height,
      activeFormatDef.width,
      activeFormatDef.height
    );
    commitSpec({
      ...activeSpec,
      assetId: asset.id,
      crop: baseCrop,
      fitMode: 'fill',
    });
  };

  const handleSelectLogoAsset = (asset: ImageAsset) => {
    commitSpec({
      ...activeSpec,
      logoOverlay: activeSpec.logoOverlay
        ? { ...activeSpec.logoOverlay, assetId: asset.id }
        : {
            assetId: asset.id,
            x: 0.74,
            y: 0.06,
            widthPct: 0.18,
            opacity: 0.92,
          },
    });
  };

  const currentZoom = useMemo(() => {
    if (!selectedAsset || activeSpec.fitMode === 'fit') return 1;
    const base = computeCoverCrop(
      selectedAsset.width,
      selectedAsset.height,
      activeFormatDef.width,
      activeFormatDef.height
    );
    return clamp(base.w / Math.max(0.05, activeSpec.crop.w), 1, 4);
  }, [activeFormatDef.height, activeFormatDef.width, activeSpec.crop.w, activeSpec.fitMode, selectedAsset]);

  const errorIssues = activeSpec.lintIssues.filter((i) => i.severity === 'error');
  const warningIssues = activeSpec.lintIssues.filter((i) => i.severity !== 'error');
  const downloadBlocked = errorIssues.length > 0 && overrideReason.trim().length < 4;

  const handleDownloadSingle = async () => {
    if (downloadBlocked) {
      onNotify('Resolve error-level honesty items or enter an override reason first.', 'danger');
      return;
    }
    setExporting('single');
    try {
      await onSaveSpec(pkg.id, activeSpec);
      const blob = await renderCreative(activeSpec, selectedAsset, activeFormatDef, {
        logoAsset: selectedLogoAsset,
        showSafeZone: false,
        mime: 'image/jpeg',
        quality: 0.92,
      });
      const filename = `${pkg.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'creative'}-v${variantIndex + 1}-${activeFormat}-${activeFormatDef.width}x${activeFormatDef.height}.jpg`;
      downloadBlob(filename, blob);
      onNotify(`Downloaded ${filename} (${activeFormatDef.width}×${activeFormatDef.height}).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not render image.', 'danger');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (downloadBlocked) {
      onNotify('Resolve error-level honesty items or enter an override reason first.', 'danger');
      return;
    }
    setExporting('zip');
    try {
      await onSaveSpec(pkg.id, activeSpec);
      const zip = await buildVariantCreativesZip({
        formats: availableFormats,
        resolveSpec: (fmt) => {
          const cached = specsByFormat[fmt];
          if (cached) return cached;
          const built = buildSpecForFormat(fmt, selectedAsset);
          if (!built.assetId && activeSpec.assetId) built.assetId = activeSpec.assetId;
          if (!built.logoOverlay && activeSpec.logoOverlay) {
            built.logoOverlay = { ...activeSpec.logoOverlay };
          }
          return built;
        },
        assetsById,
        variantIndex,
        baseFilename: pkg.name,
      });
      downloadBlob(zip.filename, new Blob([new Uint8Array(zip.bytes)], { type: 'application/zip' }));
      onNotify(`Downloaded ${zip.filename}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not build ZIP of ad sizes.', 'danger');
    } finally {
      setExporting(null);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${STRINGS.creative.title} — Variant ${variantIndex + 1}`}
      className="fixed inset-0 z-50 bg-[rgba(24,24,23,0.68)] backdrop-blur-[4px] flex items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full h-full sm:h-[92vh] sm:max-w-[1080px] sm:rounded-[28px] bg-[var(--bg)] border border-[var(--border)] shadow-[var(--shadow-md)] flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="px-4 sm:px-5 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Variant {variantIndex + 1} · {variant.angle}
            </div>
            <h2 className="text-base sm:text-lg font-medium text-[var(--text)] truncate">
              {STRINGS.creative.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={handleUndo}
              aria-label={STRINGS.creative.undo}
              title={STRINGS.creative.undo}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={handleRedo}
              aria-label={STRINGS.creative.redo}
              title={STRINGS.creative.redo}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onSaveSpec(pkg.id, activeSpec).then(onClose)}
              aria-label="Close creative editor"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Format pills */}
        <div className="px-4 sm:px-5 py-2 border-b border-[var(--border)] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {availableFormats.map((fmt) => {
            const def = getAdFormatDefinition(fmt);
            const active = fmt === activeFormat;
            return (
              <button
                key={fmt}
                type="button"
                aria-pressed={active}
                onClick={() => handleSwitchFormat(fmt)}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--lime)] text-[#181817]'
                    : 'bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {def.label} ({def.width}×{def.height})
              </button>
            );
          })}
        </div>

        {/* Workspace body: stacked on 375px mobile, split on lg desktop */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Canvas preview pane */}
          <div className="lg:w-[50%] bg-[var(--surface-muted)] border-b lg:border-b-0 lg:border-r border-[var(--border)] p-3 sm:p-5 flex flex-col items-center justify-center gap-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
              <span className="text-[var(--text-muted)] font-medium mr-1">Drag moves:</span>
              {(['photo', 'text', 'logo'] as DragTarget[]).map((target) => (
                <button
                  key={target}
                  type="button"
                  disabled={
                    (target === 'logo' && !activeSpec.logoOverlay) ||
                    (target === 'text' && !activeLayer)
                  }
                  onClick={() => setDragTarget(target)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-full font-semibold capitalize transition-colors disabled:opacity-35 ${
                    dragTarget === target
                      ? 'bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--sand)] dark:text-[#181817]'
                      : 'bg-[var(--bg)] border border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  {target}
                </button>
              ))}
            </div>

            <div className="relative flex items-center justify-center w-full max-h-[38vh] lg:max-h-[62vh]">
              <canvas
                ref={canvasRef}
                aria-label={`Preview canvas for ${activeFormatDef.label}`}
                style={{
                  aspectRatio: `${activeFormatDef.width} / ${activeFormatDef.height}`,
                }}
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0 || rect.height <= 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragStateRef.current = {
                    active: true,
                    startX: e.clientX,
                    startY: e.clientY,
                    rectW: rect.width,
                    rectH: rect.height,
                    initialSpec: activeSpec,
                  };
                }}
                onPointerMove={(e) => {
                  const drag = dragStateRef.current;
                  if (!drag?.active) return;
                  const dx = (e.clientX - drag.startX) / drag.rectW;
                  const dy = (e.clientY - drag.startY) / drag.rectH;
                  const base = drag.initialSpec;

                  if (dragTarget === 'photo' && base.fitMode !== 'fit') {
                    const nextCrop = clampCropRect({
                      ...base.crop,
                      x: base.crop.x - dx * base.crop.w,
                      y: base.crop.y - dy * base.crop.h,
                    });
                    commitSpec({ ...base, crop: nextCrop }, { recordHistory: false, persist: false });
                  } else if (dragTarget === 'text' && activeLayer) {
                    const nextLayers = base.textLayers.map((l) =>
                      l.id === activeLayer.id
                        ? {
                            ...l,
                            x: clamp(l.x + dx, 0, 0.92),
                            y: clamp(l.y + dy, 0, 0.92),
                          }
                        : l
                    );
                    commitSpec({ ...base, textLayers: nextLayers }, { recordHistory: false, persist: false });
                  } else if (dragTarget === 'logo' && base.logoOverlay) {
                    commitSpec(
                      {
                        ...base,
                        logoOverlay: {
                          ...base.logoOverlay,
                          x: clamp(base.logoOverlay.x + dx, 0, 0.92),
                          y: clamp(base.logoOverlay.y + dy, 0, 0.92),
                        },
                      },
                      { recordHistory: false, persist: false }
                    );
                  }
                }}
                onPointerUp={(e) => {
                  const drag = dragStateRef.current;
                  if (!drag?.active) return;
                  dragStateRef.current = null;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  setPast((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), drag.initialSpec]);
                  setFuture([]);
                  void onSaveSpec(pkg.id, activeSpec);
                }}
                className="max-h-[38vh] lg:max-h-[62vh] max-w-full w-auto h-auto rounded-[14px] shadow-[var(--shadow-md)] border border-[var(--border)] touch-none cursor-grab active:cursor-grabbing bg-[#181817]"
              />
            </div>

            <p className="text-[11px] text-[var(--text-faint)] text-center">
              {STRINGS.creative.nudgeHint}
            </p>
          </div>

          {/* Control Tabs Panel */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border)] grid grid-cols-3 gap-1.5 shrink-0">
              {(['photo', 'text', 'check'] as EditorTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`min-h-[44px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-full transition-colors ${
                    tab === t
                      ? 'bg-[var(--lime)] text-[#181817]'
                      : 'bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {STRINGS.creative.tabs[t]}
                  {t === 'check' && errorIssues.length > 0 ? ` (${errorIssues.length})` : ''}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
              {tab === 'photo' && (
                <>
                  {/* Crop & Frame */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-full bg-[var(--surface-muted)] border border-[var(--border)] p-1">
                        <button
                          type="button"
                          onClick={() => commitSpec({ ...activeSpec, fitMode: 'fill' })}
                          className={`min-h-[38px] px-3.5 py-1 text-xs font-semibold rounded-full ${
                            activeSpec.fitMode !== 'fit'
                              ? 'bg-[var(--lime)] text-[#181817]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {STRINGS.creative.fitModeFill}
                        </button>
                        <button
                          type="button"
                          onClick={() => commitSpec({ ...activeSpec, fitMode: 'fit' })}
                          className={`min-h-[38px] px-3.5 py-1 text-xs font-semibold rounded-full ${
                            activeSpec.fitMode === 'fit'
                              ? 'bg-[var(--lime)] text-[#181817]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {STRINGS.creative.fitModeFit}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {selectedAsset && (
                          <button
                            type="button"
                            onClick={() =>
                              commitSpec({
                                ...activeSpec,
                                fitMode: 'fill',
                                crop: computeCoverCrop(
                                  selectedAsset.width,
                                  selectedAsset.height,
                                  activeFormatDef.width,
                                  activeFormatDef.height
                                ),
                              })
                            }
                            className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text)]"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{STRINGS.creative.resetCrop}</span>
                          </button>
                        )}
                        {activeSpec.assetId && (
                          <button
                            type="button"
                            onClick={() =>
                              commitSpec({
                                ...activeSpec,
                                assetId: undefined,
                                crop: { x: 0, y: 0, w: 1, h: 1 },
                              })
                            }
                            className="min-h-[38px] px-3 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                          >
                            Clear photo
                          </button>
                        )}
                      </div>
                    </div>

                    {selectedAsset && activeSpec.fitMode !== 'fit' && (
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-[var(--text-muted)]">Photo Zoom</span>
                          <span className="font-mono-tabular text-[var(--text)]">
                            {currentZoom.toFixed(2)}×
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Photo Zoom"
                          min={1}
                          max={4}
                          step={0.05}
                          value={currentZoom}
                          onChange={(e) => {
                            const zoomVal = Number(e.target.value);
                            const base = computeCoverCrop(
                              selectedAsset.width,
                              selectedAsset.height,
                              activeFormatDef.width,
                              activeFormatDef.height
                            );
                            const zoomed = computeZoomedCrop(base, activeSpec.crop, zoomVal);
                            commitSpec({ ...activeSpec, crop: zoomed });
                          }}
                          className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                        />
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-[var(--text-muted)]">
                          Readability Scrim
                        </span>
                        <span className="font-mono-tabular text-[var(--text)]">
                          {Math.round((activeSpec.overlayScrimOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Readability Scrim"
                        min={0}
                        max={0.75}
                        step={0.05}
                        value={activeSpec.overlayScrimOpacity ?? 0.25}
                        onChange={(e) =>
                          commitSpec({
                            ...activeSpec,
                            overlayScrimOpacity: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                      />
                    </div>
                  </div>

                  {/* Logo Overlay Controls */}
                  <div className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                        {STRINGS.creative.logoOverlayHeading}
                      </span>
                      {activeSpec.logoOverlay && (
                        <button
                          type="button"
                          onClick={() => commitSpec({ ...activeSpec, logoOverlay: undefined })}
                          className="min-h-[36px] px-3 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          {STRINGS.creative.removeLogo}
                        </button>
                      )}
                    </div>

                    {activeSpec.logoOverlay ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="text-[var(--text-muted)]">Width</span>
                              <span className="font-mono-tabular">
                                {Math.round(activeSpec.logoOverlay.widthPct * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="Logo width"
                              min={0.08}
                              max={0.45}
                              step={0.01}
                              value={activeSpec.logoOverlay.widthPct}
                              onChange={(e) =>
                                activeSpec.logoOverlay &&
                                commitSpec({
                                  ...activeSpec,
                                  logoOverlay: {
                                    ...activeSpec.logoOverlay,
                                    widthPct: Number(e.target.value),
                                  },
                                })
                              }
                              className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="text-[var(--text-muted)]">Opacity</span>
                              <span className="font-mono-tabular">
                                {Math.round(activeSpec.logoOverlay.opacity * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="Logo opacity"
                              min={0.2}
                              max={1}
                              step={0.05}
                              value={activeSpec.logoOverlay.opacity}
                              onChange={(e) =>
                                activeSpec.logoOverlay &&
                                commitSpec({
                                  ...activeSpec,
                                  logoOverlay: {
                                    ...activeSpec.logoOverlay,
                                    opacity: Number(e.target.value),
                                  },
                                })
                              }
                              className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-[var(--text-muted)] mr-1">Nudge logo:</span>
                          {(
                            [
                              { dx: -0.02, dy: 0, Icon: ArrowLeft, label: 'Move logo left' },
                              { dx: 0.02, dy: 0, Icon: ArrowRight, label: 'Move logo right' },
                              { dx: 0, dy: -0.02, Icon: ArrowUp, label: 'Move logo up' },
                              { dx: 0, dy: 0.02, Icon: ArrowDown, label: 'Move logo down' },
                            ] as const
                          ).map(({ dx, dy, Icon, label }) => (
                            <button
                              key={label}
                              type="button"
                              aria-label={label}
                              onClick={() =>
                                activeSpec.logoOverlay &&
                                commitSpec({
                                  ...activeSpec,
                                  logoOverlay: {
                                    ...activeSpec.logoOverlay,
                                    x: clamp(activeSpec.logoOverlay.x + dx, 0, 0.92),
                                    y: clamp(activeSpec.logoOverlay.y + dy, 0, 0.92),
                                  },
                                })
                              }
                              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)]">
                        Upload or click <strong>{STRINGS.media.useLogo}</strong> below to add a brand watermark or PNG logo.
                      </p>
                    )}
                  </div>

                  {/* Asset Picker */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                      {STRINGS.media.libraryTitle}
                    </div>
                    <AssetLibrary
                      assets={assets}
                      packageId={pkg.id}
                      compact
                      selectedPhotoId={activeSpec.assetId}
                      selectedLogoId={activeSpec.logoOverlay?.assetId}
                      onUploadAssets={onUploadAssets}
                      onUpdateAsset={onUpdateAsset}
                      onRemoveAsset={onRemoveAsset}
                      onSelectPhoto={handleSelectPhotoAsset}
                      onSelectLogo={handleSelectLogoAsset}
                    />
                  </div>
                </>
              )}

              {tab === 'text' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-full bg-[var(--surface-muted)] border border-[var(--border)] p-1">
                      {(['sv', 'en'] as const).map((lng) => (
                        <button
                          key={lng}
                          type="button"
                          onClick={() => setTextLang(lng)}
                          className={`min-h-[38px] px-3.5 py-1 text-xs font-semibold rounded-full uppercase ${
                            textLang === lng
                              ? 'bg-[var(--lime)] text-[#181817]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {lng}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        commitSpec(syncCreativeLayersFromAdVariant(activeSpec, variant, textLang))
                      }
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{STRINGS.creative.refreshFromAdCopy}</span>
                    </button>
                  </div>

                  {/* Layer chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeSpec.textLayers.map((layer, idx) => (
                      <button
                        key={layer.id}
                        type="button"
                        onClick={() => setActiveLayerId(layer.id)}
                        className={`min-h-[38px] px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                          layer.id === activeLayer?.id
                            ? 'bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--sand)] dark:text-[#181817]'
                            : 'bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)]'
                        }`}
                      >
                        Layer {idx + 1}: {layer.source?.field ?? 'text'}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const newLayer: TextLayer = {
                          id: generateId(),
                          text: textLang === 'sv' ? 'Ny text' : 'New text',
                          lang: textLang,
                          source: { variantIndex, field: 'custom' },
                          fontFamily: 'sans',
                          fontSize: Math.round(activeFormatDef.width * 0.042),
                          fontWeight: 600,
                          color: '#F4EFE4',
                          align: 'left',
                          x: 0.08,
                          y: 0.35,
                          maxWidth: 0.84,
                          shadow: true,
                        };
                        setActiveLayerId(newLayer.id);
                        commitSpec({
                          ...activeSpec,
                          textLayers: [...activeSpec.textLayers, newLayer],
                        });
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-dashed border-[var(--border)] text-[var(--text)]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{STRINGS.creative.addLayer}</span>
                    </button>
                  </div>

                  {activeLayer && (
                    <div className="space-y-3.5 p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)]">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="creative-layer-text"
                          className="text-xs font-semibold text-[var(--text-muted)]"
                        >
                          Text content
                        </label>
                        {activeSpec.textLayers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const remaining = activeSpec.textLayers.filter(
                                (l) => l.id !== activeLayer.id
                              );
                              setActiveLayerId(remaining[0]?.id ?? '');
                              commitSpec({ ...activeSpec, textLayers: remaining });
                            }}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-full border border-[var(--border)] text-[var(--danger)]"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove layer</span>
                          </button>
                        )}
                      </div>

                      <textarea
                        id="creative-layer-text"
                        rows={2}
                        value={activeLayer.text}
                        onChange={(e) => updateActiveLayer({ text: e.target.value })}
                        className="w-full p-2.5 text-sm rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                      />

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                            Font
                          </label>
                          <select
                            value={activeLayer.fontFamily}
                            onChange={(e) =>
                              updateActiveLayer({
                                fontFamily: e.target.value as TextLayer['fontFamily'],
                              })
                            }
                            className="w-full min-h-[40px] px-2.5 text-xs rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          >
                            <option value="display">Display</option>
                            <option value="sans">Sans</option>
                            <option value="serif">Serif</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                            Weight
                          </label>
                          <select
                            value={activeLayer.fontWeight}
                            onChange={(e) =>
                              updateActiveLayer({
                                fontWeight: Number(e.target.value) as TextLayer['fontWeight'],
                              })
                            }
                            className="w-full min-h-[40px] px-2.5 text-xs rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          >
                            <option value={400}>Regular (400)</option>
                            <option value={600}>Semibold (600)</option>
                            <option value={700}>Bold (700)</option>
                          </select>
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                            Align
                          </label>
                          <select
                            value={activeLayer.align}
                            onChange={(e) =>
                              updateActiveLayer({ align: e.target.value as TextLayer['align'] })
                            }
                            className="w-full min-h-[40px] px-2.5 text-xs rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          >
                            <option value="left">Left</option>
                            <option value="center">Center</option>
                            <option value="right">Right</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-[var(--text-muted)]">Size</span>
                            <span className="font-mono-tabular">{activeLayer.fontSize}px</span>
                          </div>
                          <input
                            type="range"
                            aria-label="Font size"
                            min={18}
                            max={140}
                            step={2}
                            value={activeLayer.fontSize}
                            onChange={(e) =>
                              updateActiveLayer({ fontSize: Number(e.target.value) })
                            }
                            className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-[var(--text-muted)]">Box width</span>
                            <span className="font-mono-tabular">
                              {Math.round(activeLayer.maxWidth * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="Text width"
                            min={0.3}
                            max={0.96}
                            step={0.02}
                            value={activeLayer.maxWidth}
                            onChange={(e) =>
                              updateActiveLayer({ maxWidth: Number(e.target.value) })
                            }
                            className="w-full accent-[#181817] dark:accent-[#EBEE2C]"
                          />
                        </div>
                      </div>

                      {/* Brand DNA Swatches & Custom Color */}
                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-semibold text-[var(--text-muted)]">
                          Text Color (Brand DNA)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {BRAND_DNA_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Set text color ${hex}`}
                              onClick={() => updateActiveLayer({ color: hex })}
                              className={`w-9 h-9 rounded-full border ${
                                activeLayer.color.toUpperCase() === hex.toUpperCase()
                                  ? 'ring-2 ring-offset-2 ring-[var(--text)] border-white'
                                  : 'border-[var(--border-strong)]'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            aria-label="Custom text color"
                            value={activeLayer.color}
                            onChange={(e) => updateActiveLayer({ color: e.target.value })}
                            className="w-9 h-9 rounded-full border border-[var(--border)] bg-transparent cursor-pointer"
                          />
                        </div>
                      </div>

                      {/* Shadow & Backdrop Pill + Nudge */}
                      <div className="flex flex-wrap items-center gap-4 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeLayer.shadow)}
                            onChange={(e) => updateActiveLayer({ shadow: e.target.checked })}
                            className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C]"
                          />
                          <span>Drop shadow</span>
                        </label>

                        <label className="inline-flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeLayer.backgroundScrim)}
                            onChange={(e) =>
                              updateActiveLayer({
                                backgroundScrim: e.target.checked
                                  ? { color: '#181817', opacity: 0.72 }
                                  : undefined,
                              })
                            }
                            className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C]"
                          />
                          <span>Backdrop pill</span>
                        </label>
                      </div>

                      {activeLayer.backgroundScrim && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {BRAND_DNA_SWATCHES.map((hex) => (
                            <button
                              key={`bg-${hex}`}
                              type="button"
                              aria-label={`Set backdrop color ${hex}`}
                              onClick={() =>
                                activeLayer.backgroundScrim &&
                                updateActiveLayer({
                                  backgroundScrim: { ...activeLayer.backgroundScrim, color: hex },
                                })
                              }
                              className={`w-7 h-7 rounded-full border ${
                                activeLayer.backgroundScrim?.color.toUpperCase() === hex.toUpperCase()
                                  ? 'ring-2 ring-[var(--text)] border-white'
                                  : 'border-[var(--border-strong)]'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-1">
                        <span className="text-xs text-[var(--text-muted)] mr-1">Nudge text:</span>
                        {(
                          [
                            { dx: -0.02, dy: 0, Icon: ArrowLeft, label: 'Move text left' },
                            { dx: 0.02, dy: 0, Icon: ArrowRight, label: 'Move text right' },
                            { dx: 0, dy: -0.02, Icon: ArrowUp, label: 'Move text up' },
                            { dx: 0, dy: 0.02, Icon: ArrowDown, label: 'Move text down' },
                          ] as const
                        ).map(({ dx, dy, Icon, label }) => (
                          <button
                            key={label}
                            type="button"
                            aria-label={label}
                            onClick={() =>
                              updateActiveLayer({
                                x: clamp(activeLayer.x + dx, 0, 0.92),
                                y: clamp(activeLayer.y + dy, 0, 0.92),
                              })
                            }
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'check' && (
                <div className="space-y-4">
                  {/* Safe Zone Toggle */}
                  <div className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-1.5">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text)]">
                        <Eye className="w-4 h-4 text-[var(--text-muted)]" />
                        <span>{STRINGS.creative.safeZoneLabel}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={showSafeZone}
                        onChange={(e) => setShowSafeZone(e.target.checked)}
                        className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C]"
                      />
                    </label>
                    <p className="text-xs text-[var(--text-muted)]">
                      {STRINGS.creative.safeZoneDisclaimer} Safe zones never appear in downloaded files.
                    </p>
                  </div>

                  {/* Honesty Lint Status */}
                  {errorIssues.length === 0 && warningIssues.length === 0 ? (
                    <div className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] flex items-center gap-2 text-xs text-[var(--success)]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>All Honesty Lint checks pass for this creative overlay.</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {errorIssues.length > 0 && (
                        <div className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--danger)] space-y-2 text-xs">
                          <div className="font-semibold text-[var(--danger)] flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>
                              {errorIssues.length} error(s) found — fix text, attach a real photo, or explain override
                            </span>
                          </div>
                          {errorIssues.map((iss, i) => (
                            <div key={i} className="text-[var(--text)]">
                              <strong>{iss.code}:</strong> {iss.message}
                            </div>
                          ))}
                          <input
                            type="text"
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Override reason (min 4 chars) to allow export anyway"
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]"
                          />
                        </div>
                      )}

                      {warningIssues.length > 0 && (
                        <div className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--tangerine)] space-y-1 text-xs">
                          <div className="font-semibold text-[var(--tangerine)]">
                            Advisory Notes ({warningIssues.length})
                          </div>
                          {warningIssues.map((iss, i) => (
                            <div key={i} className="text-[var(--text)]">
                              <strong>{iss.code}:</strong> {iss.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Download Buttons */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      disabled={exporting !== null || downloadBlocked}
                      onClick={() => void handleDownloadSingle()}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-45"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {exporting === 'single'
                          ? 'Rendering…'
                          : `${STRINGS.creative.downloadThisSize} (${activeFormatDef.width}×${activeFormatDef.height})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={exporting !== null || downloadBlocked}
                      onClick={() => void handleDownloadAllZip()}
                      className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-45"
                    >
                      <Archive className="w-4 h-4" />
                      <span>
                        {exporting === 'zip'
                          ? 'Building ZIP…'
                          : `${STRINGS.creative.downloadAllSizes} (${availableFormats.length})`}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
