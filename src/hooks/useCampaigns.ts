import { useCallback, useEffect, useRef, useState } from 'react';
import {
  appendRunLog,
  generateCampaignPackage,
  generateSingleDeliverableModule,
  retryFailedDeliverables,
} from '../campaign/engine';
import { lintCampaignOutput } from '../campaign/honestyLint';
import {
  applyPlanEdit,
  buildDraftPackageFromPlan,
  planToIntake,
  type PlanEditCommand,
} from '../campaign/plan';
import {
  addCommentToDeliverable,
  applyRegenerationWithCommentResolution,
  applyUndoDeliverableRevision,
  createKeyedAsyncQueue,
  hasUnresolvedComments,
  toggleDeliverableCommentResolved,
} from '../campaign/review';
import {
  applyProposedDeliverableEdit,
  buildRevisionPackageFromSource,
} from '../campaign/followUp';
import { importImageFile } from '../media/importImage';
import { formatStrategyMarkdown, type AdVariantItem, type LandingDeliverableData } from '../campaign/schemas';
import { STRINGS } from '../i18n/strings';
import { idbGet } from '../storage/db';
import {
  deleteAsset,
  deletePackage,
  saveAsset,
  savePackage,
  updateAssetMeta,
} from '../storage/entities';
import type {
  AppSettings,
  BusinessProfile,
  CampaignDeliverable,
  CampaignIntake,
  CampaignPackage,
  CampaignPlan,
  CampaignRunStepLog,
  CreativeSpec,
  DebugEntry,
  DeliverableComment,
  DeliverableEditProposal,
  Guardrails,
  ImageAsset,
  ImageAssetSource,
  PackageStatus,
  ToastItem,
} from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';

interface UseCampaignsParams {
  settings: AppSettings;
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  isConfigured: boolean;
  onRequireSetup: () => void;
  pushToast: (message: string, variant?: ToastItem['variant']) => void;
  addDebugEntry: (entry: Omit<DebugEntry, 'id' | 'timestamp'>) => void;
  onPackageReadyToView?: (pkg: CampaignPackage) => void;
}

function computeStatus(deliverables: CampaignDeliverable[]): PackageStatus {
  if (deliverables.length === 0) return 'ready';
  const pendingOrFailed = deliverables.filter(
    (d) => d.step === 'failed' || d.step === 'pending' || d.step === 'running'
  );
  const ready = deliverables.filter((d) => d.step === 'ready' || d.step === undefined);
  if (pendingOrFailed.length === 0) return 'ready';
  if (ready.length > 0) return 'partial';
  return 'failed';
}

export function useCampaigns({
  settings,
  guardrails,
  businessProfile,
  isConfigured,
  onRequireSetup,
  pushToast,
  addDebugEntry,
  onPackageReadyToView,
}: UseCampaignsParams) {
  const [packages, setPackages] = useState<CampaignPackage[]>([]);
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [activePackageId, setActivePackageId] = useState<string | null>(null);
  const [pkgGenerating, setPkgGenerating] = useState(false);
  const [pkgProgressLabel, setPkgProgressLabel] = useState<string | null>(null);
  const [regeneratingDeliverableId, setRegeneratingDeliverableId] = useState<string | null>(null);
  const [generatingImagePromptsPkgId, setGeneratingImagePromptsPkgId] = useState<string | null>(null);

  const packagesRef = useRef<CampaignPackage[]>(packages);
  useEffect(() => {
    packagesRef.current = packages;
  }, [packages]);

  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const updateQueueRef = useRef(createKeyedAsyncQueue());

  const computeSummary = useCallback(
    (pkg: CampaignPackage, deliverables: CampaignDeliverable[]): CampaignPackage['lintSummary'] => {
      const strategyIssues = lintCampaignOutput({
        kind: 'strategy',
        markdown: formatStrategyMarkdown(pkg.strategy),
        structured: pkg.strategy,
        intake: pkg.intake,
        businessProfile,
        guardrails,
      });
      const allIssues = [
        ...strategyIssues,
        ...deliverables
          .filter((d) => d.step !== 'pending' && d.step !== 'running' && d.step !== 'failed')
          .flatMap((d) => d.lintIssues),
      ];
      const errorCount = allIssues.filter((i) => i.severity === 'error').length;
      const warningCount = allIssues.filter((i) => i.severity === 'warning').length;
      return {
        passed: errorCount === 0,
        errorCount,
        warningCount,
      };
    },
    [businessProfile, guardrails]
  );

  const upsertPackage = useCallback(async (snapshot: CampaignPackage) => {
    await savePackage(snapshot);
    setPackages((prev) => {
      const exists = prev.some((p) => p.id === snapshot.id);
      const next = exists
        ? prev.map((p) => (p.id === snapshot.id ? snapshot : p))
        : [snapshot, ...prev];
      packagesRef.current = next;
      return next;
    });
  }, []);

  const updatePackage = useCallback(
    (
      pkgId: string,
      updater: (latest: CampaignPackage) => CampaignPackage
    ): Promise<CampaignPackage | null> =>
      updateQueueRef.current.enqueue(pkgId, async () => {
        const current =
          packagesRef.current.find((p) => p.id === pkgId) ??
          (await idbGet<CampaignPackage>('packages', pkgId));
        if (!current) return null;

        const next = updater(current);
        await savePackage(next);
        setPackages((prev) => {
          const mapped = prev.map((p) => (p.id === pkgId ? next : p));
          packagesRef.current = mapped;
          return mapped;
        });
        return next;
      }),
    []
  );

  const cancelOperation = useCallback((key = '__build__') => {
    const controller = abortMapRef.current.get(key);
    if (controller) {
      controller.abort();
      abortMapRef.current.delete(key);
    }
  }, []);

  const generatePackage = useCallback(
    async (intake: CampaignIntake, sourceChatId?: string) => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return;
      }
      if (pkgGenerating) return;

      const controller = new AbortController();
      abortMapRef.current.set('__build__', controller);
      setPkgGenerating(true);
      setPkgProgressLabel('Starting Campaign Package Engine…');

      try {
        const pkg = await generateCampaignPackage({
          intake,
          settings,
          guardrails,
          businessProfile,
          sourceChatId,
          signal: controller.signal,
          onProgress: (label, cur, total) => {
            setPkgProgressLabel(`Step ${cur}/${total}: ${label}`);
          },
          onUpdate: async (snapshot) => {
            await upsertPackage(snapshot);
            setActivePackageId(snapshot.id);
          },
        });

        await upsertPackage(pkg);
        setActivePackageId(pkg.id);
        onPackageReadyToView?.(pkg);

        addDebugEntry({
          type: pkg.status === 'ready' ? 'turn' : 'error',
          summary: `Campaign package (${pkg.status}): ${pkg.name}`,
          callCount: pkg.runLog?.reduce((sum, r) => sum + r.attempts, 0),
          durationMs: pkg.runLog?.reduce((sum, r) => sum + r.durationMs, 0),
          details: { runLog: pkg.runLog },
        });

        if (pkg.status === 'ready') {
          pushToast('Campaign Package built & verified.', 'success');
        } else if (pkg.status === 'partial') {
          pushToast(
            'Built partial package — completed deliverables saved; retry failed steps inside Campaigns.',
            'info'
          );
        } else {
          pushToast(
            'Strategy saved, but deliverable steps failed. Use Retry failed to resume.',
            'danger'
          );
        }
      } catch (err) {
        const aborted =
          controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
        if (aborted) {
          pushToast('Campaign package build stopped.', 'info');
        } else {
          pushToast(
            err instanceof Error ? err.message : 'Failed to build campaign package.',
            'danger'
          );
        }
      } finally {
        abortMapRef.current.delete('__build__');
        setPkgGenerating(false);
        setPkgProgressLabel(null);
      }
    },
    [
      addDebugEntry,
      businessProfile,
      guardrails,
      isConfigured,
      onPackageReadyToView,
      onRequireSetup,
      pkgGenerating,
      pushToast,
      settings,
      upsertPackage,
    ]
  );

  const proposePlanPackage = useCallback(
    async (
      plan: CampaignPlan,
      sourceChatId?: string,
      intakeOverrides?: Partial<CampaignIntake>,
      lineage?: {
        parentPackageId?: string;
        revisionOf?: number;
        relation?: 'revision' | 'new_related';
      }
    ): Promise<CampaignPackage> => {
      const draftPkg = buildDraftPackageFromPlan(
        plan,
        businessProfile,
        sourceChatId,
        settings.language,
        intakeOverrides,
        lineage
      );
      await upsertPackage(draftPkg);
      return draftPkg;
    },
    [businessProfile, settings.language, upsertPackage]
  );

  const editProposedPlan = useCallback(
    async (pkgId: string, commandOrCommands: PlanEditCommand | PlanEditCommand[]) => {
      const commands = Array.isArray(commandOrCommands)
        ? commandOrCommands
        : [commandOrCommands];
      if (commands.length === 0) return;

      await updatePackage(pkgId, (freshPkg) => {
        if (!freshPkg.plan || freshPkg.plan.status !== 'proposed') return freshPkg;
        let nextPlan = freshPkg.plan;
        for (const cmd of commands) {
          nextPlan = applyPlanEdit(nextPlan, cmd);
        }
        const nextIntake = planToIntake(nextPlan, businessProfile, settings.language, {
          goal: freshPkg.intake.goal,
          openNights: freshPkg.intake.openNights,
          openNightsOrCapacity: freshPkg.intake.openNightsOrCapacity,
          coreOffer: freshPkg.intake.coreOffer,
          priceAnchor: freshPkg.intake.priceAnchor,
          budgetSek: freshPkg.intake.budgetSek,
          budgetCeiling: freshPkg.intake.budgetCeiling,
          hoursPerWeek: freshPkg.intake.hoursPerWeek,
          maxPostsPerWeek: freshPkg.intake.maxPostsPerWeek,
          referencePhoto: freshPkg.intake.referencePhoto,
          notes: freshPkg.intake.notes,
        });
        return {
          ...freshPkg,
          plan: nextPlan,
          intake: nextIntake,
          updatedAt: nowIso(),
        };
      });
    },
    [businessProfile, settings.language, updatePackage]
  );

  const confirmAndGeneratePlan = useCallback(
    async (pkgId: string, sourceChatId?: string) => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return;
      }
      if (pkgGenerating) return;

      const target =
        packagesRef.current.find((p) => p.id === pkgId) ??
        (await idbGet<CampaignPackage>('packages', pkgId));
      if (!target?.plan) return;
      if (!target.plan.specs.some((s) => s.enabled)) {
        pushToast('Enable at least one deliverable before generating.', 'info');
        return;
      }

      const confirmedPlan: CampaignPlan = {
        ...target.plan,
        status: 'generating',
      };
      const intake = planToIntake(confirmedPlan, businessProfile, settings.language, {
        goal: target.intake.goal,
        openNights: target.intake.openNights,
        openNightsOrCapacity: target.intake.openNightsOrCapacity,
        coreOffer: target.intake.coreOffer,
        priceAnchor: target.intake.priceAnchor,
        budgetSek: target.intake.budgetSek,
        budgetCeiling: target.intake.budgetCeiling,
        hoursPerWeek: target.intake.hoursPerWeek,
        maxPostsPerWeek: target.intake.maxPostsPerWeek,
        referencePhoto: target.intake.referencePhoto,
        notes: target.intake.notes,
      });

      await updatePackage(pkgId, (fresh) => ({
        ...fresh,
        plan: confirmedPlan,
        status: 'generating',
        updatedAt: nowIso(),
      }));
      setActivePackageId(pkgId);

      const controller = new AbortController();
      abortMapRef.current.set('__build__', controller);
      setPkgGenerating(true);
      setPkgProgressLabel('Starting Campaign Package Engine…');

      try {
        const isRevision = target.relation === 'revision';
        const pkg = await generateCampaignPackage({
          intake,
          settings,
          guardrails,
          businessProfile,
          sourceChatId: sourceChatId ?? target.sourceChatId,
          existingPackageId: pkgId,
          ...(isRevision ? { packageName: target.name } : {}),
          ...(target.parentPackageId || target.revisionOf || target.relation
            ? {
                lineage: {
                  parentPackageId: target.parentPackageId,
                  revisionOf: target.revisionOf,
                  relation: target.relation,
                },
              }
            : {}),
          ...(isRevision && target.creatives?.length ? { creatives: target.creatives } : {}),
          ...(isRevision && target.deliverables.length > 0
            ? { preserveApprovedDeliverables: target.deliverables.filter((d) => d.status === 'approved') }
            : {}),
          ...(isRevision ? { existingStrategy: target.strategy, existingChecklist: target.checklist } : {}),
          plan: confirmedPlan,
          signal: controller.signal,
          onProgress: (label, cur, total) => {
            setPkgProgressLabel(`Step ${cur}/${total}: ${label}`);
          },
          onUpdate: async (snapshot) => {
            await upsertPackage(snapshot);
            setActivePackageId(snapshot.id);
          },
        });

        await upsertPackage(pkg);
        setActivePackageId(pkg.id);
        onPackageReadyToView?.(pkg);

        addDebugEntry({
          type: pkg.status === 'ready' ? 'turn' : 'error',
          summary: `Campaign package (${pkg.status}): ${pkg.name}`,
          callCount: pkg.runLog?.reduce((sum, r) => sum + r.attempts, 0),
          durationMs: pkg.runLog?.reduce((sum, r) => sum + r.durationMs, 0),
          details: { runLog: pkg.runLog },
        });

        if (pkg.status === 'ready') {
          pushToast('Campaign Package built & verified.', 'success');
        } else if (pkg.status === 'partial') {
          pushToast(
            'Built partial package — completed deliverables saved; retry failed steps inside Campaigns.',
            'info'
          );
        } else {
          pushToast(
            'Strategy saved, but deliverable steps failed. Use Retry failed to resume.',
            'danger'
          );
        }
      } catch (err) {
        await updatePackage(pkgId, (fresh) => {
          if (fresh.deliverables.length === 0 && fresh.plan) {
            return {
              ...fresh,
              status: 'draft',
              plan: { ...fresh.plan, status: 'proposed' },
              updatedAt: nowIso(),
            };
          }
          return fresh;
        });

        const aborted =
          controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
        if (aborted) {
          pushToast('Campaign package build stopped.', 'info');
        } else {
          pushToast(
            err instanceof Error ? err.message : 'Failed to build campaign package.',
            'danger'
          );
        }
      } finally {
        abortMapRef.current.delete('__build__');
        setPkgGenerating(false);
        setPkgProgressLabel(null);
      }
    },
    [
      addDebugEntry,
      businessProfile,
      guardrails,
      isConfigured,
      onPackageReadyToView,
      onRequireSetup,
      pkgGenerating,
      pushToast,
      settings,
      updatePackage,
      upsertPackage,
    ]
  );

  const retryFailed = useCallback(
    async (pkgId: string) => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return;
      }
      if (pkgGenerating) return;

      const target =
        packagesRef.current.find((p) => p.id === pkgId) ??
        (await idbGet<CampaignPackage>('packages', pkgId));
      if (!target) return;

      const controller = new AbortController();
      abortMapRef.current.set('__retry__', controller);
      setPkgGenerating(true);
      setPkgProgressLabel('Retrying failed deliverables…');

      try {
        const updated = await retryFailedDeliverables({
          pkg: target,
          settings,
          guardrails,
          businessProfile,
          signal: controller.signal,
          onProgress: (label, cur, total) => {
            setPkgProgressLabel(`Retry ${cur}/${total}: ${label}`);
          },
          onUpdate: async (snapshot) => {
            await upsertPackage(snapshot);
          },
        });

        await upsertPackage(updated);
        addDebugEntry({
          type: updated.status === 'ready' ? 'turn' : 'error',
          summary: `Retried package (${updated.status}): ${updated.name}`,
          details: { runLog: updated.runLog },
        });

        if (updated.status === 'ready') {
          pushToast('All failed deliverables recovered.', 'success');
        } else {
          pushToast('Some deliverables still failed and remain retryable.', 'info');
        }
      } catch (err) {
        const aborted =
          controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
        if (aborted) {
          pushToast('Retry cancelled.', 'info');
        } else {
          pushToast(err instanceof Error ? err.message : 'Retry failed.', 'danger');
        }
      } finally {
        abortMapRef.current.delete('__retry__');
        setPkgGenerating(false);
        setPkgProgressLabel(null);
      }
    },
    [
      addDebugEntry,
      businessProfile,
      guardrails,
      isConfigured,
      onRequireSetup,
      pkgGenerating,
      pushToast,
      settings,
      upsertPackage,
    ]
  );

  const regenerateDeliverable = useCallback(
    async (
      pkg: CampaignPackage,
      deliverable: CampaignDeliverable,
      instruction: string,
      resolvedCommentId?: string
    ) => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return;
      }
      if (regeneratingDeliverableId) return;

      const latestSnapshot =
        packagesRef.current.find((p) => p.id === pkg.id) ?? pkg;
      const controller = new AbortController();
      abortMapRef.current.set(deliverable.id, controller);
      setRegeneratingDeliverableId(deliverable.id);

      let latestStepLog: CampaignRunStepLog | null = null;
      try {
        const extraContext = [
          `Previous version to revise:\n${deliverable.markdown}`,
          instruction
            ? `Owner revision request: ${instruction}`
            : 'Refresh and sharpen this deliverable while keeping all brand and honesty rules.',
        ].join('\n\n');

        const matchingSpec = latestSnapshot.intake.specs?.find(
          (s) =>
            (deliverable.specId && s.id === deliverable.specId) ||
            (s.kind === deliverable.kind && s.audience === deliverable.audience)
        );

        const regenerated = await generateSingleDeliverableModule({
          kind: deliverable.kind,
          spec: matchingSpec,
          intake: latestSnapshot.intake,
          settings,
          guardrails,
          businessProfile,
          strategy: latestSnapshot.strategy,
          extraContext,
          signal: controller.signal,
          onStepComplete: (stepLog) => {
            latestStepLog = stepLog;
          },
        });

        await updatePackage(latestSnapshot.id, (freshPkg) => {
          const nextDeliverables = freshPkg.deliverables.map((d) =>
            d.id === deliverable.id
              ? applyRegenerationWithCommentResolution(d, regenerated, resolvedCommentId)
              : d
          );

          return {
            ...freshPkg,
            deliverables: nextDeliverables,
            status: computeStatus(nextDeliverables),
            lintSummary: computeSummary(freshPkg, nextDeliverables),
            ...(latestStepLog
              ? { runLog: appendRunLog(freshPkg.runLog, latestStepLog) }
              : {}),
            updatedAt: nowIso(),
          };
        });

        if (latestStepLog) {
          const logSnapshot: CampaignRunStepLog = latestStepLog;
          addDebugEntry({
            type: 'turn',
            summary: `Regenerated deliverable (${deliverable.title})`,
            callCount: logSnapshot.attempts,
            durationMs: logSnapshot.durationMs,
            details: { runLog: [logSnapshot] },
          });
        }
        pushToast(`Updated ${deliverable.title}.`, 'success');
      } catch (err) {
        const aborted =
          controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
        if (aborted) {
          pushToast(`Cancelled update for ${deliverable.title}.`, 'info');
        } else {
          const message = err instanceof Error ? err.message : 'Could not update deliverable.';
          if (latestStepLog) {
            const failLog: CampaignRunStepLog = latestStepLog;
            await updatePackage(latestSnapshot.id, (freshPkg) => ({
              ...freshPkg,
              runLog: appendRunLog(freshPkg.runLog, failLog),
              updatedAt: nowIso(),
            })).catch(() => {});
          }
          addDebugEntry({
            type: 'error',
            summary: `Regenerate failed (${deliverable.title}): ${message}`,
            ...(latestStepLog ? { details: { runLog: [latestStepLog] } } : {}),
          });
          pushToast(message, 'danger');
        }
      } finally {
        abortMapRef.current.delete(deliverable.id);
        setRegeneratingDeliverableId(null);
      }
    },
    [
      addDebugEntry,
      businessProfile,
      computeSummary,
      guardrails,
      isConfigured,
      onRequireSetup,
      pushToast,
      regeneratingDeliverableId,
      settings,
      updatePackage,
    ]
  );

  const undoDeliverableRevision = useCallback(
    async (pkgId: string, deliverableId: string) => {
      await updatePackage(pkgId, (freshPkg) => {
        const nextDeliverables = freshPkg.deliverables.map((d) =>
          d.id === deliverableId ? applyUndoDeliverableRevision(d) : d
        );
        return {
          ...freshPkg,
          deliverables: nextDeliverables,
          lintSummary: computeSummary(freshPkg, nextDeliverables),
          updatedAt: nowIso(),
        };
      });
      pushToast('Restored previous deliverable revision.', 'info');
    },
    [computeSummary, pushToast, updatePackage]
  );

  const addDeliverableComment = useCallback(
    async (
      pkgId: string,
      deliverableId: string,
      text: string,
      options?: { silentToast?: boolean }
    ): Promise<DeliverableComment | null> => {
      if (!text.trim()) return null;
      let createdComment: DeliverableComment | null = null;
      let reopenedFromApproved = false;

      await updatePackage(pkgId, (freshPkg) => {
        const target = freshPkg.deliverables.find((d) => d.id === deliverableId);
        if (!target) return freshPkg;

        const res = addCommentToDeliverable(target, text);
        createdComment = res.comment;
        reopenedFromApproved = res.reopenedFromApproved;

        return {
          ...freshPkg,
          deliverables: freshPkg.deliverables.map((d) =>
            d.id === deliverableId ? res.deliverable : d
          ),
          updatedAt: nowIso(),
        };
      });

      if (!options?.silentToast && createdComment) {
        pushToast(
          reopenedFromApproved
            ? STRINGS.review.reopenedFromApprovedNotice
            : 'Comment added and status set to Changes requested.',
          'info'
        );
      }

      return createdComment;
    },
    [pushToast, updatePackage]
  );

  const toggleCommentResolved = useCallback(
    async (pkgId: string, deliverableId: string, commentId: string) => {
      await updatePackage(pkgId, (freshPkg) => ({
        ...freshPkg,
        deliverables: freshPkg.deliverables.map((d) =>
          d.id === deliverableId
            ? toggleDeliverableCommentResolved(d, commentId)
            : d
        ),
        updatedAt: nowIso(),
      }));
    },
    [updatePackage]
  );

  const toggleChecklistTask = useCallback(
    async (pkgId: string, taskId: string) => {
      await updatePackage(pkgId, (freshPkg) => ({
        ...freshPkg,
        checklist: freshPkg.checklist.map((t) =>
          t.id === taskId ? { ...t, done: !t.done } : t
        ),
        updatedAt: nowIso(),
      }));
    },
    [updatePackage]
  );

  const toggleDeliverableApprove = useCallback(
    async (pkgId: string, deliverableId: string, overrideReason?: string) => {
      let blocked = false;
      await updatePackage(pkgId, (freshPkg) => {
        const target = freshPkg.deliverables.find((d) => d.id === deliverableId);
        if (!target) return freshPkg;

        if (target.status === 'approved') {
          return {
            ...freshPkg,
            deliverables: freshPkg.deliverables.map((d) =>
              d.id === deliverableId
                ? {
                    ...d,
                    status: hasUnresolvedComments(d) ? 'changes_requested' : 'draft',
                    overrideReason: undefined,
                  }
                : d
            ),
            updatedAt: nowIso(),
          };
        }

        const hasErrors = target.lintIssues.some((i) => i.severity === 'error');
        const trimmedReason = overrideReason?.trim() ?? '';
        if (hasErrors && trimmedReason.length < 4) {
          blocked = true;
          return freshPkg;
        }

        return {
          ...freshPkg,
          deliverables: freshPkg.deliverables.map((d) =>
            d.id === deliverableId
              ? {
                  ...d,
                  status: 'approved',
                  overrideReason: hasErrors ? trimmedReason : undefined,
                }
              : d
          ),
          updatedAt: nowIso(),
        };
      });

      if (blocked) {
        pushToast(
          'Resolve error-level honesty items or provide an override reason before approving.',
          'danger'
        );
      }
    },
    [pushToast, updatePackage]
  );

  const toggleOutreachConfirmed = useCallback(
    async (pkgId: string, deliverableId: string, confirmed: boolean) => {
      await updatePackage(pkgId, (freshPkg) => ({
        ...freshPkg,
        deliverables: freshPkg.deliverables.map((d) =>
          d.id === deliverableId
            ? {
                ...d,
                outreachConfirmed: confirmed,
                outreachConfirmedAt: confirmed ? nowIso() : undefined,
              }
            : d
        ),
        updatedAt: nowIso(),
      }));
    },
    [updatePackage]
  );

  const removePackageById = useCallback(
    async (id: string) => {
      await deletePackage(id);
      setPackages((prev) => {
        const next = prev.filter((p) => p.id !== id);
        packagesRef.current = next;
        if (activePackageId === id) {
          setActivePackageId(next[0]?.id ?? null);
        }
        return next;
      });
      pushToast('Campaign package deleted.', 'info');
    },
    [activePackageId, pushToast]
  );

  const uploadAssets = useCallback(
    async (
      files: FileList | File[],
      source: ImageAssetSource = 'owner_photo',
      packageId?: string
    ): Promise<ImageAsset[]> => {
      const list = Array.from(files);
      const uploaded: ImageAsset[] = [];
      for (const file of list) {
        try {
          const asset = await importImageFile(file, { source, packageId });
          await saveAsset(asset);
          uploaded.push(asset);
        } catch (err) {
          pushToast(
            err instanceof Error ? err.message : `Could not import ${file.name}.`,
            'danger'
          );
        }
      }
      if (uploaded.length > 0) {
        setAssets((prev) => [...uploaded, ...prev]);
        pushToast(
          uploaded.length === 1
            ? `Added "${uploaded[0].name}" to Photo Library.`
            : `Added ${uploaded.length} images to Photo Library.`,
          'success'
        );
      }
      return uploaded;
    },
    [pushToast]
  );

  const updateAsset = useCallback(
    async (
      id: string,
      patch: Partial<Pick<ImageAsset, 'source' | 'altText' | 'name' | 'packageId'>>
    ) => {
      const updated = await updateAssetMeta(id, patch);
      if (updated) {
        setAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
      }
    },
    []
  );

  const removeAsset = useCallback(
    async (id: string) => {
      await deleteAsset(id);
      setAssets((prev) => prev.filter((a) => a.id !== id));
      const affected = packagesRef.current.filter((p) =>
        p.creatives?.some((c) => c.assetId === id || c.logoOverlay?.assetId === id)
      );
      for (const pkg of affected) {
        await updatePackage(pkg.id, (freshPkg) => ({
          ...freshPkg,
          creatives: freshPkg.creatives?.map((c) => ({
            ...c,
            ...(c.assetId === id ? { assetId: undefined } : {}),
            ...(c.logoOverlay?.assetId === id ? { logoOverlay: undefined } : {}),
          })),
          updatedAt: nowIso(),
        }));
      }
      pushToast('Image deleted from library.', 'info');
    },
    [pushToast, updatePackage]
  );

  const saveCreativeSpec = useCallback(
    async (pkgId: string, spec: CreativeSpec) => {
      await updatePackage(pkgId, (freshPkg) => {
        const current = freshPkg.creatives ?? [];
        const matchIdx = current.findIndex(
          (c) =>
            c.id === spec.id ||
            (c.adDeliverableId === spec.adDeliverableId &&
              c.variantIndex === spec.variantIndex &&
              c.format === spec.format)
        );
        const nextCreatives =
          matchIdx >= 0
            ? current.map((c, idx) => (idx === matchIdx ? spec : c))
            : [...current, spec];
        return {
          ...freshPkg,
          creatives: nextCreatives,
          updatedAt: nowIso(),
        };
      });
    },
    [updatePackage]
  );

  const generateImagePromptsForPackage = useCallback(
    async (pkgId: string): Promise<CampaignDeliverable | null> => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return null;
      }
      if (generatingImagePromptsPkgId) return null;

      const target =
        packagesRef.current.find((p) => p.id === pkgId) ??
        (await idbGet<CampaignPackage>('packages', pkgId));
      if (!target) return null;

      const controller = new AbortController();
      abortMapRef.current.set(`img-${pkgId}`, controller);
      setGeneratingImagePromptsPkgId(pkgId);

      let stepLog: CampaignRunStepLog | null = null;
      try {
        const adDeliverable = target.deliverables.find(
          (d) => d.kind === 'ad' && d.structured && typeof d.structured === 'object'
        );
        const adVariants =
          (adDeliverable?.structured as { variants?: AdVariantItem[] } | undefined)?.variants ?? [];
        const landingDeliverable = target.deliverables.find(
          (d) => d.kind === 'landing' && d.structured && typeof d.structured === 'object'
        );
        const landingData = landingDeliverable?.structured as LandingDeliverableData | undefined;

        const adLines = adVariants.map(
          (v, idx) =>
            `- Ad variant ${idx} (forVariantIndex: ${idx}): angle="${v.angle}", visualDirection="${v.visualDirection}"`
        );
        const landingLine = landingData
          ? `- Landing hero: headlineEn="${landingData.heroHeadlineEn}", subheadlineEn="${landingData.subheadlineEn}"`
          : '';

        const extraContext = [
          'Generate matching image prompts for these slots in the package:',
          ...adLines,
          landingLine,
          'Return one prompt per ad variant (purpose="ad", matching forVariantIndex 0..N-1) and one for landing_hero when a landing page exists.',
        ]
          .filter(Boolean)
          .join('\n');

        const generated = await generateSingleDeliverableModule({
          kind: 'image_prompts',
          intake: target.intake,
          settings,
          guardrails,
          businessProfile,
          strategy: target.strategy,
          extraContext,
          signal: controller.signal,
          onStepComplete: (log) => {
            stepLog = log;
          },
        });

        await updatePackage(pkgId, (freshPkg) => {
          const existingIdx = freshPkg.deliverables.findIndex((d) => d.kind === 'image_prompts');
          const nextDeliverables =
            existingIdx >= 0
              ? freshPkg.deliverables.map((d, idx) => (idx === existingIdx ? generated : d))
              : [...freshPkg.deliverables, generated];
          return {
            ...freshPkg,
            deliverables: nextDeliverables,
            lintSummary: computeSummary(freshPkg, nextDeliverables),
            ...(stepLog ? { runLog: appendRunLog(freshPkg.runLog, stepLog) } : {}),
            updatedAt: nowIso(),
          };
        });

        if (stepLog) {
          const logSnapshot: CampaignRunStepLog = stepLog;
          addDebugEntry({
            type: 'turn',
            summary: `Generated image prompts (${target.name})`,
            callCount: logSnapshot.attempts,
            durationMs: logSnapshot.durationMs,
            details: { runLog: [logSnapshot] },
          });
        }
        pushToast('Generated verified image prompts.', 'success');
        return generated;
      } catch (err) {
        if (!(controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError'))) {
          pushToast(
            err instanceof Error ? err.message : 'Could not generate image prompts.',
            'danger'
          );
        }
        return null;
      } finally {
        abortMapRef.current.delete(`img-${pkgId}`);
        setGeneratingImagePromptsPkgId(null);
      }
    },
    [
      addDebugEntry,
      businessProfile,
      computeSummary,
      generatingImagePromptsPkgId,
      guardrails,
      isConfigured,
      onRequireSetup,
      pushToast,
      settings,
      updatePackage,
    ]
  );

  const proposeDeliverableEdit = useCallback(
    async (
      pkg: CampaignPackage,
      deliverable: CampaignDeliverable,
      instruction: string,
      signal?: AbortSignal
    ): Promise<DeliverableEditProposal | null> => {
      if (!isConfigured) {
        pushToast('Add an API key or enable Demo Mode in Settings first.', 'info');
        onRequireSetup();
        return null;
      }

      const controller = signal ? null : new AbortController();
      const effectiveSignal = signal ?? controller!.signal;
      if (controller) {
        abortMapRef.current.set(`edit-${deliverable.id}`, controller);
      }

      let stepLog: CampaignRunStepLog | null = null;
      try {
        const extraContext = [
          `Previous version to revise:\n${deliverable.markdown}`,
          `Owner revision instruction: ${instruction}`,
          'Preserve honesty rules and all factual anchors while applying the requested change cleanly.',
        ].join('\n\n');

        const matchingSpec = pkg.intake.specs?.find(
          (s) =>
            (deliverable.specId && s.id === deliverable.specId) ||
            (s.kind === deliverable.kind && s.audience === deliverable.audience)
        );

        const regenerated = await generateSingleDeliverableModule({
          kind: deliverable.kind,
          spec: matchingSpec,
          intake: pkg.intake,
          settings,
          guardrails,
          businessProfile,
          strategy: pkg.strategy,
          extraContext,
          signal: effectiveSignal,
          onStepComplete: (log) => {
            stepLog = log;
          },
        });

        if (stepLog) {
          const logSnapshot: CampaignRunStepLog = stepLog;
          addDebugEntry({
            type: 'turn',
            summary: `Proposed chat edit for "${deliverable.title}"`,
            callCount: logSnapshot.attempts,
            durationMs: logSnapshot.durationMs,
            details: { runLog: [logSnapshot] },
          });
        }

        return {
          id: generateId(),
          packageId: pkg.id,
          deliverableId: deliverable.id,
          deliverableTitle: deliverable.title,
          instruction,
          beforeMarkdown: deliverable.markdown,
          afterMarkdown: regenerated.markdown,
          afterStructured: regenerated.structured,
          afterLintIssues: regenerated.lintIssues,
          afterRepaired: regenerated.repaired,
          status: 'pending',
          createdAt: nowIso(),
        };
      } finally {
        if (controller) {
          abortMapRef.current.delete(`edit-${deliverable.id}`);
        }
      }
    },
    [addDebugEntry, businessProfile, guardrails, isConfigured, onRequireSetup, pushToast, settings]
  );

  const applyDeliverableEditProposal = useCallback(
    async (proposal: DeliverableEditProposal): Promise<CampaignPackage | null> => {
      const updated = await updatePackage(proposal.packageId, (freshPkg) =>
        applyProposedDeliverableEdit(freshPkg, proposal, nowIso())
      );
      if (updated) {
        pushToast(`Applied update to "${proposal.deliverableTitle}".`, 'success');
      }
      return updated;
    },
    [pushToast, updatePackage]
  );

  const createRevisionPackage = useCallback(
    async (
      sourcePkg: CampaignPackage,
      additionNote: string,
      sourceChatId?: string
    ): Promise<CampaignPackage> => {
      const childPkg = buildRevisionPackageFromSource({
        sourcePkg,
        additionNote,
        businessProfile,
        sourceChatId,
        newPackageId: generateId(),
        now: nowIso(),
      });
      await upsertPackage(childPkg);
      setActivePackageId(childPkg.id);
      pushToast(
        `Created v${childPkg.revisionOf ?? 2} continuation draft from "${sourcePkg.name}".`,
        'info'
      );
      return childPkg;
    },
    [businessProfile, pushToast, upsertPackage]
  );

  return {
    packages,
    setPackages,
    assets,
    setAssets,
    activePackageId,
    setActivePackageId,
    pkgGenerating,
    pkgProgressLabel,
    regeneratingDeliverableId,
    generatingImagePromptsPkgId,
    generatePackage,
    proposePlanPackage,
    editProposedPlan,
    confirmAndGeneratePlan,
    retryFailed,
    regenerateDeliverable,
    undoDeliverableRevision,
    addDeliverableComment,
    toggleCommentResolved,
    toggleChecklistTask,
    toggleDeliverableApprove,
    toggleOutreachConfirmed,
    removePackageById,
    uploadAssets,
    updateAsset,
    removeAsset,
    saveCreativeSpec,
    generateImagePromptsForPackage,
    proposeDeliverableEdit,
    applyDeliverableEditProposal,
    createRevisionPackage,
    cancelOperation,
  };
}
