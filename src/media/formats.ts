import type { AdFormatId } from '../types';

export interface AdFormatSafeZone {
  topPct: number;
  bottomPct: number;
  sidePct: number;
}

export interface AdFormatDefinition {
  id: AdFormatId;
  label: string;
  width: number;
  height: number;
  safeZone?: AdFormatSafeZone;
  note?: string;
}

// NOTE: Safe-zone values below are approximate and must be re-verified against
// current platform documentation before release.
export const AD_FORMATS: Record<
  AdFormatId,
  { label: string; width: number; height: number; safeZone?: AdFormatSafeZone; note?: string }
> = {
  tiktok_9x16: {
    label: 'TikTok 9:16',
    width: 1080,
    height: 1920,
    safeZone: { topPct: 12, bottomPct: 20, sidePct: 6 },
    note: 'Leave right rail & bottom caption area clear.',
  },
  ig_story_9x16: {
    label: 'Instagram Story/Reel 9:16',
    width: 1080,
    height: 1920,
    safeZone: { topPct: 12, bottomPct: 14, sidePct: 6 },
    note: 'Keep header handle and bottom swipe/CTA bar clear.',
  },
  ig_feed_4x5: {
    label: 'Instagram Feed 4:5',
    width: 1080,
    height: 1350,
  },
  ig_square_1x1: {
    label: 'Instagram Square 1:1',
    width: 1080,
    height: 1080,
  },
  fb_feed_4x5: {
    label: 'Facebook Feed 4:5',
    width: 1080,
    height: 1350,
  },
  fb_link_1_91x1: {
    label: 'Facebook Link 1.91:1',
    width: 1200,
    height: 628,
  },
};

export const SAFE_ZONE_DISCLAIMER =
  "Approximate — check the platform's current guidance.";

export function getAdFormatDefinition(format: AdFormatId): AdFormatDefinition {
  const def = AD_FORMATS[format];
  return { id: format, ...def };
}

export function listAdFormatDefinitions(): AdFormatDefinition[] {
  return (Object.keys(AD_FORMATS) as AdFormatId[]).map((id) => getAdFormatDefinition(id));
}
