import { DEMO_MODEL_ID } from '../constants';
import defaultBusinessJson from '../data/business.json';
import type { BusinessProfile, ChatResult, ModelInfo } from '../types';
import { addDaysLocalIso, getLocalIsoDate } from '../utils/dates';
import type { AIProvider, ChatRequestOptions } from './base';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function streamText(
  text: string,
  onToken: ((delta: string) => void) | undefined,
  signal?: AbortSignal
): Promise<void> {
  if (!onToken) return;
  const words = text.split(/(\s+)/);
  for (let i = 0; i < words.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    onToken(words[i]);
    if (i % 4 === 0) {
      await sleep(16, signal);
    }
  }
}

function estimateMockUsage(messages: ChatRequestOptions['messages'], content: string) {
  const promptChars = messages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0);
  const promptTokens = Math.max(1, Math.ceil(promptChars / 4));
  const completionTokens = Math.max(1, Math.ceil(content.length / 4));
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
  };
}

function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim();
}

function extractXmlTag(source: string, tag: string): string | undefined {
  const m = source.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m?.[1] ? unescapeXml(m[1]) : undefined;
}

function resolveProfileFromSystemPrompt(sys: string): BusinessProfile {
  const base = structuredClone(defaultBusinessJson) as BusinessProfile;
  const name = extractXmlTag(sys, 'name');
  const location = extractXmlTag(sys, 'location');
  const website = extractXmlTag(sys, 'website');
  const bookingUrl = extractXmlTag(sys, 'booking_url');
  const timezone = extractXmlTag(sys, 'timezone');
  const accommodationRaw = extractXmlTag(sys, 'accommodation');
  const baselineRateRaw = extractXmlTag(sys, 'baseline_rate');
  const offeringsRaw = extractXmlTag(sys, 'offerings');
  const pressRaw = extractXmlTag(sys, 'verified_press');
  const voice = extractXmlTag(sys, 'voice');

  if (name) base.businessName = name;
  if (location) base.location = location;
  if (website) base.website = website;
  if (bookingUrl) base.bookingUrl = bookingUrl;
  if (timezone) base.timezone = timezone;
  if (accommodationRaw) {
    const capMatch = accommodationRaw.match(/\(capacity\s+(\d+)\s+guests?\)/i);
    if (capMatch) {
      base.unitCapacityGuests = Number(capMatch[1]) || base.unitCapacityGuests;
      base.accommodation = accommodationRaw.replace(/\s*\(capacity\s+\d+\s+guests?\)/i, '').trim();
    } else {
      base.accommodation = accommodationRaw;
    }
  }
  if (baselineRateRaw) {
    const rateMatch = baselineRateRaw.match(/(\d+(?:\.\d+)?)/);
    if (rateMatch) base.defaultRatePerPersonNightSek = Number(rateMatch[1]);
  }
  if (offeringsRaw) {
    const items = offeringsRaw.split(';').map((s) => s.trim()).filter(Boolean);
    if (items.length > 0) base.offerings = items;
  }
  if (sys.includes('<business_profile')) {
    if (pressRaw) {
      base.verifiedPress = pressRaw.split(';').map((s) => s.trim()).filter(Boolean);
    } else {
      base.verifiedPress = [];
    }
  }
  if (voice) base.voice = voice;

  return base;
}

function formatSiteHost(bp: BusinessProfile): string {
  const raw = bp.bookingUrl || bp.website || 'your website';
  return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function extractVerifiedPressKeywords(bp: BusinessProfile): string[] {
  const stop = new Set(['featured', 'named', 'listed', 'sweden', 'nine', 'hidden', 'island', 'escapes']);
  const words: string[] = [];
  for (const line of bp.verifiedPress) {
    for (const token of line.toLowerCase().split(/[^a-zåäö0-9]+/i)) {
      if (token.length >= 4 && !stop.has(token)) words.push(token);
    }
  }
  return Array.from(new Set(words));
}

export class MockProvider implements AIProvider {
  readonly id = 'mock' as const;

  async validateKey(): Promise<boolean> {
    return true;
  }

  async listModels(): Promise<ModelInfo[]> {
    return [
      {
        id: DEMO_MODEL_ID,
        name: 'Studio Demo Model (Offline)',
        contextWindow: 128000,
        free: true,
        bestFor: ['demo', 'captions', 'strategy'],
        providerNotes: 'Simulated responses grounded in your Brand DNA and Business Profile.',
      },
    ];
  }

  async chat(options: ChatRequestOptions): Promise<ChatResult> {
    const sys = options.messages.find((m) => m.role === 'system')?.content ?? '';
    const lastUser = [...options.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const lowerUser = lastUser.toLowerCase();

    await sleep(options.responseFormat === 'json_object' ? 140 : 280, options.signal);

    // Structured JSON Campaign Engine steps
    if (
      options.responseFormat === 'json_object' ||
      (sys.includes('structured marketing campaign engine') &&
        lastUser.includes('Required JSON schema shape:'))
    ) {
      const jsonContent = this.structuredJsonResponse(sys, lastUser);
      return {
        content: jsonContent,
        model: options.model || DEMO_MODEL_ID,
        finishReason: 'stop',
        usage: estimateMockUsage(options.messages, jsonContent),
      };
    }

    // Prefer the explicit stage from the orchestrator; fall back to sniffing the
    // prompt for older callers/tests.
    const stage =
      options.stage ??
      (sys.includes('<delegation_protocol>')
        ? 'planner'
        : sys.includes('<handoff>')
          ? 'expert'
          : 'synthesis');

    // Stage 1: Jennifer orchestration planner
    if (stage === 'planner') {
      const hasHistory = options.messages.some((m) => m.role === 'assistant');
      const content = this.planResponse(lowerUser, lastUser, sys, hasHistory);
      return {
        content,
        model: options.model || DEMO_MODEL_ID,
        finishReason: 'stop',
        usage: estimateMockUsage(options.messages, content),
      };
    }

    // Stage 2: Specialist expert execution
    if (stage === 'expert') {
      const content = this.expertResponse(sys, lowerUser, lastUser);
      return {
        content,
        model: options.model || DEMO_MODEL_ID,
        finishReason: 'stop',
        usage: estimateMockUsage(options.messages, content),
      };
    }

    // Stage 3/4: Jennifer synthesis or direct answer (streams to UI)
    const expertOutputsBlock =
      options.messages.find((m) => m.content.includes('<expert_outputs>'))?.content ?? '';
    const synthesized = this.synthesizeResponse(expertOutputsBlock, lowerUser, sys);
    await streamText(synthesized, options.onToken, options.signal);
    return {
      content: synthesized,
      model: options.model || DEMO_MODEL_ID,
      finishReason: 'stop',
      usage: estimateMockUsage(options.messages, synthesized),
    };
  }

  private structuredJsonResponse(sys: string, userPrompt: string): string {
    const bp = resolveProfileFromSystemPrompt(sys);
    const siteHost = formatSiteHost(bp);
    const brandTag =
      `#${bp.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'studio'}`;
    const pressLine = bp.verifiedPress[0] ?? '';
    const guestCap = bp.unitCapacityGuests;

    const schemaMatch = `${sys}\n${userPrompt}`.match(/"schema_type"\s*:\s*"([a-z_]+)"/i);
    const schemaType = schemaMatch?.[1]?.toLowerCase() ?? 'strategy';

    const offerMatch = userPrompt.match(/coreOffer["']?\s*:\s*"([^"]+)"/i);
    const windowMatch = userPrompt.match(/dateWindow["']?\s*:\s*"([^"]+)"/i);
    const budgetMatch = userPrompt.match(/budgetCeiling["']?\s*:\s*"([^"]+)"/i);
    const hoursMatch = userPrompt.match(/hoursPerWeek["']?\s*:\s*"([^"]+)"/i);
    const refMatch = userPrompt.match(/referencePhoto["']?\s*:\s*"([^"]*)"/i);

    const coreOffer = offerMatch?.[1] || bp.defaultOffer || 'Wood-fired sauna and cold-lake stay';
    const dateWindow = windowMatch?.[1] || 'Upcoming 4-week window';
    const budgetCeiling = budgetMatch?.[1] || bp.budgetDefaults?.[0] || '0 SEK (owned channels only)';
    const hoursPerWeek = hoursMatch?.[1] || '4–6 hrs/week';
    const hasRef = Boolean(refMatch?.[1]?.trim());

    if (schemaType === 'strategy') {
      return JSON.stringify({
        headline: `${coreOffer} — Lean Direct-Booking Plan (${dateWindow})`,
        positioning:
          'Lead with sensory warmth and unhurried nature rather than luxury clichés. Prioritize owned guest relationships first, then low-effort authentic social.',
        primaryOffer: coreOffer,
        primaryCta: `View open dates at ${siteHost}`,
        messagePillars: [
          'Wood-fired sauna warmth and crisp lake stillness',
          `Strictly ${guestCap} guests at a time — quiet, unhurried pace`,
          pressLine ? `Conditional weather honesty & verified editorial trust` : 'Conditional weather honesty & grounded local trust',
        ],
        keyDates: [dateWindow],
        forbiddenClaims: [
          'No guaranteed northern lights, snow, or ice',
          'No unapproved discounts or invented prices',
          'No structures or scenes absent from a supplied reference photo',
        ],
        rankedChannels: [
          {
            channel: 'Email',
            priority: 1,
            rationale: 'Warmest audience with zero media spend and immediate booking intent.',
          },
          {
            channel: 'Instagram',
            priority: 2,
            rationale: 'Atmospheric reels and carousels shot in one afternoon on an iPhone.',
          },
          {
            channel: 'Website',
            priority: 3,
            rationale: 'Clear seasonal dates, sauna/ice-bath offer details, and direct booking link.',
          },
        ],
        phases: [
          {
            title: 'Phase 1: Owned Outreach & Booking Page Check',
            timing: 'Days 1–3',
            tasks: [
              'Confirm open nights on the booking calendar and verify booking link works on mobile',
              'Send direct email invite to past guests and prior inquiries',
              'Capture 4 short atmospheric iPhone clips in one 45-minute session',
            ],
          },
          {
            title: 'Phase 2: Organic Cadence & Proof',
            timing: 'Weeks 1–2',
            tasks: [
              'Publish Instagram Post 1 (SV/EN) highlighting warmth and lake stillness',
              pressLine
                ? 'Publish Instagram Post 2 highlighting verified editorial press recognition'
                : 'Publish Instagram Post 2 highlighting seasonal calm and direct booking link',
              'Check direct booking inquiries after 7 days before spending any ad budget',
            ],
          },
        ],
        assumptions: [
          `Owner workload capped at ${hoursPerWeek}`,
          `Budget ceiling: ${budgetCeiling}`,
          'Weather, snow, ice, and northern lights remain conditional and never promised',
        ],
        risks: [
          'Weather variability may affect ice/aurora expectations — keep copy conditional',
          'Limited capacity requires answering booking inquiries promptly on open days',
        ],
        stopSpendThreshold:
          'Do not activate paid ads unless owned email outreach leaves open target nights; if running paid ads, pause at 50% of budget if cost per qualified inquiry exceeds expectations.',
      });
    }

    if (schemaType === 'social') {
      return JSON.stringify({
        posts: [
          {
            platform: 'Instagram',
            format: 'Reel',
            hook: 'Bastu och frostig sjöluft. / Wood-fired warmth against crisp lake air.',
            bodySv:
              `Vedeldad bastu vid vattnet i ${bp.location}, tystnad i skogen och ett lugnt andetag långt bort från vardagen. Klara vinterkvällar visar sig ibland norrskenet ovanför trädtopparna.`,
            bodyEn:
              `Wood-fired sauna warmth by the lake in ${bp.location}, quiet forest air, and time to slow down. On clear nights, northern lights sometimes appear above the treeline.`,
            ctaSv: `Se lediga datum på ${siteHost}`,
            ctaEn: `View open dates at ${siteHost}`,
            hashtags: [brandTag, '#bastu', '#slowtravel', '#nordicnature'],
            visualDirection: hasRef
              ? `Frame anchored to confirmed reference (${refMatch?.[1]}), single slow camera move in soft natural light.`
              : 'Close-up of steam rising off warm birch embers and dark water ripples at blue hour (atmosphere only, no structures).',
          },
          {
            platform: 'Instagram',
            format: 'Carousel',
            hook: `${guestCap} platser. En stilla kväll. / ${guestCap} spots. One quiet night.`,
            bodySv: pressLine
              ? `Enkelt, varmt och stilla — bastu och kallt dopp i egen takt. ${pressLine}.`
              : 'Enkelt, varmt och stilla — bastu och kallt dopp i egen takt vid vattnet.',
            bodyEn: pressLine
              ? `Simple, warm, unhurried — sauna and cold water at your own pace. ${pressLine}.`
              : 'Simple, warm, unhurried — sauna and cold water at your own pace by the lake.',
            ctaSv: 'Boka din vistelse via länken',
            ctaEn: 'Reserve your stay via link',
            hashtags: [brandTag, '#swedishnature', '#winterreset'],
            visualDirection:
              'Three static tactile frames: frosted pine needles, lantern light on dark lake stones, hands lifting a stoneware mug (atmosphere only).',
          },
        ],
      });
    }

    if (schemaType === 'email') {
      const audMatch = userPrompt.match(
        /Email audience:\s*"?(past_guests|warm_inquiries|b2b_partners|opted_in_list)"?/i
      );
      const audience = (audMatch?.[1] as
        | 'past_guests'
        | 'warm_inquiries'
        | 'b2b_partners'
        | 'opted_in_list'
        | undefined) ?? 'past_guests';

      if (audience === 'b2b_partners') {
        return JSON.stringify({
          audience,
          subjectSv: `Samarbete i vinter — ${bp.businessName}`,
          subjectEn: `Winter partnership note — ${bp.businessName}`,
          previewText: `Direct seasonal stays in ${bp.location}`,
          bodySv:
            `Hej,\n\nVi hör av oss till utvalda lokala partners inför vintern i ${bp.location}. Vi har öppnat ett fåtal datum för småskaliga vistelser med vedeldad bastu och sjöbad (högst ${guestCap} gäster åt gången) och tar gärna emot förfrågningar från era gäster.${
              pressLine ? `\n\n${pressLine}.` : ''
            }\n\nHör gärna av er direkt om ni vill veta mer.`,
          bodyEn:
            `Hello,\n\nWe are reaching out to selected local and travel partners ahead of winter in ${bp.location}. We have opened a limited number of quiet dates for small private stays with wood-fired sauna and lake cold plunge (strictly ${guestCap} guests at a time).${
              pressLine ? `\n\n${pressLine}.` : ''
            }\n\nFeel free to reply directly if your guests would enjoy an unhurried nature stay.`,
          ctaSv: `Läs mer på ${siteHost}`,
          ctaEn: `See details at ${siteHost}`,
          sendNotes: 'Send only to verified B2B hospitality or tourism partners who opted in.',
        });
      }

      if (audience === 'warm_inquiries') {
        return JSON.stringify({
          audience,
          subjectSv: 'Uppföljning: lediga vinterdatum vid sjön',
          subjectEn: 'Follow-up: open winter dates by the lake',
          previewText: `${coreOffer} · ${dateWindow}`,
          bodySv:
            `Hej igen!\n\nTack för att ni hörde av er till ${bp.businessName} tidigare. Vi har nu öppnat några lugna vinterdatum i ${bp.location} med vedeldad bastu och kallt sjövatten. Klara kvällar syns ibland stjärnhimmel och norrsken över vattnet.`,
          bodyEn:
            `Hello again,\n\nThank you for your earlier inquiry with ${bp.businessName}. We have just released a few quiet winter dates in ${bp.location} with wood-fired sauna and cold lake water. On clear evenings, open stars and occasional northern lights appear above the treeline.`,
          ctaSv: `Se lediga datum på ${siteHost}`,
          ctaEn: `Check open dates at ${siteHost}`,
          sendNotes: 'Send to recent warm booking inquiries who asked about seasonal dates.',
        });
      }

      if (audience === 'opted_in_list') {
        return JSON.stringify({
          audience,
          subjectSv: 'Vinterstillhet vid sjön — nya datum släppta',
          subjectEn: 'Winter stillness by the lake — new dates open',
          previewText: `${coreOffer} · ${dateWindow}`,
          bodySv:
            `Hej,\n\nFör dig som följer våra nyhetsbrev: vi har öppnat stilla nätter i ${bp.location} med vedeldad bastu och frisk vinterluft — högst ${guestCap} gäster åt gången. Klara nätter visar sig ibland norrskenet ovanför träden.`,
          bodyEn:
            `Hello,\n\nFor our newsletter subscribers: we have opened quiet nights in ${bp.location} with wood-fired sauna warmth and crisp winter air — strictly ${guestCap} guests at a time. On clear nights, northern lights sometimes drift above the trees.`,
          ctaSv: `Utforska datum på ${siteHost}`,
          ctaEn: `Explore dates at ${siteHost}`,
          sendNotes: 'Send only to opted-in subscribers with clear unsubscribe link.',
        });
      }

      return JSON.stringify({
        audience: 'past_guests',
        subjectSv: 'Vedeldad bastu vid sjön — lediga datum',
        subjectEn: 'Wood-fired sauna & quiet lake nights — open dates',
        previewText: `${coreOffer} · ${dateWindow}`,
        bodySv:
          `Hej!\n\nVi öppnar nu några lugna datum vid sjön i ${bp.location} för er som längtar efter vedeldad bastu, krispig luft och stillhet. Under klara kvällar öppnar sig stjärnhimlen över vattnet — och ibland även norrskenet.${
            pressLine ? `\n\n${pressLine}.` : ''
          } Hör gärna av er om ett datum passar er.`,
        bodyEn:
          `Hello again,\n\nWe are opening a small set of quiet nights by the lake in ${bp.location} for guests seeking wood-fired sauna warmth, crisp air, and unhurried stillness. On clear evenings the sky opens wide above the water — with northern lights appearing when conditions allow.${
            pressLine ? `\n\n${pressLine}.` : ''
          } Reply directly or check open nights below.`,
        ctaSv: `Se lediga datum på ${siteHost}`,
        ctaEn: `Explore open dates at ${siteHost}`,
        sendNotes: 'Send first to past guests and warm inquiries before running any paid promotion.',
      });
    }

    if (schemaType === 'ad') {
      const countMatch = userPrompt.match(/EXACTLY\s+(\d+)\s+distinct\s+ad\s+variants/i);
      const requestedCount = countMatch ? Math.max(1, Math.min(6, Number(countMatch[1]))) : 2;
      const formatsMatch = userPrompt.match(/Target ad formats:\s*([^\n.]+)/i);
      const requestedFormats = formatsMatch
        ? formatsMatch[1]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : ['tiktok_9x16', 'ig_feed_4x5'];

      const buildFormatNotes = () => {
        const notes: Record<string, string> = {};
        if (requestedFormats.includes('tiktok_9x16')) {
          notes.tiktok_9x16 = 'Keep headline clear of bottom 20% UI zone; center sensory cue.';
        }
        if (requestedFormats.includes('ig_feed_4x5')) {
          notes.ig_feed_4x5 = 'Keep primary hook in first 125 characters before fold.';
        }
        if (requestedFormats.includes('ig_story_9x16')) {
          notes.ig_story_9x16 = 'Leave top 12% and bottom 14% clear for story controls.';
        }
        if (requestedFormats.includes('fb_link_1_91x1')) {
          notes.fb_link_1_91x1 = 'Headline appears beside horizontal frame; use concise CTA.';
        }
        if (requestedFormats.includes('ig_square_1x1')) {
          notes.ig_square_1x1 = 'Balanced 1:1 text line near upper or lower third.';
        }
        if (requestedFormats.includes('fb_feed_4x5')) {
          notes.fb_feed_4x5 = 'Pair vertical crop with two short sentences.';
        }
        return Object.keys(notes).length > 0 ? notes : undefined;
      };

      const variantPool = [
        {
          angle: 'Sensory stillness',
          headlineSv: 'Bastu. Kallt vatten. Stillhet.',
          headlineEn: 'Sauna. Cold water. Stillness.',
          primaryTextSv:
            `Varm vedeldad bastu vid sjön och lugna kvällar i ${bp.location}. För ${guestCap} gäster åt gången.`,
          primaryTextEn:
            `Wood-fired sauna by the lake and quiet nights in ${bp.location}. Strictly ${guestCap} guests at a time.`,
          cta: 'Check open dates',
          visualDirection:
            'Slow static close-up of lantern glow reflecting on dark water ripples at dusk (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
        {
          angle: pressLine ? 'Editorial trust' : 'Unhurried retreat',
          headlineSv: 'Stillhet vid sjön',
          headlineEn: 'Quiet nights by the water',
          primaryTextSv: pressLine
            ? `${pressLine}. Klara nätter syns ibland norrsken över vattnet.`
            : 'Ved i kaminen, frisk sjöluft och tid att varva ner. Klara nätter syns ibland norrsken över vattnet.',
          primaryTextEn: pressLine
            ? `${pressLine}. On clear nights, northern lights sometimes drift above the trees.`
            : 'Birch fire, crisp lake air, and time to slow down. On clear nights, northern lights sometimes drift above the trees.',
          cta: 'Learn more',
          visualDirection:
            'Tactile frame of glowing birch logs and rising steam in cool blue-hour light (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
        {
          angle: 'Contrast of fire and frost',
          headlineSv: 'Varm glöd i vinterkylan',
          headlineEn: 'Warm embers in winter air',
          primaryTextSv:
            `Kliv från sprakande björkved ut i krispig sjöluft i ${bp.location}. Utan brådska eller folkmassor.`,
          primaryTextEn:
            `Step from crackling birch warmth into crisp lakeside air in ${bp.location}. No rush, no crowds.`,
          cta: 'View dates',
          visualDirection:
            'Close-up of frosted pine needles beside soft amber firelight glow on natural wood (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
        {
          angle: 'Two-guest solitude',
          headlineSv: `Tid för ${guestCap} vid vattnet`,
          headlineEn: `Unhurried stay for ${guestCap}`,
          primaryTextSv:
            `En stilla paus för ${guestCap} gäster med bastu och sjö i ${bp.location}. Klara nätter öppnar stjärnhimlen sig.`,
          primaryTextEn:
            `A quiet winter reset for ${guestCap} guests with sauna and lake access in ${bp.location}. Clear skies bring starlight when conditions allow.`,
          cta: 'Book stay',
          visualDirection:
            'Warm hands lifting a dark stoneware mug above drifting steam at dawn (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
        {
          angle: 'Morning silence',
          headlineSv: 'Lugn vintermorgon vid sjön',
          headlineEn: 'Quiet winter dawn by the lake',
          primaryTextSv:
            `Vakna till tystnad, frost och rykande kaffe vid sjön i ${bp.location}.`,
          primaryTextEn:
            `Wake to frost, deep silence, and steaming coffee beside dark lake water in ${bp.location}.`,
          cta: 'See availability',
          visualDirection:
            'Soft golden morning light catching mist above dark unfrozen water (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
        {
          angle: 'Midweek pause',
          headlineSv: 'Vardagslugn utan skärmar',
          headlineEn: 'Midweek calm, unplugged',
          primaryTextSv:
            `Lämna vardagstempot några nätter för vedeldad bastu och skogsluft i ${bp.location}.`,
          primaryTextEn:
            `Leave weekday noise behind for wood-fired sauna warmth and forest air in ${bp.location}.`,
          cta: 'Check open nights',
          visualDirection:
            'Natural linen texture and warm lantern gleam against shadowed pine bark (atmosphere only).',
          formatNotes: buildFormatNotes(),
        },
      ];

      return JSON.stringify({
        variants: variantPool.slice(0, requestedCount),
      });
    }

    if (schemaType === 'calendar') {
      const startMatch = userPrompt.match(/startDate["']?\s*:\s*"(\d{4}-\d{2}-\d{2})"/i);
      const localToday = getLocalIsoDate();
      const baseDate = startMatch?.[1] && startMatch[1] > localToday ? startMatch[1] : localToday;
      const fmtDate = (offsetDays: number) => addDaysLocalIso(baseDate, offsetDays);

      const channelsMatch = userPrompt.match(/"channels"\s*:\s*\[([^\]]*)\]/i);
      const parsedChannels = channelsMatch
        ? Array.from(channelsMatch[1].matchAll(/"([^"]+)"/g)).map((m) => m[1])
        : [];
      const pickChannel = (preferred: string, fallbackIdx: number) => {
        if (parsedChannels.length === 0) return preferred;
        const found = parsedChannels.find((c) => c.toLowerCase().includes(preferred.toLowerCase()));
        return found ?? parsedChannels[fallbackIdx % parsedChannels.length];
      };
      const maxMatch = userPrompt.match(/"maxPostsPerWeek"\s*:\s*(\d+)/i);
      const maxPerWeek = maxMatch ? Math.max(1, Number(maxMatch[1])) : 2;
      const offsets = maxPerWeek <= 1 ? [1, 8, 15, 22] : [1, 3, 8, 15];

      return JSON.stringify({
        summary: `Lean schedule matched to ${hoursPerWeek}, starting with owned email and 1–2 atmospheric social posts per week.`,
        items: [
          {
            date: fmtDate(offsets[0]),
            channel: pickChannel('Email', 0),
            item: 'Send past-guest & inquiry email',
            notes: 'Highlight open dates and core sauna/lake experience; single clear booking link.',
            cta: 'Check open nights',
          },
          {
            date: fmtDate(offsets[1]),
            channel: pickChannel('Instagram', 1),
            item: 'Reel: Warm embers & crisp lake air (SV/EN)',
            notes: '12s static iPhone clip of steam and firelight — atmosphere only.',
            cta: 'Link in bio',
          },
          {
            date: fmtDate(offsets[2]),
            channel: pickChannel('Instagram', 1),
            item: pressLine
              ? 'Carousel: Verified press & winter ritual'
              : 'Carousel: Sensory winter lake ritual',
            notes: '3 tactile atmosphere stills shot in one afternoon.',
            cta: 'Save or book',
          },
          {
            date: fmtDate(offsets[3]),
            channel: pickChannel('Website', 0),
            item: 'Check inquiry volume & open calendar slots',
            notes: 'Review responses before committing additional time or budget.',
            cta: 'Update availability',
          },
        ],
      });
    }

    if (schemaType === 'video') {
      const shotCountMatch = userPrompt.match(/EXACTLY\s+(\d+)\s+atmospheric\s+shots/i);
      const requestedShots = shotCountMatch ? Math.max(1, Math.min(5, Number(shotCountMatch[1]))) : 3;
      const shotPool = [
        {
          shotNumber: 1,
          durationSec: 6,
          scene: hasRef
            ? `Anchored to confirmed reference (${refMatch?.[1]}), gentle breeze across surrounding reeds in twilight.`
            : 'Close-up of glowing birch embers and drifting sparks against cool twilight air.',
          feeling: 'Quiet warmth against crisp cold',
          camera: '1x lens, static frame, shallow depth of field',
          lightAndColor: 'Amber firelight against muted charcoal and blue hour',
          referenceRequired: hasRef,
        },
        {
          shotNumber: 2,
          durationSec: 5,
          scene: 'Steam rising slowly over dark cold water with frosted pine needles in soft foreground.',
          feeling: 'Crisp stillness before dusk',
          camera: 'Continuous slow pan right, natural water motion only',
          lightAndColor: 'Soft blue-hour sidelight, moss and slate tones',
          referenceRequired: false,
        },
        {
          shotNumber: 3,
          durationSec: 6,
          scene: 'Hands in thick wool cuffs lifting a warm stoneware mug in soft morning light.',
          feeling: 'Unhurried comfort at dawn',
          camera: 'Macro tactile close-up, static',
          lightAndColor: 'Golden-hour warmth, cream and natural wood tones',
          referenceRequired: false,
        },
        {
          shotNumber: 4,
          durationSec: 5,
          scene: 'Snow crystals resting on dark shore stones catching soft amber lantern reflection.',
          feeling: 'Gentle winter contrast',
          camera: 'Slow push-in, static tripod feel',
          lightAndColor: 'Deep dusk indigo and warm lantern amber',
          referenceRequired: false,
        },
        {
          shotNumber: 5,
          durationSec: 6,
          scene: 'Fine winter mist drifting across quiet dark lake ripples in early morning calm.',
          feeling: 'Deep peaceful solitude',
          camera: 'Locked static wide horizon close on water',
          lightAndColor: 'Pale dawn silver and cool slate blue',
          referenceRequired: false,
        },
      ];
      return JSON.stringify({
        shots: shotPool.slice(0, requestedShots),
      });
    }

    if (schemaType === 'landing') {
      return JSON.stringify({
        heroHeadlineSv: `Lugna nätter vid vattnet i ${bp.location}`,
        heroHeadlineEn: `Quiet nights by the water in ${bp.location}`,
        subheadlineSv: `Vedeldad bastu, kallt sjövatten och tid att bara vara — för ${guestCap} gäster åt gången.`,
        subheadlineEn: `Wood-fired sauna, cold lake water, and unhurried stillness — strictly ${guestCap} guests at a time.`,
        sections: [
          {
            title: 'The Experience',
            bodySv: 'En avskild vistelse med vedeldad bastu, sjö och skog precis utanför. Under klara nätter syns ibland stjärnhimmel och norrsken över vattnet.',
            bodyEn: 'An unhurried stay with a wood-fired sauna, lake, and forest at your doorstep. On clear nights, open stars and occasional northern lights appear.',
          },
          {
            title: pressLine ? 'Editorial Recognition' : 'Unhurried Hosting',
            bodySv: pressLine
              ? `Uppmärksammad som ${pressLine}.`
              : 'Personligt värdskap med fokus på enkelhet, värme och naturens egen rytm.',
            bodyEn: pressLine
              ? `Recognized as ${pressLine}.`
              : 'Owner-hosted hospitality centered on simplicity, warmth, and the quiet rhythm of the lake.',
          },
        ],
        ctaSv: 'Se lediga datum',
        ctaEn: 'View open dates',
      });
    }

    if (schemaType === 'image_prompts') {
      const refDesc = refMatch?.[1]?.trim();
      const negPrompt = hasRef
        ? 'extra unverified structures, crowds, posed stock models, neon lighting, text overlays, watermarks'
        : 'buildings, cabins, huts, cottages, docks, piers, jetties, boats, crowds, stock models, text overlays, logos, watermarks';
      const honestyNote = hasRef
        ? `Reference supplied (${refDesc}) — use your reference photo as image input in your tool and keep natural scenery accurate.`
        : 'Atmosphere-only prompt (referenceRequired: false) — no buildings or silhouettes implied. Copy into an external image tool.';

      return JSON.stringify({
        prompts: [
          {
            purpose: 'ad',
            forVariantIndex: 0,
            aspect: 'ig_feed_4x5',
            promptEn: hasRef
              ? `Editorial Nordic photography using reference "${refDesc}" at blue-hour dusk beside calm winter lake water, soft rising warmth mist, understated natural light, clean 4:5 negative space for headline.`
              : 'Editorial Nordic nature photography at blue-hour dusk: faint warm mist rising over dark calm winter lake water, birch twigs coated in delicate hoarfrost, low amber lantern glow in the snow, overcast soft sky, generous clean negative space for headline.',
            promptSv: hasRef
              ? `Redaktionellt nordiskt fotografi baserat på referensen "${refDesc}" i blå skymning vid lugnt vintervatten, mjuk ånga och naturligt ljus, ren negativ yta i 4:5 för rubrik.`
              : 'Redaktionellt nordiskt naturfoto i blå skymning: stilla mörkt vintervatten med tunn dimma, frostnupna björkkvistar och mjukt varmt sken mot snön, ren negativ yta för rubrik.',
            negativePromptEn: negPrompt,
            referenceRequired: hasRef,
            honestyNote,
          },
          {
            purpose: 'ad',
            forVariantIndex: 1,
            aspect: 'tiktok_9x16',
            promptEn: hasRef
              ? `Vertical 9:16 morning frame anchored on reference "${refDesc}", crisp lake air, pale silver sunlight, grounded documentary realism.`
              : 'Vertical 9:16 editorial close-up of weathered dark timber grain meeting swirling sauna steam against deep winter indigo mist, soft diffused daylight, calm tactile Nordic minimalism.',
            promptSv: hasRef
              ? `Stående 9:16 morgonbild utifrån referensen "${refDesc}" med klar sjöluft och blekt morgonljus.`
              : 'Stående 9:16 närbild på mörkt väderbitet trä och lätt vattenånga mot kall vinterdimma, mjukt dagsljus och stilla nordisk minimalism.',
            negativePromptEn: negPrompt,
            referenceRequired: hasRef,
            honestyNote,
          },
          {
            purpose: 'ad',
            forVariantIndex: 2,
            aspect: 'ig_story_9x16',
            promptEn: hasRef
              ? `Vertical 9:16 twilight still frame based on "${refDesc}", quiet star-ready horizon and subtle golden interior warmth.`
              : 'Vertical 9:16 quiet winter night sky beginning to clear over dark still lake water with distant evergreen reflection, soft natural twilight grain, peaceful empty horizon without guaranteed aurora.',
            promptSv: hasRef
              ? `Stående 9:16 skymningsbild utifrån "${refDesc}" med stilla horisont och diskret värme.`
              : 'Stående 9:16 lugn vinterskymning över blankt mörkt vatten med stilla spegling av granskog, naturligt ljus utan överdrivna effekter.',
            negativePromptEn: negPrompt,
            referenceRequired: hasRef,
            honestyNote,
          },
          {
            purpose: 'ad',
            forVariantIndex: 3,
            aspect: 'fb_link_1_91x1',
            promptEn: hasRef
              ? `Landscape 1.91:1 editorial scene referencing "${refDesc}" with calm water reflection and natural Nordic winter palette.`
              : 'Horizontal 1.91:1 still-life editorial photograph of two handmade stoneware tea cups resting on rough frost-dusted timber beside steaming warm air and pine needles, soft morning light.',
            promptSv: hasRef
              ? `Liggande 1.91:1 redaktionell bild utifrån "${refDesc}" med stilla vattenspegling.`
              : 'Liggande 1.91:1 stilleben av två handgjorda stengodskoppar på frostigt trä med lätt ånga och tallbarr i mjukt morgonljus.',
            negativePromptEn: negPrompt,
            referenceRequired: hasRef,
            honestyNote,
          },
          {
            purpose: 'landing_hero',
            aspect: '16:9',
            promptEn: hasRef
              ? `Wide 16:9 Nordic editorial hero image grounded in "${refDesc}", peaceful calm lake horizon, ample open negative space on left third for headline.`
              : 'Wide 16:9 calm Nordic lake horizon at winter dusk: dark glossy water, drifting wisps of gentle mist, frost-rimmed sedge grass, warm muted twilight glow, uncluttered left third for web hero copy.',
            promptSv: hasRef
              ? `Bred 16:9 nordisk huvudbild baserad på "${refDesc}" med lugn sjöhorisont och ren yta till vänster för rubrik.`
              : 'Bred 16:9 stilla nordisk sjöhorisont i vinterskymning: mörkt blankt vatten, tunn dimma, frostigt sjögräs och gott om ren yta till vänster för rubrik.',
            negativePromptEn: negPrompt,
            referenceRequired: hasRef,
            honestyNote,
          },
        ],
      });
    }

    // research
    return JSON.stringify({
      title: `Positioning & Channel Brief — ${coreOffer}`,
      question: `How can ${coreOffer} convert high-intent guests within ${hoursPerWeek}?`,
      findings: [
        {
          point: 'Direct outreach to past guests consistently outperforms cold ads for low-capacity nature stays.',
          confidence: 'high',
          dateContext: '2025–2026 Nordic micro-hospitality baseline',
        },
        {
          point: 'Bilingual SV/EN communication captures both domestic weekenders and European road-trippers.',
          confidence: 'high',
          dateContext: 'Ongoing regional travel behavior',
        },
        {
          point: 'Honest weather expectations (never guaranteeing aurora or ice) reduce refund friction and protect reviews.',
          confidence: 'high',
          dateContext: 'Seasonal eco-tourism practice',
        },
      ],
      implications: [
        'Lead every seasonal push with owned email before allocating paid ad budget.',
        'Keep visual framing grounded in genuine sensory atmosphere rather than staged luxury.',
      ],
      toVerify: [
        'Current regional event dates with local tourism boards',
        'Mobile checkout load time on your booking page',
      ],
      freshnessNote: 'Demo Mode offline synthesis — verify live seasonal listings and local dates directly.',
    });
  }

  private planResponse(lower: string, original: string, sys: string, hasHistory: boolean): string {
    const bp = resolveProfileFromSystemPrompt(sys);
    const pressProof = bp.verifiedPress[0] || 'verified editorial recognition from your profile';
    const rateSummary =
      bp.defaultRatePerPersonNightSek > 0
        ? `${bp.defaultRatePerPersonNightSek} SEK/person/night`
        : 'standard nightly rate';
    const offeringsFocus = bp.offerings.slice(0, 2).join(', ') || bp.accommodation;

    const isGreeting =
      /^(hej|hi|hello|hey|tack|thanks|thank you|who are you|what can you do)/i.test(original.trim()) &&
      original.trim().length < 60;

    if (isGreeting) {
      return `<response>
Hej! I'm Jennifer, your marketing partner for ${bp.businessName}.

Tell me what you're working on — Instagram captions, a seasonal booking campaign, pricing scenarios, or atmospheric visual briefs — and I'll handle it while keeping every word aligned with your Brand DNA and honesty rule.

*You're currently in Demo Mode, so you can explore the full workflow without an API key.*
</response>`;
    }

    // Underspecified first turn ("we really need bookings for the winter, like now. what can you do")
    if (
      !hasHistory &&
      original.trim().length < 110 &&
      /(bookings|bokningar)/i.test(lower) &&
      !/(sek|kr|list|lista|email|mejl|instagram)/i.test(lower)
    ) {
      return `<response>
I can help you build a focused seasonal plan right away, but I want to match it to what you can realistically execute this week.

Before I draft anything: **how many hours/people do you have available right now, do you have an existing guest list or ad budget in mind, and which experience (${offeringsFocus}) do you want to push first?**
</response>`;
    }

    // Email request (EN / SV)
    if (/\b(email|e-?mail|mejl|epost|nyhetsbrev|our list)\b/i.test(lower)) {
      return `<response>
I'll draft a ready-to-send email tailored to your past guests and inquiries, weaving in your verified proof points and Brand DNA. One moment.
</response>
<delegate expert="Copywriter">
  <task>Write an email campaign version for the past-guest and inquiry list (${original}).</task>
  <context>Carry forward confirmed session facts (past guests & inquiries list, ${offeringsFocus}, and ${pressProof}). Do not mention personal family/health details.</context>
  <constraints>Ready to paste into an email tool, one clear CTA, weather/aurora conditional, bilingual or crisp EN/SV per context.</constraints>
</delegate>`;
    }

    // Refinement / shorten / less poetic (EN / SV)
    if (/(shorter|kortare|less poetic|mindre poetisk|tighten|simplify)/i.test(lower)) {
      return `<response>
I'll tighten all the drafted variants so they are shorter and more direct while keeping your Brand DNA, proof points, and weather honesty intact.
</response>
<delegate expert="Copywriter">
  <task>Refine and shorten all prior caption variants (${original}).</task>
  <context>Preserve every verified proof point (${pressProof}) and keep aurora/weather phrasing conditional. No personal family/health hooks.</context>
  <constraints>Bilingual SV and EN pairs, noticeably shorter and less poetic, one CTA per variant, atmosphere-only visual direction.</constraints>
</delegate>`;
    }

    // Pricing / budget / ROI (EN / SV including kr/sek)
    if (/(pricing|roi|price|budget|\d+\s*(?:kr|sek))/i.test(lower)) {
      const pressKeywords = extractVerifiedPressKeywords(bp);
      const alsoAwards =
        /(award|utmärkelse|press)/i.test(lower) ||
        pressKeywords.some((kw) => lower.includes(kw));

      if (alsoAwards) {
        return `<response>
I'll recalibrate the plan around your stated ad budget, run the break-even math with a clear stop/spend threshold, and weave your verified press into fresh bilingual ad copy.
</response>
<delegate expert="Marketing Strategist">
  <task>Update the campaign mix around the stated ad budget and proof points (${original}).</task>
  <context>Respect limited owner capacity and prioritize owned email list before paid ads.</context>
  <constraints>Ranked channels (email first), realistic 2-week timeline.</constraints>
</delegate>
<delegate expert="Business & Pricing Analyst">
  <task>Calculate break-even booking math and a stop/spend threshold for the stated ad budget (${original}).</task>
  <context>Capacity ${bp.unitCapacityGuests} guests per unit, baseline anchor ${rateSummary}.</context>
  <constraints>Show step-by-step arithmetic, all assumptions, and one concrete stop/spend threshold.</constraints>
</delegate>
<delegate expert="Copywriter">
  <task>Draft Instagram ad variants using the verified press mention sparingly as trust proof.</task>
  <context>Seasonal focus (${offeringsFocus}), bilingual SV + EN.</context>
  <constraints>Bilingual SV + EN, atmosphere-only visuals, no invented structures, no aurora promises.</constraints>
</delegate>`;
      }

      return `<response>
I'll run the numbers on that pricing and ROI scenario and verify every assumption against your ${bp.unitCapacityGuests}-guest capacity. One moment.
</response>
<delegate expert="Business & Pricing Analyst">
  <task>${original}</task>
  <context>${bp.businessName} operates ${bp.accommodation} (capacity ${bp.unitCapacityGuests} guests). Baseline rate is ${rateSummary}.</context>
  <constraints>Show step-by-step arithmetic, explicit assumptions, break-even bookings, and a stop/spend threshold.</constraints>
</delegate>`;
    }

    // Operational plan / capacity / weekly action ("what would you actually do this week", calendar, post this week)
    if (
      /(what would you actually do|this week|half days?|fte|post this week|calendar|content plan|veckoplan|innehållskalender)/i.test(
        lower
      )
    ) {
      return `<response>
Thank you for sharing your capacity upfront — keeping things manageable comes first. I'll prioritize high-return, low-effort steps starting with your existing list.
</response>
<delegate expert="Marketing Strategist">
  <task>${original}</task>
  <context>Small owner team operating at limited capacity. Existing email list of past guests and inquiries. Never use personal circumstances as ad copy.</context>
  <constraints>Rank owned email list #1, low-effort iPhone social #2, paid ads only after budget is clear.</constraints>
</delegate>
<delegate expert="Social Media Strategist">
  <task>Propose a minimal 2-week iPhone-friendly cadence matching limited owner capacity.</task>
  <context>1–2 posts per week max, pure atmosphere only unless reference photo supplied.</context>
  <constraints>Realistic lean cadence, atmosphere-only shoot notes, max 8 hashtags.</constraints>
</delegate>`;
    }

    // Campaign (EN + SV "kampanj")
    if (/(campaign|kampanj|spring|summer|winter|vinter|bookings|bokningar|wizard|bastu|isbad)/i.test(lower)) {
      const hasPaidCaution = /(not much money|inte så mycket pengar|tight budget)/i.test(lower);
      return `<response>
${
  /kampanj|bastu|isbad|vintern|inte så mycket/i.test(lower)
    ? 'Jag tar fram en fokuserad plan som utgår från låg annonsbudget och kombinerar den med tvåspråkiga utkast och atmosfäriska bildförslag.'
    : `I'll structure a focused campaign plan tailored to ${bp.businessName}'s capacity and budget, paired with bilingual copy and atmosphere-only visual directions.`
}
</response>
<delegate expert="Marketing Strategist">
  <task>${original}</task>
  <context>${bp.accommodation} in ${bp.location}; ${offeringsFocus}. ${hasPaidCaution ? 'Budget is tight — lead with zero-budget owned channels.' : ''}</context>
  <constraints>Prioritize owned email list first, organic iPhone social second, paid ads third.</constraints>
</delegate>
<delegate expert="Copywriter">
  <task>Draft bilingual SV + EN Instagram variants for ${offeringsFocus}.</task>
  <context>Use understated Scandinavian voice, conditional weather/aurora language.</context>
  <constraints>Native SV and EN pairs, atmosphere-only visual directions, zero generic luxury clichés.</constraints>
</delegate>
<delegate expert="Visual Director">
  <task>Create iPhone-shootable atmospheric visual briefs aligned with Brand DNA.</task>
  <context>${sys.includes('<confirmed_reference>') ? 'Confirmed reference supplied in session facts.' : 'No reference photo supplied — atmosphere only (steam, water, frost, firelight, hands).'}</context>
  <constraints>Single continuous slow move or static, one sensory feeling per shot, no invented structures.</constraints>
</delegate>`;
    }

    if (lower.includes('visual') || lower.includes('video') || lower.includes('shot') || lower.includes('image prompt')) {
      return `<response>
I'll craft atmospheric visual directions with single slow camera moves that strictly honor your Brand DNA honesty rule.
</response>
<delegate expert="Visual Director">
  <task>${original}</task>
  <context>No reference photo supplied — restrict scenes to water, light, fire, wood textures, hands, and natural details.</context>
  <constraints>One sensory feeling per shot, no invented buildings or structures, warm earth tones and natural light only.</constraints>
</delegate>`;
    }

    if (lower.includes('research') || lower.includes('competitor') || lower.includes('trend')) {
      return `<response>
I'll compile a concise research brief noting confidence levels and exactly what to verify locally.
</response>
<delegate expert="Researcher">
  <task>${original}</task>
  <context>Small eco-tourism operator in ${bp.location}.</context>
  <constraints>State freshness caveats clearly; never fabricate sources or statistics.</constraints>
</delegate>`;
    }

    // Default: Copywriter
    return `<response>
I'll draft bilingual Swedish and English options in ${bp.businessName}'s understated voice, then verify every line against your Brand DNA.
</response>
<delegate expert="Copywriter">
  <task>${original}</task>
  <context>${bp.businessName}: ${bp.accommodation}, ${offeringsFocus}, ${bp.location}.</context>
  <constraints>Bilingual SV + EN variants, atmosphere-only visual direction, zero generic luxury clichés.</constraints>
</delegate>`;
  }

  private expertResponse(sys: string, lower: string, taskBlock: string): string {
    const bp = resolveProfileFromSystemPrompt(sys);
    const siteHost = formatSiteHost(bp);
    const pressLine = bp.verifiedPress[0] ?? '';
    const brandTag =
      `#${bp.businessName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'studio'}`;

    const isAnalyst =
      sys.includes('<!-- expert:business-analyst -->') ||
      sys.includes('You are the Business & Pricing Analyst');
    const isSocial =
      sys.includes('<!-- expert:social-media-strategist -->') ||
      sys.includes('You are the Social Media Strategist');
    const isStrategist =
      sys.includes('<!-- expert:marketing-strategist -->') ||
      sys.includes('You are the Marketing Strategist');
    const isVisual =
      sys.includes('<!-- expert:visual-director -->') ||
      sys.includes('You are the Visual Director');
    const isResearcher =
      sys.includes('<!-- expert:researcher -->') ||
      sys.includes('You are the Researcher');

    if (isAnalyst) {
      const budgetTag = extractXmlTag(sys, 'budget') ?? '';
      const budgetMatch = `${taskBlock}\n${budgetTag}`.match(/\b(\d[\d\s]{1,8})\s*(?:kr|sek)\b/i);
      const adBudgetSek = budgetMatch ? Number(budgetMatch[1].replace(/\s+/g, '')) : null;
      const hasBudget = adBudgetSek !== null && Number.isFinite(adBudgetSek) && adBudgetSek > 0;

      const cap = Math.max(1, bp.unitCapacityGuests);
      const ratePerPerson = bp.defaultRatePerPersonNightSek > 0 ? bp.defaultRatePerPersonNightSek : 1500;
      const nightlyGross = ratePerPerson * cap;
      const twoNightGross = nightlyGross * 2;
      const variableCost = 650;
      const twoNightContrib = Math.max(1, twoNightGross - variableCost);
      const oneNightContrib = Math.max(1, nightlyGross - variableCost);
      const halfBudget = hasBudget ? Math.round(adBudgetSek / 2) : 0;

      const fmtNum = (n: number) => n.toLocaleString('en-US');

      return `QUESTION RESTATED: ${
        hasBudget
          ? `Break-even and ROI sketch for a ${fmtNum(adBudgetSek)} SEK ad test.`
          : `Evaluating package and pricing sensitivity around the ${fmtNum(ratePerPerson)} SEK/person/night anchor.`
      }

ASSUMPTIONS:
- Capacity: ${cap} guests per unit (source: ${bp.businessName} Business Profile).
- Nightly rate: ${fmtNum(ratePerPerson)} SEK/person/night = ${fmtNum(nightlyGross)} SEK/night for ${cap} guests (assumed anchor — replace if seasonal rate differs).
- Average stay length: 2 nights = ${fmtNum(twoNightGross)} SEK gross per booking (assumed).
- Variable turnover cost (firewood, linen, cleaning, provisions): ${variableCost} SEK/stay (assumed) → ~${fmtNum(twoNightContrib)} SEK contribution per 2-night booking.
${
  hasBudget
    ? `- Paid ad budget: ${fmtNum(adBudgetSek)} SEK max (owner-supplied).
- Estimated CPC / click-to-inquiry / close rate: 4–8 SEK CPC; at 2–3% inquiry rate and 25% close rate (assumed range — replace after Week 1).`
    : ''
}

ANALYSIS:
${
  hasBudget
    ? `- Break-even on ad spend: ${fmtNum(adBudgetSek)} SEK ÷ ${fmtNum(twoNightContrib)} SEK contribution per 2-night stay = ${(adBudgetSek / twoNightContrib).toFixed(2)} bookings (1 confirmed 2-night stay covers the ad test and leaves net contribution).
- Break-even on a single 1-night stay (${fmtNum(nightlyGross)} SEK gross − ${variableCost} SEK variable = ${fmtNum(oneNightContrib)} SEK): ${fmtNum(adBudgetSek)} ÷ ${fmtNum(oneNightContrib)} = ${(adBudgetSek / oneNightContrib).toFixed(2)} bookings.`
    : `- A 2-night stay at ${fmtNum(ratePerPerson)} SEK/person = ${fmtNum(twoNightGross)} SEK gross revenue, ~${fmtNum(twoNightContrib)} SEK contribution before fixed overhead.
- Bundling an evening sauna & local grill add-on priced at +450 SEK/person increases booking contribution without needing an extra night.`
}

RECOMMENDATION:
1. ${
        hasBudget
          ? `Run a capped ${fmtNum(adBudgetSek)} SEK test split across 2 weeks (~${Math.max(1, Math.round(adBudgetSek / 14))} SEK/day) ONLY after sending your past-guest email.`
          : 'Hold base rate and test a midweek value-add bundle instead of discounting.'
      }
2. Spend more / stop threshold: **${
        hasBudget
          ? `Stop or pause ads if you spend ${fmtNum(halfBudget)} SEK with fewer than 2 qualified booking inquiries or >8 SEK CPC; spend more only if 1+ confirmed stay books within 14 days.`
          : 'Pause any paid promotion if cost per qualified inquiry exceeds target after 7 days.'
      }**

WHAT TO WATCH: Cost per qualified booking inquiry and direct booking inquiries referencing open dates.
DATA GAPS: Exact seasonal nightly rate, historical inquiry-to-booking close rate, and actual variable turnover cost.`;
    }

    if (isSocial) {
      return `WEEK | DAY | PILLAR | FORMAT | HOOK | CAPTION | HASHTAGS | SHOOT NOTE | CTA
1 | Tue | The Ritual | Reel | Steg från hetta till iskallt vatten. | SV: Bastuvärme mot frostig sjöluft. Ett lugnt andetag innan kvällen faller i ${bp.location}.\nEN: Wood-fired sauna warmth against crisp lake air. One unhurried breath before dusk in ${bp.location}. | ${brandTag} #bastu #isbad #slowtravel | iPhone 12s static clip of birch embers and steam rising — no buildings or structures shown. | Boka datum via länk i bio.
1 | Fri | The Place | Carousel | Tystnaden över sjön i blå timmen. | SV: Inget filter, inget brus — bara kylan i luften och vatten som stillnar.\nEN: No rush, no noise — just crisp air and water settling at dusk. | ${brandTag} #swedishnature #winterreset | 3 iPhone shots in one afternoon: frosted pine needles, lantern light on wood grain, steaming stoneware mug. | Save for your winter reset.

SUMMARY: Minimal 2-post/week cadence designed for limited owner capacity — shootable in one afternoon on an iPhone with pure atmosphere scenes.`;
    }

    if (isStrategist) {
      const audienceSummary = extractXmlTag(sys, 'audience') || 'Existing past-guest & inquiry email list';
      const budgetSummary = extractXmlTag(sys, 'budget') || 'zero-cost owned channels first';
      return `OBJECTIVE: Generate direct bookings quickly within limited owner capacity and stated budget (${budgetSummary}) without discounting brand trust.
AUDIENCE: ${audienceSummary}, nearby couples seeking a quiet reset, and regional slow-travelers.
CORE MESSAGE: ${bp.voice} (with northern lights and seasonal weather kept strictly conditional).
CHANNEL MIX:
1. Owned email list (${audienceSummary}) — highest trust, zero media cost, fastest path to bookings this week.
2. Organic Instagram (1–2 iPhone posts/week) — maintains presence for warm leads at zero ad spend.
3. Paid social ads (only within stated budget ceiling, paused if email fills open nights first).
TIMELINE: Days 1–2 send past-guest email + shoot 4 atmospheric iPhone clips in one afternoon; Weeks 1–2 publish 2 organic posts/week and run capped test if needed.
ASSETS NEEDED: 1 past-guest email, 3 shorter bilingual IG ad/post variants, 4 atmosphere-only shot briefs${pressLine ? `, plus verified press proof line` : ''}.
SUCCESS SIGNAL: Direct booking inquiries or bookings from the email list within 7 days of send.
RISKS: Weather dependency (ice/snow/aurora cannot be promised), limited owner hours, and ${bp.unitCapacityGuests}-guest unit capacity.`;
    }

    if (isVisual) {
      return `SHOT 1 | 6s | Close-up of glowing birch logs and rising sparks beside dark winter water at blue hour | Quiet warmth against winter air | 1x iPhone slow static frame | Amber firelight against cool blue dusk
SHOT 2 | 5s | Steam rising off cold lake surface with frosted pine needles in soft foreground | Crisp winter stillness | Continuous slow pan right | Soft morning light, muted charcoal and moss
SHOT 3 | 6s | Hands in thick wool cuffs lifting a stoneware mug of black coffee | Unhurried warmth at dawn | Shallow depth close-up, static | Golden hour sidelight, warm cream and earth tones
SHOT 4 | 5s | Ice crystals and dark rippling water catching warm lantern reflection on shore stones | Sensory contrast of cold and light | Slow push-in, natural water motion only | Warm lantern glow on dark slate tones

Reference required? no (pure atmosphere — no structures depicted).`;
    }

    if (isResearcher) {
      return `BRIEF TITLE: Nordic Eco-Glamping & Slow Travel Positioning Context
QUESTION: How should ${bp.businessName} position ${bp.accommodation} relative to regional stays?
FINDINGS:
- Travellers in Scandinavia increasingly filter for low-capacity, owner-hosted stays over multi-unit glamping parks (confidence: medium, 2025–2026 travel trend).
- Transparency around seasonal realities (weather, off-grid simplicity) reduces expectation mismatch and improves review scores (confidence: high).
- Bilingual English/Swedish booking paths remain essential for capturing domestic and European road-trip guests visiting ${bp.location} (confidence: high).
IMPLICATIONS FOR ${bp.businessName.toUpperCase()}:
- Lead with private solitude and verified editorial credibility rather than generic luxury amenities.
- Highlight bundled seasonal rituals clearly.
WHAT TO VERIFY: Current seasonal rates on local tourism partner listings and regional event dates.
SOURCES / FRESHNESS: Synthesized from baseline domain knowledge (Demo Mode — no live web search performed). Task context: ${taskBlock.slice(0, 80)}`;
    }

    // Copywriter branches: email, shorten/revise, or standard bilingual variants
    const hasPressProof = Boolean(pressLine) && (
      /(award|utmärkelse|press)/i.test(sys + taskBlock) ||
      extractVerifiedPressKeywords(bp).some((kw) => (sys + taskBlock).toLowerCase().includes(kw))
    );

    if (/(email|mejl|epost)/i.test(lower)) {
      return `SUBJECT LINE:
SV: Bastu och vinterstillhet vid sjön — några lediga nätter kvar
EN: Wood-fired sauna and winter stillness — open nights this season

BODY:
SV: Hej! Vi vill bjuda in er tillbaka till ${bp.location} när kylan lägger sig. Vår vedeldade bastu står varm vid vattnet, och för den som vågar väntar isbad under stjärnorna — ibland, under klara nätter, även norrsken.${hasPressProof ? ` (${pressLine}.)` : ''}

EN: Hello again — we're opening quiet nights by the wood-fired sauna and ice bath in ${bp.location}. When skies clear, the night sky opens wide above the trees — unhurried and simple.${hasPressProof ? ` ${pressLine}.` : ''}

CTA:
SV: Se lediga datum på ${siteHost}
EN: View open dates at ${siteHost}`;
    }

    if (/(shorten|shorter|kortare|less poetic|mindre poetisk)/i.test(lower)) {
      return `VARIANT 1
Headline / hook: Bastu. Isbad. Vinterstillhet. / Sauna. Ice bath. Winter stillness.
Body:
SV: Vedeldad bastu vid sjön, ett kallt dopp och lugna kvällar i ${bp.location}. Klara nätter syns ibland norrsken över vattnet.
EN: Wood-fired sauna by the lake, a cold plunge, and quiet winter nights in ${bp.location}. On clear nights, northern lights sometimes appear.
CTA: SV: Se lediga datum på ${siteHost} | EN: Book nights at ${siteHost}
Visual direction: Close-up of lantern light reflecting on dark ripples at dusk (atmosphere only).

VARIANT 2
Headline / hook: Vinter för ${bp.unitCapacityGuests} vid vattnet. / Winter for ${bp.unitCapacityGuests} by the water.
Body:
SV: Enkelt, varmt och stilla — bastu och isbad i egen takt.${pressLine ? ` ${pressLine}.` : ''}
EN: Simple, warm, unhurried — sauna and ice bath at your own pace.${pressLine ? ` ${pressLine}.` : ''}
CTA: SV: Boka din vistelse | EN: Reserve your stay
Visual direction: Steam rising from a stoneware mug beside glowing birch embers (atmosphere only).

VARIANT 3
Headline / hook: ${bp.unitCapacityGuests} platser. En stilla kväll. / ${bp.unitCapacityGuests} spots. One quiet night.
Body:
SV: Ved i ugnen, frost i luften och tid att bara vara — ${bp.unitCapacityGuests} gäster åt gången.
EN: Birch on the fire, frost in the air, and time to slow down — strictly ${bp.unitCapacityGuests} guests at a time.
CTA: SV: Kolla lediga nätter | EN: Check open dates
Visual direction: Hands in wool cuffs warming over birch embers at blue hour (atmosphere only).`;
    }

    // Default: Copywriter standard 3 variants
    return `VARIANT 1
Headline / hook: Tystnaden börjar där vägen tar slut. / Silence begins where the road ends.
Body:
SV: Bastuvärme mot kall sjöluft. Sprakande björkved och en stjärnklar himmel över vattnet i ${bp.location} — för ${bp.unitCapacityGuests} gäster åt gången, långt bort från vardagens tempo.${hasPressProof ? ` ${pressLine}.` : ''}
EN: Wood-fired sauna warmth against crisp lake air. Crackling birch and an open night sky in ${bp.location} — strictly ${bp.unitCapacityGuests} guests at a time, far from everyday noise.${hasPressProof ? ` ${pressLine}.` : ''}
CTA: SV: Se lediga nätter på ${siteHost} | EN: View open nights at ${siteHost}
Visual direction: Slow close-up of warm lantern glow reflecting on dark ripples at dusk, with pine silhouettes in soft focus (atmosphere only).

VARIANT 2
Headline / hook: Kalla dopp. Varma samtal. / Cold water. Warm light.
Body:
SV: Kliv upp ur isbadet och rakt in i doften av varmt trä. Under klara vinterkvällar visar sig ibland norrskenet ovanför trädtopparna, helt utan brådska eller löften.
EN: Step out of the ice bath and into the scent of warm cedar. On clear winter nights, northern lights sometimes drift above the treeline — unhurried and never rushed.
CTA: SV: Boka er vistelse | EN: Reserve your stay
Visual direction: Tactile close-up of thick wool and a steaming stoneware mug beside glowing embers at twilight (atmosphere only).

VARIANT 3
Headline / hook: Enkelt möter stillhet. / Simple meets stillness.
Body:
SV: När frosten lägger sig över sjön i ${bp.location} väntar vedeldad bastu, värmande glöd och mörka skogar. En liten vistelse för er som söker lugn framför allt annat.
EN: As frost settles along the lake in ${bp.location}, wood-fired sauna warmth, quiet forest dark, and glowing birch coals await. An unhurried stay built for stillness.
CTA: SV: Utforska lediga datum | EN: Explore open dates
Visual direction: Slow static frame of steam drifting across icy shore stones in early morning sidelight (atmosphere only).`;
  }

  private synthesizeResponse(expertOutputsBlock: string, lowerUser: string, sys: string): string {
    const bp = resolveProfileFromSystemPrompt(sys);
    const clean = expertOutputsBlock
      .replace(/<\/?expert_outputs>/g, '')
      .replace(/<expert name="[^"]+">/g, '\n')
      .replace(/<\/expert>/g, '\n')
      .replace(/<orchestrator_note>[\s\S]*?<\/orchestrator_note>/g, '')
      .trim();

    if (!clean) {
      return `Here is a grounded starting point for ${bp.businessName}.\n\nEverything stays within your Brand DNA — understated nature, honest seasonal phrasing, and atmosphere-only visuals where no reference photo is provided. Would you like me to refine this for Instagram or email next?`;
    }

    const isSwedish = /kampanj|bastu|isbad|vintern|inte så mycket|kortare|mejl/i.test(lowerUser);
    const hasCapacityConstraint = /half day|halvdag|limited capacity|reduced capacity|just us two|fte/i.test(
      lowerUser
    );

    const intro = hasCapacityConstraint
      ? 'I’ve kept the plan tightly scoped to what you can realistically handle right now — starting with your own guest list before spending on ads.\n\n'
      : isSwedish
        ? 'Här är en fokuserad plan och tvåspråkigt material utifrån er låga budget och nuvarande kapacitet.\n\n'
        : '';

    const note = isSwedish
      ? 'Jag har behållit både svenska och engelska varianter (SV/EN), hållit norrsken/väder villkorat ("under klara kvällar"), och enbart använt rena atmosfärsbilder.'
      : 'All copy preserves native SV/EN pairs, keeps weather and northern lights conditional, and limits visual directions to pure atmosphere (no invented structures).';

    return `${intro}${clean}

---

**Brand DNA Notes**
- ${note}
- Want me to save these deliverables to your Content Library, or adjust the tone next?`;
  }
}
