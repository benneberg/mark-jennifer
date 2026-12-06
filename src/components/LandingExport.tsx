import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Image as ImageIcon,
  Monitor,
  Smartphone,
} from 'lucide-react';
import {
  LANDING_BASE64_WARNING_BYTES,
  type LandingRenderMode,
  landingExportFilename,
  renderLandingHtml,
  renderLandingPreviewDocument,
} from '../campaign/renderLanding';
import type { LandingDeliverableData } from '../campaign/schemas';
import { STRINGS } from '../i18n/strings';
import type {
  BusinessProfile,
  CampaignDeliverable,
  CampaignIntake,
  ImageAsset,
  LanguagePref,
} from '../types';
import { SafeMarkdown } from '../utils/markdown';

interface LandingExportProps {
  deliverable: CampaignDeliverable;
  data: Partial<LandingDeliverableData>;
  intake: CampaignIntake;
  businessProfile: BusinessProfile;
  assets: ImageAsset[];
  defaultLanguage: LanguagePref;
  onOpenAssetLibrary: () => void;
  onCopy: (text: string) => void;
  onDownload: (filename: string, content: string, mime: string) => void;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode image as Base64.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('File read failed.'));
    reader.readAsDataURL(blob);
  });
}

export function LandingExport({
  deliverable,
  data,
  intake,
  businessProfile,
  assets,
  defaultLanguage,
  onOpenAssetLibrary,
  onCopy,
  onDownload,
}: LandingExportProps) {
  const [lang, setLang] = useState<'sv' | 'en'>(defaultLanguage === 'en' ? 'en' : 'sv');
  const [mode, setMode] = useState<LandingRenderMode>('gutenberg_blocks');
  const [previewWidth, setPreviewWidth] = useState<'mobile' | 'desktop'>('mobile');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [embedBase64, setEmbedBase64] = useState(false);
  const [heroDataUrl, setHeroDataUrl] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const photoAssets = useMemo(
    () => assets.filter((a) => a.source !== 'logo'),
    [assets]
  );

  const selectedAsset = useMemo(
    () => photoAssets.find((a) => a.id === selectedAssetId) ?? null,
    [photoAssets, selectedAssetId]
  );

  useEffect(() => {
    if (!selectedAsset || !embedBase64) {
      setHeroDataUrl(null);
      return;
    }
    let cancelled = false;
    blobToDataUrl(selectedAsset.blob)
      .then((url) => {
        if (!cancelled) setHeroDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setHeroDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAsset, embedBase64]);

  const normalizedData: LandingDeliverableData = useMemo(
    () => ({
      heroHeadlineSv: data.heroHeadlineSv ?? '',
      heroHeadlineEn: data.heroHeadlineEn ?? '',
      subheadlineSv: data.subheadlineSv ?? '',
      subheadlineEn: data.subheadlineEn ?? '',
      sections: Array.isArray(data.sections) ? data.sections : [],
      ctaSv: data.ctaSv ?? 'Boka nu',
      ctaEn: data.ctaEn ?? 'Book now',
    }),
    [data]
  );

  const embeddedBytes = heroDataUrl ? heroDataUrl.length : selectedAsset?.blob.size ?? 0;
  const isOverBase64Limit = embedBase64 && Boolean(selectedAsset) && embeddedBytes > LANDING_BASE64_WARNING_BYTES;

  const markup = useMemo(() => {
    const heroImage =
      selectedAsset && embedBase64 && heroDataUrl
        ? {
            src: heroDataUrl,
            alt: selectedAsset.altText?.trim() || selectedAsset.name,
          }
        : selectedAsset
          ? {
              src: '{{HERO_IMAGE_URL}}',
              alt: selectedAsset.altText?.trim() || selectedAsset.name,
            }
          : undefined;

    return renderLandingHtml(normalizedData, businessProfile, {
      lang,
      mode,
      embedImages: embedBase64 && heroDataUrl ? 'base64' : 'placeholders',
      images: heroImage ? { hero: heroImage } : undefined,
      facts: {
        dateWindow: intake.dateWindow,
        openNightsOrCapacity: intake.openNightsOrCapacity,
        priceAnchor: intake.priceAnchor,
      },
    });
  }, [normalizedData, businessProfile, lang, mode, embedBase64, heroDataUrl, selectedAsset, intake]);

  const previewDoc = useMemo(
    () => renderLandingPreviewDocument(markup, mode),
    [markup, mode]
  );

  const filename = landingExportFilename(mode, lang);
  const fileExtLabel = mode === 'gutenberg_blocks' ? '.txt' : '.html';
  const fileMime =
    mode === 'gutenberg_blocks' ? 'text/plain;charset=utf-8' : 'text/html;charset=utf-8';

  const handleLocalCopy = (key: string, text: string) => {
    onCopy(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
  };

  return (
    <div className="space-y-3">
      {/* Top controls: Language + Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={STRINGS.landing.languageToggle}
          className="inline-flex rounded-full p-0.5 bg-[var(--surface-muted)] border border-[var(--border)]"
        >
          {(['sv', 'en'] as const).map((code) => {
            const active = lang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                aria-pressed={active}
                className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] ${
                  active
                    ? 'bg-[var(--lime)] text-[#181817]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {code === 'sv' ? STRINGS.landing.svLabel : STRINGS.landing.enLabel}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={STRINGS.landing.modeToggle}
          className="inline-flex rounded-full p-0.5 bg-[var(--surface-muted)] border border-[var(--border)]"
        >
          {(
            [
              { id: 'gutenberg_blocks', label: STRINGS.landing.gutenbergMode },
              { id: 'html_block', label: STRINGS.landing.htmlBlockMode },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                aria-pressed={active}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero image slot & optional Base64 embed */}
      <div className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-[var(--text)] flex flex-wrap items-center gap-2">
            <span>{STRINGS.landing.heroImageLabel}:</span>
            <select
              value={selectedAssetId}
              onChange={(e) => {
                setSelectedAssetId(e.target.value);
                if (!e.target.value) setEmbedBase64(false);
              }}
              className="min-h-[38px] px-2.5 py-1 text-xs rounded-[10px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
            >
              <option value="">{STRINGS.landing.placeholderOption}</option>
              {photoAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.width}×{a.height})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onOpenAssetLibrary}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{STRINGS.media.libraryTitle}</span>
          </button>
        </div>

        {selectedAsset && (
          <label className="min-h-[38px] flex items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={embedBase64}
              onChange={(e) => setEmbedBase64(e.target.checked)}
              className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C] shrink-0"
            />
            <span>{STRINGS.landing.embedBase64Toggle}</span>
          </label>
        )}

        {isOverBase64Limit && (
          <div className="flex items-start gap-2 text-xs text-[var(--tangerine)]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{STRINGS.landing.base64SizeWarning(Math.round(embeddedBytes / 1024))}</span>
          </div>
        )}
      </div>

      {/* Sandboxed Live Preview */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
            {STRINGS.landing.previewHeading}
          </span>
          <div
            role="group"
            aria-label={STRINGS.landing.previewViewportLabel}
            className="inline-flex rounded-full p-0.5 bg-[var(--surface-muted)] border border-[var(--border)]"
          >
            <button
              type="button"
              onClick={() => setPreviewWidth('mobile')}
              aria-pressed={previewWidth === 'mobile'}
              className={`min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full ${
                previewWidth === 'mobile'
                  ? 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{STRINGS.landing.mobileWidth}</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewWidth('desktop')}
              aria-pressed={previewWidth === 'desktop'}
              className={`min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full ${
                previewWidth === 'desktop'
                  ? 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{STRINGS.landing.desktopWidth}</span>
            </button>
          </div>
        </div>

        <div className="p-2 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] overflow-x-auto">
          <iframe
            title={`${deliverable.title} (${lang.toUpperCase()} ${mode})`}
            sandbox=""
            srcDoc={previewDoc}
            className={`block mx-auto bg-[#F4EFE4] rounded-[12px] border border-[var(--border)] h-[440px] transition-all ${
              previewWidth === 'mobile' ? 'w-full max-w-[375px]' : 'w-full'
            }`}
          />
        </div>
      </div>

      {/* WordPress Instructions & Toggles */}
      <div className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--text-muted)] space-y-1">
        <p>{STRINGS.landing.wpInstructions}</p>
        {!embedBase64 && (
          <p className="text-[11px] text-[var(--text-faint)]">
            {STRINGS.landing.placeholderNote}
          </p>
        )}
      </div>

      {showCode && (
        <pre className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-mono-tabular text-[var(--text)] whitespace-pre-wrap break-all max-h-64 overflow-y-auto">
          {markup}
        </pre>
      )}

      {showDraft && deliverable.markdown && (
        <div className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)]">
          <SafeMarkdown content={deliverable.markdown} />
        </div>
      )}

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCode((v) => !v)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showCode ? STRINGS.landing.hideCode : STRINGS.landing.showCode}</span>
          </button>
          {deliverable.markdown && (
            <button
              type="button"
              onClick={() => setShowDraft((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <span>{showDraft ? 'Hide draft' : 'Full draft'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleLocalCopy('markup', markup)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
          >
            {copiedKey === 'markup' ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                <span>{STRINGS.landing.copied}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>{STRINGS.landing.copyMarkup}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onDownload(filename, markup, fileMime)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{STRINGS.landing.downloadMarkup(fileExtLabel)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
