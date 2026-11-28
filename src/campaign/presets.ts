import type { BusinessProfile, CampaignIntake, LanguagePref } from '../types';
import { addDaysLocalIso, getLocalIsoDate } from '../utils/dates';

export function buildWinterBookingsPreset(
  businessProfile: BusinessProfile,
  language: LanguagePref = 'bilingual'
): CampaignIntake {
  const rate = businessProfile.defaultRatePerPersonNightSek;
  const startDate = getLocalIsoDate();
  const endDate = addDaysLocalIso(startDate, 42);
  const defaultBudget =
    businessProfile.budgetDefaults?.[0] ?? '0 SEK (owned channels only)';

  return {
    goal: 'Off-season',
    dateWindow: `${startDate} to ${endDate} (6 weeks)`,
    startDate,
    endDate,
    maxPostsPerWeek: 2,
    budgetSek: 0,
    openNights: 12,
    openNightsOrCapacity: `12 open nights · private ${businessProfile.unitCapacityGuests}-guest stays`,
    coreOffer:
      businessProfile.defaultOffer ||
      businessProfile.offerings.slice(0, 2).join(' + ') ||
      'Private seasonal stay',
    priceAnchor: rate > 0 ? `${rate} SEK per person / night` : undefined,
    audiences: [
      "Couples' reset",
      'Past guests & warm inquiries',
      'Seasonal sauna & cold plunge',
    ],
    language,
    channels: businessProfile.defaultChannels.length
      ? businessProfile.defaultChannels.slice(0, 3)
      : ['Email', 'Instagram', 'Website'],
    deliverables: ['social', 'email', 'video', 'calendar'],
    budgetCeiling: defaultBudget,
    hoursPerWeek: '3–5 hrs/week',
    notes:
      'Focus on filling quiet seasonal dates using existing past-guest and warm-inquiry reach plus atmosphere-first storytelling without unapproved discounts.',
  };
}