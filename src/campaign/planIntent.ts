import { STRINGS } from '../i18n/strings';
import type { CampaignPlan, DeliverableSpec } from '../types';
import type { PlanEditCommand } from './plan';

export type PlanIntentResult =
  | { type: 'confirm' }
  | { type: 'edit'; commands: PlanEditCommand[]; reply: string }
  | { type: 'unknown' };

function isSwedishInput(text: string): boolean {
  return (
    /[åäöÅÄÖ]/.test(text) ||
    /\b(ja|japp|lägg till|ta bort|utan|inga|bara|mejl|annonser|landningssida|kalender|videor?|ser bra ut|låter bra|kör)\b/i.test(
      text
    )
  );
}

function findSpecByKindAndHint(
  plan: CampaignPlan,
  kind: DeliverableSpec['kind'],
  predicate?: (s: DeliverableSpec) => boolean
): DeliverableSpec | undefined {
  return plan.specs.find((s) => s.kind === kind && (!predicate || predicate(s)));
}

export function parsePlanIntent(userMessage: string, plan: CampaignPlan): PlanIntentResult {
  const trimmed = userMessage.trim();
  if (!trimmed) return { type: 'unknown' };

  const lower = trimmed.toLowerCase();
  const sv = isSwedishInput(trimmed);
  const commands: PlanEditCommand[] = [];
  let addedVideo = false;

  // 1. Video enable / disable / shot count (EN & SV)
  if (
    /\b(no\s+videos?|drop\s+videos?|skip\s+videos?|without\s+videos?|remove\s+videos?|inga\s+videor?|utan\s+video|ta\s+bort\s+video)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_spec', kind: 'video', enabled: false });
  } else if (
    /\b(also\s+add\s+(?:(?:\d+|some)\s+)?(?:short\s+)?(?:ai\s+)?videos?|add\s+(?:(?:\d+|some)\s+)?(?:short\s+)?(?:ai\s+)?videos?|want\s+(?:(?:\d+|some)\s+)?(?:short\s+)?(?:ai\s+)?videos?|include\s+(?:(?:\d+|some)\s+)?videos?|lägg\s+till\s+(?:(?:\d+|några)\s+)?(?:korta\s+)?(?:ai-?)?videor?|vill\s+(?:också\s+)?ha\s+(?:(?:\d+|några)\s+)?(?:korta\s+)?videor?|inkluder\w*\s+(?:\d+\s+)?video)\b/i.test(
      lower
    )
  ) {
    addedVideo = true;
    const shotMatch = lower.match(/\b(\d+)\s*(?:short\s+|korta\s+)?(?:ai[\s-]*)?(?:videor|videos?|shots?|klipp)\b/i);
    if (shotMatch) {
      commands.push({ type: 'set_count', kind: 'video', count: Number(shotMatch[1]) });
    } else {
      commands.push({ type: 'toggle_spec', kind: 'video', enabled: true });
    }
  }

  // 2. Email enable / disable / specific audience filtering (EN & SV)
  if (
    /\b(no\s+e-?mails?|skip\s+e-?mails?|drop\s+e-?mails?|without\s+e-?mails?|inga\s+mejl|utan\s+mejl|ingen\s+e-?post|utan\s+e-?post)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_spec', kind: 'email', enabled: false });
  } else {
    if (
      /\b(only\s+past\s+guests|no\s+b2b|skip\s+b2b|drop\s+outreach|no\s+outreach|bara\s+tidigare\s+gäster|inga\s+b2b)\b/i.test(
        lower
      )
    ) {
      const b2bSpec = findSpecByKindAndHint(plan, 'email', (s) => s.audience === 'b2b_partners');
      if (b2bSpec) {
        commands.push({ type: 'toggle_spec', specId: b2bSpec.id, enabled: false });
      }
    }
    if (/\b(add\s+e-?mail|include\s+e-?mail|lägg\s+till\s+mejl|lägg\s+till\s+e-?post)\b/i.test(lower)) {
      commands.push({ type: 'toggle_spec', kind: 'email', enabled: true });
    }
  }

  // 3. Ads count / enable / disable (EN & SV)
  if (
    /\b(no\s+ads?|skip\s+ads?|drop\s+ads?|without\s+ads?|inga\s+annonser|utan\s+annonser)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_spec', kind: 'ad', enabled: false });
  } else {
    const adCountMatch = lower.match(
      /\b(?:only|just|make\s+it|bara|endast)?\s*(\d+)\s+(?:ad\s+variants?|ads|annonser|annonsvarianter)\b/i
    );
    if (adCountMatch) {
      commands.push({ type: 'set_count', kind: 'ad', count: Number(adCountMatch[1]) });
    } else if (/\b(add\s+ads?|include\s+ads?|lägg\s+till\s+annonser)\b/i.test(lower)) {
      commands.push({ type: 'toggle_spec', kind: 'ad', enabled: true });
    }
  }

  // 4. Landing page enable / disable (EN & SV)
  if (
    /\b(no\s+landing(?:\s+page)?|skip\s+landing|drop\s+landing|utan\s+landningssida|ingen\s+landningssida)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_spec', kind: 'landing', enabled: false });
  } else if (/\b(add\s+landing|include\s+landing|lägg\s+till\s+landningssida)\b/i.test(lower)) {
    commands.push({ type: 'toggle_spec', kind: 'landing', enabled: true });
  }

  // 5. Calendar enable / disable (EN & SV)
  if (
    /\b(no\s+calendar|skip\s+calendar|drop\s+calendar|utan\s+kalender|ingen\s+kalender)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_spec', kind: 'calendar', enabled: false });
  } else if (/\b(add\s+calendar|include\s+calendar|lägg\s+till\s+kalender)\b/i.test(lower)) {
    commands.push({ type: 'toggle_spec', kind: 'calendar', enabled: true });
  }

  // 6. Social / Research additions or toggles (EN & SV)
  if (/\b(no\s+social|skip\s+social|utan\s+sociala)\b/i.test(lower)) {
    commands.push({ type: 'toggle_spec', kind: 'social', enabled: false });
  } else if (/\b(add\s+social|include\s+social|lägg\s+till\s+social)\b/i.test(lower)) {
    commands.push({ type: 'toggle_spec', kind: 'social', enabled: true });
  }

  if (/\b(add\s+research|include\s+research|lägg\s+till\s+research)\b/i.test(lower)) {
    commands.push({ type: 'toggle_spec', kind: 'research', enabled: true });
  }

  // 7. Ad formats (TikTok, IG Square, IG Feed, IG Story, FB Feed, FB Link)
  if (
    /\b(no\s+tiktok|skip\s+tiktok|drop\s+tiktok|without\s+tiktok|remove\s+tiktok|utan\s+tiktok)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_format', format: 'tiktok_9x16', enabled: false });
  } else if (/\b(add\s+tiktok|include\s+tiktok|lägg\s+till\s+tiktok)\b/i.test(lower)) {
    commands.push({ type: 'toggle_format', format: 'tiktok_9x16', enabled: true });
  }
  if (/\b(add\s+(?:ig\s+)?square|include\s+(?:ig\s+)?square|lägg\s+till\s+square)\b/i.test(lower)) {
    commands.push({ type: 'toggle_format', format: 'ig_square_1x1', enabled: true });
  }
  if (
    /\b(no\s+facebook|skip\s+facebook|without\s+facebook|remove\s+facebook|utan\s+facebook)\b/i.test(
      lower
    )
  ) {
    commands.push({ type: 'toggle_format', format: 'fb_link_1_91x1', enabled: false });
    commands.push({ type: 'toggle_format', format: 'fb_feed_4x5', enabled: false });
  }

  if (commands.length > 0) {
    const reply = addedVideo
      ? sv && !/short ai videos|also add/i.test(lower)
        ? STRINGS.plan.videoAddedReplySv
        : STRINGS.plan.videoAddedReply
      : sv
        ? STRINGS.plan.planUpdatedReplySv
        : STRINGS.plan.planUpdatedReply;
    return { type: 'edit', commands, reply };
  }

  // 8. Pure confirmation (must NOT contain qualifying buts/changes/questions)
  const hasQualifyingClause = /\b(but|except|change|also|instead|without|men|fast|ändra|också|utan)\b/i.test(
    lower
  );
  if (
    !hasQualifyingClause &&
    !/[?]/.test(trimmed) &&
    /^(?:yes(?:\s+please)?|ja(?:\s+tack)?|japp|yep|yeah|sure|ok|okay|(?:looks?|sounds?)\s+good(?:\s*,?\s*(?:generate|go ahead|let'?s go))?|go\s+ahead|generate(?:\s+(?:it|now|package))?|build\s+it|let'?s\s+go|do\s+it|(?:det\s+)?(?:ser|låter)\s+bra\s+ut(?:\s*,?\s*(?:kör(?:\s+igång|\s+på)?|generera))?|kör(?:\s+igång|\s+på)?|generera|skapa\s+paketet)[!.,\s]*$/i.test(
      trimmed
    )
  ) {
    return { type: 'confirm' };
  }

  return { type: 'unknown' };
}
