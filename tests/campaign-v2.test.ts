import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

(globalThis as unknown as { window: unknown }).window = {
  isSecureContext: true,
  crypto: globalThis.crypto,
};

import { lintCampaignOutput } from '../src/campaign/honestyLint.ts';
import {
  EMAIL_JSON_SCHEMA,
  AD_JSON_SCHEMA,
  SOCIAL_JSON_SCHEMA,
  extractJsonObject,
  formatDeliverableMarkdown,
  validateCalendarSemantics,
  validateLanguageSeparation,
  validateParsedPayload,
} from '../src/campaign/schemas.ts';
import { buildVideoPromptPack } from '../src/campaign/exportPackage.ts';
import { generateCampaignPackage, retryFailedDeliverables } from '../src/campaign/engine.ts';
import { createSeedGuardrails } from '../src/data/seed-guardrails.ts';
import { getDefaultBusinessProfile } from '../src/storage/entities.ts';
import { saveApiKey, clearSessionKeys } from '../src/storage/crypto.ts';
import {
  getCachedJsonModeSupport,
  resetJsonModeCache,
  runOpenAICompatibleChat,
} from '../src/providers/base.ts';
import type { AppSettings, CampaignPackage } from '../src/types.ts';
import { addDaysLocalIso, getLocalIsoDate, isoWeekKey } from '../src/utils/dates.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures/model-outputs.json'), 'utf8')
) as Record<string, unknown>;

const businessProfile = getDefaultBusinessProfile();
const guardrails = createSeedGuardrails();

const baseIntake = {
  priceAnchor: '1750 SEK per person / night',
  budgetCeiling: '0 SEK (owned channels only)',
  budgetSek: 0,
  coreOffer: 'Wood-fired sauna, cold lake plunge & private overnight stay',
  notes: 'Past guest email list of 200 guests and 100 warm inquiries.',
  referencePhoto: '',
  dateWindow: '2099-01-01 to 2099-02-15',
  startDate: '2099-01-01',
  endDate: '2099-02-15',
};

// ---------------------------------------------------------------------------
// 1. Honesty Lint v2 — 10 Targeted Probes
// ---------------------------------------------------------------------------

test('Honesty Lint v2 probe 1: Swedish "dock" ("however") in visual & copy passes without false positive', () => {
  const svSocial = fixtures.swedishDockVisualSocial as Record<string, unknown>;
  const issues = lintCampaignOutput({
    kind: 'social',
    markdown: formatDeliverableMarkdown('social', svSocial),
    structured: svSocial,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.equal(
    issues.filter((i) => i.code === 'INVENTED_STRUCTURE').length,
    0,
    'Swedish word "dock" must not trigger INVENTED_STRUCTURE'
  );
});

test('Honesty Lint v2 probe 2: English "boat ride to the island" in social hook fails INVENTED_STRUCTURE', () => {
  const structured = {
    posts: [
      {
        platform: 'Instagram',
        format: 'Reel',
        hook: 'Our boat ride to the island starts at dusk',
        bodySv: 'Varm bastu vid sjön.',
        bodyEn: 'Warm sauna by the water.',
        ctaSv: 'Boka',
        ctaEn: 'Book',
        hashtags: ['#sauna'],
        visualDirection: 'Steam swirling across dark water.',
      },
    ],
  };
  const issues = lintCampaignOutput({
    kind: 'social',
    markdown: formatDeliverableMarkdown('social', structured),
    structured,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  const err = issues.find((i) => i.code === 'INVENTED_STRUCTURE');
  assert.ok(err);
  assert.equal(err.severity, 'error');
});

test('Honesty Lint v2 probe 3: Unverified "award-winning" fails UNVERIFIED_CLAIM, Visit Sweden passes', () => {
  const badEmail = {
    subjectSv: 'Vintervila',
    subjectEn: 'Winter rest',
    previewText: 'Sauna',
    bodySv: 'Välkommen till vår stilla bastu vid sjön i vinter.',
    bodyEn: 'Experience our award-winning sauna retreat this winter.',
    ctaSv: 'Boka',
    ctaEn: 'Book',
    sendNotes: 'Send Tuesday',
  };
  const badIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', badEmail),
    structured: badEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.ok(badIssues.some((i) => i.code === 'UNVERIFIED_CLAIM' && i.severity === 'error'));

  const goodEmail = {
    ...badEmail,
    bodyEn: 'Featured by Visit Sweden as a hidden island escape — quiet winter sauna nights.',
  };
  const goodIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', goodEmail),
    structured: goodEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.equal(goodIssues.filter((i) => i.code === 'UNVERIFIED_CLAIM').length, 0);
});

test('Honesty Lint v2 probe 4: Superlatives warn, negated clichés ("rather than world-class") pass', () => {
  const email = {
    subjectSv: 'Vintertid',
    subjectEn: 'Winter time',
    previewText: 'Stillness',
    bodySv: 'Njut av stillhet snarare än världsklass-lyx.',
    bodyEn: 'Best sauna in Sweden awaits guests seeking world-class luxury.',
    ctaSv: 'Boka',
    ctaEn: 'Book',
    sendNotes: 'Send AM',
  };
  const issues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', email),
    structured: email,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  const sups = issues.filter((i) => i.code === 'SUPERLATIVE');
  assert.ok(sups.length >= 1);
  assert.ok(sups.every((i) => i.severity === 'warning'));

  const negatedEmail = {
    ...email,
    bodySv: 'Äkta natur utan glammiga klyschor.',
    bodyEn: 'Genuine winter warmth rather than world-class hotel clichés.',
  };
  const negIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', negatedEmail),
    structured: negatedEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.equal(negIssues.filter((i) => i.code === 'SUPERLATIVE').length, 0);
});

test('Honesty Lint v2 probe 5: Personal / health details ("newborn", "illness") fail PERSONAL_DETAIL', () => {
  const email = {
    subjectSv: 'Hej igen',
    subjectEn: 'Hello again',
    previewText: 'Winter note',
    bodySv: 'Efter sjukhus och nyfödd bebis öppnar vi nu några nätter.',
    bodyEn: 'After our newborn arrived and recovering from illness, we have open nights.',
    ctaSv: 'Svara',
    ctaEn: 'Reply',
    sendNotes: 'Past guests',
  };
  const issues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', email),
    structured: email,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  const personal = issues.filter((i) => i.code === 'PERSONAL_DETAIL');
  assert.ok(personal.length >= 1);
  assert.equal(personal[0].severity, 'error');
});

test('Honesty Lint v2 probe 6: "sleeps 4" fails UNSUPPLIED_CAPACITY while "200 previous guests" passes', () => {
  const badEmail = {
    subjectSv: 'Plats',
    subjectEn: 'Space',
    previewText: 'Winter',
    bodySv: 'Vi skickar till våra 200 tidigare gäster.',
    bodyEn: 'The hut sleeps 4 comfortably by the water.',
    ctaSv: 'Boka',
    ctaEn: 'Book',
    sendNotes: 'Past guests',
  };
  const badIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', badEmail),
    structured: badEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.ok(badIssues.some((i) => i.code === 'UNSUPPLIED_CAPACITY' && i.severity === 'error'));

  const okEmail = {
    ...badEmail,
    bodyEn: 'We are writing to our 200 previous guests with open winter weekend dates.',
  };
  const okIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', okEmail),
    structured: okEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.equal(okIssues.filter((i) => i.code === 'UNSUPPLIED_CAPACITY').length, 0);
});

test('Honesty Lint v2 probe 7: Unsupplied deadline warns INVENTED_DEADLINE', () => {
  const email = {
    subjectSv: 'Vinter',
    subjectEn: 'Winter',
    previewText: 'Dates',
    bodySv: 'Hör av dig när det passar.',
    bodyEn: 'Book before 20 December to lock in your winter dates.',
    ctaSv: 'Boka',
    ctaEn: 'Book',
    sendNotes: 'Send now',
  };
  const issues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', email),
    structured: email,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  const dl = issues.find((i) => i.code === 'INVENTED_DEADLINE');
  assert.ok(dl);
  assert.equal(dl.severity, 'warning');
});

test('Honesty Lint v2 probe 8: "cabin" in video.shots[0].lightAndColor fails INVENTED_STRUCTURE', () => {
  const video = {
    shots: [
      {
        shotNumber: 1,
        durationSec: 6,
        scene: 'Steam rises from dark cold water at dusk.',
        feeling: 'Quiet stillness',
        camera: 'Locked wide frame',
        lightAndColor: 'Warm amber glow from the cabin window reflecting on snow.',
        referenceRequired: false,
      },
    ],
  };
  const issues = lintCampaignOutput({
    kind: 'video',
    markdown: formatDeliverableMarkdown('video', video),
    structured: video,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.ok(issues.some((i) => i.code === 'INVENTED_STRUCTURE' && i.severity === 'error'));
});

test('Honesty Lint v2 probe 9 & 10: Conditional aurora passes, "säkert norrsken" fails WEATHER_GUARANTEE', () => {
  const safeSocial = {
    posts: [
      {
        platform: 'Instagram',
        format: 'Static',
        hook: 'Clear winter skies',
        bodySv: 'Klara nätter kan norrsken visa sig över vattnet.',
        bodyEn: 'On clear nights, northern lights may appear above the lake.',
        ctaSv: 'Se datum',
        ctaEn: 'View dates',
        hashtags: ['#winter'],
        visualDirection: 'Frosty reeds under twilight sky.',
      },
    ],
  };
  const safeIssues = lintCampaignOutput({
    kind: 'social',
    markdown: formatDeliverableMarkdown('social', safeSocial),
    structured: safeSocial,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.equal(safeIssues.filter((i) => i.code === 'WEATHER_GUARANTEE').length, 0);

  const badSocial = {
    posts: [
      {
        ...safeSocial.posts[0],
        bodySv: 'Hos oss får du säkert norrsken under vintervistelsen.',
      },
    ],
  };
  const badIssues = lintCampaignOutput({
    kind: 'social',
    markdown: formatDeliverableMarkdown('social', badSocial),
    structured: badSocial,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.ok(badIssues.some((i) => i.code === 'WEATHER_GUARANTEE' && i.severity === 'error'));
});

// ---------------------------------------------------------------------------
// 2. Fixture Replay, Schema Caps, Semantic Validators & Local Dates
// ---------------------------------------------------------------------------

test('fixture replay handles think tags, markdown fences, truncation, language, length caps & calendar rules', () => {
  const thinkExtracted = extractJsonObject(String(fixtures.thinkWithValidSocial));
  assert.ok(thinkExtracted.parsed);
  assert.equal(validateParsedPayload(thinkExtracted.parsed, SOCIAL_JSON_SCHEMA).valid, true);

  const fencedExtracted = extractJsonObject(String(fixtures.fencedValidEmail));
  assert.ok(fencedExtracted.parsed);
  assert.equal(validateParsedPayload(fencedExtracted.parsed, EMAIL_JSON_SCHEMA).valid, true);

  const truncExtracted = extractJsonObject(String(fixtures.truncatedSocial));
  assert.equal(truncExtracted.parsed, undefined);
  assert.ok(truncExtracted.error);

  const identicalErrs = validateLanguageSeparation(
    'social',
    fixtures.identicalSvEnSocial,
    'bilingual'
  );
  assert.ok(identicalErrs.some((e) => e.includes('identical')));

  const subjectCheck = validateParsedPayload(fixtures.oversizedEmailSubject, EMAIL_JSON_SCHEMA);
  assert.equal(subjectCheck.valid, false);
  assert.ok(subjectCheck.errors.some((e) => e.includes('subject')));

  const adCheck = validateParsedPayload(fixtures.oversizedAdHeadline, AD_JSON_SCHEMA);
  assert.equal(adCheck.valid, false);
  assert.ok(adCheck.errors.some((e) => e.includes('headline')));

  const fakeDateErrs = validateCalendarSemantics(
    (fixtures.fakeCalendarDate as { items: Array<{ date: string; channel: string; item: string; notes: string }> }).items,
    { startDate: '2099-01-01', endDate: '2099-02-01', maxPostsPerWeek: 2, hoursPerWeek: '3–5 hrs/week', channels: ['Instagram'] }
  );
  assert.ok(fakeDateErrs.some((e) => e.includes('not a real calendar date')));

  const pastDateErrs = validateCalendarSemantics(
    (fixtures.pastCalendarDate as { items: Array<{ date: string; channel: string; item: string; notes: string }> }).items,
    { startDate: undefined, endDate: undefined, maxPostsPerWeek: 2, hoursPerWeek: '3–5 hrs/week', channels: ['Email'] }
  );
  assert.ok(pastDateErrs.some((e) => e.includes('past or before')));

  const overloadErrs = validateCalendarSemantics(
    (fixtures.overloadedWeekCalendar as { items: Array<{ date: string; channel: string; item: string; notes: string }> }).items,
    { startDate: '2099-01-01', endDate: '2099-02-01', maxPostsPerWeek: 2, hoursPerWeek: '3–5 hrs/week', channels: ['Email', 'Instagram'] },
    '2099-01-01'
  );
  assert.ok(overloadErrs.some((e) => e.includes('exceeding max 2/week')));

  const channelErrs = validateCalendarSemantics(
    (fixtures.unselectedChannelCalendar as { items: Array<{ date: string; channel: string; item: string; notes: string }> }).items,
    { startDate: '2099-01-01', endDate: '2099-02-01', maxPostsPerWeek: 2, hoursPerWeek: '3–5 hrs/week', channels: ['Email', 'Instagram'] },
    '2099-01-01'
  );
  assert.ok(channelErrs.some((e) => e.includes('TikTok')));

  const priceEmail = fixtures.inventedPriceEmail as Record<string, unknown>;
  const priceIssues = lintCampaignOutput({
    kind: 'email',
    markdown: formatDeliverableMarkdown('email', priceEmail),
    structured: priceEmail,
    intake: baseIntake,
    businessProfile,
    guardrails,
  });
  assert.ok(priceIssues.some((i) => i.code === 'UNSUPPLIED_PRICE_OR_DISCOUNT'));
});

test('local date helper formats YYYY-MM-DD in local time and isoWeekKey groups weeks', () => {
  const today = getLocalIsoDate();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  const plus7 = addDaysLocalIso(today, 7);
  assert.notEqual(plus7, today);
  assert.match(isoWeekKey(new Date(2026, 0, 5)), /^2026-W\d{2}$/);
});

// ---------------------------------------------------------------------------
// 3. Video Prompt Pack Export Helper
// ---------------------------------------------------------------------------

test('buildVideoPromptPack generates atmosphere negative prompts without reference photo', () => {
  const pkg: CampaignPackage = {
    id: 'pkg-video-test',
    name: 'Winter Test',
    status: 'ready',
    intake: {
      goal: 'Off-season',
      audiences: ["Couples' reset"],
      language: 'bilingual',
      channels: ['Instagram'],
      deliverables: ['video'],
      dateWindow: 'Next 6 weeks',
      openNightsOrCapacity: '12 open nights',
      coreOffer: 'Sauna & cold plunge',
      budgetCeiling: '0 SEK',
      hoursPerWeek: '3–5 hrs/week',
    },
    strategy: {
      headline: 'H',
      positioning: 'P',
      rankedChannels: [{ channel: 'Instagram', priority: 1, rationale: 'Direct' }],
      phases: [{ title: 'W1', timing: 'Now', tasks: ['Film steam'] }],
      assumptions: ['None'],
      risks: ['None'],
      stopSpendThreshold: '0 SEK',
    },
    checklist: [],
    deliverables: [
      {
        id: 'd1',
        kind: 'video',
        title: 'Video',
        markdown: '### Shot 1',
        structured: {
          shots: [
            {
              shotNumber: 1,
              durationSec: 6,
              scene: 'Steam rising over unfrozen dark lake water',
              feeling: 'Quiet stillness',
              camera: 'Locked static wide shot',
              lightAndColor: 'Deep blue hour twilight',
              referenceRequired: false,
            },
          ],
        },
        lintIssues: [],
        repaired: false,
        status: 'draft',
        createdAt: new Date().toISOString(),
      },
    ],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const noRefPack = buildVideoPromptPack(pkg, businessProfile);
  assert.ok(noRefPack);
  assert.match(noRefPack, /NEGATIVE PROMPT:.*buildings, huts, cottages, cabins, docks/);

  const withRefPack = buildVideoPromptPack(
    { ...pkg, intake: { ...pkg.intake, referencePhoto: 'Floating hut at dusk photo' } },
    businessProfile
  );
  assert.ok(withRefPack);
  assert.match(withRefPack, /Reference photo supplied/);
  assert.doesNotMatch(withRefPack, /NEGATIVE PROMPT:.*cabins, docks/);
});

// ---------------------------------------------------------------------------
// 4. JSON-mode Capability Cache & Resilient Partial Package + Retry Recovery
// ---------------------------------------------------------------------------

test('JSON-mode capability cache learns unsupported models after 400 and skips response_format next call', async () => {
  resetJsonModeCache();
  const seenResponseFormats: Array<unknown> = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { response_format?: unknown };
    seenResponseFormats.push(body.response_format);
    if (body.response_format) {
      return new Response(
        JSON.stringify({ error: { message: 'response_format json_object is not supported' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        model: 'test-model',
        choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const first = await runOpenAICompatibleChat(
      'openrouter',
      'https://example.test/v1',
      { Authorization: 'Bearer sk-test' },
      {
        model: 'no-json-model:free',
        messages: [{ role: 'user', content: 'Return json' }],
        responseFormat: 'json_object',
      }
    );
    assert.equal(first.content, '{"ok":true}');
    assert.deepEqual(seenResponseFormats, [{ type: 'json_object' }, undefined]);
    assert.equal(getCachedJsonModeSupport('openrouter', 'no-json-model:free'), false);

    // Second call must skip response_format immediately on attempt 1
    seenResponseFormats.length = 0;
    const second = await runOpenAICompatibleChat(
      'openrouter',
      'https://example.test/v1',
      { Authorization: 'Bearer sk-test' },
      {
        model: 'no-json-model:free',
        messages: [{ role: 'user', content: 'Return json again' }],
        responseFormat: 'json_object',
      }
    );
    assert.equal(second.content, '{"ok":true}');
    assert.deepEqual(seenResponseFormats, [undefined]);
  } finally {
    globalThis.fetch = origFetch;
    resetJsonModeCache();
  }
});

test('generateCampaignPackage preserves completed steps on failure and retryFailedDeliverables resumes only failed ones', async () => {
  clearSessionKeys();
  await saveApiKey('openai', 'sk-test-resilience', false);
  const origFetch = globalThis.fetch;

  let emailCallCount = 0;
  let videoFailMode = true;
  let videoCallCount = 0;

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      messages: Array<{ role: string; content: string }>;
    };
    const promptText = body.messages.map((m) => m.content).join('\n');

    let jsonContent = '';
    if (promptText.includes('"schema_type": "strategy"') || promptText.includes('Build the campaign strategy JSON')) {
      jsonContent = JSON.stringify({
        schema_type: 'strategy',
        headline: 'Quiet Winter Reset',
        positioning: 'Owned-channel outreach for private winter stays.',
        primaryOffer: 'Wood-fired sauna & cold plunge stay',
        primaryCta: 'Reply to reserve dates',
        messagePillars: ['Silence', 'Warmth', 'Lake stillness'],
        keyDates: ['Next 6 weeks'],
        forbiddenClaims: ['No guaranteed aurora'],
        rankedChannels: [{ channel: 'Email', priority: 1, rationale: 'Highest warm reach' }],
        phases: [{ title: 'Week 1', timing: 'Days 1–7', tasks: ['Email past guests'] }],
        assumptions: ['Warm guest list ready'],
        risks: ['Cold weather snaps'],
        stopSpendThreshold: '0 SEK owned only',
      });
    } else if (promptText.includes('Generate the "email" deliverable JSON')) {
      emailCallCount++;
      jsonContent = JSON.stringify({
        schema_type: 'email',
        audience: 'past_guests',
        subjectSv: 'Lugna vinterhelger vid sjön',
        subjectEn: 'Quiet winter weekends by the lake',
        previewText: 'Lediga datum i vinter',
        bodySv: 'Vi har några stilla vinterdatum öppna för bastu och kallbad vid sjön.',
        bodyEn: 'We have a few quiet winter dates open for wood-fired sauna and cold plunge.',
        ctaSv: 'Svara för datum',
        ctaEn: 'Reply for dates',
        sendNotes: 'Send Tuesday morning',
      });
    } else if (promptText.includes('Generate the "video" deliverable JSON')) {
      videoCallCount++;
      if (videoFailMode) {
        return new Response(
          JSON.stringify({ error: { message: 'Model upstream unavailable' } }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
      jsonContent = JSON.stringify({
        schema_type: 'video',
        shots: [
          {
            shotNumber: 1,
            durationSec: 6,
            scene: 'Steam drifting over cold dark water at dusk.',
            feeling: 'Deep calm',
            camera: 'Static locked frame',
            lightAndColor: 'Blue hour slate and pale steam',
            referenceRequired: false,
          },
        ],
      });
    }

    return new Response(
      JSON.stringify({
        model: 'gpt-4o-mini',
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
        choices: [{ message: { content: jsonContent }, finish_reason: 'stop' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const settings: AppSettings = {
    provider: 'openai',
    model: 'gpt-4o-mini',
    temperature: 0.3,
    language: 'bilingual',
    machinePrompt: '',
    theme: 'light',
    rememberKey: false,
    strictMode: true,
    debug: false,
  };

  try {
    const snapshots: CampaignPackage[] = [];
    const partialPkg = await generateCampaignPackage({
      intake: {
        ...baseIntake,
        goal: 'Off-season',
        audiences: ["Couples' reset"],
        language: 'bilingual',
        channels: ['Email', 'Instagram'],
        deliverables: ['email', 'video'],
        openNightsOrCapacity: '12 open nights',
        hoursPerWeek: '3–5 hrs/week',
      },
      settings,
      guardrails,
      businessProfile,
      concurrency: 1,
      signal: new AbortController().signal,
      onUpdate: (snap) => {
        snapshots.push(snap);
      },
    });

    assert.equal(partialPkg.status, 'partial');
    assert.ok(snapshots.length >= 3, 'Expected incremental skeleton + step snapshots');
    const emailDeliv = partialPkg.deliverables.find((d) => d.kind === 'email');
    const videoDeliv = partialPkg.deliverables.find((d) => d.kind === 'video');
    assert.equal(emailDeliv?.step, 'ready');
    assert.equal(videoDeliv?.step, 'failed');
    assert.equal(emailCallCount, 1);
    assert.equal(videoCallCount, 1);

    // Now allow video to succeed and retry ONLY failed deliverables
    videoFailMode = false;
    const recoveredPkg = await retryFailedDeliverables({
      pkg: partialPkg,
      settings,
      guardrails,
      businessProfile,
      concurrency: 1,
      signal: new AbortController().signal,
    });

    assert.equal(recoveredPkg.status, 'ready');
    assert.equal(emailCallCount, 1, 'Already-ready email deliverable must NOT be re-run on retry');
    assert.equal(videoCallCount, 2);
    assert.equal(recoveredPkg.deliverables.find((d) => d.kind === 'video')?.step, 'ready');
    assert.ok((recoveredPkg.runLog?.length ?? 0) >= 4);
  } finally {
    globalThis.fetch = origFetch;
    clearSessionKeys();
  }
});
