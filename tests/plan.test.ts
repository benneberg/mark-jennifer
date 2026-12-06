import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';

(globalThis as unknown as { window: unknown }).window = {
  isSecureContext: true,
  crypto: globalThis.crypto,
};

import { generateCampaignPackage } from '../src/campaign/engine.ts';
import { buildCompletePackageZip } from '../src/campaign/exportPackage.ts';
import {
  ALL_AD_FORMATS,
  DEFAULT_AD_FORMATS,
  applyPlanEdit,
  buildDefaultWinterPlan,
  buildDraftPackageFromPlan,
  planToIntake,
} from '../src/campaign/plan.ts';
import { parsePlanIntent } from '../src/campaign/planIntent.ts';
import { DEMO_MODEL_ID } from '../src/constants.ts';
import { createSeedGuardrails } from '../src/data/seed-guardrails.ts';
import { STRINGS } from '../src/i18n/strings.ts';
import { buildActivePlanBlock, buildDirectTeamPrompt } from '../src/orchestration/prompts.ts';
import { detectCampaignIntent } from '../src/orchestration/router.ts';
import {
  DEFAULT_SETTINGS,
  getDefaultBusinessProfile,
  loadMessagesForChat,
  loadPackages,
  saveMessage,
  savePackage,
} from '../src/storage/entities.ts';
import type { AppSettings, CampaignPackage, ChatMessage } from '../src/types.ts';
import { generateId } from '../src/utils/id.ts';
import { CAMPAIGN_PACKAGE_SCHEMA, MESSAGE_SCHEMA, validateSchema } from '../src/utils/validate.ts';

const businessProfile = getDefaultBusinessProfile();
const guardrails = createSeedGuardrails();

test('buildDefaultWinterPlan constructs typed defaults with video disabled until requested', () => {
  const plan = buildDefaultWinterPlan(businessProfile, '2026-12-01');
  assert.equal(plan.status, 'proposed');
  assert.equal(plan.publishWindow.startDate, '2026-12-01');
  assert.equal(plan.publishWindow.endDate, '2027-01-12');
  assert.equal(plan.publishWindow.timezone, businessProfile.timezone);

  const landing = plan.specs.find((s) => s.kind === 'landing');
  const ad = plan.specs.find((s) => s.kind === 'ad');
  const emails = plan.specs.filter((s) => s.kind === 'email');
  const calendar = plan.specs.find((s) => s.kind === 'calendar');
  const video = plan.specs.find((s) => s.kind === 'video');

  assert.equal(landing?.enabled, true);
  assert.equal(ad?.enabled, true);
  assert.equal(ad?.count, 4);
  assert.deepEqual(ad?.formats, DEFAULT_AD_FORMATS);
  assert.equal(emails.length, 2);
  assert.deepEqual(
    emails.map((e) => e.audience),
    ['past_guests', 'b2b_partners']
  );
  assert.equal(calendar?.enabled, true);
  assert.equal(video?.enabled, false);
  assert.equal(video?.count, 3);
});

test('applyPlanEdit clamps counts, preserves at least one ad format, and mutates immutably', () => {
  const base = buildDefaultWinterPlan(businessProfile, '2026-12-01');

  const withVideo = applyPlanEdit(base, {
    type: 'toggle_spec',
    kind: 'video',
    enabled: true,
  });
  assert.equal(withVideo.specs.find((s) => s.kind === 'video')?.enabled, true);
  assert.equal(base.specs.find((s) => s.kind === 'video')?.enabled, false);

  const clampedHigh = applyPlanEdit(withVideo, {
    type: 'set_count',
    kind: 'ad',
    count: 99,
  });
  assert.equal(clampedHigh.specs.find((s) => s.kind === 'ad')?.count, 6);

  const clampedLow = applyPlanEdit(clampedHigh, {
    type: 'set_count',
    kind: 'ad',
    count: 0,
  });
  assert.equal(clampedLow.specs.find((s) => s.kind === 'ad')?.count, 1);

  // Toggling off formats stops before removing the very last format
  let reduced = base;
  for (const fmt of ALL_AD_FORMATS) {
    reduced = applyPlanEdit(reduced, {
      type: 'toggle_format',
      format: fmt,
      enabled: false,
    });
  }
  const remainingFormats = reduced.specs.find((s) => s.kind === 'ad')?.formats ?? [];
  assert.equal(remainingFormats.length, 1);

  const noted = applyPlanEdit(base, {
    type: 'set_note',
    specId: 'spec-landing-1',
    note: '  Focus on quiet winter sauna  ',
  });
  assert.equal(noted.specs.find((s) => s.id === 'spec-landing-1')?.note, 'Focus on quiet winter sauna');
});

test('parsePlanIntent handles EN & SV confirmations, edits, counts, format removals, and fallbacks', () => {
  const plan = buildDefaultWinterPlan(businessProfile, '2026-12-01');

  // Mixed confirmation + edit must resolve as an edit (not confirm!)
  const mixed = parsePlanIntent('Yes, but I also want some short AI videos.', plan);
  assert.equal(mixed.type, 'edit');
  if (mixed.type === 'edit') {
    assert.equal(mixed.reply, STRINGS.plan.videoAddedReply);
    const updated = mixed.commands.reduce(applyPlanEdit, plan);
    assert.equal(updated.specs.find((s) => s.kind === 'video')?.enabled, true);
  }

  // Pure confirmations
  for (const phrase of ['yes', 'Looks good, generate', 'ja', 'Ser bra ut!', 'kör igång']) {
    const res = parsePlanIntent(phrase, plan);
    assert.equal(res.type, 'confirm', `Expected confirm for "${phrase}"`);
  }

  // Swedish video add with shot count
  const svVideo = parsePlanIntent('Ja, lägg till 4 korta videor', plan);
  assert.equal(svVideo.type, 'edit');
  if (svVideo.type === 'edit') {
    const updated = svVideo.commands.reduce(applyPlanEdit, plan);
    const video = updated.specs.find((s) => s.kind === 'video');
    assert.equal(video?.enabled, true);
    assert.equal(video?.count, 4);
  }

  // Removals in EN & SV
  const noEmail = parsePlanIntent('inga mejl', plan);
  assert.equal(noEmail.type, 'edit');
  if (noEmail.type === 'edit') {
    const updated = noEmail.commands.reduce(applyPlanEdit, plan);
    assert.equal(
      updated.specs.filter((s) => s.kind === 'email').every((s) => !s.enabled),
      true
    );
  }

  const onlyThreeAds = parsePlanIntent('only 3 ads and without tiktok', plan);
  assert.equal(onlyThreeAds.type, 'edit');
  if (onlyThreeAds.type === 'edit') {
    const updated = onlyThreeAds.commands.reduce(applyPlanEdit, plan);
    const ad = updated.specs.find((s) => s.kind === 'ad');
    assert.equal(ad?.count, 3);
    assert.equal(ad?.formats?.includes('tiktok_9x16'), false);
  }

  // Unknown follow-up question falls back cleanly so LLM chat handles it
  const question = parsePlanIntent('Why did you pick past guests over Instagram?', plan);
  assert.equal(question.type, 'unknown');
});

test('detectCampaignIntent builds prefill and plan while planToIntake preserves enabled specs', () => {
  const suggestion = detectCampaignIntent(
    'We need more bookings for the winter season.',
    businessProfile
  );
  assert.ok(suggestion);
  assert.equal(suggestion.plan.title, 'Winter bookings');
  assert.equal(suggestion.plan.specs.find((s) => s.kind === 'video')?.enabled, false);

  const intakeWithoutVideo = planToIntake(suggestion.plan, businessProfile, 'bilingual');
  assert.equal(intakeWithoutVideo.deliverables.includes('video'), false);
  assert.equal(
    intakeWithoutVideo.specs?.filter((s) => s.kind === 'email').length,
    2
  );

  const editedPlan = applyPlanEdit(suggestion.plan, {
    type: 'toggle_spec',
    kind: 'video',
    enabled: true,
  });
  const intakeWithVideo = planToIntake(editedPlan, businessProfile, 'bilingual');
  assert.equal(intakeWithVideo.deliverables.includes('video'), true);
  assert.equal(intakeWithVideo.specs?.find((s) => s.kind === 'video')?.enabled, true);
});

test('buildActivePlanBlock injects proposed plan context into Jennifer prompt when falling back to chat', () => {
  const plan = buildDefaultWinterPlan(businessProfile, '2026-12-01');
  const block = buildActivePlanBlock(plan);
  assert.match(block, /<active_campaign_plan/);
  assert.match(block, /spec-email-past-guests/);

  const prompt = buildDirectTeamPrompt({
    guardrails,
    experts: [],
    settings: {
      ...DEFAULT_SETTINGS,
      provider: 'mock',
      model: DEMO_MODEL_ID,
      language: 'bilingual',
    },
    businessProfile,
    activePlan: plan,
  });
  assert.match(prompt, /<active_campaign_plan/);
});

function listZipEntries(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const names: string[] = [];
  let pos = 0;
  while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const dataSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    names.push(decoder.decode(bytes.subarray(nameStart, nameStart + nameLen)));
    pos = nameStart + nameLen + extraLen + dataSize;
  }
  return names;
}

test('generateCampaignPackage with MockProvider executes multi-spec emails, exact ad/video counts, and distinct ZIP files', async () => {
  const basePlan = buildDefaultWinterPlan(businessProfile, '2099-01-01');
  const confirmedPlan = applyPlanEdit(basePlan, {
    type: 'toggle_spec',
    kind: 'video',
    enabled: true,
  });
  const intake = planToIntake(confirmedPlan, businessProfile, 'bilingual');

  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    provider: 'mock',
    model: DEMO_MODEL_ID,
    language: 'bilingual',
  };

  const pkg = await generateCampaignPackage({
    intake,
    settings,
    guardrails,
    businessProfile,
    existingPackageId: confirmedPlan.id,
    plan: confirmedPlan,
    signal: new AbortController().signal,
  });

  assert.equal(pkg.id, confirmedPlan.id);
  assert.equal(pkg.status, 'ready');
  assert.equal(pkg.plan?.status, 'done');

  const emails = pkg.deliverables.filter((d) => d.kind === 'email');
  assert.equal(emails.length, 2);
  assert.notEqual(emails[0].id, emails[1].id);
  assert.equal(emails[0].title, 'Email: past guests');
  assert.equal(emails[1].title, 'Email: B2B & partner outreach');
  assert.equal(emails[0].audience, 'past_guests');
  assert.equal(emails[1].audience, 'b2b_partners');
  assert.notEqual(emails[0].markdown, emails[1].markdown);

  const ad = pkg.deliverables.find((d) => d.kind === 'ad');
  assert.ok(ad?.structured);
  const adVariants = (ad.structured as { variants?: Array<Record<string, unknown>> }).variants ?? [];
  assert.equal(adVariants.length, 4);
  assert.ok(adVariants[0].formatNotes);

  const video = pkg.deliverables.find((d) => d.kind === 'video');
  assert.ok(video?.structured);
  const videoShots = (video.structured as { shots?: unknown[] }).shots ?? [];
  assert.equal(videoShots.length, 3);

  const zip = buildCompletePackageZip(pkg, businessProfile);
  const entryNames = listZipEntries(zip.bytes);
  assert.ok(entryNames.some((n) => n.endsWith('email-past-guests.md')));
  assert.ok(entryNames.some((n) => n.endsWith('email-b2b-partners.md')));
  assert.equal(new Set(entryNames).size, entryNames.length);
});

test('IndexedDB & schemas persist ChatMessage kind="plan" and reload legacy CampaignPackage without specs or plan', async () => {
  const plan = buildDefaultWinterPlan(businessProfile, '2026-12-01');
  const testChatId = generateId();
  const testMsgId = generateId();
  const draftPkg = buildDraftPackageFromPlan(plan, businessProfile, testChatId);

  const planMsg: ChatMessage = {
    id: testMsgId,
    chatId: testChatId,
    role: 'jennifer',
    kind: 'plan',
    planId: plan.id,
    content: STRINGS.plan.intro,
    timestamp: '2026-12-01T10:00:00.000Z',
    status: 'complete',
    savedToLibrary: false,
  };

  assert.equal(validateSchema(planMsg, MESSAGE_SCHEMA).valid, true);
  assert.equal(validateSchema(draftPkg, CAMPAIGN_PACKAGE_SCHEMA).valid, true);

  const legacyId = generateId();
  // Legacy package without specs or plan must still validate and load cleanly
  const legacyPkg: CampaignPackage = {
    id: legacyId,
    name: 'Legacy Winter Package',
    status: 'ready',
    intake: {
      goal: 'Bookings',
      audiences: ["Couples' reset"],
      language: 'bilingual',
      channels: ['Email'],
      deliverables: ['email'],
      dateWindow: '2026-12-01 to 2027-01-12',
      openNightsOrCapacity: '12 open nights',
      coreOffer: 'Sauna stay',
      budgetCeiling: '0 SEK',
      hoursPerWeek: '3–5 hrs/week',
    },
    strategy: draftPkg.strategy,
    checklist: [],
    deliverables: [],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
  };
  assert.equal(validateSchema(legacyPkg, CAMPAIGN_PACKAGE_SCHEMA).valid, true);

  await savePackage(draftPkg);
  await savePackage(legacyPkg);
  await saveMessage(planMsg);

  const reloadedMsgs = await loadMessagesForChat(testChatId);
  const reloadedPlanMsg = reloadedMsgs.find((m) => m.id === testMsgId);
  assert.equal(reloadedPlanMsg?.kind, 'plan');
  assert.equal(reloadedPlanMsg?.planId, plan.id);

  const reloadedPkgs = await loadPackages();
  assert.ok(reloadedPkgs.some((p) => p.id === draftPkg.id && p.plan?.specs.length === 6));
  assert.ok(reloadedPkgs.some((p) => p.id === legacyId && p.plan === undefined));
});
