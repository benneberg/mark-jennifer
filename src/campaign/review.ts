import type {
  CampaignDeliverable,
  CampaignDeliverableRevision,
  DeliverableComment,
  DeliverableReviewStatus,
} from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';

export type PackageExportScope = 'all' | 'approved';

export interface ReviewCounts {
  approved: number;
  changesRequested: number;
  draft: number;
  total: number;
  approvalPct: number;
}

export function hasUnresolvedComments(deliverable: CampaignDeliverable): boolean {
  return Boolean(deliverable.comments?.some((c) => !c.resolved));
}

export function addCommentToDeliverable(
  deliverable: CampaignDeliverable,
  text: string,
  options?: { id?: string; createdAt?: string }
): {
  deliverable: CampaignDeliverable;
  comment: DeliverableComment;
  reopenedFromApproved: boolean;
} {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Comment text cannot be empty.');
  }

  const comment: DeliverableComment = {
    id: options?.id ?? generateId(),
    text: trimmed,
    createdAt: options?.createdAt ?? nowIso(),
    resolved: false,
    author: 'owner',
  };

  const reopenedFromApproved = deliverable.status === 'approved';
  const nextComments = [...(deliverable.comments ?? []), comment];

  return {
    comment,
    reopenedFromApproved,
    deliverable: {
      ...deliverable,
      comments: nextComments,
      status: 'changes_requested',
      overrideReason: undefined,
    },
  };
}

export function toggleDeliverableCommentResolved(
  deliverable: CampaignDeliverable,
  commentId: string,
  resolved?: boolean
): CampaignDeliverable {
  const existing = deliverable.comments ?? [];
  if (!existing.some((c) => c.id === commentId)) {
    return deliverable;
  }

  const nextComments = existing.map((c) => {
    if (c.id !== commentId) return c;
    const nextResolved = resolved !== undefined ? resolved : !Boolean(c.resolved);
    return { ...c, resolved: nextResolved };
  });

  const stillOpen = nextComments.some((c) => !c.resolved);
  let nextStatus: DeliverableReviewStatus = deliverable.status;

  if (stillOpen) {
    nextStatus = 'changes_requested';
  } else if (deliverable.status === 'changes_requested') {
    nextStatus = 'draft';
  }

  return {
    ...deliverable,
    comments: nextComments,
    status: nextStatus,
    ...(nextStatus !== 'approved' ? { overrideReason: undefined } : {}),
  };
}

/**
 * Merges a newly regenerated deliverable onto the LATEST stored deliverable
 * snapshot (read inside the serialized update queue) so any concurrent comments
 * added while the model request was in flight are preserved verbatim.
 */
export function applyRegenerationWithCommentResolution(
  prevDeliv: CampaignDeliverable | undefined,
  regenerated: CampaignDeliverable,
  resolvedCommentId?: string
): CampaignDeliverable {
  const nextHistory: CampaignDeliverableRevision[] = prevDeliv?.markdown
    ? [
        ...(prevDeliv.history ?? []),
        {
          markdown: prevDeliv.markdown,
          structured: prevDeliv.structured,
          lintIssues: prevDeliv.lintIssues,
          createdAt: prevDeliv.createdAt,
        },
      ].slice(-2)
    : prevDeliv?.history ?? [];

  const mergedComments = (prevDeliv?.comments ?? []).map((c) =>
    resolvedCommentId && c.id === resolvedCommentId ? { ...c, resolved: true } : c
  );

  const stillHasOpenComments = mergedComments.some((c) => !c.resolved);
  const nextStatus: DeliverableReviewStatus = stillHasOpenComments
    ? 'changes_requested'
    : 'draft';

  const preserveOutreachConsent =
    prevDeliv?.outreachConfirmed && prevDeliv.audience === regenerated.audience
      ? {
          outreachConfirmed: true,
          ...(prevDeliv.outreachConfirmedAt
            ? { outreachConfirmedAt: prevDeliv.outreachConfirmedAt }
            : {}),
        }
      : {};

  return {
    ...regenerated,
    id: prevDeliv?.id ?? regenerated.id,
    specId: prevDeliv?.specId ?? regenerated.specId,
    audience: prevDeliv?.audience ?? regenerated.audience,
    title: prevDeliv?.title ?? regenerated.title,
    status: nextStatus,
    overrideReason: undefined,
    ...preserveOutreachConsent,
    ...(mergedComments.length > 0 ? { comments: mergedComments } : {}),
    history: nextHistory,
  };
}

export function applyUndoDeliverableRevision(
  deliverable: CampaignDeliverable
): CampaignDeliverable {
  if (!deliverable.history?.length) return deliverable;
  const prevRevision = deliverable.history[deliverable.history.length - 1];
  const nextStatus: DeliverableReviewStatus = hasUnresolvedComments(deliverable)
    ? 'changes_requested'
    : 'draft';

  return {
    ...deliverable,
    markdown: prevRevision.markdown,
    structured: prevRevision.structured,
    lintIssues: prevRevision.lintIssues,
    createdAt: prevRevision.createdAt,
    status: nextStatus,
    overrideReason: undefined,
    history: deliverable.history.slice(0, -1),
  };
}

export function computeReviewCounts(deliverables: CampaignDeliverable[]): ReviewCounts {
  const total = deliverables.length;
  let approved = 0;
  let changesRequested = 0;
  let draft = 0;

  for (const d of deliverables) {
    if (d.status === 'approved') {
      approved += 1;
    } else if (d.status === 'changes_requested') {
      changesRequested += 1;
    } else {
      draft += 1;
    }
  }

  return {
    approved,
    changesRequested,
    draft,
    total,
    approvalPct: total > 0 ? Math.round((approved / total) * 100) : 0,
  };
}

export function filterDeliverablesForExport(
  deliverables: CampaignDeliverable[],
  scope: PackageExportScope = 'all'
): CampaignDeliverable[] {
  if (scope === 'approved') {
    return deliverables.filter((d) => d.status === 'approved');
  }
  return deliverables;
}

/**
 * Per-key serialized async queue so concurrent state mutations (for example,
 * owner adding a comment while an async regeneration call is in flight)
 * execute sequentially against the freshest state.
 */
export function createKeyedAsyncQueue() {
  const queues = new Map<string, Promise<unknown>>();

  return {
    enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
      const prev = queues.get(key) ?? Promise.resolve();
      const next = prev.catch(() => undefined).then(() => task());
      queues.set(key, next);
      next.finally(() => {
        if (queues.get(key) === next) {
          queues.delete(key);
        }
      });
      return next;
    },
  };
}
