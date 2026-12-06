import { STRINGS } from '../i18n/strings';
import { detectCampaignIntent, type CampaignRouteSuggestion } from '../orchestration/router';
import type {
  BusinessProfile,
  CampaignDeliverable,
  CampaignDeliverableKind,
  CampaignPackage,
  EmailAudience,
} from '../types';

export type EditTargetResolution =
  | {
      type: 'match';
      deliverable: CampaignDeliverable;
      instruction: string;
    }
  | {
      type: 'ambiguous';
      kind: CampaignDeliverableKind;
      candidates: CampaignDeliverable[];
      clarifyMessage: string;
    }
  | {
      type: 'none';
      kind?: CampaignDeliverableKind;
    };

export type FollowUpIntent =
  | {
      type: 'edit_part';
      resolution: EditTargetResolution;
    }
  | {
      type: 'continue_campaign';
      additionNote: string;
    }
  | {
      type: 'new_campaign';
      reuseFromPackage?: CampaignPackage;
      routeSuggestion: CampaignRouteSuggestion;
    };

const KIND_PATTERNS: Array<{ kind: CampaignDeliverableKind; pattern: RegExp }> = [
  {
    kind: 'image_prompts',
    pattern: /\b(image\s+prompts?|bildprompts?|bildbeskrivningar?)\b/i,
  },
  {
    kind: 'email',
    pattern: /\b(e-?mails?|mejl(?:et|en)?|nyhetsbrev(?:et|en)?|utskick(?:et|en)?)\b/i,
  },
  {
    kind: 'ad',
    pattern: /\b(ads?|ad\s+variants?|annons(?:er|erna|en)?)\b/i,
  },
  {
    kind: 'social',
    pattern: /\b(social(?:\s+posts?)?|posts?|captions?|inlägg(?:et|en)?)\b/i,
  },
  {
    kind: 'landing',
    pattern: /\b(landing(?:\s+page)?|landningssida(?:n)?|wordpress(?:\s+page)?)\b/i,
  },
  {
    kind: 'calendar',
    pattern: /\b(calendar|schedule|kalender(?:n)?|schema(?:t)?)\b/i,
  },
  {
    kind: 'video',
    pattern: /\b(videos?|shots?|videoprompts?|film(?:en)?)\b/i,
  },
  {
    kind: 'research',
    pattern: /\b(research|market\s+brief|marknadsanalys(?:en)?|analys(?:en)?)\b/i,
  },
];

const AUDIENCE_PATTERNS: Array<{ audience: EmailAudience; pattern: RegExp }> = [
  {
    audience: 'past_guests',
    pattern: /\b(past\s+guests?|previous\s+guests?|tidigare\s+gäster)\b/i,
  },
  {
    audience: 'warm_inquiries',
    pattern: /\b(warm\s+inquir(?:y|ies)|inquir(?:y|ies)|förfrågningar)\b/i,
  },
  {
    audience: 'b2b_partners',
    pattern: /\b(b2b|partners?|outreach|företag)\b/i,
  },
  {
    audience: 'opted_in_list',
    pattern: /\b(opted[- ]in|newsletter\s+list|nyhetsbrevslista)\b/i,
  },
];

const ORDINAL_WORDS: Array<{ index: number; pattern: RegExp }> = [
  { index: 1, pattern: /\b(first|första|1st|1:a)\b/i },
  { index: 2, pattern: /\b(second|andra|2nd|2:a)\b/i },
  { index: 3, pattern: /\b(third|tredje|3rd|3:e)\b/i },
  { index: 4, pattern: /\b(fourth|fjärde|4th|4:e)\b/i },
  { index: 5, pattern: /\b(fifth|femte|5th|5:e)\b/i },
];

function extractTargetIndex(query: string, matchedKindPattern?: RegExp): number | null {
  if (matchedKindPattern) {
    const src = matchedKindPattern.source;
    const afterKind = new RegExp(`(?:${src})\\s*(?:#|nr\\.?|no\\.?)?\\s*(?<idx>\\d+)\\b`, 'i').exec(query);
    if (afterKind?.groups?.idx) {
      const n = Number(afterKind.groups.idx);
      if (Number.isInteger(n) && n >= 1) return n;
    }
    const beforeKind = new RegExp(`\\b(?<idx>\\d+)(?:st|nd|rd|th|:a|:e)?\\s+(?:${src})`, 'i').exec(query);
    if (beforeKind?.groups?.idx) {
      const n = Number(beforeKind.groups.idx);
      if (Number.isInteger(n) && n >= 1) return n;
    }
  }

  for (const ord of ORDINAL_WORDS) {
    if (ord.pattern.test(query)) return ord.index;
  }

  const standaloneNum = /\b(?:nr\.?|no\.?|#)?\s*(?<idx>\d+)\b/i.exec(query);
  if (standaloneNum?.groups?.idx) {
    const n = Number(standaloneNum.groups.idx);
    if (Number.isInteger(n) && n >= 1) return n;
  }
  return null;
}

export function resolveEditTarget(
  query: string,
  deliverables: CampaignDeliverable[]
): EditTargetResolution {
  const readyDeliverables = deliverables.filter(
    (d) => d.step !== 'pending' && d.step !== 'running' && d.step !== 'failed'
  );
  if (readyDeliverables.length === 0) {
    return { type: 'none' };
  }

  const trimmed = query.trim();
  const matchedKinds = KIND_PATTERNS.filter((entry) => entry.pattern.test(trimmed));

  // If user mentioned multiple kinds (e.g. unclear) or single kind
  if (matchedKinds.length > 0) {
    const primaryKindEntry = matchedKinds[0];
    const kindCandidates = readyDeliverables.filter((d) => d.kind === primaryKindEntry.kind);
    if (kindCandidates.length === 0) {
      return { type: 'none', kind: primaryKindEntry.kind };
    }

    if (kindCandidates.length === 1) {
      return {
        type: 'match',
        deliverable: kindCandidates[0],
        instruction: trimmed,
      };
    }

    // Multiple deliverables of the same kind (e.g. 2 email deliverables)
    for (const audEntry of AUDIENCE_PATTERNS) {
      if (audEntry.pattern.test(trimmed)) {
        const audienceMatches = kindCandidates.filter(
          (d) =>
            d.audience === audEntry.audience ||
            (d.structured as { audience?: string } | null)?.audience === audEntry.audience
        );
        if (audienceMatches.length === 1) {
          return {
            type: 'match',
            deliverable: audienceMatches[0],
            instruction: trimmed,
          };
        }
      }
    }

    const index = extractTargetIndex(trimmed, primaryKindEntry.pattern);
    if (index !== null && index >= 1 && index <= kindCandidates.length) {
      return {
        type: 'match',
        deliverable: kindCandidates[index - 1],
        instruction: trimmed,
      };
    }

    const listText = kindCandidates
      .map((d, i) => `${i + 1}. **${d.title}**${d.audience ? ` (${d.audience})` : ''}`)
      .join('\n');

    return {
      type: 'ambiguous',
      kind: primaryKindEntry.kind,
      candidates: kindCandidates,
      clarifyMessage: `${STRINGS.followUp.ambiguousTargetPrefix}\n\n${listText}`,
    };
  }

  // Fallback: direct deliverable title substring match
  const lower = trimmed.toLowerCase();
  const titleMatches = readyDeliverables.filter((d) =>
    lower.includes(d.title.toLowerCase())
  );
  if (titleMatches.length === 1) {
    return {
      type: 'match',
      deliverable: titleMatches[0],
      instruction: trimmed,
    };
  }

  return { type: 'none' };
}

function findReferencedPackage(
  query: string,
  allPackages: CampaignPackage[],
  activePackage: CampaignPackage | null
): CampaignPackage | undefined {
  const fromClause =
    /\b(?:from|från)\s+(?:campaign\s+|package\s+)?["“]?([^"”\n.,;!?]+)["”]?/i.exec(query);
  if (fromClause) {
    const rawTarget = fromClause[1].trim().toLowerCase();
    if (/^(this|current|active|denna|nuvarande|senaste|previous|last)/.test(rawTarget)) {
      return activePackage ?? allPackages[0];
    }
    const matched = allPackages.find(
      (p) =>
        p.name.toLowerCase().includes(rawTarget) ||
        p.plan?.title.toLowerCase().includes(rawTarget)
    );
    if (matched) return matched;
  }

  return allPackages.find(
    (p) => p.name.length >= 4 && query.toLowerCase().includes(p.name.toLowerCase())
  );
}

const EDIT_ACTION_PATTERN =
  /\b(make|change|update|edit|revise|rewrite|shorten|lengthen|tweak|adjust|polish|tighten|fix|swap|replace|improve|cut|trim|gör|ändra|uppdatera|redigera|skriv\s+om|korta(?:\s+ner)?|justera|byt|förbättra)\b/i;

const CONTINUE_CAMPAIGN_PATTERN =
  /\b(continue\s+(?:this\s+|the\s+)?campaign|extend\s+(?:this\s+|the\s+)?campaign|extend\s+(?:into|through|to)\s+(?:january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december)|fortsätt\s+kampanjen|förläng\s+kampanjen|ny\s+version\s+av\s+kampanjen)\b/i;

const NEW_CAMPAIGN_PATTERN =
  /\b(new\s+campaign|start\s+(?:a\s+)?new\s+campaign|create\s+(?:a\s+)?new\s+campaign|ny\s+kampanj|starta\s+en\s+ny\s+kampanj|reuse\s+(?:the\s+)?(?:tone|offer|style)(?:\s+and\s+(?:tone|offer|style))?\s+from|återanvänd\s+(?:ton|erbjudande)(?:\s+och\s+(?:ton|erbjudande))?\s+från)\b/i;

export function detectFollowUpIntent(
  userMessage: string,
  activePackage: CampaignPackage | null,
  allPackages: CampaignPackage[] = [],
  businessProfile?: BusinessProfile
): FollowUpIntent | null {
  const trimmed = userMessage.trim();
  if (!trimmed) return null;

  // 1. Continue / extend active campaign -> revision child package + continuation Plan Card
  if (activePackage && CONTINUE_CAMPAIGN_PATTERN.test(trimmed)) {
    return {
      type: 'continue_campaign',
      additionNote: trimmed,
    };
  }

  // 2. Explicit new campaign (optionally reusing tone/offer from a previous package)
  if (NEW_CAMPAIGN_PATTERN.test(trimmed)) {
    const reusePkg = findReferencedPackage(trimmed, allPackages, activePackage);
    const routeSuggestion =
      detectCampaignIntent(trimmed, businessProfile) ??
      detectCampaignIntent(`new campaign ${trimmed}`, businessProfile);

    if (routeSuggestion) {
      if (reusePkg) {
        routeSuggestion.prefill = {
          ...routeSuggestion.prefill,
          coreOffer: reusePkg.intake.coreOffer,
          ...(reusePkg.intake.priceAnchor ? { priceAnchor: reusePkg.intake.priceAnchor } : {}),
          notes: [
            reusePkg.strategy.positioning
              ? `Tone & offer carried from "${reusePkg.name}": ${reusePkg.strategy.positioning.slice(0, 180)}`
              : `Carry tone & offer from "${reusePkg.name}"`,
            trimmed,
          ]
            .filter(Boolean)
            .join('\n'),
        };
      }
      return {
        type: 'new_campaign',
        reuseFromPackage: reusePkg,
        routeSuggestion,
      };
    }
  }

  // 3. Edit an existing deliverable in the active campaign package (requires confirm before apply)
  if (activePackage && activePackage.deliverables.length > 0 && EDIT_ACTION_PATTERN.test(trimmed)) {
    const resolution = resolveEditTarget(trimmed, activePackage.deliverables);
    if (resolution.type === 'match' || resolution.type === 'ambiguous') {
      return {
        type: 'edit_part',
        resolution,
      };
    }
  }

  return null;
}

export function applyProposedDeliverableEdit(
  pkg: CampaignPackage,
  proposal: import('../types').DeliverableEditProposal,
  timestamp: string = new Date().toISOString()
): CampaignPackage {
  if (pkg.id !== proposal.packageId) return pkg;
  let updatedAny = false;

  const nextDeliverables = pkg.deliverables.map((d) => {
    if (d.id !== proposal.deliverableId) return d;
    updatedAny = true;
    const priorRevision = {
      markdown: d.markdown,
      structured: d.structured,
      lintIssues: d.lintIssues,
      createdAt: d.createdAt,
    };
    const nextHistory = [...(d.history ?? []), priorRevision].slice(-8);
    return {
      ...d,
      markdown: proposal.afterMarkdown,
      structured: proposal.afterStructured,
      lintIssues: proposal.afterLintIssues,
      repaired: proposal.afterRepaired,
      status: d.status === 'approved' ? ('draft' as const) : d.status,
      overrideReason: undefined,
      step: 'ready' as const,
      history: nextHistory,
    };
  });

  if (!updatedAny) return pkg;

  const allIssues = nextDeliverables
    .filter((d) => d.step !== 'pending' && d.step !== 'running' && d.step !== 'failed')
    .flatMap((d) => d.lintIssues);
  const errorCount = allIssues.filter((i) => i.severity === 'error').length;
  const warningCount = allIssues.filter((i) => i.severity === 'warning').length;

  return {
    ...pkg,
    deliverables: nextDeliverables,
    lintSummary: {
      passed: errorCount === 0,
      errorCount,
      warningCount,
    },
    updatedAt: timestamp,
  };
}

export function buildRevisionPackageFromSource(params: {
  sourcePkg: CampaignPackage;
  additionNote: string;
  businessProfile: BusinessProfile;
  sourceChatId?: string;
  startDate?: string;
  endDate?: string;
  newPackageId: string;
  now?: string;
}): CampaignPackage {
  const {
    sourcePkg,
    additionNote,
    businessProfile,
    sourceChatId,
    startDate,
    endDate,
    newPackageId,
    now = new Date().toISOString(),
  } = params;

  const nextRevision = (sourcePkg.revisionOf ?? 1) + 1;
  const baseName = sourcePkg.name.replace(/\s*[·•]\s*v\d+\s*$/i, '').trim();
  const baseStart =
    startDate ??
    sourcePkg.intake.endDate ??
    now.slice(0, 10);
  const startDt = new Date(`${baseStart}T00:00:00Z`);
  if (!Number.isNaN(startDt.getTime()) && !startDate && sourcePkg.intake.endDate) {
    startDt.setUTCDate(startDt.getUTCDate() + 1);
  }
  const nextStart = Number.isNaN(startDt.getTime())
    ? now.slice(0, 10)
    : startDt.toISOString().slice(0, 10);
  const endDt = new Date(`${nextStart}T00:00:00Z`);
  endDt.setUTCDate(endDt.getUTCDate() + 28);
  const nextEnd = endDate ?? endDt.toISOString().slice(0, 10);

  const wantsVideo = /\b(video|videos|shot|film)\b/i.test(additionNote);
  const wantsAd = /\b(ad|ads|annons)\b/i.test(additionNote);
  const wantsLanding = /\b(landing|wordpress|page)\b/i.test(additionNote);

  const continuationSpecs: import('../types').DeliverableSpec[] = [
    {
      id: 'spec-social-cont',
      kind: 'social',
      enabled: true,
      count: 4,
      note: additionNote,
    },
    {
      id: 'spec-email-cont',
      kind: 'email',
      enabled: true,
      audience: 'past_guests',
      note: additionNote,
    },
    {
      id: 'spec-calendar-cont',
      kind: 'calendar',
      enabled: true,
      count: 1,
      note: `Dates ${nextStart} to ${nextEnd}: ${additionNote}`,
    },
    ...(wantsAd
      ? [
          {
            id: 'spec-ad-cont',
            kind: 'ad' as const,
            enabled: true,
            count: 2,
            formats: ['ig_feed_4x5' as const, 'ig_story_9x16' as const],
            note: additionNote,
          },
        ]
      : []),
    ...(wantsLanding
      ? [
          {
            id: 'spec-landing-cont',
            kind: 'landing' as const,
            enabled: true,
            count: 1,
            note: additionNote,
          },
        ]
      : []),
    ...(wantsVideo
      ? [
          {
            id: 'spec-video-cont',
            kind: 'video' as const,
            enabled: true,
            count: 3,
            note: additionNote,
          },
        ]
      : []),
  ];

  const approvedDeliverables = sourcePkg.deliverables
    .filter((d) => d.status === 'approved')
    .map((d) => ({
      ...structuredClone(d),
    }));

  const continuationPlan: import('../types').CampaignPlan = {
    id: newPackageId,
    title: `${sourcePkg.plan?.title ?? baseName} (v${nextRevision})`,
    summary: `Continuation of "${baseName}" for ${businessProfile.businessName}. Carries over strategy and ${approvedDeliverables.length} approved deliverable(s), and adds new items below for ${nextStart} → ${nextEnd}.`,
    specs: continuationSpecs,
    publishWindow: {
      startDate: nextStart,
      endDate: nextEnd,
      timezone: sourcePkg.plan?.publishWindow.timezone ?? businessProfile.timezone ?? 'Europe/Stockholm',
    },
    status: 'proposed',
    createdAt: now,
  };

  return {
    id: newPackageId,
    name: baseName,
    status: 'draft',
    intake: {
      ...structuredClone(sourcePkg.intake),
      dateWindow: `${nextStart} to ${nextEnd}`,
      startDate: nextStart,
      endDate: nextEnd,
      specs: continuationSpecs.filter((s) => s.enabled),
      deliverables: Array.from(
        new Set(continuationSpecs.filter((s) => s.enabled).map((s) => s.kind))
      ),
      notes: [sourcePkg.intake.notes, `v${nextRevision} continuation: ${additionNote}`]
        .filter(Boolean)
        .join('\n'),
    },
    plan: continuationPlan,
    strategy: structuredClone(sourcePkg.strategy),
    checklist: sourcePkg.checklist.map((c) => ({ ...c })),
    deliverables: approvedDeliverables,
    ...(sourcePkg.creatives?.length
      ? { creatives: structuredClone(sourcePkg.creatives) }
      : {}),
    lintSummary: { ...sourcePkg.lintSummary },
    ...(sourceChatId ? { sourceChatId } : {}),
    parentPackageId: sourcePkg.id,
    revisionOf: nextRevision,
    relation: 'revision',
    createdAt: now,
    updatedAt: now,
  };
}
