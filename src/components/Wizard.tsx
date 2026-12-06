import { useEffect, useState } from 'react';
import { Loader2, Lock, Snowflake, Square, X } from 'lucide-react';
import { DELIVERABLE_TITLES } from '../campaign/engine';
import { buildWinterBookingsPreset } from '../campaign/presets';
import { deriveMaxPostsPerWeek } from '../campaign/schemas';
import type {
  BusinessProfile,
  CampaignDeliverableKind,
  CampaignIntake,
  Guardrails,
  LanguagePref,
} from '../types';
import { addDaysLocalIso, getLocalIsoDate } from '../utils/dates';

interface WizardProps {
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  defaultLanguage: LanguagePref;
  initialDraft?: Partial<CampaignIntake> | null;
  isGenerating?: boolean;
  progressLabel?: string | null;
  onCancel: () => void;
  onStop?: () => void;
  onGeneratePackage: (intake: CampaignIntake) => void;
}

const GOALS = ['Bookings', 'Off-season', 'Awareness', 'Partnerships'] as const;

const AUDIENCES = [
  "Couples' reset",
  'Past guests & warm inquiries',
  'Seasonal sauna & cold plunge',
  'Slow-travel road-trippers',
  'Gift & milestone stays',
] as const;

const LANGUAGES: Array<{ id: LanguagePref; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'sv', label: 'Svenska' },
  { id: 'en', label: 'English' },
  { id: 'bilingual', label: 'Bilingual' },
];

const CHANNELS = ['Email', 'Instagram', 'Website', 'Facebook', 'Google Ads'] as const;

const DELIVERABLES: CampaignDeliverableKind[] = [
  'social',
  'email',
  'video',
  'calendar',
  'ad',
  'landing',
];

const HOURS_PRESETS = ['2–4 hrs/week', '4–6 hrs/week', '6–10 hrs/week'];

function parseBudgetNumeric(raw: string): number | null {
  const match = raw.match(/\d+/);
  return match ? Number(match[0]) : null;
}

export function Wizard({
  guardrails,
  businessProfile,
  defaultLanguage,
  initialDraft,
  isGenerating = false,
  progressLabel = null,
  onCancel,
  onStop,
  onGeneratePackage,
}: WizardProps) {
  const todayIso = getLocalIsoDate();
  const defaultEndIso = addDaysLocalIso(todayIso, 42);
  const budgetPresets =
    businessProfile.budgetDefaults?.length
      ? businessProfile.budgetDefaults
      : ['0 SEK (owned channels only)', 'Low capped ad spend', 'Standard ad test'];

  const [quickStart, setQuickStart] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [goal, setGoal] = useState<string>(initialDraft?.goal ?? 'Bookings');
  const [startDate, setStartDate] = useState<string>(initialDraft?.startDate ?? todayIso);
  const [endDate, setEndDate] = useState<string>(initialDraft?.endDate ?? defaultEndIso);
  const [dateWindow, setDateWindow] = useState<string>(
    initialDraft?.dateWindow ?? `${todayIso} to ${defaultEndIso} (6 weeks)`
  );
  const [openNights, setOpenNights] = useState<number>(initialDraft?.openNights ?? 12);
  const [openNightsOrCapacity, setOpenNightsOrCapacity] = useState<string>(
    initialDraft?.openNightsOrCapacity ??
      `Private ${businessProfile.unitCapacityGuests}-guest stay · ${initialDraft?.openNights ?? 12} open nights`
  );
  const [coreOffer, setCoreOffer] = useState<string>(
    initialDraft?.coreOffer ??
      (businessProfile.defaultOffer ||
        businessProfile.offerings.slice(0, 2).join(' + ') ||
        'Private seasonal stay')
  );
  const [priceAnchor, setPriceAnchor] = useState<string>(
    initialDraft?.priceAnchor ??
      (businessProfile.defaultRatePerPersonNightSek > 0
        ? `${businessProfile.defaultRatePerPersonNightSek} SEK per person / night`
        : '')
  );
  const [referencePhoto, setReferencePhoto] = useState<string>(
    initialDraft?.referencePhoto ?? ''
  );

  const [audiences, setAudiences] = useState<string[]>(
    initialDraft?.audiences?.length ? initialDraft.audiences : ["Couples' reset"]
  );
  const [language, setLanguage] = useState<LanguagePref>(
    initialDraft?.language ?? defaultLanguage
  );
  const [channels, setChannels] = useState<string[]>(
    initialDraft?.channels?.length
      ? initialDraft.channels
      : businessProfile.defaultChannels.slice(0, 3)
  );
  const [deliverables, setDeliverables] = useState<CampaignDeliverableKind[]>(
    initialDraft?.deliverables?.length
      ? initialDraft.deliverables
      : ['social', 'email', 'video', 'calendar']
  );
  const [budgetCeiling, setBudgetCeiling] = useState<string>(
    initialDraft?.budgetCeiling ?? budgetPresets[0]
  );
  const [budgetSek, setBudgetSek] = useState<string>(
    initialDraft?.budgetSek !== undefined && initialDraft?.budgetSek !== null
      ? String(initialDraft.budgetSek)
      : '0'
  );
  const [hoursPerWeek, setHoursPerWeek] = useState<string>(
    initialDraft?.hoursPerWeek ?? '3–5 hrs/week'
  );
  const [maxPostsPerWeek, setMaxPostsPerWeek] = useState<number>(
    initialDraft?.maxPostsPerWeek ?? deriveMaxPostsPerWeek(initialDraft?.hoursPerWeek ?? '3–5 hrs/week')
  );
  const [notes, setNotes] = useState<string>(initialDraft?.notes ?? '');

  const applyDraft = (draft: Partial<CampaignIntake>) => {
    if (draft.goal !== undefined) setGoal(draft.goal);
    if (draft.startDate !== undefined) setStartDate(draft.startDate);
    if (draft.endDate !== undefined) setEndDate(draft.endDate);
    if (draft.dateWindow !== undefined) setDateWindow(draft.dateWindow);
    if (draft.openNights !== undefined) setOpenNights(draft.openNights);
    if (draft.openNightsOrCapacity !== undefined)
      setOpenNightsOrCapacity(draft.openNightsOrCapacity);
    if (draft.coreOffer !== undefined) setCoreOffer(draft.coreOffer);
    if (draft.priceAnchor !== undefined) setPriceAnchor(draft.priceAnchor);
    if (draft.referencePhoto !== undefined) setReferencePhoto(draft.referencePhoto);
    if (draft.audiences?.length) setAudiences(draft.audiences);
    if (draft.language !== undefined) setLanguage(draft.language);
    if (draft.channels?.length) setChannels(draft.channels);
    if (draft.deliverables?.length) setDeliverables(draft.deliverables);
    if (draft.budgetCeiling !== undefined) setBudgetCeiling(draft.budgetCeiling);
    if (draft.budgetSek !== undefined) {
      setBudgetSek(draft.budgetSek === null ? '' : String(draft.budgetSek));
    }
    if (draft.hoursPerWeek !== undefined) setHoursPerWeek(draft.hoursPerWeek);
    if (draft.maxPostsPerWeek !== undefined) setMaxPostsPerWeek(draft.maxPostsPerWeek);
    if (draft.notes !== undefined) setNotes(draft.notes);
  };

  useEffect(() => {
    if (!initialDraft) return;
    applyDraft(initialDraft);
  }, [initialDraft]);

  const handleLoadWinterPreset = () => {
    const preset = buildWinterBookingsPreset(businessProfile, language);
    applyDraft(preset);
  };

  const handleDatesChange = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    if (nextStart && nextEnd) {
      setDateWindow(`${nextStart} to ${nextEnd}`);
    }
  };

  const handleOpenNightsChange = (val: number) => {
    const clamped = Math.max(1, Math.min(365, val || 1));
    setOpenNights(clamped);
    setOpenNightsOrCapacity(
      `${clamped} open nights · private ${businessProfile.unitCapacityGuests}-guest stays`
    );
  };

  const toggleStr = (list: string[], setList: (v: string[]) => void, item: string) => {
    setList(list.includes(item) ? list.filter((i) => i !== item) : [...list, item]);
  };

  const toggleDeliverable = (kind: CampaignDeliverableKind) => {
    setDeliverables((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]
    );
  };

  const dateRangeValid = !startDate || !endDate || endDate >= startDate;
  const canNextStep1 =
    Boolean(goal) &&
    Boolean(dateWindow.trim()) &&
    Boolean(coreOffer.trim()) &&
    dateRangeValid;
  const canNextStep2 =
    audiences.length > 0 && channels.length > 0 && deliverables.length > 0 && maxPostsPerWeek >= 1;

  const buildIntake = (): CampaignIntake => {
    const parsedBudget = budgetSek.trim() === '' ? null : Number(budgetSek);
    let nextSpecs = initialDraft?.specs?.length
      ? initialDraft.specs
          .filter(
            (s) =>
              s.kind !== 'image_prompts' &&
              s.enabled &&
              deliverables.includes(s.kind)
          )
          .map((s) => ({
            ...s,
            ...(s.formats ? { formats: [...s.formats] } : {}),
          }))
      : undefined;

    if (nextSpecs) {
      for (const kind of deliverables) {
        if (!nextSpecs.some((s) => s.kind === kind)) {
          nextSpecs.push({
            id: `spec-${kind}-wizard`,
            kind,
            enabled: true,
          });
        }
      }
      if (nextSpecs.length === 0) {
        nextSpecs = undefined;
      }
    }

    return {
      goal,
      audiences,
      language,
      channels,
      deliverables,
      ...(nextSpecs ? { specs: nextSpecs } : {}),
      dateWindow: dateWindow.trim() || `${startDate} to ${endDate}`,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      maxPostsPerWeek: Math.max(1, Math.min(14, maxPostsPerWeek || 2)),
      budgetSek: Number.isFinite(parsedBudget) ? parsedBudget : null,
      openNights,
      openNightsOrCapacity:
        openNightsOrCapacity.trim() || `${openNights} open nights`,
      coreOffer: coreOffer.trim(),
      priceAnchor: priceAnchor.trim() || undefined,
      budgetCeiling:
        budgetCeiling.trim() ||
        (parsedBudget !== null ? `${parsedBudget} SEK` : '0 SEK (owned channels only)'),
      hoursPerWeek: hoursPerWeek.trim() || '3–5 hrs/week',
      referencePhoto: referencePhoto.trim() || undefined,
      notes: notes.trim() || undefined,
    };
  };

  const fieldCls =
    'w-full min-h-[42px] px-3.5 py-2 text-sm rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none';

  return (
    <div
      className="fixed inset-0 z-40 bg-[rgba(24,24,23,0.45)] backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isGenerating) onCancel();
      }}
    >
      <div className="w-full max-w-[780px] max-h-[92dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-[var(--bg)] border border-[var(--border)] shadow-[var(--shadow-md)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
              Campaign Package Builder
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {quickStart ? (
                <span>Quick Start (2 questions) · Brand DNA &amp; Honesty Rules active</span>
              ) : (
                <>
                  Step <span className="font-mono-tabular">{step}</span> of 3 · Checked against your
                  Brand DNA &amp; Honesty Rules
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {!quickStart && (
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {[1, 2, 3].map((dot) => (
                  <span
                    key={dot}
                    className={`h-2 w-2 rounded-full transition-colors ${
                      dot <= step ? 'bg-[var(--tangerine)]' : 'bg-[var(--border-strong)]'
                    }`}
                  />
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={isGenerating}
              onClick={onCancel}
              aria-label="Close Campaign Builder"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Quick-Start vs Full Builder switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setQuickStart(true)}
                className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full transition-all ${
                  quickStart
                    ? 'bg-[var(--lime)] text-[#181817] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Quick Start (2 questions)
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setQuickStart(false)}
                className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-full transition-all ${
                  !quickStart
                    ? 'bg-[var(--lime)] text-[#181817] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Full 3-step builder
              </button>
            </div>

            <button
              type="button"
              disabled={isGenerating}
              onClick={handleLoadWinterPreset}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] shrink-0 disabled:opacity-40"
            >
              <Snowflake className="w-3.5 h-3.5 text-[var(--tangerine)]" />
              <span>Load Winter Preset</span>
            </button>
          </div>

          {quickStart ? (
            <div className="space-y-4">
              <div className="p-4 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
                <div className="text-xs font-semibold text-[var(--text)]">
                  1. When do you want bookings, and how many nights are open?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      min={todayIso}
                      onChange={(e) => handleDatesChange(e.target.value, endDate)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate || todayIso}
                      onChange={(e) => handleDatesChange(startDate, e.target.value)}
                      className={fieldCls}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                      Open Nights
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={openNights}
                      onChange={(e) => handleOpenNightsChange(Number(e.target.value))}
                      className={fieldCls}
                    />
                  </div>
                </div>
                {!dateRangeValid && (
                  <p className="text-xs text-[var(--danger)]">
                    End date must be on or after start date.
                  </p>
                )}
              </div>

              <div className="p-4 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
                <div className="text-xs font-semibold text-[var(--text)]">
                  2. What is your ad budget and weekly posting capacity?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                      Budget (SEK, blank = unspecified)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={budgetSek}
                      onChange={(e) => {
                        setBudgetSek(e.target.value);
                        const v = e.target.value.trim();
                        setBudgetCeiling(
                          v === ''
                            ? 'Unspecified'
                            : Number(v) === 0
                              ? '0 SEK (owned channels only)'
                              : `${v} SEK max ad spend`
                        );
                      }}
                      className={fieldCls}
                    />
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {budgetPresets.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setBudgetCeiling(b);
                            const n = parseBudgetNumeric(b);
                            setBudgetSek(n === null ? '' : String(n));
                          }}
                          className="text-[11px] px-2.5 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                      Max Posts / Week
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={maxPostsPerWeek}
                      onChange={(e) =>
                        setMaxPostsPerWeek(Math.max(1, Math.min(14, Number(e.target.value) || 1)))
                      }
                      className={fieldCls}
                    />
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {HOURS_PRESETS.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => {
                            setHoursPerWeek(h);
                            setMaxPostsPerWeek(deriveMaxPostsPerWeek(h));
                          }}
                          className="text-[11px] px-2.5 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-[16px] bg-[var(--sand)] dark:bg-[#1C1C1A] border border-[var(--border)] text-xs space-y-1 text-[#181817] dark:text-[#F4EFE4]">
                <div>
                  <strong>Offer:</strong> {coreOffer}
                </div>
                <div className="opacity-80">
                  <strong>Defaults:</strong> {channels.join(', ')} ·{' '}
                  {deliverables.map((d) => DELIVERABLE_TITLES[d]).join(', ')}
                </div>
              </div>

              {isGenerating && progressLabel && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)]">
                  <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--text)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--tangerine)] shrink-0" />
                    <span>{progressLabel}</span>
                  </div>
                  {onStop && (
                    <button
                      type="button"
                      onClick={onStop}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--tangerine)] text-[#181817]"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2">
                      Primary Goal
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">
                      {GOALS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGoal(g)}
                          className={`min-h-[38px] px-3 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                            goal === g
                              ? 'bg-[var(--lime)] text-[#181817] shadow-sm'
                              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Start Date
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        min={todayIso}
                        onChange={(e) => handleDatesChange(e.target.value, endDate)}
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        End Date
                      </label>
                      <input
                        type="date"
                        value={endDate}
                        min={startDate || todayIso}
                        onChange={(e) => handleDatesChange(startDate, e.target.value)}
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Open Nights
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={openNights}
                        onChange={(e) => handleOpenNightsChange(Number(e.target.value))}
                        className={fieldCls}
                      />
                    </div>
                  </div>
                  {!dateRangeValid && (
                    <p className="text-xs text-[var(--danger)]">
                      End date must be on or after start date.
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Date Window Label
                      </label>
                      <input
                        type="text"
                        value={dateWindow}
                        onChange={(e) => setDateWindow(e.target.value)}
                        placeholder={`${todayIso} to ${defaultEndIso}`}
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Capacity Description
                      </label>
                      <input
                        type="text"
                        value={openNightsOrCapacity}
                        onChange={(e) => setOpenNightsOrCapacity(e.target.value)}
                        placeholder={`e.g. ${openNights} open nights · ${businessProfile.unitCapacityGuests} guests max`}
                        className={fieldCls}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Core Offer
                    </label>
                    <input
                      type="text"
                      value={coreOffer}
                      onChange={(e) => setCoreOffer(e.target.value)}
                      placeholder={businessProfile.defaultOffer || 'Core stay or experience offer'}
                      className={fieldCls}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Price / Anchor (optional — blank omits prices)
                      </label>
                      <input
                        type="text"
                        value={priceAnchor}
                        onChange={(e) => setPriceAnchor(e.target.value)}
                        placeholder={
                          businessProfile.defaultRatePerPersonNightSek > 0
                            ? `${businessProfile.defaultRatePerPersonNightSek} SEK per person / night`
                            : 'Leave blank to omit prices'
                        }
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Confirmed Reference Photo (optional)
                      </label>
                      <input
                        type="text"
                        value={referencePhoto}
                        onChange={(e) => setReferencePhoto(e.target.value)}
                        placeholder="Blank = atmosphere-only shots (no invented structures)"
                        className={fieldCls}
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Budget Ceiling (SEK)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={0}
                          value={budgetSek}
                          placeholder="0"
                          onChange={(e) => {
                            setBudgetSek(e.target.value);
                            const v = e.target.value.trim();
                            setBudgetCeiling(
                              v === ''
                                ? 'Unspecified'
                                : Number(v) === 0
                                  ? '0 SEK (owned channels only)'
                                  : `${v} SEK max ad spend`
                            );
                          }}
                          className="w-28 min-h-[42px] px-3 py-2 text-sm rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={budgetCeiling}
                          onChange={(e) => setBudgetCeiling(e.target.value)}
                          className={fieldCls}
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {budgetPresets.map((b) => (
                          <button
                            key={b}
                            type="button"
                            onClick={() => {
                              setBudgetCeiling(b);
                              const n = parseBudgetNumeric(b);
                              setBudgetSek(n === null ? '' : String(n));
                            }}
                            className="text-[11px] px-2.5 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                        Owner Capacity &amp; Max Posts / Week
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={hoursPerWeek}
                          onChange={(e) => setHoursPerWeek(e.target.value)}
                          className={fieldCls}
                        />
                        <input
                          type="number"
                          min={1}
                          max={14}
                          value={maxPostsPerWeek}
                          title="Max posts per ISO week"
                          onChange={(e) =>
                            setMaxPostsPerWeek(
                              Math.max(1, Math.min(14, Number(e.target.value) || 1))
                            )
                          }
                          className="w-20 min-h-[42px] px-3 py-2 text-sm rounded-[14px] bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {HOURS_PRESETS.map((h) => (
                          <button
                            key={h}
                            type="button"
                            onClick={() => {
                              setHoursPerWeek(h);
                              setMaxPostsPerWeek(deriveMaxPostsPerWeek(h));
                            }}
                            className="text-[11px] px-2.5 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            {h} ({deriveMaxPostsPerWeek(h)}/wk)
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2">
                      Language
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)]">
                      {LANGUAGES.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setLanguage(l.id)}
                          className={`min-h-[38px] px-3 py-1 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                            language === l.id
                              ? 'bg-[var(--lime)] text-[#181817] shadow-sm'
                              : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2">
                      Channels
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {CHANNELS.map((ch) => {
                        const active = channels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => toggleStr(channels, setChannels, ch)}
                            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-full border transition-all ${
                              active
                                ? 'bg-[var(--lime)] border-transparent text-[#181817]'
                                : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2">
                      Included in Your Campaign Package
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {DELIVERABLES.map((kind) => {
                        const active = deliverables.includes(kind);
                        return (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => toggleDeliverable(kind)}
                            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-full border transition-all ${
                              active
                                ? 'bg-[var(--lime)] border-transparent text-[#181817]'
                                : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {DELIVERABLE_TITLES[kind]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2">
                      Audience Occasions
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {AUDIENCES.map((a) => {
                        const active = audiences.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleStr(audiences, setAudiences, a)}
                            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-full border transition-all ${
                              active
                                ? 'bg-[var(--lime)] border-transparent text-[#181817]'
                                : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {a}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Extra Operational Notes (optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Past-guest email list size, seasonal focus, booking link"
                      className={fieldCls}
                    />
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-3">
                  <div className="p-4 rounded-[18px] bg-[var(--surface-muted)] border border-[var(--border)] text-xs space-y-1.5">
                    <div className="font-semibold text-[var(--text)] text-sm">
                      {goal} · {dateWindow}
                    </div>
                    <p className="text-[var(--text-muted)]">
                      <strong>Offer:</strong> {coreOffer}
                    </p>
                    <p className="text-[var(--text-muted)]">
                      <strong>Capacity &amp; Anchor:</strong> {openNightsOrCapacity}
                      {priceAnchor.trim()
                        ? ` · ${priceAnchor.trim()}`
                        : ' · No promotional pricing'}
                    </p>
                    <p className="text-[var(--text-muted)]">
                      <strong>Budget &amp; Cadence:</strong> {budgetCeiling} · {hoursPerWeek} · max{' '}
                      {maxPostsPerWeek}/week
                    </p>
                    <p className="text-[var(--text-muted)]">
                      <strong>Channels:</strong> {channels.join(', ')}
                    </p>
                    <p className="text-[var(--text-muted)]">
                      <strong>Deliverables:</strong>{' '}
                      {deliverables.map((d) => DELIVERABLE_TITLES[d]).join(', ')}
                    </p>
                    <p className="text-[var(--text-muted)]">
                      <strong>Visual mode:</strong>{' '}
                      {referencePhoto.trim()
                        ? `Confirmed reference: ${referencePhoto.trim()}`
                        : 'Atmosphere-only (no cabins/structures allowed)'}
                    </p>
                  </div>

                  <div className="p-4 rounded-[18px] bg-[var(--sand)] dark:bg-[#1C1C1A] border border-[var(--border)] text-xs space-y-1.5 text-[#181817] dark:text-[#F4EFE4]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Lock className="w-3.5 h-3.5 text-[var(--tangerine)]" />
                      <span>Brand Honesty Guardrails (Checked Automatically)</span>
                    </div>
                    <p className="leading-relaxed opacity-85">{guardrails.honestyRule}</p>
                    <p className="opacity-70">
                      Every item in your package is checked against your honesty rules so no invented
                      buildings, weather guarantees, or unapproved discounts slip into your copy.
                    </p>
                  </div>

                  {isGenerating && progressLabel && (
                    <div className="flex items-center justify-between gap-3 p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)]">
                      <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--text)]">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--tangerine)] shrink-0" />
                        <span>{progressLabel}</span>
                      </div>
                      {onStop && (
                        <button
                          type="button"
                          onClick={onStop}
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full bg-[var(--tangerine)] text-[#181817]"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={isGenerating}
            onClick={
              quickStart || step === 1 ? onCancel : () => setStep((s) => (s === 3 ? 2 : 1))
            }
            className="min-h-[42px] px-4 py-2 text-sm font-medium rounded-full border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-40"
          >
            {quickStart || step === 1 ? 'Cancel' : 'Back'}
          </button>

          {!quickStart && step < 3 ? (
            <button
              type="button"
              disabled={(step === 1 && !canNextStep1) || (step === 2 && !canNextStep2)}
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="min-h-[42px] px-5 py-2 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-40"
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              disabled={isGenerating || !dateRangeValid}
              onClick={() => onGeneratePackage(buildIntake())}
              className="min-h-[42px] px-5 py-2 text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-50"
            >
              {isGenerating ? 'Building Package…' : 'Build Campaign Package'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}