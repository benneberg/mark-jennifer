import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Layers,
  MessageSquareText,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { buildOnboardingSteps } from '../data/onboarding-and-info';
import type { OnboardingActionId, OnboardingIconId, OnboardingStep } from '../types';

interface OnboardingStepperProps {
  open: boolean;
  initialStepIndex?: number;
  businessName: string;
  isConfigured: boolean;
  provider: string;
  onComplete: (lastStepIndex: number) => void;
  onSkip: (lastStepIndex: number) => void;
  onRunAction: (action: OnboardingActionId) => void;
}

function StepIllustration({
  step,
  isConfigured,
  provider,
}: {
  step: OnboardingStep;
  isConfigured: boolean;
  provider: string;
}) {
  const iconMap: Record<OnboardingIconId, typeof Sparkles> = {
    sparkles: Sparkles,
    shield: ShieldCheck,
    message: MessageSquareText,
    layers: Layers,
    package: PackageCheck,
  };
  const Icon = iconMap[step.icon];

  return (
    <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface-muted)] p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--lime)] dark:text-[#181817] flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
          {step.kicker}
        </span>
      </div>

      {/* Contextual editorial mini-preview per step */}
      {step.icon === 'sparkles' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">AI Connection Status</span>
            <span className="font-mono-tabular text-[var(--text-muted)]">
              {isConfigured ? (provider === 'mock' ? 'Demo Active' : `${provider} Ready`) : 'Not connected yet'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
            <div className="rounded-xl border border-[var(--border)] px-2.5 py-2">Demo Mode</div>
            <div className="rounded-xl border border-[var(--border)] px-2.5 py-2">Groq / OR</div>
            <div className="rounded-xl border border-[var(--border)] px-2.5 py-2">OpenAI</div>
          </div>
        </div>
      )}

      {step.icon === 'shield' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-[var(--text)]">Honesty Lint Safeguards</div>
          <div className="space-y-1.5 text-[11px] text-[var(--text-muted)]">
            <div className="flex items-center justify-between">
              <span>Invented buildings / amenities</span>
              <span className="font-mono-tabular text-[var(--tangerine)]">Blocked</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Weather guarantees &amp; unverified deals</span>
              <span className="font-mono-tabular text-[var(--tangerine)]">Blocked</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Verified Business Profile facts</span>
              <span className="font-mono-tabular text-[var(--success)]">Grounded</span>
            </div>
          </div>
        </div>
      )}

      {step.icon === 'message' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2 text-xs">
          <div className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
            Prompt -&gt; Interactive Plan Card
          </div>
          <div className="rounded-xl bg-[var(--surface-muted)] px-3 py-2 text-[11px] text-[var(--text)]">
            &ldquo;Fill open January weekends for couples · bilingual SV/EN&rdquo;
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono-tabular text-[var(--text-muted)]">
            <div className="rounded-lg border border-[var(--border)] px-2 py-1.5">Social ×4</div>
            <div className="rounded-lg border border-[var(--border)] px-2 py-1.5">Email ×2</div>
            <div className="rounded-lg border border-[var(--border)] px-2 py-1.5">Ads 4:5</div>
          </div>
        </div>
      )}

      {step.icon === 'layers' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-[var(--text)]">Channel-Ready Builders</div>
          <div className="grid grid-cols-3 gap-2 text-[11px] text-[var(--text-muted)]">
            <div className="rounded-xl border border-[var(--border)] p-2">
              <div className="font-semibold text-[var(--text)]">Ads</div>
              <div>Safe zones + Logo</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-2">
              <div className="font-semibold text-[var(--text)]">Emails</div>
              <div>Plain + Consent</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] p-2">
              <div className="font-semibold text-[var(--text)]">WordPress</div>
              <div>Gutenberg Blocks</div>
            </div>
          </div>
        </div>
      )}

      {step.icon === 'package' && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1.5 text-[11px] font-mono-tabular text-[var(--text-muted)]">
          <div className="text-[var(--text)] font-semibold">campaign-package.zip</div>
          <div>├─ plan.md &amp; strategy.md</div>
          <div>├─ publishing-calendar.ics</div>
          <div>├─ ads/ (copy.md + *.jpg)</div>
          <div>├─ emails/*.txt · landing/*.html</div>
          <div>└─ manifest.json</div>
        </div>
      )}
    </div>
  );
}

export function OnboardingStepper({
  open,
  initialStepIndex = 0,
  businessName,
  isConfigured,
  provider,
  onComplete,
  onSkip,
  onRunAction,
}: OnboardingStepperProps) {
  const steps = useMemo(() => buildOnboardingSteps(businessName), [businessName]);
  const safeInitial = Math.min(Math.max(0, initialStepIndex), Math.max(0, steps.length - 1));
  const [stepIndex, setStepIndex] = useState(safeInitial);

  useEffect(() => {
    if (open) {
      setStepIndex(Math.min(Math.max(0, initialStepIndex), Math.max(0, steps.length - 1)));
    }
  }, [open, initialStepIndex, steps.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip(stepIndex);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip, stepIndex]);

  if (!open || steps.length === 0) return null;

  const currentStep = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-[rgba(24,24,23,0.58)] backdrop-blur-[5px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-step-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onSkip(stepIndex);
        }
      }}
    >
      <div className="w-full max-w-2xl rounded-[28px] bg-[var(--bg)] border border-[var(--border-strong)] shadow-[var(--shadow-md)] overflow-hidden my-auto">
        {/* Top Progress Header */}
        <div className="px-5 sm:px-7 pt-5 pb-4 border-b border-[var(--border)] space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-mono-tabular font-semibold text-[var(--text)]">
                Step {stepIndex + 1} of {steps.length}
              </span>
              <span className="text-xs text-[var(--text-faint)]">·</span>
              <span className="text-xs text-[var(--text-muted)] truncate">
                Studio Onboarding Guide
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSkip(stepIndex)}
              aria-label="Close onboarding guide"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Stepper Indicator Rail */}
          <div className="space-y-2">
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
              role="tablist"
              aria-label="Onboarding steps"
            >
              {steps.map((s, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    aria-label={`Step ${idx + 1}: ${s.title}`}
                    onClick={() => setStepIndex(idx)}
                    className={`group flex items-center gap-1.5 px-2 py-2 rounded-xl border text-left transition-colors min-h-[40px] ${
                      isCurrent
                        ? 'border-[var(--text)] bg-[var(--surface)] text-[var(--text)]'
                        : isDone
                          ? 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] hover:border-[var(--border-strong)]'
                          : 'border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full text-[11px] font-mono-tabular font-semibold flex items-center justify-center shrink-0 ${
                        isCurrent
                          ? 'bg-[var(--lime)] text-[#181817]'
                          : isDone
                            ? 'bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--sand)] dark:text-[#181817]'
                            : 'bg-[var(--surface-muted)] text-[var(--text-muted)]'
                      }`}
                    >
                      {isDone ? <Check className="w-3 h-3" /> : idx + 1}
                    </span>
                    <span className="hidden sm:inline text-[11px] font-medium truncate">
                      {s.title.split(' ').slice(0, 2).join(' ')}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="h-1 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
              <div
                className="h-full bg-[var(--lime)] transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Step Body */}
        <div className="px-5 sm:px-7 py-5 sm:py-6 space-y-5 max-h-[68vh] overflow-y-auto">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            <div className="md:col-span-7 space-y-3.5 flex flex-col justify-between">
              <div className="space-y-2.5">
                <h2
                  id="onboarding-step-title"
                  className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[var(--text)]"
                >
                  {currentStep.title}
                </h2>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {currentStep.explanation}
                </p>
              </div>

              <ul className="space-y-2 pt-1">
                {currentStep.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-xs sm:text-[13px] text-[var(--text)]"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[var(--tangerine)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-5 flex flex-col">
              <StepIllustration
                step={currentStep}
                isConfigured={isConfigured}
                provider={provider}
              />
            </div>
          </div>

          {/* Clear Next Action Box */}
          <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
                Next action
              </div>
              <p className="text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                {currentStep.nextAction}
              </p>
            </div>
            {currentStep.actionButton && (
              <button
                type="button"
                onClick={() => {
                  const act = currentStep.actionButton!.action;
                  if (act === 'demo_mode' && isConfigured && provider === 'mock') {
                    return;
                  }
                  if (act !== 'demo_mode') {
                    onSkip(stepIndex);
                  }
                  onRunAction(act);
                }}
                className="min-h-[42px] px-4 py-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-muted)] hover:bg-[var(--surface)] text-xs font-semibold text-[var(--text)] transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
              >
                {currentStep.actionButton.action === 'open_info' && (
                  <BookOpen className="w-3.5 h-3.5" />
                )}
                <span>
                  {currentStep.actionButton.action === 'demo_mode' &&
                  isConfigured &&
                  provider === 'mock'
                    ? 'Demo Mode active'
                    : currentStep.actionButton.label}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-5 sm:px-7 py-4 border-t border-[var(--border)] bg-[var(--surface-muted)] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSkip(stepIndex)}
            className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors whitespace-nowrap"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setStepIndex((idx) => Math.max(0, idx - 1))}
              disabled={isFirst}
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:pointer-events-none transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            {isLast ? (
              <button
                type="button"
                onClick={() => onComplete(stepIndex)}
                className="min-h-[44px] px-5 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Get Started</span>
                <Check className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((idx) => Math.min(steps.length - 1, idx + 1))}
                className="min-h-[44px] px-5 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Next</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
