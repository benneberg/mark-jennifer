import { useRef, useState } from 'react';
import { Check, Minus, Plus, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  ALL_AD_FORMATS,
  ALL_EMAIL_AUDIENCES,
  formatAdFormatLabel,
  formatEmailAudienceLabel,
  getSpecDisplayTitle,
  type PlanEditCommand,
} from '../campaign/plan';
import { STRINGS } from '../i18n/strings';
import type { CampaignPlan, DeliverableSpec, EmailAudience } from '../types';

interface PlanCardProps {
  plan: CampaignPlan;
  isGenerating?: boolean;
  onEditPlan: (command: PlanEditCommand) => void;
  onConfirm: () => void;
  onOpenPackage?: () => void;
  onAdvancedOptions: () => void;
}

export function PlanCard({
  plan,
  isGenerating = false,
  onEditPlan,
  onConfirm,
  onOpenPackage,
  onAdvancedOptions,
}: PlanCardProps) {
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [highlightedEdit, setHighlightedEdit] = useState(false);
  const firstToggleRef = useRef<HTMLButtonElement | null>(null);

  const locked = plan.status === 'generating' || plan.status === 'done' || isGenerating;
  const enabledCount = plan.specs.filter((s) => s.enabled).length;

  const getSubtitle = (spec: DeliverableSpec): string | null => {
    if (spec.kind === 'email' && spec.audience) {
      return `${STRINGS.plan.audienceLabel}: ${formatEmailAudienceLabel(spec.audience)}`;
    }
    const subtitles: Partial<Record<DeliverableSpec['kind'], string>> =
      STRINGS.plan.specSubtitles;
    return subtitles[spec.kind] ?? null;
  };

  const handleChangePlanFocus = () => {
    setHighlightedEdit(true);
    firstToggleRef.current?.focus();
    window.setTimeout(() => setHighlightedEdit(false), 1400);
  };

  return (
    <section
      aria-label={`Campaign proposal: ${plan.title}`}
      className="w-full max-w-[96%] sm:max-w-[88%] rounded-[24px] rounded-bl-[6px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] p-4 sm:p-5 space-y-4"
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--tangerine)]">
            {STRINGS.plan.statusLabels[plan.status]}
          </span>
          <span className="text-[11px] font-mono-tabular text-[var(--text-faint)]">
            {plan.publishWindow.startDate} → {plan.publishWindow.endDate}
          </span>
        </div>
        <p className="text-sm font-medium text-[var(--text)]">{STRINGS.plan.intro}</p>
        <h3 className="text-base font-semibold tracking-[-0.015em] text-[var(--text)]">
          {plan.title}
        </h3>
        <p className="text-xs sm:text-[13px] text-[var(--text-muted)] leading-relaxed">
          {plan.summary}
        </p>
      </div>

      <div
        className={`space-y-2.5 rounded-[16px] transition-colors ${
          highlightedEdit ? 'ring-2 ring-[var(--tangerine)] ring-offset-2 ring-offset-[var(--bg)]' : ''
        }`}
      >
        {plan.specs.map((spec, idx) => {
          const subtitle = getSubtitle(spec);
          const hasStepper = spec.kind === 'ad' || spec.kind === 'video';
          const minCount = 1;
          const maxCount = spec.kind === 'ad' ? 6 : 8;
          const currentCount = spec.count ?? (spec.kind === 'ad' ? 4 : 3);
          const showNoteInput = editingNoteId === spec.id || Boolean(spec.note);

          return (
            <div
              key={spec.id}
              className={`rounded-[16px] border p-3 transition-colors ${
                spec.enabled
                  ? 'bg-[var(--surface-muted)] border-[var(--border-strong)]'
                  : 'bg-transparent border-[var(--border)] opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    ref={idx === 0 ? firstToggleRef : undefined}
                    type="button"
                    role="switch"
                    aria-checked={spec.enabled}
                    aria-label={`Toggle ${getSpecDisplayTitle(spec)}`}
                    disabled={locked}
                    onClick={() =>
                      onEditPlan({
                        type: 'toggle_spec',
                        specId: spec.id,
                        enabled: !spec.enabled,
                      })
                    }
                    className={`shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[12px] border transition-colors ${
                      spec.enabled
                        ? 'bg-[var(--lime)] border-transparent text-[#181817]'
                        : 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-muted)]'
                    } disabled:opacity-50`}
                  >
                    {spec.enabled ? (
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="text-sm font-medium text-[var(--text)] leading-snug">
                      {getSpecDisplayTitle(spec)}
                    </div>
                    {subtitle && (
                      <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-snug">
                        {subtitle}
                      </div>
                    )}
                  </div>
                </div>

                {hasStepper && (
                  <div className="flex items-center gap-1 shrink-0" aria-label="Item count">
                    <button
                      type="button"
                      disabled={locked || currentCount <= minCount}
                      aria-label={`Decrease ${spec.kind} count`}
                      onClick={() =>
                        onEditPlan({
                          type: 'set_count',
                          specId: spec.id,
                          count: Math.max(minCount, currentCount - 1),
                        })
                      }
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="min-w-[26px] text-center text-xs font-mono-tabular font-semibold text-[var(--text)]">
                      {currentCount}
                    </span>
                    <button
                      type="button"
                      disabled={locked || currentCount >= maxCount}
                      aria-label={`Increase ${spec.kind} count`}
                      onClick={() =>
                        onEditPlan({
                          type: 'set_count',
                          specId: spec.id,
                          count: Math.min(maxCount, currentCount + 1),
                        })
                      }
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {spec.enabled && spec.kind === 'ad' && (
                <div className="mt-2.5 pt-2.5 border-t border-[var(--border)] space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    {STRINGS.plan.formatsLabel}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_AD_FORMATS.map((fmt) => {
                      const active = spec.formats?.includes(fmt) ?? false;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          disabled={locked}
                          aria-pressed={active}
                          onClick={() =>
                            onEditPlan({
                              type: 'toggle_format',
                              specId: spec.id,
                              format: fmt,
                            })
                          }
                          className={`min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-[12px] border transition-colors ${
                            active
                              ? 'bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--sand)] dark:text-[#181817] border-transparent'
                              : 'bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--border-strong)]'
                          } disabled:opacity-50`}
                        >
                          {formatAdFormatLabel(fmt)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {spec.enabled && spec.kind === 'email' && (
                <div className="mt-2.5 pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`aud-${spec.id}`}
                    className="text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {STRINGS.plan.audienceLabel}
                  </label>
                  <select
                    id={`aud-${spec.id}`}
                    disabled={locked}
                    value={spec.audience ?? 'past_guests'}
                    onChange={(e) =>
                      onEditPlan({
                        type: 'set_audience',
                        specId: spec.id,
                        audience: e.target.value as EmailAudience,
                      })
                    }
                    className="min-h-[44px] px-3 py-1.5 text-xs rounded-[12px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] disabled:opacity-50"
                  >
                    {ALL_EMAIL_AUDIENCES.map((aud) => (
                      <option key={aud} value={aud}>
                        {formatEmailAudienceLabel(aud)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {spec.enabled && (
                <div className="mt-2">
                  {showNoteInput ? (
                    <input
                      type="text"
                      disabled={locked}
                      value={spec.note ?? ''}
                      aria-label={`Wish or note for ${getSpecDisplayTitle(spec)}`}
                      placeholder={STRINGS.plan.notePlaceholder}
                      onChange={(e) =>
                        onEditPlan({
                          type: 'set_note',
                          specId: spec.id,
                          note: e.target.value,
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-1.5 text-xs rounded-[12px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-faint)] disabled:opacity-50"
                    />
                  ) : (
                    !locked && (
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(spec.id)}
                        className="min-h-[36px] px-2 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)] underline-offset-4 hover:underline"
                      >
                        + {STRINGS.plan.addNote}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {enabledCount === 0 && (
        <p className="text-xs text-[var(--danger)]">{STRINGS.plan.noActiveDeliverablesWarning}</p>
      )}

      <div className="pt-1 space-y-2.5 border-t border-[var(--border)]">
        <p className="text-xs font-medium text-[var(--text-muted)]">
          {STRINGS.plan.followUpQuestion}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {plan.status === 'done' && onOpenPackage ? (
            <button
              type="button"
              onClick={onOpenPackage}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] transition-all"
            >
              <Sparkles className="w-4 h-4" />
              <span>{STRINGS.plan.doneButton}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={locked || enabledCount === 0}
              onClick={onConfirm}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] transition-all disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {plan.status === 'generating' || isGenerating
                  ? STRINGS.plan.generatingButton
                  : STRINGS.plan.confirmButton}
              </span>
            </button>
          )}

          {!locked && (
            <button
              type="button"
              onClick={handleChangePlanFocus}
              className="min-h-[44px] inline-flex items-center px-4 py-2 text-xs sm:text-sm font-medium rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
            >
              {STRINGS.plan.changeButton}
            </button>
          )}

          <button
            type="button"
            disabled={isGenerating}
            onClick={onAdvancedOptions}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] underline-offset-4 hover:underline disabled:opacity-50"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{STRINGS.plan.advancedOptions}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
