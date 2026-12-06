import { applyPlanEdit, buildDefaultWinterPlan } from '../campaign/plan';
import defaultBusinessJson from '../data/business.json';
import type { BusinessProfile, CampaignIntake, CampaignPlan } from '../types';
import { addDaysLocalIso, getLocalIsoDate } from '../utils/dates';

export interface CampaignRouteSuggestion {
  label: string;
  summary: string;
  prefill: Partial<CampaignIntake>;
  plan: CampaignPlan;
}

export function detectCampaignIntent(
  userMessage: string,
  businessProfile?: BusinessProfile
): CampaignRouteSuggestion | null {
  const text = userMessage.trim();
  if (!text) return null;

  const isBookingOrCampaign =
    /\b(bookings?|bokningar|fill\s+(?:the\s+)?(?:nights|weekends|calendar|dates)|(?:season|winter|vinter)\s+is\s+(?:dead|slow|quiet)|need\s+guests|(?:launch|start|create|new)\s+(?:a\s+)?(?:new\s+)?campaign|ny\s+kampanj|kampanj|off[- ]?season\s+push|summer\s+push|reuse\s+(?:the\s+)?(?:tone|offer))\b/i.test(
      text
    );

  if (!isBookingOrCampaign) return null;

  const lower = text.toLowerCase();
  const startDate = getLocalIsoDate();
  const endDate = addDaysLocalIso(startDate, 42);

  const seasonWord = /(winter|vinter|december|january|february|januari|februari)/i.test(lower)
    ? 'Winter'
    : /(spring|vår|april|may|maj)/i.test(lower)
      ? 'Spring'
      : /(summer|sommar|june|july|august|juni|juli|augusti)/i.test(lower)
        ? 'Summer'
        : 'Seasonal';

  const seasonWindow =
    seasonWord === 'Winter'
      ? `Winter season (${startDate} to ${endDate})`
      : seasonWord === 'Spring'
        ? `Spring shoulder season (${startDate} to ${endDate})`
        : seasonWord === 'Summer'
          ? `Summer peak season (${startDate} to ${endDate})`
          : `Next 6 weeks (${startDate} to ${endDate})`;

  const channels: string[] = [];
  if (/\b(email|e-?mail|mejl|list|lista|guests?)\b/i.test(lower)) channels.push('Email');
  if (/instagram/i.test(lower)) channels.push('Instagram');
  if (/facebook/i.test(lower)) channels.push('Facebook');
  if (channels.length === 0) {
    channels.push(...(businessProfile?.defaultChannels.slice(0, 2) ?? ['Email', 'Instagram']));
  }

  const budgetMatch = text.match(/\b(\d[\d\s]{1,8})\s*(?:kr|sek)\b/i);
  const parsedBudgetSek = budgetMatch ? Number(budgetMatch[1].replace(/\s+/g, '')) : null;
  const fallbackBudgets = businessProfile?.budgetDefaults ?? [
    '0 SEK (owned channels only)',
    'Paid ad test (capped)',
  ];
  const budgetCeiling =
    parsedBudgetSek !== null && Number.isFinite(parsedBudgetSek)
      ? `${parsedBudgetSek} SEK`
      : /(not much money|no budget|zero budget|inte så mycket pengar)/i.test(lower)
        ? fallbackBudgets[0]
        : fallbackBudgets[1] ?? fallbackBudgets[0];

  const isTightCapacity = /(half days?|halvdagar|limited|busy|inte mycket tid)/i.test(lower);
  const hoursPerWeek = isTightCapacity ? '3–5 hrs/week' : '5–8 hrs/week';
  const maxPostsPerWeek = isTightCapacity ? 2 : 3;

  const bp = businessProfile ?? (defaultBusinessJson as BusinessProfile);
  const defaultOffer =
    bp.defaultOffer || bp.offerings.slice(0, 2).join(' + ') || 'Featured private seasonal stay';

  let plan = buildDefaultWinterPlan(bp, startDate, {
    title: `${seasonWord} bookings`,
  });
  if (/\b(video|videos|film)\b/i.test(lower)) {
    plan = applyPlanEdit(plan, { type: 'toggle_spec', kind: 'video', enabled: true });
  }

  return {
    label: `Build ${seasonWindow.split(' ')[0]} Campaign Package`,
    summary:
      'Open the guided Campaign Package Builder pre-filled from your message to generate strategy, phased checklist, copy, and calendar.',
    prefill: {
      goal: /(off[- ]?season|dead|slow|quiet)/i.test(lower) ? 'Off-season' : 'Bookings',
      dateWindow: seasonWindow,
      startDate,
      endDate,
      maxPostsPerWeek,
      budgetSek:
        parsedBudgetSek !== null && Number.isFinite(parsedBudgetSek)
          ? parsedBudgetSek
          : /(not much money|no budget|zero budget|inte så mycket pengar)/i.test(lower)
            ? 0
            : null,
      coreOffer: defaultOffer,
      channels,
      budgetCeiling,
      hoursPerWeek,
      deliverables: ['social', 'email', 'calendar'],
    },
    plan,
  };
}
