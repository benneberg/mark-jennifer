import { AlertTriangle, Check, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { STRINGS } from '../i18n/strings';
import type { DeliverableEditProposal } from '../types';
import { SafeMarkdown } from '../utils/markdown';

interface EditProposalCardProps {
  proposal: DeliverableEditProposal;
  applying?: boolean;
  onApply: () => void;
  onDismiss: () => void;
  onOpenPackage?: () => void;
}

export function EditProposalCard({
  proposal,
  applying = false,
  onApply,
  onDismiss,
  onOpenPackage,
}: EditProposalCardProps) {
  const isApplied = proposal.status === 'applied';
  const isDismissed = proposal.status === 'dismissed';
  const isPending = proposal.status === 'pending';

  const errorCount = proposal.afterLintIssues.filter((i) => i.severity === 'error').length;
  const warningCount = proposal.afterLintIssues.filter((i) => i.severity === 'warning').length;

  return (
    <section
      aria-label={`Proposed change for ${proposal.deliverableTitle}`}
      className="w-full max-w-[96%] sm:max-w-[88%] rounded-[24px] rounded-bl-[6px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--tangerine)]">
          {STRINGS.followUp.editProposalHeading}
        </span>
        {isApplied && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--success)]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{STRINGS.followUp.appliedBadge}</span>
          </span>
        )}
        {isDismissed && (
          <span className="text-[11px] font-medium text-[var(--text-faint)]">
            {STRINGS.followUp.dismissedBadge}
          </span>
        )}
      </div>

      <div className="space-y-1">
        <h3 className="text-sm sm:text-base font-semibold text-[var(--text)]">
          {proposal.deliverableTitle}
        </h3>
        <p className="text-xs text-[var(--text-muted)]">
          Request: &ldquo;{proposal.instruction}&rdquo;
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-1.5 min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-faint)]">
            {STRINGS.followUp.beforeLabel}
          </div>
          <div className="max-h-56 overflow-y-auto text-xs text-[var(--text-muted)] pr-1">
            <SafeMarkdown content={proposal.beforeMarkdown || '_Empty_'} />
          </div>
        </div>

        <div className="p-3 rounded-[16px] bg-[var(--surface)] border border-[var(--border-strong)] space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text)]">
              {STRINGS.followUp.afterLabel}
            </span>
            {errorCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--danger)]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{errorCount} honesty issue(s)</span>
              </span>
            ) : warningCount > 0 ? (
              <span className="text-[11px] font-mono-tabular text-[var(--tangerine)]">
                {warningCount} note(s)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--success)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Verified</span>
              </span>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto text-xs text-[var(--text)] pr-1">
            <SafeMarkdown content={proposal.afterMarkdown || '_Empty_'} />
          </div>
        </div>
      </div>

      <p className="text-[11px] text-[var(--text-faint)]">{STRINGS.followUp.undoHint}</p>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isPending && (
          <>
            <button
              type="button"
              disabled={applying}
              onClick={onApply}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{STRINGS.followUp.applyButton}</span>
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={onDismiss}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium rounded-full glass-surface border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <X className="w-4 h-4" />
              <span>{STRINGS.followUp.dismissButton}</span>
            </button>
          </>
        )}

        {onOpenPackage && (
          <button
            type="button"
            onClick={onOpenPackage}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{STRINGS.followUp.openInPackageButton}</span>
          </button>
        )}
      </div>
    </section>
  );
}
