import { STRINGS } from '../i18n/strings';
import type {
  AdFormatId,
  BusinessProfile,
  CampaignDeliverableKind,
  CampaignIntake,
  CampaignPackage,
  CampaignPlan,
  DeliverableSpec,
  EmailAudience,
  LanguagePref,
} from '../types';
import { addDaysLocalIso, getLocalIsoDate, nowIso } from '../utils/dates';
import { generateId } from '../utils/id';
import { deriveMaxPostsPerWeek } from './schemas';

export const ALL_AD_FORMATS: AdFormatId[] = [
  'tiktok_9x16',
  'ig_feed_4x5',
  'ig_square_1x1',
  'ig_story_9x16',
  'fb_feed_4x5',
  'fb_link_1_91x1',
];

export const DEFAULT_AD_FORMATS: AdFormatId[] = [
  'tiktok_9x16',
  'ig_feed_4x5',
  'ig_story_9x16',
  'fb_link_1_91x1',
];

export const ALL_EMAIL_AUDIENCES: EmailAudience[] = [
  'past_guests',
  'warm_inquiries',
  'b2b_partners',
  'opted_in_list',
];

export function formatAdFormatLabel(format: AdFormatId): string {
  return STRINGS.plan.formats[format] ?? format;
}

export function formatEmailAudienceLabel(audience: EmailAudience): string {
  return STRINGS.plan.audiences[audience] ?? audience;
}

export function getSpecDisplayTitle(spec: DeliverableSpec): string {
  if (spec.kind === 'email') {
    const aud = spec.audience ? formatEmailAudienceLabel(spec.audience) : undefined;
    return aud ? `${STRINGS.plan.specTitles.email}: ${aud}` : STRINGS.plan.specTitles.email;
  }
  if (spec.kind === 'ad') {
    const count = spec.count ?? 4;
    return `${count} ${STRINGS.plan.specTitles.ad.toLowerCase()}`;
  }
  if (spec.kind === 'video') {
    const count = spec.count ?? 3;
    return `${STRINGS.plan.specTitles.video} (${count} shots)`;
  }
  return STRINGS.plan.specTitles[spec.kind] ?? spec.kind;
}

export function buildDefaultWinterPlan(
  businessProfile: BusinessProfile,
  today?: string,
  options?: {
    title?: string;
    summary?: string;
    days?: number;
  }
): CampaignPlan {
  const startDate = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : getLocalIsoDate();
  const endDate = addDaysLocalIso(startDate, options?.days ?? 42);
  const timezone = businessProfile.timezone || 'Europe/Stockholm';
  const defaultOffer =
    businessProfile.defaultOffer ||
    businessProfile.offerings.slice(0, 2).join(' & ') ||
    businessProfile.accommodation;

  return {
    id: generateId(),
    title: options?.title || 'Winter bookings',
    summary:
      options?.summary ||
      `A focused 6-week direct-booking campaign for ${businessProfile.businessName} featuring "${defaultOffer}" — leading with a landing page, bilingual ads, and targeted email outreach before optional social/video clips.`,
    specs: [
      {
        id: 'spec-landing-1',
        kind: 'landing',
        enabled: true,
        count: 1,
      },
      {
        id: 'spec-ad-1',
        kind: 'ad',
        enabled: true,
        count: 4,
        formats: [...DEFAULT_AD_FORMATS],
      },
      {
        id: 'spec-email-past-guests',
        kind: 'email',
        enabled: true,
        audience: 'past_guests',
      },
      {
        id: 'spec-email-b2b',
        kind: 'email',
        enabled: true,
        audience: 'b2b_partners',
      },
      {
        id: 'spec-calendar-1',
        kind: 'calendar',
        enabled: true,
        count: 1,
      },
      {
        id: 'spec-video-1',
        kind: 'video',
        enabled: false,
        count: 3,
      },
    ],
    publishWindow: {
      startDate,
      endDate,
      timezone,
    },
    status: 'proposed',
    createdAt: nowIso(),
  };
}

export type PlanEditCommand =
  | { type: 'toggle_spec'; specId?: string; kind?: DeliverableSpec['kind']; enabled: boolean }
  | { type: 'set_count'; specId?: string; kind?: DeliverableSpec['kind']; count: number }
  | { type: 'toggle_format'; specId?: string; format: AdFormatId; enabled?: boolean }
  | { type: 'set_formats'; specId?: string; formats: AdFormatId[] }
  | { type: 'set_audience'; specId: string; audience: EmailAudience }
  | { type: 'set_note'; specId: string; note: string }
  | { type: 'set_window'; startDate: string; endDate: string }
  | { type: 'add_spec'; spec: Omit<DeliverableSpec, 'id'> };

function clampCountForKind(kind: DeliverableSpec['kind'], count: number): number {
  const rounded = Math.round(count);
  if (kind === 'ad') return Math.max(1, Math.min(6, rounded));
  if (kind === 'video') return Math.max(1, Math.min(8, rounded));
  return Math.max(1, Math.min(10, rounded));
}

export function applyPlanEdit(plan: CampaignPlan, command: PlanEditCommand): CampaignPlan {
  const specs = plan.specs.map((s) => ({
    ...s,
    ...(s.formats ? { formats: [...s.formats] } : {}),
  }));

  switch (command.type) {
    case 'toggle_spec': {
      let matched = false;
      const nextSpecs = specs.map((s) => {
        const hit =
          (command.specId && s.id === command.specId) ||
          (!command.specId && command.kind && s.kind === command.kind);
        if (!hit) return s;
        matched = true;
        return { ...s, enabled: command.enabled };
      });
      if (!matched && command.kind && command.enabled) {
        nextSpecs.push({
          id: `spec-${command.kind}-${generateId().slice(0, 8)}`,
          kind: command.kind,
          enabled: true,
          ...(command.kind === 'ad' ? { count: 4, formats: [...DEFAULT_AD_FORMATS] } : {}),
          ...(command.kind === 'video' ? { count: 3 } : {}),
          ...(command.kind === 'email' ? { audience: 'past_guests' as EmailAudience } : {}),
        });
      }
      return { ...plan, specs: nextSpecs };
    }

    case 'set_count': {
      let matched = false;
      const nextSpecs = specs.map((s) => {
        const hit =
          (command.specId && s.id === command.specId) ||
          (!command.specId && command.kind && s.kind === command.kind);
        if (!hit) return s;
        matched = true;
        return {
          ...s,
          enabled: true,
          count: clampCountForKind(s.kind, command.count),
        };
      });
      if (!matched && command.kind) {
        nextSpecs.push({
          id: `spec-${command.kind}-${generateId().slice(0, 8)}`,
          kind: command.kind,
          enabled: true,
          count: clampCountForKind(command.kind, command.count),
          ...(command.kind === 'ad' ? { formats: [...DEFAULT_AD_FORMATS] } : {}),
        });
      }
      return { ...plan, specs: nextSpecs };
    }

    case 'toggle_format': {
      const nextSpecs = specs.map((s) => {
        const hit = command.specId ? s.id === command.specId : s.kind === 'ad';
        if (!hit) return s;
        const current = new Set<AdFormatId>(s.formats ?? DEFAULT_AD_FORMATS);
        const shouldEnable = command.enabled ?? !current.has(command.format);
        if (shouldEnable) {
          current.add(command.format);
        } else if (current.size > 1) {
          current.delete(command.format);
        }
        return {
          ...s,
          formats: ALL_AD_FORMATS.filter((f) => current.has(f)),
        };
      });
      return { ...plan, specs: nextSpecs };
    }

    case 'set_formats': {
      const nextSpecs = specs.map((s) => {
        const hit = command.specId ? s.id === command.specId : s.kind === 'ad';
        if (!hit) return s;
        const deduped = ALL_AD_FORMATS.filter((f) => command.formats.includes(f));
        return {
          ...s,
          formats: deduped.length > 0 ? deduped : [...DEFAULT_AD_FORMATS],
        };
      });
      return { ...plan, specs: nextSpecs };
    }

    case 'set_audience': {
      const nextSpecs = specs.map((s) =>
        s.id === command.specId ? { ...s, audience: command.audience } : s
      );
      return { ...plan, specs: nextSpecs };
    }

    case 'set_note': {
      const trimmed = command.note.trim().slice(0, 300);
      const nextSpecs = specs.map((s) =>
        s.id === command.specId ? { ...s, note: trimmed || undefined } : s
      );
      return { ...plan, specs: nextSpecs };
    }

    case 'set_window': {
      return {
        ...plan,
        publishWindow: {
          ...plan.publishWindow,
          startDate: command.startDate,
          endDate: command.endDate,
        },
      };
    }

    case 'add_spec': {
      return {
        ...plan,
        specs: [
          ...specs,
          {
            id: `spec-${command.spec.kind}-${generateId().slice(0, 8)}`,
            ...command.spec,
          },
        ],
      };
    }
  }
}

export function planToIntake(
  plan: CampaignPlan,
  businessProfile: BusinessProfile,
  language: LanguagePref = 'bilingual',
  overrides?: Partial<CampaignIntake>
): CampaignIntake {
  const enabledSpecs = plan.specs.filter((s) => s.enabled);
  const derivedDeliverables: CampaignDeliverableKind[] = [];
  for (const s of enabledSpecs) {
    if (!derivedDeliverables.includes(s.kind)) {
      derivedDeliverables.push(s.kind);
    }
  }

  const derivedChannels = new Set<string>();
  for (const s of enabledSpecs) {
    if (s.kind === 'email') derivedChannels.add('Email');
    if (s.kind === 'landing') derivedChannels.add('Website');
    if (s.kind === 'social') derivedChannels.add('Instagram');
    if (s.kind === 'ad') {
      const fmts = s.formats ?? [];
      if (fmts.some((f) => f.startsWith('ig_'))) derivedChannels.add('Instagram');
      if (fmts.some((f) => f.startsWith('fb_'))) derivedChannels.add('Facebook');
      if (fmts.some((f) => f.startsWith('tiktok_'))) derivedChannels.add('Instagram');
      if (fmts.length === 0) derivedChannels.add('Instagram');
    }
  }
  for (const ch of overrides?.channels ?? businessProfile.defaultChannels) {
    if (ch) derivedChannels.add(ch);
  }
  if (derivedChannels.size === 0) {
    derivedChannels.add('Email');
    derivedChannels.add('Instagram');
  }

  const derivedAudiences = new Set<string>(overrides?.audiences ?? ["Couples' reset"]);
  for (const s of enabledSpecs) {
    if (s.kind === 'email' && s.audience) {
      derivedAudiences.add(formatEmailAudienceLabel(s.audience));
    }
  }

  const hoursPerWeek = overrides?.hoursPerWeek ?? '3–5 hrs/week';
  const rate = businessProfile.defaultRatePerPersonNightSek;
  const openNights = overrides?.openNights ?? 12;

  return {
    goal: overrides?.goal ?? 'Bookings',
    audiences: Array.from(derivedAudiences),
    language: overrides?.language ?? language,
    channels: Array.from(derivedChannels),
    deliverables: derivedDeliverables,
    specs: enabledSpecs.map((s) => ({
      ...s,
      ...(s.formats ? { formats: [...s.formats] } : {}),
    })),
    dateWindow:
      overrides?.dateWindow ??
      `${plan.publishWindow.startDate} to ${plan.publishWindow.endDate} (6 weeks)`,
    startDate: plan.publishWindow.startDate,
    endDate: plan.publishWindow.endDate,
    maxPostsPerWeek: overrides?.maxPostsPerWeek ?? deriveMaxPostsPerWeek(hoursPerWeek),
    budgetSek: overrides?.budgetSek !== undefined ? overrides.budgetSek : 0,
    openNights,
    openNightsOrCapacity:
      overrides?.openNightsOrCapacity ??
      `${openNights} open nights · private ${businessProfile.unitCapacityGuests}-guest stays`,
    coreOffer:
      overrides?.coreOffer ||
      businessProfile.defaultOffer ||
      businessProfile.offerings.slice(0, 2).join(' + ') ||
      'Private seasonal stay',
    priceAnchor:
      overrides?.priceAnchor ??
      (rate > 0 ? `${rate} SEK per person / night` : undefined),
    budgetCeiling:
      overrides?.budgetCeiling ??
      businessProfile.budgetDefaults?.[0] ??
      '0 SEK (owned channels only)',
    hoursPerWeek,
    referencePhoto: overrides?.referencePhoto,
    notes: overrides?.notes,
  };
}

export function buildDraftPackageFromPlan(
  plan: CampaignPlan,
  businessProfile: BusinessProfile,
  sourceChatId?: string,
  language: LanguagePref = 'bilingual',
  intakeOverrides?: Partial<CampaignIntake>,
  lineage?: {
    parentPackageId?: string;
    revisionOf?: number;
    relation?: 'revision' | 'new_related';
  }
): CampaignPackage {
  const ts = nowIso();
  const intake = planToIntake(plan, businessProfile, language, intakeOverrides);
  return {
    id: plan.id,
    name: `${plan.title} — ${intake.coreOffer.slice(0, 44)}`,
    status: 'draft',
    intake,
    plan,
    strategy: {
      headline: plan.title,
      positioning: plan.summary,
      rankedChannels: [],
      phases: [],
      assumptions: [],
      risks: [],
      stopSpendThreshold: intake.budgetCeiling,
    },
    checklist: [],
    deliverables: [],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    ...(sourceChatId ? { sourceChatId } : {}),
    ...(lineage?.parentPackageId ? { parentPackageId: lineage.parentPackageId } : {}),
    ...(lineage?.revisionOf ? { revisionOf: lineage.revisionOf } : {}),
    ...(lineage?.relation ? { relation: lineage.relation } : {}),
    createdAt: plan.createdAt || ts,
    updatedAt: ts,
  };
}
