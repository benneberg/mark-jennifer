import { detectMessageLanguage } from '../orchestration/context';
import type {
  BusinessProfile,
  CampaignDeliverableKind,
  CampaignIntake,
  Guardrails,
  HonestyLintIssue,
} from '../types';

const VISUAL_STRUCTURE_PATTERN_SHARED =
  /\b(aurora\s*hut|floating\s+hut|glamping\s+hut|cabin|stuga|sauna\s+building|sauna\s+cabin|bastubyggnad|pier|jetty|brygga|boat(?:\s+ride)?|båt(?:tur)?|island\s+silhouette|exterior\s+of\s+the)\b/gi;

const VISUAL_STRUCTURE_PATTERN_EN_ONLY = /\bdock\b/gi;

const WEATHER_GUARANTEE_PATTERNS: RegExp[] = [
  /\b(guaranteed|guarantee|garanterat|garanti|säkert|always\s+visible|every\s+night|every\s+evening|varje\s+kväll|varje\s+natt|promise\s+of|100%)\s+(?:the\s+)?(northern\s+lights|aurora|norrsken|snow|snö|ice|is|clear\s+skies)\b/gi,
  /\b(northern\s+lights|aurora|norrsken|snow|snö|ice|is)\s+(?:are|is|will\s+be|är)\s+(guaranteed|certain|garanterat|säkert|promised)\b/gi,
];

const DISCOUNT_PATTERN =
  /\b(\d+\s*%\s*(?:off|rabatt)|discount|rabatt|half\s*price|halva\s*priset|2[- ]for[- ]1|free\s+night|gratis\s+natt)\b/gi;

const PRICE_PATTERN = /\b(\d[\d\s.,]{0,10})\s*(sek|kr|eur|usd)\b|[€$]\s*(\d[\d\s.,]{0,10})/gi;

const AWARD_CLAIM_PATTERN =
  /\b(award[- ]winning|prisbelönt|prisvinnande|winner\s+of|vinnare\s+av|named\s+(?:the\s+)?best|featured\s+(?:in|by)|utnämnd\s+till|rekommenderad\s+av|uppmärksammad\s+av|certifierad|certified)\b/gi;

const BASE_SUPERLATIVE_PATTERNS: RegExp[] = [
  /\b(world[- ]class|världsklass|#1|number\s+one|nummer\s+ett|unrivaled|unmatched|ultimate\s+(?:luxury|escape|retreat|sauna)|champagne\s+buckets?|marble|paradise|paradis)\b/gi,
  /\b(best|bästa|finest)\s+(?:sauna|bastu|stay|vistelse|hotel|glamping|experience|upplevelse|escape|retreat)\b/gi,
];

const DEFAULT_DO_NOT_MENTION = [
  'newborn',
  'baby',
  'infant',
  'illness',
  'hospital',
  'surgery',
  'medical',
  'postpartum',
  'sick leave',
  'sjukhus',
  'sjukdom',
  'nyfödd',
  'bebis',
];

const CAPACITY_PATTERN =
  /\b(?:sleeps|fits|holds|accommodates|plats\s+för|rymmer|upp\s+till)\s+(\d+)\b|\b(\d+)\s+(?:guests|gäster|people|personer|adults)\b/gi;

const DEADLINE_PATTERNS: RegExp[] = [
  /\b(?:book\s+(?:before|by)|offer\s+(?:ends|expires)|valid\s+until|last\s+chance\s+before|boka\s+(?:innan|senast)|gäller\s+(?:till|t\.?o\.?m\.?)|sista\s+chans(?:en)?\s+(?:innan|före))\s+([^.!?\n]{2,42})/gi,
];

const MAX_ISSUES_PER_RULE = 3;

interface TextSegment {
  text: string;
  isSv?: boolean;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isNegatedContext(text: string, matchIndex: number): boolean {
  const prefix = text.slice(Math.max(0, matchIndex - 42), matchIndex).toLowerCase();
  if (/(forbidden\s+claims?\**:?|do\s+not\s+claim|never\s+claim|banned\s*:?)\s*/i.test(prefix)) {
    return true;
  }
  return /\b(no|without|never|not|avoid|rather\s+than|instead\s+of|inget|inga|utan|ej|inte|aldrig)\s+(?:[a-zåäö]+\s+){0,2}$/i.test(
    prefix
  );
}

function isSwedishSegment(seg: TextSegment): boolean {
  if (seg.isSv) return true;
  if (/[åäöÅÄÖ]/.test(seg.text)) return true;
  if (detectMessageLanguage(seg.text) === 'sv') return true;
  return /\b(och|att|det|som|är|på|med|för|till|inte|men|vid|av|ett|en|den|detta|utan|inget|inga|över|under|sjön|vattnet|sken|ljus|kvällar|nätter)\b/i.test(
    seg.text
  );
}

function extractVisualSegments(
  kind: CampaignDeliverableKind | 'strategy',
  structured: unknown,
  fallbackMarkdown: string
): TextSegment[] {
  const segments: TextSegment[] = [];
  if (structured && typeof structured === 'object') {
    const obj = structured as Record<string, unknown>;
    if (Array.isArray(obj.posts)) {
      for (const p of obj.posts) {
        if (p && typeof p === 'object') {
          const rec = p as Record<string, unknown>;
          if (typeof rec.visualDirection === 'string') segments.push({ text: rec.visualDirection });
        }
      }
    }
    if (Array.isArray(obj.variants)) {
      for (const v of obj.variants) {
        if (v && typeof v === 'object') {
          const rec = v as Record<string, unknown>;
          if (typeof rec.visualDirection === 'string') segments.push({ text: rec.visualDirection });
        }
      }
    }
    if (Array.isArray(obj.shots)) {
      for (const s of obj.shots) {
        if (s && typeof s === 'object') {
          const rec = s as Record<string, unknown>;
          if (typeof rec.scene === 'string') segments.push({ text: rec.scene });
          if (typeof rec.camera === 'string') segments.push({ text: rec.camera });
          if (typeof rec.lightAndColor === 'string') segments.push({ text: rec.lightAndColor });
          if (typeof rec.feeling === 'string') segments.push({ text: rec.feeling });
        }
      }
    }
    if (Array.isArray(obj.items)) {
      for (const it of obj.items) {
        if (it && typeof it === 'object' && typeof (it as Record<string, unknown>).notes === 'string') {
          segments.push({ text: (it as Record<string, string>).notes });
        }
      }
    }
    if (Array.isArray(obj.prompts)) {
      for (const pr of obj.prompts) {
        if (pr && typeof pr === 'object') {
          const rec = pr as Record<string, unknown>;
          if (typeof rec.promptEn === 'string') segments.push({ text: rec.promptEn, isSv: false });
          if (typeof rec.promptSv === 'string') segments.push({ text: rec.promptSv, isSv: true });
        }
      }
    }
  }
  if (segments.length === 0 && (kind === 'video' || kind === 'image_prompts') && fallbackMarkdown) {
    segments.push({ text: fallbackMarkdown });
  }
  return segments;
}

function extractCopySegments(
  kind: CampaignDeliverableKind | 'strategy',
  structured: unknown,
  fallbackMarkdown: string
): TextSegment[] {
  const segments: TextSegment[] = [];
  if (structured && typeof structured === 'object') {
    const obj = structured as Record<string, unknown>;
    if (kind === 'social' && Array.isArray(obj.posts)) {
      for (const p of obj.posts) {
        if (!p || typeof p !== 'object') continue;
        const rec = p as Record<string, unknown>;
        if (typeof rec.hook === 'string') segments.push({ text: rec.hook });
        if (typeof rec.bodySv === 'string') segments.push({ text: rec.bodySv, isSv: true });
        if (typeof rec.bodyEn === 'string') segments.push({ text: rec.bodyEn, isSv: false });
        if (typeof rec.ctaSv === 'string') segments.push({ text: rec.ctaSv, isSv: true });
        if (typeof rec.ctaEn === 'string') segments.push({ text: rec.ctaEn, isSv: false });
      }
    } else if (kind === 'email') {
      if (typeof obj.subjectSv === 'string') segments.push({ text: obj.subjectSv, isSv: true });
      if (typeof obj.subjectEn === 'string') segments.push({ text: obj.subjectEn, isSv: false });
      if (typeof obj.previewText === 'string') segments.push({ text: obj.previewText });
      if (typeof obj.bodySv === 'string') segments.push({ text: obj.bodySv, isSv: true });
      if (typeof obj.bodyEn === 'string') segments.push({ text: obj.bodyEn, isSv: false });
      if (typeof obj.ctaSv === 'string') segments.push({ text: obj.ctaSv, isSv: true });
      if (typeof obj.ctaEn === 'string') segments.push({ text: obj.ctaEn, isSv: false });
      if (typeof obj.sendNotes === 'string') segments.push({ text: obj.sendNotes });
    } else if (kind === 'ad' && Array.isArray(obj.variants)) {
      for (const v of obj.variants) {
        if (!v || typeof v !== 'object') continue;
        const rec = v as Record<string, unknown>;
        if (typeof rec.angle === 'string') segments.push({ text: rec.angle });
        if (typeof rec.headlineSv === 'string') segments.push({ text: rec.headlineSv, isSv: true });
        if (typeof rec.headlineEn === 'string') segments.push({ text: rec.headlineEn, isSv: false });
        if (typeof rec.primaryTextSv === 'string') segments.push({ text: rec.primaryTextSv, isSv: true });
        if (typeof rec.primaryTextEn === 'string') segments.push({ text: rec.primaryTextEn, isSv: false });
        if (typeof rec.cta === 'string') segments.push({ text: rec.cta });
      }
    } else if (kind === 'landing') {
      if (typeof obj.heroHeadlineSv === 'string') segments.push({ text: obj.heroHeadlineSv, isSv: true });
      if (typeof obj.heroHeadlineEn === 'string') segments.push({ text: obj.heroHeadlineEn, isSv: false });
      if (typeof obj.subheadlineSv === 'string') segments.push({ text: obj.subheadlineSv, isSv: true });
      if (typeof obj.subheadlineEn === 'string') segments.push({ text: obj.subheadlineEn, isSv: false });
      if (Array.isArray(obj.sections)) {
        for (const s of obj.sections) {
          if (!s || typeof s !== 'object') continue;
          const rec = s as Record<string, unknown>;
          if (typeof rec.title === 'string') segments.push({ text: rec.title });
          if (typeof rec.bodySv === 'string') segments.push({ text: rec.bodySv, isSv: true });
          if (typeof rec.bodyEn === 'string') segments.push({ text: rec.bodyEn, isSv: false });
        }
      }
      if (typeof obj.ctaSv === 'string') segments.push({ text: obj.ctaSv, isSv: true });
      if (typeof obj.ctaEn === 'string') segments.push({ text: obj.ctaEn, isSv: false });
    } else if (kind === 'calendar' && Array.isArray(obj.items)) {
      if (typeof obj.summary === 'string') segments.push({ text: obj.summary });
      for (const it of obj.items) {
        if (!it || typeof it !== 'object') continue;
        const rec = it as Record<string, unknown>;
        if (typeof rec.item === 'string') segments.push({ text: rec.item });
        if (typeof rec.notes === 'string') segments.push({ text: rec.notes });
        if (typeof rec.cta === 'string') segments.push({ text: rec.cta });
      }
    } else if (kind === 'strategy') {
      if (typeof obj.headline === 'string') segments.push({ text: obj.headline });
      if (typeof obj.positioning === 'string') segments.push({ text: obj.positioning });
      if (typeof obj.primaryOffer === 'string') segments.push({ text: obj.primaryOffer });
      if (typeof obj.primaryCta === 'string') segments.push({ text: obj.primaryCta });
      if (Array.isArray(obj.messagePillars)) {
        for (const m of obj.messagePillars) {
          if (typeof m === 'string') segments.push({ text: m });
        }
      }
    } else if (kind === 'research') {
      if (typeof obj.title === 'string') segments.push({ text: obj.title });
      if (typeof obj.question === 'string') segments.push({ text: obj.question });
    }
  }
  if (segments.length === 0 && fallbackMarkdown) {
    segments.push({ text: fallbackMarkdown });
  }
  return segments;
}

function collectAllowedNumericTokens(
  intake: Pick<CampaignIntake, 'priceAnchor' | 'budgetCeiling' | 'budgetSek' | 'coreOffer' | 'notes'>,
  businessProfile?: BusinessProfile
): Set<string> {
  const sources = [
    intake.priceAnchor ?? '',
    intake.budgetCeiling ?? '',
    intake.budgetSek !== undefined && intake.budgetSek !== null ? String(intake.budgetSek) : '',
    intake.coreOffer ?? '',
    intake.notes ?? '',
  ];
  if (businessProfile?.defaultRatePerPersonNightSek) {
    sources.push(String(businessProfile.defaultRatePerPersonNightSek));
    sources.push(String(businessProfile.defaultRatePerPersonNightSek * businessProfile.unitCapacityGuests));
  }
  const nums = new Set<string>();
  for (const src of sources) {
    const matches = src.match(/\d[\d\s.,]*/g) ?? [];
    for (const m of matches) {
      const normalized = m.replace(/[\s.,]/g, '');
      if (normalized) nums.add(normalized);
    }
  }
  return nums;
}

function collectSuppliedDiscountsText(
  intake: Pick<CampaignIntake, 'priceAnchor' | 'coreOffer' | 'notes'>
): string {
  return `${intake.priceAnchor ?? ''} ${intake.coreOffer ?? ''} ${intake.notes ?? ''}`.toLowerCase();
}

function extractVerifiedPressTokens(businessProfile?: BusinessProfile): string[] {
  if (!businessProfile?.verifiedPress?.length) return [];
  const tokens: string[] = [];
  for (const entry of businessProfile.verifiedPress) {
    const lower = entry.toLowerCase();
    tokens.push(lower);
    const lead = lower.split(/\s+(?:as|named|listed|for|—|-)\s+/)[0]?.trim();
    if (lead && lead.length >= 4) {
      tokens.push(lead);
      const publisher = lead.replace(/^(?:featured|named|listed|highlighted|recommended)\s+by\s+/i, '').trim();
      if (publisher.length >= 4) tokens.push(publisher);
    }
    const quoted = lower.match(/"([^"]{4,})"/g);
    if (quoted) {
      for (const q of quoted) tokens.push(q.replace(/"/g, ''));
    }
  }
  return Array.from(new Set(tokens));
}

function extractAvoidTerms(guardrails?: Guardrails): string[] {
  const rawList = guardrails?.editable.avoid ?? [];
  const terms: string[] = [];
  for (const entry of rawList) {
    const paren = entry.match(/\(([^)]+)\)/);
    if (paren) {
      for (const part of paren[1].split(',')) {
        const clean = part.trim().toLowerCase();
        if (clean.length >= 3) terms.push(clean);
      }
    }
  }
  return Array.from(new Set(terms));
}

function findStructureIssues(
  segments: TextSegment[],
  issues: HonestyLintIssue[],
  contextLabel: string
): void {
  let structureCount = issues.filter((i) => i.code === 'INVENTED_STRUCTURE').length;
  for (const seg of segments) {
    if (structureCount >= MAX_ISSUES_PER_RULE) break;

    const sharedRx = new RegExp(VISUAL_STRUCTURE_PATTERN_SHARED.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = sharedRx.exec(seg.text)) !== null) {
      if (isNegatedContext(seg.text, m.index)) continue;
      issues.push({
        code: 'INVENTED_STRUCTURE',
        severity: 'error',
        message: `${contextLabel} mentions "${m[0]}" without a supplied reference photo. Use atmosphere-only imagery (water, fire, steam, light, hands, textures).`,
        snippet: seg.text.slice(Math.max(0, m.index - 24), m.index + m[0].length + 24),
      });
      structureCount++;
      break;
    }

    if (structureCount >= MAX_ISSUES_PER_RULE) break;

    // English-only "dock" (in Swedish "dock" means "however")
    if (!isSwedishSegment(seg)) {
      const enRx = new RegExp(VISUAL_STRUCTURE_PATTERN_EN_ONLY.source, 'gi');
      let em: RegExpExecArray | null;
      while ((em = enRx.exec(seg.text)) !== null) {
        if (isNegatedContext(seg.text, em.index)) continue;
        issues.push({
          code: 'INVENTED_STRUCTURE',
          severity: 'error',
          message: `${contextLabel} mentions "${em[0]}" without a supplied reference photo. Use atmosphere-only imagery (water, fire, steam, light, hands, textures).`,
          snippet: seg.text.slice(Math.max(0, em.index - 24), em.index + em[0].length + 24),
        });
        structureCount++;
        break;
      }
    }
  }
}

export function lintCampaignOutput(params: {
  kind: CampaignDeliverableKind | 'strategy';
  markdown: string;
  structured?: unknown;
  intake: Pick<
    CampaignIntake,
    | 'priceAnchor'
    | 'budgetCeiling'
    | 'budgetSek'
    | 'coreOffer'
    | 'notes'
    | 'referencePhoto'
    | 'dateWindow'
    | 'startDate'
    | 'endDate'
  >;
  businessProfile?: BusinessProfile;
  guardrails?: Guardrails;
}): HonestyLintIssue[] {
  const { kind, markdown, structured, intake, businessProfile, guardrails } = params;
  const issues: HonestyLintIssue[] = [];
  const hasReferencePhoto = Boolean(intake.referencePhoto?.trim());

  const visualSegments = extractVisualSegments(kind, structured, markdown);
  const copySegments = extractCopySegments(kind, structured, markdown);

  // 1. Invented physical structures when no reference photo is supplied
  // Check visual fields for video/social/ad/calendar/image_prompts AND customer copy for hooks/body copy (e.g. "boat ride to the island")
  if (kind === 'image_prompts') {
    const promptsArr =
      structured && typeof structured === 'object' && Array.isArray((structured as { prompts?: unknown[] }).prompts)
        ? (structured as { prompts: Array<Record<string, unknown>> }).prompts
        : null;
    if (promptsArr) {
      promptsArr.forEach((pr, idx) => {
        if (!pr || typeof pr !== 'object') return;
        const atmosphereOnly = !hasReferencePhoto || pr.referenceRequired === false;
        if (!atmosphereOnly) return;
        const segs: TextSegment[] = [];
        if (typeof pr.promptEn === 'string') segs.push({ text: pr.promptEn, isSv: false });
        if (typeof pr.promptSv === 'string') segs.push({ text: pr.promptSv, isSv: true });
        findStructureIssues(segs, issues, `Image prompt ${idx + 1}`);
      });
    } else if (!hasReferencePhoto) {
      findStructureIssues(visualSegments, issues, 'Image prompt');
    }
  } else if (!hasReferencePhoto) {
    if (kind === 'video' || kind === 'social' || kind === 'ad' || kind === 'calendar') {
      findStructureIssues(visualSegments, issues, 'Visual direction');
    }
    if (kind === 'social' || kind === 'email' || kind === 'ad' || kind === 'landing') {
      findStructureIssues(copySegments, issues, 'Copy');
    }
  }

  // 2. Unconditioned weather / aurora guarantees (scan full markdown + copy)
  let weatherCount = 0;
  for (const pattern of WEATHER_GUARANTEE_PATTERNS) {
    if (weatherCount >= MAX_ISSUES_PER_RULE) break;
    const rx = new RegExp(pattern.source, 'gi');
    let match: RegExpExecArray | null;
    while ((match = rx.exec(markdown)) !== null && weatherCount < MAX_ISSUES_PER_RULE) {
      if (isNegatedContext(markdown, match.index)) continue;
      issues.push({
        code: 'WEATHER_GUARANTEE',
        severity: 'error',
        message: `Contains unconditioned weather/aurora claim ("${match[0]}"). Keep northern lights, snow, and ice strictly conditional.`,
        snippet: match[0],
      });
      weatherCount++;
    }
  }

  // 3. Unsupplied discounts or invented prices
  const suppliedDiscountText = collectSuppliedDiscountsText(intake);
  const discRx = new RegExp(DISCOUNT_PATTERN.source, 'gi');
  let discMatch: RegExpExecArray | null;
  let discountCount = 0;
  while ((discMatch = discRx.exec(markdown)) !== null && discountCount < MAX_ISSUES_PER_RULE) {
    const token = discMatch[0].toLowerCase().trim();
    if (isNegatedContext(markdown, discMatch.index)) continue;
    if (!suppliedDiscountText.includes(token)) {
      issues.push({
        code: 'UNSUPPLIED_PRICE_OR_DISCOUNT',
        severity: 'error',
        message: `Mentions discount "${discMatch[0]}" that was not provided in the offer/intake.`,
        snippet: discMatch[0],
      });
      discountCount++;
    }
  }

  const allowedNums = collectAllowedNumericTokens(intake, businessProfile);
  const priceRx = new RegExp(PRICE_PATTERN.source, 'gi');
  let priceMatch: RegExpExecArray | null;
  let priceCount = 0;
  while ((priceMatch = priceRx.exec(markdown)) !== null && priceCount < MAX_ISSUES_PER_RULE) {
    const rawNum = (priceMatch[1] || priceMatch[3] || '').replace(/[\s.,]/g, '');
    if (!rawNum) continue;
    if (!allowedNums.has(rawNum)) {
      issues.push({
        code: 'UNSUPPLIED_PRICE_OR_DISCOUNT',
        severity: 'error',
        message: `Introduces unsupplied price "${priceMatch[0].trim()}". Only cite prices provided in the intake or business profile.`,
        snippet: priceMatch[0].trim(),
      });
      priceCount++;
    }
  }

  // 4. Unverified award/press claims (must match verifiedPress or intake notes)
  const verifiedTokens = extractVerifiedPressTokens(businessProfile);
  const suppliedAwardText = `${intake.notes ?? ''} ${intake.coreOffer ?? ''}`.toLowerCase();
  let awardCount = 0;
  for (const seg of copySegments) {
    if (awardCount >= MAX_ISSUES_PER_RULE) break;
    const awardRx = new RegExp(AWARD_CLAIM_PATTERN.source, 'gi');
    let am: RegExpExecArray | null;
    while ((am = awardRx.exec(seg.text)) !== null && awardCount < MAX_ISSUES_PER_RULE) {
      if (isNegatedContext(seg.text, am.index)) continue;
      const windowText = seg.text
        .slice(Math.max(0, am.index - 40), Math.min(seg.text.length, am.index + 140))
        .toLowerCase();
      const isVerified =
        verifiedTokens.some((tok) => windowText.includes(tok)) ||
        (suppliedAwardText.includes(am[0].toLowerCase()) && am[0].length > 5);
      if (!isVerified) {
        issues.push({
          code: 'UNVERIFIED_CLAIM',
          severity: 'error',
          message: `Unverified press/award claim ("${am[0]}") does not match verifiedPress in your business profile.`,
          snippet: seg.text.slice(Math.max(0, am.index - 16), am.index + am[0].length + 32),
        });
        awardCount++;
      }
    }
  }

  // 5. Superlatives & guardrails.avoid terms (warning severity — check before approving)
  if (kind !== 'research') {
    const avoidTerms = extractAvoidTerms(guardrails);
    const dynamicAvoidPattern =
      avoidTerms.length > 0
        ? new RegExp(`\\b(${avoidTerms.map(escapeRegExp).join('|')})\\b`, 'gi')
        : null;
    const superPatterns = dynamicAvoidPattern
      ? [...BASE_SUPERLATIVE_PATTERNS, dynamicAvoidPattern]
      : BASE_SUPERLATIVE_PATTERNS;

    let supCount = 0;
    for (const seg of copySegments) {
      if (supCount >= MAX_ISSUES_PER_RULE) break;
      for (const pat of superPatterns) {
        if (supCount >= MAX_ISSUES_PER_RULE) break;
        const rx = new RegExp(pat.source, 'gi');
        let sm: RegExpExecArray | null;
        while ((sm = rx.exec(seg.text)) !== null && supCount < MAX_ISSUES_PER_RULE) {
          if (isNegatedContext(seg.text, sm.index)) continue;
          issues.push({
            code: 'SUPERLATIVE',
            severity: 'warning',
            message: `Uses superlative/avoided cliché ("${sm[0]}"). Brand DNA prefers understated, concrete sensory detail.`,
            snippet: sm[0],
          });
          supCount++;
          break;
        }
      }
    }
  }

  // 6. Personal / private details (doNotMention list + family/health defaults)
  const doNotMention = Array.from(
    new Set([...(businessProfile?.doNotMention ?? []), ...DEFAULT_DO_NOT_MENTION])
  )
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (doNotMention.length > 0 && kind !== 'research') {
    const personalRx = new RegExp(`\\b(${doNotMention.map(escapeRegExp).join('|')})\\b`, 'gi');
    let personalCount = 0;
    for (const seg of [...copySegments, ...visualSegments]) {
      if (personalCount >= MAX_ISSUES_PER_RULE) break;
      const rx = new RegExp(personalRx.source, 'gi');
      let pm: RegExpExecArray | null;
      while ((pm = rx.exec(seg.text)) !== null && personalCount < MAX_ISSUES_PER_RULE) {
        if (isNegatedContext(seg.text, pm.index)) continue;
        issues.push({
          code: 'PERSONAL_DETAIL',
          severity: 'error',
          message: `Contains private/sensitive detail ("${pm[0]}"). Keep founder health and family circumstances out of marketing output.`,
          snippet: pm[0],
        });
        personalCount++;
      }
    }
  }

  // 7. Unsupplied capacity (guest counts exceeding unitCapacityGuests)
  const maxGuests = businessProfile?.unitCapacityGuests ?? 2;
  let capCount = 0;
  for (const seg of copySegments) {
    if (capCount >= MAX_ISSUES_PER_RULE) break;
    const capRx = new RegExp(CAPACITY_PATTERN.source, 'gi');
    let cm: RegExpExecArray | null;
    while ((cm = capRx.exec(seg.text)) !== null && capCount < MAX_ISSUES_PER_RULE) {
      const countVal = Number(cm[1] || cm[2]);
      if (!Number.isFinite(countVal) || countVal <= maxGuests) continue;
      // Ignore past-guest audience references like "200 previous guests"
      const around = seg.text.slice(Math.max(0, cm.index - 20), cm.index + cm[0].length + 25).toLowerCase();
      if (/(previous|past|tidigare|returning|inquir|email list)/.test(around)) continue;
      if (allowedNums.has(String(countVal))) continue;
      issues.push({
        code: 'UNSUPPLIED_CAPACITY',
        severity: 'error',
        message: `States capacity "${cm[0]}" which exceeds the business profile's ${maxGuests}-guest unit limit.`,
        snippet: cm[0],
      });
      capCount++;
    }
  }

  // 8. Invented deadlines (warning severity when copy invents booking deadlines not in intake)
  if (kind === 'social' || kind === 'email' || kind === 'ad' || kind === 'landing') {
    const suppliedDateContext =
      `${intake.dateWindow ?? ''} ${intake.startDate ?? ''} ${intake.endDate ?? ''} ${intake.coreOffer ?? ''} ${intake.notes ?? ''}`.toLowerCase();
    let deadlineCount = 0;
    for (const seg of copySegments) {
      if (deadlineCount >= MAX_ISSUES_PER_RULE) break;
      for (const pat of DEADLINE_PATTERNS) {
        const drx = new RegExp(pat.source, 'gi');
        let dm: RegExpExecArray | null;
        while ((dm = drx.exec(seg.text)) !== null && deadlineCount < MAX_ISSUES_PER_RULE) {
          const phrase = dm[1]?.trim().toLowerCase() ?? '';
          if (!phrase || suppliedDateContext.includes(phrase)) continue;
          issues.push({
            code: 'INVENTED_DEADLINE',
            severity: 'warning',
            message: `Copy adds a deadline ("${dm[0].trim()}") not supplied in the campaign window. Confirm before sending.`,
            snippet: dm[0].trim(),
          });
          deadlineCount++;
        }
      }
    }
  }

  return issues;
}