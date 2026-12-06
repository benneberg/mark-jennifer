import { useId, useState } from 'react';
import { CheckCircle2, Loader2, MessageSquarePlus, RefreshCw, RotateCcw } from 'lucide-react';
import { STRINGS } from '../i18n/strings';
import type { CampaignDeliverable, DeliverableComment } from '../types';
import { formatDateTime } from '../utils/dates';

interface DeliverableCommentsProps {
  deliverable: CampaignDeliverable;
  disabled?: boolean;
  isRegeneratingThis?: boolean;
  anyRegenerating?: boolean;
  onAddComment: (text: string) => Promise<DeliverableComment | null>;
  onToggleResolve: (commentId: string) => Promise<void>;
  onRegenerateWithComment: (instruction: string, commentId?: string) => Promise<void>;
}

export function DeliverableComments({
  deliverable,
  disabled = false,
  isRegeneratingThis = false,
  anyRegenerating = false,
  onAddComment,
  onToggleResolve,
  onRegenerateWithComment,
}: DeliverableCommentsProps) {
  const inputId = useId();
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const comments = deliverable.comments ?? [];
  const openCommentsCount = comments.filter((c) => !c.resolved).length;
  const trimmed = commentText.trim();

  const handleAddOnly = async () => {
    if (!trimmed || submitting || disabled) return;
    setSubmitting(true);
    try {
      const created = await onAddComment(trimmed);
      if (created) {
        setCommentText('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerateFromInput = async () => {
    if (!trimmed || submitting || disabled || anyRegenerating) return;
    setSubmitting(true);
    try {
      const created = await onAddComment(trimmed);
      if (created) {
        setCommentText('');
        await onRegenerateWithComment(created.text, created.id);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pt-3 mt-2 border-t border-[var(--border)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]"
        >
          {STRINGS.review.commentFieldLabel}
          {comments.length > 0 ? ` (${comments.length})` : ''}
        </label>
        {openCommentsCount > 0 && (
          <span className="text-[11px] font-mono-tabular font-medium text-[var(--tangerine)]">
            {openCommentsCount} open
          </span>
        )}
      </div>

      {comments.length > 0 && (
        <ul className="space-y-2" aria-label={`${deliverable.title} ${STRINGS.review.commentsHeading}`}>
          {comments.map((c) => {
            const isResolved = Boolean(c.resolved);
            return (
              <li
                key={c.id}
                className={`p-3 rounded-[16px] border text-xs space-y-2 ${
                  isResolved
                    ? 'bg-[var(--surface-muted)] border-[var(--border)] opacity-80'
                    : 'bg-[var(--surface-muted)] border-[var(--tangerine)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${
                        isResolved
                          ? 'bg-[var(--bg)] text-[var(--success)] border border-[var(--border)]'
                          : 'bg-[var(--tangerine)] text-[#181817]'
                      }`}
                    >
                      {isResolved ? STRINGS.review.resolvedBadge : STRINGS.review.openBadge}
                    </span>
                    <span>{formatDateTime(c.createdAt)}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isResolved && !disabled && (
                      <button
                        type="button"
                        disabled={anyRegenerating}
                        onClick={() => void onRegenerateWithComment(c.text, c.id)}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
                      >
                        {isRegeneratingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>{STRINGS.review.regenerateWithCommentButton}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void onToggleResolve(c.id)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
                    >
                      {isResolved ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{STRINGS.review.reopenButton}</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{STRINGS.review.resolveButton}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <p className="text-sm text-[var(--text)] leading-snug whitespace-pre-wrap break-words">
                  {c.text}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {!disabled && (
        <div className="space-y-2">
          <textarea
            id={inputId}
            rows={2}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={STRINGS.review.commentPlaceholder}
            disabled={submitting || isRegeneratingThis}
            className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm rounded-[14px] bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-faint)] focus:border-[var(--text)] focus:outline-none resize-y"
          />
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            <button
              type="button"
              disabled={!trimmed || submitting || isRegeneratingThis}
              onClick={() => void handleAddOnly()}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>{STRINGS.review.addCommentButton}</span>
            </button>

            <button
              type="button"
              disabled={!trimmed || submitting || anyRegenerating}
              onClick={() => void handleRegenerateFromInput()}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]"
            >
              {isRegeneratingThis ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{STRINGS.review.regeneratingButton}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{STRINGS.review.regenerateWithCommentButton}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
