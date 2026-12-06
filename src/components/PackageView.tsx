import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paintbrush,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildCompletePackageZipAsync,
  buildPackageHandbookMarkdown,
  buildVideoPromptPack,
  calendarToICS,
  extractCalendarItems,
} from '../campaign/exportPackage';
import { DEFAULT_AD_FORMATS } from '../campaign/plan';
import {
  getUnconfirmedOutreachEmails,
  requiresOutreachConsentConfirmation,
} from '../campaign/renderEmail';
import { computeReviewCounts } from '../campaign/review';
import type {
  AdVariantItem,
  EmailDeliverableData,
  LandingDeliverableData,
} from '../campaign/schemas';
import type {
  AdFormatId,
  BusinessProfile,
  CampaignDeliverable,
  CampaignDeliverableKind,
  CampaignPackage,
  CreativeSpec,
  DeliverableComment,
  Guardrails,
  ImageAsset,
  ImageAssetSource,
  ImagePromptItem,
  LanguagePref,
  LibraryItemType,
} from '../types';
import { formatDateTime } from '../utils/dates';
import { SafeMarkdown } from '../utils/markdown';
import { STRINGS } from '../i18n/strings';
import { AssetLibrary } from './AssetLibrary';
import { ConfirmModal } from './ConfirmModal';
import { CreativeEditor } from './CreativeEditor';
import { DeliverableComments } from './DeliverableComments';
import { EmailExportPanel } from './EmailExportPanel';
import { LandingExport } from './LandingExport';

interface PackageViewProps {
  packages: CampaignPackage[];
  assets: ImageAsset[];
  activePackageId: string | null;
  businessProfile: BusinessProfile;
  guardrails: Guardrails;
  defaultLanguage: LanguagePref;
  pkgGenerating?: boolean;
  pkgProgressLabel?: string | null;
  regeneratingDeliverableId?: string | null;
  generatingImagePromptsPkgId?: string | null;
  onSelectPackage: (id: string) => void;
  onNewPackage: () => void;
  onNewWinterPackage?: () => void;
  onGenerateDraftPlan?: (pkgId: string) => void;
  onRetryFailed: (pkgId: string) => Promise<void>;
  onToggleChecklistTask: (pkgId: string, taskId: string) => Promise<void>;
  onToggleDeliverableApprove: (
    pkgId: string,
    deliverableId: string,
    overrideReason?: string
  ) => Promise<void>;
  onToggleOutreachConfirmed: (
    pkgId: string,
    deliverableId: string,
    confirmed: boolean
  ) => Promise<void>;
  onRegenerateDeliverable: (
    pkg: CampaignPackage,
    deliverable: CampaignDeliverable,
    instruction: string,
    resolvedCommentId?: string
  ) => Promise<void>;
  onAddDeliverableComment: (
    pkgId: string,
    deliverableId: string,
    text: string
  ) => Promise<DeliverableComment | null>;
  onToggleCommentResolved: (
    pkgId: string,
    deliverableId: string,
    commentId: string
  ) => Promise<void>;
  onCancelRegenerate: (deliverableId: string) => void;
  onUndoDeliverable: (pkgId: string, deliverableId: string) => Promise<void>;
  onSaveDeliverableToLibrary: (
    pkg: CampaignPackage,
    deliverable: CampaignDeliverable,
    type: LibraryItemType
  ) => Promise<void>;
  onAskJenniferRevise: (pkg: CampaignPackage) => void;
  onDeletePackage: (id: string) => Promise<void>;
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
  onSaveCreativeSpec: (pkgId: string, spec: CreativeSpec) => Promise<void>;
  onGenerateImagePrompts: (pkgId: string) => Promise<CampaignDeliverable | null>;
  onCopy: (text: string) => void;
  onNotify: (msg: string, variant?: 'info' | 'success' | 'danger') => void;
}

function triggerBlobDownload(filename: string, data: BlobPart, mime: string) {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function deliverableKindToLibraryType(kind: CampaignDeliverableKind): LibraryItemType {
  if (kind === 'research') return 'research';
  if (kind === 'video' || kind === 'image_prompts') return 'visual-brief';
  if (kind === 'calendar') return 'campaign';
  return 'copy';
}

function formatImagePromptClipboard(item: ImagePromptItem): string {
  return [
    item.promptEn,
    item.negativePromptEn ? `Negative prompt: ${item.negativePromptEn}` : '',
    item.honestyNote ? `Note: ${item.honestyNote}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function slugifyBusinessName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'campaign'
  );
}

export function PackageView({
  packages,
  assets,
  activePackageId,
  businessProfile,
  guardrails,
  defaultLanguage,
  pkgGenerating = false,
  pkgProgressLabel = null,
  regeneratingDeliverableId = null,
  generatingImagePromptsPkgId = null,
  onSelectPackage,
  onNewPackage,
  onNewWinterPackage,
  onGenerateDraftPlan,
  onRetryFailed,
  onToggleChecklistTask,
  onToggleDeliverableApprove,
  onToggleOutreachConfirmed,
  onRegenerateDeliverable,
  onAddDeliverableComment,
  onToggleCommentResolved,
  onCancelRegenerate,
  onUndoDeliverable,
  onSaveDeliverableToLibrary,
  onAskJenniferRevise,
  onDeletePackage,
  onUploadAssets,
  onUpdateAsset,
  onRemoveAsset,
  onSaveCreativeSpec,
  onGenerateImagePrompts,
  onCopy,
  onNotify,
}: PackageViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CampaignPackage | null>(null);
  const [tweakOpenId, setTweakOpenId] = useState<string | null>(null);
  const [tweakNote, setTweakNote] = useState('');
  const [overrideOpenId, setOverrideOpenId] = useState<string | null>(null);
  const [overrideReasonInput, setOverrideReasonInput] = useState('');
  const [includeOriginalImages, setIncludeOriginalImages] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [creativeTarget, setCreativeTarget] = useState<{
    adDeliverable: CampaignDeliverable;
    variantIndex: number;
    variant: AdVariantItem;
    formats: AdFormatId[];
  } | null>(null);

  const activePkg = useMemo(
    () => packages.find((p) => p.id === activePackageId) ?? packages[0] ?? null,
    [packages, activePackageId]
  );

  const calItems = useMemo(
    () => (activePkg ? extractCalendarItems(activePkg.deliverables) : []),
    [activePkg]
  );

  const videoPromptPack = useMemo(
    () => (activePkg ? buildVideoPromptPack(activePkg, businessProfile) : null),
    [activePkg, businessProfile]
  );

  const imagePromptsDeliverable = useMemo(
    () => activePkg?.deliverables.find((d) => d.kind === 'image_prompts') ?? null,
    [activePkg]
  );

  const imagePromptsList = useMemo(() => {
    if (!imagePromptsDeliverable?.structured || typeof imagePromptsDeliverable.structured !== 'object') {
      return [] as ImagePromptItem[];
    }
    const raw = (imagePromptsDeliverable.structured as { prompts?: unknown[] }).prompts;
    return Array.isArray(raw) ? (raw as ImagePromptItem[]) : [];
  }, [imagePromptsDeliverable]);

  const handleCopyOrGeneratePrompt = async (
    copyKey: string,
    purpose: ImagePromptItem['purpose'],
    variantIndex?: number
  ) => {
    if (!activePkg) return;
    let prompts = imagePromptsList;
    if (!imagePromptsDeliverable) {
      const generated = await onGenerateImagePrompts(activePkg.id);
      if (!generated?.structured || typeof generated.structured !== 'object') return;
      const raw = (generated.structured as { prompts?: unknown[] }).prompts;
      prompts = Array.isArray(raw) ? (raw as ImagePromptItem[]) : [];
    }

    const match =
      prompts.find(
        (p) =>
          p.purpose === purpose &&
          (variantIndex === undefined || p.forVariantIndex === variantIndex)
      ) ??
      prompts.find((p) => p.purpose === purpose) ??
      prompts[0];

    if (!match) {
      onNotify('Image prompts updated — see the Image Prompts deliverable below.', 'info');
      return;
    }

    handleCopy(copyKey, formatImagePromptClipboard(match));
  };

  const groupedChecklist = useMemo(() => {
    if (!activePkg) return [];
    const groups = new Map<string, typeof activePkg.checklist>();
    for (const task of activePkg.checklist) {
      const existing = groups.get(task.phase) ?? [];
      existing.push(task);
      groups.set(task.phase, existing);
    }
    return Array.from(groups.entries());
  }, [activePkg]);

  const handleCopy = (id: string, text: string) => {
    onCopy(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
  };

  if (packages.length === 0 || !activePkg) {
    return (
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-12">
        <div className="max-w-xl mx-auto text-center space-y-4">
          <h1 className="text-[28px] font-light tracking-[-0.025em] text-[var(--text)]">
            Campaign Packages
          </h1>
          <p className="text-sm text-[var(--text-muted)] leading-relaxed">
            Build finished, ready-to-launch marketing packages — strategy, phased action
            checklist, bilingual copy, `.ics` content calendar, and verified visual prompts —
            checked against your honesty rules.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {onNewWinterPackage && (
              <button
                type="button"
                onClick={onNewWinterPackage}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)]"
              >
                <Plus className="w-4 h-4" />
                <span>Start Winter Bookings Package</span>
              </button>
            )}
            <button
              type="button"
              onClick={onNewPackage}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
            >
              <span>Custom Campaign</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const doneCount = activePkg.checklist.filter((c) => c.done).length;
  const totalCount = activePkg.checklist.length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const reviewCounts = computeReviewCounts(activePkg.deliverables);

  const unconfirmedOutreachAll = getUnconfirmedOutreachEmails(activePkg.deliverables);
  const unconfirmedOutreachApproved = getUnconfirmedOutreachEmails(
    activePkg.deliverables.filter((d) => d.status === 'approved')
  );

  const failedOrPendingCount = activePkg.deliverables.filter(
    (d) => d.step === 'failed' || d.step === 'pending'
  ).length;
  const hasUnresolvedErrors = activePkg.deliverables.some(
    (d) =>
      d.step !== 'failed' &&
      d.step !== 'pending' &&
      d.step !== 'running' &&
      d.lintIssues.some((i) => i.severity === 'error') &&
      !d.overrideReason?.trim()
  );

  const runLogStats = activePkg.runLog?.length
    ? {
        steps: activePkg.runLog.length,
        attempts: activePkg.runLog.reduce((s, r) => s + r.attempts, 0),
        firstPassCount: activePkg.runLog.filter((r) => r.firstPassValid).length,
        durationMs: activePkg.runLog.reduce((s, r) => s + r.durationMs, 0),
        tokens: activePkg.runLog.reduce(
          (s, r) => s + (r.promptTokens ?? 0) + (r.completionTokens ?? 0),
          0
        ),
        model: activePkg.runLog[0]?.model,
      }
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      {/* Saved Packages List */}
      <aside className="lg:w-[290px] xl:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border)] p-4 overflow-y-auto space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Packages ({packages.length})
          </h2>
          <button
            type="button"
            onClick={onNewPackage}
            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
          {packages.map((pkg) => {
            const isSelected = pkg.id === activePkg.id;
            const pkgDone = pkg.checklist.filter((c) => c.done).length;
            const parentPkg = pkg.parentPackageId
              ? packages.find((p) => p.id === pkg.parentPackageId)
              : undefined;
            return (
              <button
                key={pkg.id}
                type="button"
                onClick={() => onSelectPackage(pkg.id)}
                className={`min-w-[220px] lg:min-w-0 w-full text-left p-3.5 rounded-[18px] border transition-colors ${
                  isSelected
                    ? 'glass-surface border-[var(--text)] shadow-[var(--shadow)]'
                    : 'bg-[var(--surface-muted)] border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="text-sm font-medium text-[var(--text)] truncate">
                    {pkg.name}
                    {pkg.revisionOf && pkg.revisionOf > 1 ? (
                      <span className="ml-1.5 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        · {STRINGS.followUp.lineageVersion(pkg.revisionOf)}
                      </span>
                    ) : null}
                  </div>
                  {(pkg.status !== 'ready' && pkg.status !== 'delivered') && (
                    <span className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--tangerine)] shrink-0">
                      {pkg.status === 'draft' && pkg.plan?.status === 'proposed' ? 'proposal' : pkg.status}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[11px] font-mono-tabular text-[var(--text-faint)]">
                  {pkg.intake.dateWindow} · {pkgDone}/{pkg.checklist.length} done
                </div>
                {parentPkg && (
                  <div className="mt-0.5 text-[10px] text-[var(--text-faint)] truncate">
                    {pkg.relation === 'new_related'
                      ? STRINGS.followUp.lineageRelatedTo(parentPkg.name)
                      : STRINGS.followUp.lineageRevisionOf(parentPkg.name)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Package Workspace */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-[880px] mx-auto space-y-6">
          {/* Header + Unboxed Typographic Metadata */}
          <div className="space-y-3 pb-5 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-[28px] font-light tracking-[-0.02em] text-[var(--text)]">
                    {activePkg.name}
                    {activePkg.revisionOf && activePkg.revisionOf > 1 ? (
                      <span className="ml-2 text-sm font-mono-tabular text-[var(--text-muted)]">
                        {STRINGS.followUp.lineageVersion(activePkg.revisionOf)}
                      </span>
                    ) : null}
                  </h1>
                  {(activePkg.status === 'partial' ||
                    activePkg.status === 'failed' ||
                    activePkg.status === 'generating' ||
                    (activePkg.status === 'draft' && activePkg.plan?.status === 'proposed')) && (
                    <span className="text-[11px] font-mono-tabular uppercase px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--tangerine)]">
                      {activePkg.status === 'draft' ? 'proposal' : activePkg.status}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular text-[var(--text-muted)]">
                  <span>{activePkg.intake.dateWindow}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activePkg.intake.budgetCeiling}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activePkg.intake.hoursPerWeek}</span>
                  <span aria-hidden="true">·</span>
                  <span>Updated {formatDateTime(activePkg.updatedAt)}</span>
                </div>
                {(() => {
                  const parentPkg = activePkg.parentPackageId
                    ? packages.find((p) => p.id === activePkg.parentPackageId)
                    : undefined;
                  if (!parentPkg) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => onSelectPackage(parentPkg.id)}
                      className="text-xs text-[var(--tangerine)] hover:underline underline-offset-4"
                    >
                      {activePkg.relation === 'new_related'
                        ? STRINGS.followUp.lineageRelatedTo(parentPkg.name)
                        : STRINGS.followUp.lineageRevisionOf(parentPkg.name)}
                    </button>
                  );
                })()}
              </div>

              <div className="flex items-center gap-1.5 text-xs font-medium">
                {activePkg.lintSummary.passed ? (
                  <span className="inline-flex items-center gap-1.5 text-[var(--success)]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Verified
                      {activePkg.lintSummary.warningCount > 0
                        ? ` (${activePkg.lintSummary.warningCount} advisory note${
                            activePkg.lintSummary.warningCount > 1 ? 's' : ''
                          })`
                        : ''}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[var(--danger)]">
                    <AlertTriangle className="w-4 h-4" />
                    <span>
                      {activePkg.lintSummary.errorCount} error(s) need review
                    </span>
                  </span>
                )}
              </div>
            </div>

            {pkgGenerating && pkgProgressLabel && (
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono-tabular">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--tangerine)]" />
                <span>{pkgProgressLabel}</span>
              </div>
            )}

            {/* Delivery Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {activePkg.status === 'draft' &&
                activePkg.plan?.status === 'proposed' &&
                onGenerateDraftPlan && (
                  <button
                    type="button"
                    disabled={pkgGenerating}
                    onClick={() => onGenerateDraftPlan(activePkg.id)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-50"
                  >
                    <span>{STRINGS.plan.proposalGenerateButton}</span>
                  </button>
                )}

              {failedOrPendingCount > 0 && (
                <button
                  type="button"
                  disabled={pkgGenerating}
                  onClick={() => onRetryFailed(activePkg.id)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--tangerine)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${pkgGenerating ? 'animate-spin' : ''}`} />
                  <span>Retry failed ({failedOrPendingCount})</span>
                </button>
              )}

              <button
                type="button"
                disabled={
                  exportingZip ||
                  reviewCounts.approved === 0 ||
                  unconfirmedOutreachApproved.length > 0
                }
                title={
                  reviewCounts.approved === 0
                    ? STRINGS.review.exportApprovedHint
                    : unconfirmedOutreachApproved.length > 0
                      ? STRINGS.email.outreachManifestBlockedHint
                      : undefined
                }
                onClick={async () => {
                  setExportingZip(true);
                  try {
                    const zip = await buildCompletePackageZipAsync(activePkg, businessProfile, {
                      scope: 'approved',
                      enforceOutreachConsent: true,
                      assets,
                      includeOriginalImages,
                    });
                    triggerBlobDownload(zip.filename, new Uint8Array(zip.bytes), 'application/zip');
                    onNotify(`Downloaded ${zip.filename}.`, 'success');
                  } catch (err) {
                    onNotify(
                      err instanceof Error ? err.message : 'Failed to build ZIP package.',
                      'danger'
                    );
                  } finally {
                    setExportingZip(false);
                  }
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Archive className="w-4 h-4" />
                <span>{exportingZip ? STRINGS.zipExport.renderingCreatives : STRINGS.review.exportApprovedOnly}</span>
              </button>

              <button
                type="button"
                disabled={
                  exportingZip ||
                  hasUnresolvedErrors ||
                  activePkg.deliverables.length === 0 ||
                  unconfirmedOutreachAll.length > 0
                }
                title={
                  activePkg.deliverables.length === 0
                    ? 'Generate the campaign package before downloading the ZIP'
                    : hasUnresolvedErrors
                      ? 'Resolve or override error-level honesty checks before downloading the full ZIP'
                      : unconfirmedOutreachAll.length > 0
                        ? STRINGS.email.outreachManifestBlockedHint
                        : STRINGS.review.exportAllDraftNote
                }
                onClick={async () => {
                  setExportingZip(true);
                  try {
                    const zip = await buildCompletePackageZipAsync(activePkg, businessProfile, {
                      scope: 'all',
                      enforceOutreachConsent: true,
                      assets,
                      includeOriginalImages,
                    });
                    triggerBlobDownload(zip.filename, new Uint8Array(zip.bytes), 'application/zip');
                    onNotify(`Downloaded ${zip.filename}.`, 'success');
                  } catch (err) {
                    onNotify(
                      err instanceof Error ? err.message : 'Failed to build ZIP package.',
                      'danger'
                    );
                  } finally {
                    setExportingZip(false);
                  }
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Archive className="w-4 h-4" />
                <span>{STRINGS.review.exportAll}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const md = buildPackageHandbookMarkdown(activePkg, businessProfile);
                  triggerBlobDownload(
                    `${activePkg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'handbook'}.md`,
                    md,
                    'text/markdown;charset=utf-8'
                  );
                  onNotify('Downloaded campaign handbook (.md).', 'success');
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Handbook (.md)</span>
              </button>

              {calItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const ics = calendarToICS(calItems, activePkg.name);
                    triggerBlobDownload(
                      `${slugifyBusinessName(businessProfile.businessName)}-campaign.ics`,
                      ics,
                      'text/calendar;charset=utf-8'
                    );
                    onNotify('Downloaded calendar (.ics).', 'success');
                  }}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Calendar (.ics)</span>
                </button>
              )}

              {videoPromptPack && (
                <button
                  type="button"
                  onClick={() => handleCopy('video-pack', videoPromptPack)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
                >
                  {copiedId === 'video-pack' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                      <span>Copied Prompts</span>
                    </>
                  ) : (
                    <>
                      <Film className="w-3.5 h-3.5" />
                      <span>Video Prompt Pack</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setAssetLibraryOpen(true)}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>
                  {STRINGS.media.libraryTitle}
                  {assets.length > 0 ? ` (${assets.length})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onAskJenniferRevise(activePkg)}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Discuss with Jennifer</span>
              </button>

              <button
                type="button"
                onClick={() => setDeleteTarget(activePkg)}
                aria-label="Delete campaign package"
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)] hover:border-[var(--danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>

            {activePkg.deliverables.length > 0 && assets.length > 0 && (
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={includeOriginalImages}
                  onChange={(e) => setIncludeOriginalImages(e.target.checked)}
                  className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C]"
                />
                <span>{STRINGS.zipExport.includeOriginalImages}</span>
                <span className="text-[11px] text-[var(--text-faint)] hidden sm:inline">
                  — {STRINGS.zipExport.includeOriginalImagesNote}
                </span>
              </label>
            )}

            {activePkg.deliverables.length > 0 && (
              <div
                aria-label={STRINGS.review.barLabel}
                className="p-3.5 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {STRINGS.review.approvedOfTotal(
                        reviewCounts.approved,
                        reviewCounts.total
                      )}
                    </span>
                    {reviewCounts.changesRequested > 0 && (
                      <span className="font-mono-tabular text-[var(--tangerine)]">
                        {STRINGS.review.changesRequestedCount(
                          reviewCounts.changesRequested
                        )}
                      </span>
                    )}
                    {reviewCounts.draft > 0 && (
                      <span className="font-mono-tabular text-[var(--text-muted)]">
                        {STRINGS.review.draftCount(reviewCounts.draft)}
                      </span>
                    )}
                  </div>
                  {reviewCounts.approved < reviewCounts.total && (
                    <p className="text-[11px] text-[var(--text-faint)]">
                      {STRINGS.review.exportAllDraftNote}
                    </p>
                  )}
                </div>

                <div className="w-full sm:w-44 h-2 rounded-full bg-[var(--bg)] border border-[var(--border)] overflow-hidden shrink-0">
                  <div
                    className="h-full bg-[var(--lime)] transition-all"
                    style={{ width: `${reviewCounts.approvalPct}%` }}
                  />
                </div>
              </div>
            )}

            {hasUnresolvedErrors && (
              <p className="text-xs text-[var(--danger)]">
                Complete ZIP export is paused until error-level honesty items below are fixed,
                regenerated, or explicitly approved with an override reason.
              </p>
            )}

            {unconfirmedOutreachAll.length > 0 && (
              <p className="text-xs text-[var(--tangerine)]">
                {STRINGS.email.outreachManifestBlockedHint}
              </p>
            )}

            {activePkg.status === 'draft' && activePkg.plan?.status === 'proposed' && (
              <p className="text-xs text-[var(--text-muted)]">
                {STRINGS.plan.proposalPackageNotice}
              </p>
            )}
          </div>

          {/* Strategy Summary & Spine */}
          <section className="p-5 rounded-[22px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Strategy &amp; Campaign Spine
              </div>
              <h2 className="text-lg font-medium text-[var(--text)]">
                {activePkg.strategy.headline}
              </h2>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                {activePkg.strategy.positioning}
              </p>
            </div>

            {(activePkg.strategy.primaryOffer ||
              activePkg.strategy.primaryCta ||
              activePkg.strategy.messagePillars?.length) && (
              <div className="p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {activePkg.strategy.primaryOffer && (
                  <div>
                    <span className="font-semibold text-[var(--text)]">Primary Offer: </span>
                    <span className="text-[var(--text-muted)]">
                      {activePkg.strategy.primaryOffer}
                    </span>
                  </div>
                )}
                {activePkg.strategy.primaryCta && (
                  <div>
                    <span className="font-semibold text-[var(--text)]">Primary CTA: </span>
                    <span className="text-[var(--text-muted)]">
                      {activePkg.strategy.primaryCta}
                    </span>
                  </div>
                )}
                {activePkg.strategy.messagePillars?.length ? (
                  <div className="sm:col-span-2">
                    <span className="font-semibold text-[var(--text)]">Message Pillars: </span>
                    <span className="text-[var(--text-muted)]">
                      {activePkg.strategy.messagePillars.join(' · ')}
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-muted)]">
                  Ranked Channels
                </div>
                <ol className="space-y-1.5 text-sm">
                  {activePkg.strategy.rankedChannels.map((ch) => (
                    <li key={`${ch.priority}-${ch.channel}`} className="text-[var(--text)]">
                      <span className="font-mono-tabular font-semibold">{ch.priority}.</span>{' '}
                      <span className="font-medium">{ch.channel}</span> —{' '}
                      <span className="text-[var(--text-muted)] text-xs">{ch.rationale}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="space-y-2 text-xs text-[var(--text-muted)]">
                <div>
                  <span className="font-semibold text-[var(--text)] block mb-0.5">
                    Stop / Pause Spend Threshold
                  </span>
                  <span>{activePkg.strategy.stopSpendThreshold}</span>
                </div>
                {activePkg.strategy.risks.length > 0 && (
                  <div>
                    <span className="font-semibold text-[var(--text)] block mb-0.5">
                      Key Risks
                    </span>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {activePkg.strategy.risks.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {runLogStats && (
              <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[var(--text-faint)]">
                <span>Run telemetry: {runLogStats.model}</span>
                <span>
                  {runLogStats.firstPassCount}/{runLogStats.steps} first-pass valid
                </span>
                <span>{runLogStats.attempts} calls</span>
                <span>{(runLogStats.durationMs / 1000).toFixed(1)}s</span>
                {runLogStats.tokens > 0 && <span>{runLogStats.tokens} tokens</span>}
              </div>
            )}
          </section>

          {/* Phased Action Checklist */}
          <section className="p-5 rounded-[22px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Execution Checklist
                </div>
                <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                  {doneCount}/{totalCount} tasks completed ({progressPct}%)
                </p>
              </div>
              <div className="w-40 h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                <div
                  className="h-full bg-[var(--lime)] transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-4">
              {groupedChecklist.map(([phase, tasks]) => (
                <div key={phase} className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text)]">{phase}</h3>
                  <div className="space-y-1.5">
                    {tasks.map((task) => (
                      <label
                        key={task.id}
                        className="flex items-start gap-2.5 p-2.5 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => onToggleChecklistTask(activePkg.id, task.id)}
                          className="mt-0.5 w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C] shrink-0"
                        />
                        <span
                          className={`text-sm leading-snug ${
                            task.done ? 'line-through text-[var(--text-faint)]' : 'text-[var(--text)]'
                          }`}
                        >
                          {task.text}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Deliverables */}
          <section className="space-y-4">
            <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Deliverables ({activePkg.deliverables.length})
            </div>

            {activePkg.deliverables.map((d) => {
              const isRegeneratingThis = regeneratingDeliverableId === d.id;
              const isTweakingThis = tweakOpenId === d.id;
              const isOverrideOpen = overrideOpenId === d.id;
              const errorIssues = d.lintIssues.filter((i) => i.severity === 'error');
              const warningIssues = d.lintIssues.filter((i) => i.severity !== 'error');
              const hasErrors = errorIssues.length > 0;
              const isStepPendingOrFailed =
                d.step === 'pending' || d.step === 'running' || d.step === 'failed';

              const calRows =
                d.kind === 'calendar' &&
                d.structured &&
                typeof d.structured === 'object' &&
                Array.isArray((d.structured as { items?: unknown[] }).items)
                  ? ((
                      d.structured as {
                        items: Array<{
                          date: string;
                          channel: string;
                          item: string;
                          notes: string;
                          cta?: string;
                        }>;
                      }
                    ).items)
                  : null;

              return (
                <article
                  key={d.id}
                  className="p-5 rounded-[22px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-medium text-[var(--text)]">{d.title}</h3>
                        {d.step === 'running' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[var(--tangerine)]">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Generating…</span>
                          </span>
                        )}
                        {d.step === 'pending' && (
                          <span className="text-[11px] font-mono-tabular text-[var(--text-faint)]">
                            Queued
                          </span>
                        )}
                        {d.step === 'failed' && (
                          <span className="text-[11px] font-mono-tabular text-[var(--danger)]">
                            Failed
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span
                          className={
                            d.status === 'changes_requested'
                              ? 'text-[var(--tangerine)] font-semibold'
                              : d.status === 'approved'
                                ? 'text-[var(--success)] font-semibold'
                                : ''
                          }
                        >
                          {d.status === 'approved'
                            ? d.overrideReason
                              ? `${STRINGS.review.statusLabels.approved} (override: ${d.overrideReason})`
                              : STRINGS.review.statusLabels.approved
                            : d.status === 'changes_requested'
                              ? STRINGS.review.statusLabels.changes_requested
                              : STRINGS.review.statusLabels.draft}
                        </span>
                        {d.repaired ? ' · Adjusted to match your rules' : ''}
                        {!isStepPendingOrFailed &&
                          (d.lintIssues.length === 0
                            ? ' · Honesty rules verified'
                            : ` · ${errorIssues.length} error(s), ${warningIssues.length} advisory note(s)`)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isStepPendingOrFailed && (
                        <>
                          <button
                            type="button"
                            disabled={d.status !== 'approved' && hasErrors}
                            title={
                              d.status !== 'approved' && hasErrors
                                ? 'Resolve error-level honesty items first or use Approve anyway'
                                : undefined
                            }
                            onClick={() => onToggleDeliverableApprove(activePkg.id, d.id)}
                            className={`min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-full border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                              d.status === 'approved'
                                ? 'bg-[var(--lime)] border-transparent text-[#181817]'
                                : 'border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{d.status === 'approved' ? 'Approved' : 'Approve'}</span>
                          </button>

                          {d.status !== 'approved' && hasErrors && (
                            <button
                              type="button"
                              onClick={() => {
                                setOverrideOpenId(isOverrideOpen ? null : d.id);
                                setOverrideReasonInput('');
                              }}
                              className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--danger)] text-[var(--danger)]"
                            >
                              <span>Approve anyway</span>
                            </button>
                          )}
                        </>
                      )}

                      {isRegeneratingThis ? (
                        <button
                          type="button"
                          onClick={() => onCancelRegenerate(d.id)}
                          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--tangerine)] text-[#181817]"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Cancel</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(regeneratingDeliverableId) || pkgGenerating}
                          onClick={() => {
                            if (isTweakingThis) {
                              setTweakOpenId(null);
                              setTweakNote('');
                            } else {
                              setTweakOpenId(d.id);
                              setTweakNote('');
                            }
                          }}
                          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Tweak</span>
                        </button>
                      )}

                      {(d.history?.length ?? 0) > 0 && !isRegeneratingThis && (
                        <button
                          type="button"
                          onClick={() => onUndoDeliverable(activePkg.id, d.id)}
                          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Undo</span>
                        </button>
                      )}

                      {d.markdown && (
                        <>
                          <button
                            type="button"
                            disabled={
                              requiresOutreachConsentConfirmation(d) && !Boolean(d.outreachConfirmed)
                            }
                            title={
                              requiresOutreachConsentConfirmation(d) && !Boolean(d.outreachConfirmed)
                                ? STRINGS.email.outreachBlockedHint
                                : undefined
                            }
                            onClick={() => handleCopy(d.id, d.markdown)}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {copiedId === d.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onSaveDeliverableToLibrary(
                                activePkg,
                                d,
                                deliverableKindToLibraryType(d.kind)
                              )
                            }
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>Save to Library</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isOverrideOpen && d.status !== 'approved' && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await onToggleDeliverableApprove(
                          activePkg.id,
                          d.id,
                          overrideReasonInput
                        );
                        setOverrideOpenId(null);
                        setOverrideReasonInput('');
                      }}
                      className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--danger)] flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        required
                        minLength={4}
                        value={overrideReasonInput}
                        onChange={(e) => setOverrideReasonInput(e.target.value)}
                        placeholder="Required override reason (min 4 chars), e.g. Approved verified local reference"
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={overrideReasonInput.trim().length < 4}
                        className="min-h-[38px] px-4 py-1.5 text-xs font-semibold rounded-full bg-[var(--danger)] text-white disabled:opacity-40 shrink-0"
                      >
                        Confirm Override
                      </button>
                    </form>
                  )}

                  {isTweakingThis && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const note = tweakNote.trim();
                        await onRegenerateDeliverable(activePkg, d, note);
                        setTweakOpenId(null);
                        setTweakNote('');
                      }}
                      className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        value={tweakNote}
                        onChange={(e) => setTweakNote(e.target.value)}
                        placeholder="What should change? e.g. Make the tone warmer and focus on midweek winter stays"
                        disabled={isRegeneratingThis}
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-[12px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isRegeneratingThis}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-50 shrink-0"
                      >
                        {isRegeneratingThis ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Updating…</span>
                          </>
                        ) : (
                          <span>Update Deliverable</span>
                        )}
                      </button>
                    </form>
                  )}

                  {d.step === 'failed' && d.error && (
                    <div className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--danger)] text-xs text-[var(--text)] flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{d.error.code}:</strong> {d.error.message}
                      </span>
                      <button
                        type="button"
                        disabled={pkgGenerating}
                        onClick={() => onRetryFailed(activePkg.id)}
                        className="px-3 py-1 rounded-full bg-[var(--tangerine)] text-[#181817] font-semibold"
                      >
                        Retry failed
                      </button>
                    </div>
                  )}

                  {errorIssues.length > 0 && (
                    <div className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--danger)] text-xs text-[var(--text)] space-y-1">
                      <div className="font-semibold text-[var(--danger)]">
                        Error-level Honesty Checks (must resolve or override)
                      </div>
                      {errorIssues.map((issue, idx) => (
                        <div key={idx}>
                          <strong>{issue.code}:</strong> {issue.message}
                        </div>
                      ))}
                    </div>
                  )}

                  {warningIssues.length > 0 && (
                    <div className="p-3 rounded-[14px] bg-[var(--surface-muted)] border border-[var(--tangerine)] text-xs text-[var(--text)] space-y-1">
                      <div className="font-semibold text-[var(--tangerine)]">
                        Advisory Notes (verify before publishing)
                      </div>
                      {warningIssues.map((issue, idx) => (
                        <div key={idx}>
                          <strong>{issue.code}:</strong> {issue.message}
                        </div>
                      ))}
                    </div>
                  )}

                  {d.kind === 'email' &&
                  d.structured &&
                  typeof d.structured === 'object' ? (
                    <EmailExportPanel
                      pkgId={activePkg.id}
                      deliverable={d}
                      data={d.structured as Partial<EmailDeliverableData>}
                      businessProfile={businessProfile}
                      defaultLanguage={defaultLanguage}
                      onToggleOutreachConfirmed={onToggleOutreachConfirmed}
                      onCopy={onCopy}
                      onDownloadTxt={(filename, content) => {
                        triggerBlobDownload(
                          filename,
                          content,
                          'text/plain;charset=utf-8'
                        );
                        onNotify(`Downloaded ${filename}.`, 'success');
                      }}
                    />
                  ) : d.kind === 'landing' &&
                    d.structured &&
                    typeof d.structured === 'object' ? (
                    <LandingExport
                      deliverable={d}
                      data={d.structured as Partial<LandingDeliverableData>}
                      intake={activePkg.intake}
                      businessProfile={businessProfile}
                      assets={assets}
                      defaultLanguage={defaultLanguage}
                      onOpenAssetLibrary={() => setAssetLibraryOpen(true)}
                      onCopy={onCopy}
                      onDownload={(filename, content, mime) => {
                        triggerBlobDownload(filename, content, mime);
                        onNotify(`Downloaded ${filename}.`, 'success');
                      }}
                    />
                  ) : calRows ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                            <th className="py-2 pr-3 font-semibold">Date</th>
                            <th className="py-2 pr-3 font-semibold">Channel</th>
                            <th className="py-2 pr-3 font-semibold">Item</th>
                            <th className="py-2 font-semibold">Notes / CTA</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {calRows.map((row, idx) => (
                            <tr key={`${row.date}-${idx}`}>
                              <td className="py-2.5 pr-3 font-mono-tabular whitespace-nowrap text-[var(--text)]">
                                {row.date}
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap font-medium text-[var(--text)]">
                                {row.channel}
                              </td>
                              <td className="py-2.5 pr-3 text-[var(--text)]">{row.item}</td>
                              <td className="py-2.5 text-[var(--text-muted)]">
                                {row.notes}
                                {row.cta ? ` (${row.cta})` : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : d.markdown ? (
                    <SafeMarkdown content={d.markdown} />
                  ) : (
                    <p className="text-xs italic text-[var(--text-faint)]">
                      {d.step === 'failed'
                        ? 'This deliverable failed to build.'
                        : 'Waiting for generation…'}
                    </p>
                  )}

                  {d.kind === 'ad' &&
                    Boolean(d.structured) &&
                    typeof d.structured === 'object' &&
                    Array.isArray((d.structured as { variants?: AdVariantItem[] }).variants) && (
                      <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
                            Ad Creatives &amp; Visual Slots
                          </span>
                          <span className="text-[11px] text-[var(--text-faint)]">
                            {STRINGS.imagePrompts.externalNotice}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {(d.structured as { variants: AdVariantItem[] }).variants.map(
                            (variant, vIdx) => {
                              const specFormats =
                                activePkg.intake.specs?.find(
                                  (s) =>
                                    (d.specId && s.id === d.specId) ||
                                    s.kind === 'ad'
                                )?.formats ?? DEFAULT_AD_FORMATS;
                              const savedCount = (activePkg.creatives ?? []).filter(
                                (c) => c.adDeliverableId === d.id && c.variantIndex === vIdx
                              ).length;
                              const isGeneratingPrompts =
                                generatingImagePromptsPkgId === activePkg.id;
                              const copyKey = `img-prompt-ad-${d.id}-${vIdx}`;

                              return (
                                <div
                                  key={vIdx}
                                  className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[var(--text)] truncate">
                                      Variant {vIdx + 1}: {variant.angle}
                                    </div>
                                    <div className="text-[11px] font-mono-tabular text-[var(--text-faint)]">
                                      {savedCount > 0
                                        ? `${savedCount} creative size(s) customized`
                                        : `Ready for ${specFormats.length} format(s)`}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCreativeTarget({
                                          adDeliverable: d,
                                          variantIndex: vIdx,
                                          variant,
                                          formats: specFormats,
                                        })
                                      }
                                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817]"
                                    >
                                      <Paintbrush className="w-3.5 h-3.5" />
                                      <span>{STRINGS.creative.editCreativeButton}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isGeneratingPrompts}
                                      onClick={() =>
                                        void handleCopyOrGeneratePrompt(copyKey, 'ad', vIdx)
                                      }
                                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50"
                                    >
                                      {isGeneratingPrompts ? (
                                        <>
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          <span>{STRINGS.imagePrompts.generating}</span>
                                        </>
                                      ) : copiedId === copyKey ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                                          <span>{STRINGS.imagePrompts.copied}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Sparkles className="w-3.5 h-3.5" />
                                          <span>
                                            {imagePromptsDeliverable
                                              ? STRINGS.imagePrompts.copyButton
                                              : STRINGS.imagePrompts.generateButton}
                                          </span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              );
                            }
                          )}
                        </div>
                      </div>
                    )}

                  {d.kind === 'landing' && d.markdown && (
                    <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-muted)]">
                        Hero visual: {STRINGS.imagePrompts.externalNotice}
                      </span>
                      <button
                        type="button"
                        disabled={generatingImagePromptsPkgId === activePkg.id}
                        onClick={() =>
                          void handleCopyOrGeneratePrompt(
                            `img-prompt-landing-${d.id}`,
                            'landing_hero'
                          )
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50"
                      >
                        {generatingImagePromptsPkgId === activePkg.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{STRINGS.imagePrompts.generating}</span>
                          </>
                        ) : copiedId === `img-prompt-landing-${d.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                            <span>{STRINGS.imagePrompts.copied}</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {imagePromptsDeliverable
                                ? STRINGS.imagePrompts.copyButton
                                : STRINGS.imagePrompts.generateButton}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {(!isStepPendingOrFailed || (d.comments?.length ?? 0) > 0) && (
                    <DeliverableComments
                      deliverable={d}
                      disabled={isStepPendingOrFailed || pkgGenerating}
                      isRegeneratingThis={isRegeneratingThis}
                      anyRegenerating={Boolean(regeneratingDeliverableId) || pkgGenerating}
                      onAddComment={(text) =>
                        onAddDeliverableComment(activePkg.id, d.id, text)
                      }
                      onToggleResolve={(commentId) =>
                        onToggleCommentResolved(activePkg.id, d.id, commentId)
                      }
                      onRegenerateWithComment={(instruction, commentId) =>
                        onRegenerateDeliverable(activePkg, d, instruction, commentId)
                      }
                    />
                  )}
                </article>
              );
            })}
          </section>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete this campaign package?"
        description="This removes the strategy, checklist, and deliverables from this browser."
        confirmLabel="Delete package"
        danger
        onConfirm={async () => {
          if (deleteTarget) {
            await onDeletePackage(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      {assetLibraryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={STRINGS.media.libraryTitle}
          className="fixed inset-0 z-50 bg-[rgba(24,24,23,0.6)] backdrop-blur-[4px] flex items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAssetLibraryOpen(false);
          }}
        >
          <div className="w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-[820px] sm:rounded-[28px] bg-[var(--bg)] border border-[var(--border)] shadow-[var(--shadow-md)] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-lg font-medium text-[var(--text)]">
                {STRINGS.media.libraryTitle}
              </h2>
              <button
                type="button"
                aria-label="Close photo library"
                onClick={() => setAssetLibraryOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <AssetLibrary
                assets={assets}
                packageId={activePkg.id}
                onUploadAssets={onUploadAssets}
                onUpdateAsset={onUpdateAsset}
                onRemoveAsset={onRemoveAsset}
              />
            </div>
          </div>
        </div>
      )}

      {creativeTarget && (
        <CreativeEditor
          open
          pkg={activePkg}
          adDeliverable={creativeTarget.adDeliverable}
          variantIndex={creativeTarget.variantIndex}
          variant={creativeTarget.variant}
          formats={creativeTarget.formats}
          assets={assets}
          businessProfile={businessProfile}
          guardrails={guardrails}
          defaultLang={defaultLanguage === 'sv' ? 'sv' : 'en'}
          onSaveSpec={onSaveCreativeSpec}
          onUploadAssets={onUploadAssets}
          onUpdateAsset={onUpdateAsset}
          onRemoveAsset={onRemoveAsset}
          onNotify={onNotify}
          onClose={() => setCreativeTarget(null)}
        />
      )}
    </div>
  );
}