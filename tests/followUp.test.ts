import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyProposedDeliverableEdit,
  buildRevisionPackageFromSource,
  detectFollowUpIntent,
  resolveEditTarget,
} from '../src/campaign/followUp.ts';
import {
  buildCompletePackageZipAsync,
  crc32,
  createZipBytes,
} from '../src/campaign/exportPackage.ts';
import { buildActivePackageBlock } from '../src/orchestration/prompts.ts';
import defaultBusinessJson from '../src/data/business.json' with { type: 'json' };
import { ensureSeedData, loadPackages, savePackage } from '../src/storage/entities.ts';
import {
  CAMPAIGN_PACKAGE_SCHEMA,
  MESSAGE_SCHEMA,
  validateSchema,
} from '../src/utils/validate.ts';
import type {
  BusinessProfile,
  CampaignDeliverable,
  CampaignPackage,
  ChatMessage,
  CreativeSpec,
  DeliverableEditProposal,
  ImageAsset,
} from '../src/types.ts';

function decodeBinaryStoreZip(zipBytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();

  let pos = 0;
  while (pos + 4 <= zipBytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;

    const storedCrc = view.getUint32(pos + 14, true);
    const compSize = view.getUint32(pos + 18, true);
    const uncompSize = view.getUint32(pos + 22, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);

    assert.equal(compSize, uncompSize, 'STORE method keeps compressed == uncompressed size');

    const nameBytes = zipBytes.slice(pos + 30, pos + 30 + nameLen);
    const name = decoder.decode(nameBytes);
    const dataStart = pos + 30 + nameLen + extraLen;
    const contentBytes = zipBytes.slice(dataStart, dataStart + compSize);

    assert.equal(crc32(contentBytes), storedCrc, `CRC32 mismatch for ${name}`);
    entries.set(name, contentBytes);
    pos = dataStart + compSize;
  }
  return entries;
}

function makeSampleDeliverable(
  partial: Partial<CampaignDeliverable> & Pick<CampaignDeliverable, 'id' | 'kind' | 'title'>
): CampaignDeliverable {
  return {
    markdown: `## ${partial.title}\n\nSample body content.`,
    structured: null,
    lintIssues: [],
    repaired: false,
    status: 'draft',
    step: 'ready',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...partial,
  };
}

function makeSamplePackage(overrides?: Partial<CampaignPackage>): CampaignPackage {
  const email1 = makeSampleDeliverable({
    id: 'del-email-1',
    kind: 'email',
    title: 'Email: past guests',
    audience: 'past_guests',
    status: 'approved',
    markdown: 'SV: Ämne: Vinterbastu\nEN: Subject: Winter sauna',
    structured: {
      audience: 'past_guests',
      subjectSv: 'Vinterbastu vid sjön',
      subjectEn: 'Winter sauna by the lake',
      previewText: 'Stillhet vid vattnet',
      bodySv: 'Hej! Välkommen tillbaka i vinter.',
      bodyEn: 'Hello! Welcome back this winter.',
      ctaSv: 'Boka vistelse',
      ctaEn: 'Book your stay',
      sendNotes: 'Warm list only',
    },
  });

  const email2 = makeSampleDeliverable({
    id: 'del-email-2',
    kind: 'email',
    title: 'Email: outreach (B2B)',
    audience: 'b2b_partners',
    outreachConfirmed: true,
    outreachConfirmedAt: '2026-12-02T08:00:00.000Z',
    markdown: 'SV: Ämne: Samarbete\nEN: Subject: Partnership',
    structured: {
      audience: 'b2b_partners',
      subjectSv: 'Samarbete i vinter',
      subjectEn: 'Winter partnership',
      previewText: 'Lokala paket',
      bodySv: 'Hej partner, här är vinterns datum.',
      bodyEn: 'Hello partner, here are our winter dates.',
      ctaSv: 'Kontakta oss',
      ctaEn: 'Contact us',
      sendNotes: 'B2B contacts only',
    },
  });

  const ad1 = makeSampleDeliverable({
    id: 'del-ad-1',
    kind: 'ad',
    title: 'Ad variants (4)',
    markdown: '### Variant 1\nQuiet water\n### Variant 2\nWood-fired heat\n### Variant 3\nWinter stillness',
  });

  const landing1 = makeSampleDeliverable({
    id: 'del-landing-1',
    kind: 'landing',
    title: 'Landing page',
    status: 'approved',
    structured: {
      heroHeadlineSv: 'Lugn vinter',
      heroHeadlineEn: 'Quiet winter',
      subheadlineSv: 'Bastubrygga vid sjön',
      subheadlineEn: 'Lakeside wood-fired sauna',
      sections: [{ title: 'Calm', bodySv: 'Avkoppling', bodyEn: 'Deep rest' }],
      ctaSv: 'Boka nu',
      ctaEn: 'Book now',
    },
  });

  const video1 = makeSampleDeliverable({
    id: 'del-video-1',
    kind: 'video',
    title: 'AI video prompts',
    structured: {
      shots: [
        {
          shotNumber: 1,
          durationSec: 6,
          scene: 'Steam rising over cold lake water at twilight',
          feeling: 'Calm',
          camera: 'Slow static tripod frame',
          lightAndColor: 'Deep blue hour tones',
          referenceRequired: false,
        },
        {
          shotNumber: 2,
          durationSec: 5,
          scene: 'Birch logs glowing inside a dark stove',
          feeling: 'Warmth',
          camera: 'Close-up macro',
          lightAndColor: 'Amber firelight',
          referenceRequired: false,
        },
      ],
    },
  });

  const calendar1 = makeSampleDeliverable({
    id: 'del-calendar-1',
    kind: 'calendar',
    title: 'Publishing calendar',
    structured: {
      summary: 'Weekly rhythm',
      items: [
        {
          date: '2026-12-10',
          channel: 'Email',
          item: 'Send past guest winter note',
          notes: 'Attach lake photo',
          cta: 'Book stay',
        },
      ],
    },
  });

  const imgPrompts1 = makeSampleDeliverable({
    id: 'del-img-1',
    kind: 'image_prompts',
    title: 'Image prompts',
    structured: {
      prompts: [
        {
          purpose: 'ad',
          forVariantIndex: 0,
          aspect: 'ig_feed_4x5',
          promptEn: 'Steam curling above dark cold water at dawn',
          promptSv: 'Ånga som stiger över kallt vatten i gryningen',
          negativePromptEn: 'buildings, docks, crowds',
          referenceRequired: false,
          honestyNote: 'Pure atmosphere without structures.',
        },
      ],
    },
  });

  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Winter bookings — Private 6-guest stay',
    status: 'ready',
    intake: {
      goal: 'Bookings',
      audiences: ['Past guests', 'B2B partners'],
      language: 'bilingual',
      channels: ['Email', 'Instagram'],
      deliverables: ['landing', 'ad', 'email', 'calendar', 'video', 'image_prompts'],
      dateWindow: '2026-12-01 to 2026-12-31',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      openNightsOrCapacity: '10 open nights · max 6 guests',
      coreOffer: 'Private winter sauna & overnight stay',
      priceAnchor: '1,950 SEK per person / night',
      budgetCeiling: '0 SEK (owned channels)',
      hoursPerWeek: '4 hrs/week',
    },
    plan: {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Winter bookings',
      summary: '6-week direct booking push',
      specs: [
        { id: 's1', kind: 'landing', enabled: true, count: 1 },
        { id: 's2', kind: 'ad', enabled: true, count: 4, formats: ['ig_feed_4x5'] },
        { id: 's3', kind: 'email', enabled: true, audience: 'past_guests' },
        { id: 's4', kind: 'email', enabled: true, audience: 'b2b_partners' },
      ],
      publishWindow: {
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        timezone: 'Europe/Stockholm',
      },
      status: 'done',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    strategy: {
      headline: 'Warmth beside winter water',
      positioning: 'Private stillness for up to 6 guests.',
      primaryOffer: 'Private winter sauna & overnight stay',
      primaryCta: 'Request winter dates',
      messagePillars: ['Quiet winter lake', 'Wood-fired warmth'],
      rankedChannels: [{ channel: 'Email', priority: 1, rationale: 'Warmest list' }],
      phases: [{ title: 'Launch', timing: 'Week 1', tasks: ['Publish landing page'] }],
      assumptions: ['Max 4 hrs/week'],
      risks: ['Cold weather visibility varies'],
      stopSpendThreshold: '0 SEK',
    },
    checklist: [{ id: 'c1', phase: 'Launch', text: 'Publish landing', done: false }],
    deliverables: [email1, email2, ad1, landing1, video1, calendar1, imgPrompts1],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

test('crc32 matches standard IEEE 802.3 vector and binary ZIP round-trips Uint8Array bytes', () => {
  const ascii = new TextEncoder().encode('123456789');
  assert.equal(crc32(ascii), 0xcbf43926);

  const binaryPayload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const zipBytes = createZipBytes([
    { name: 'hello.txt', content: 'Hej vinter!' },
    { name: 'ads/sample.jpg', content: binaryPayload },
  ]);

  const unzipped = decodeBinaryStoreZip(zipBytes);
  assert.equal(new TextDecoder().decode(unzipped.get('hello.txt')), 'Hej vinter!');
  assert.deepEqual(unzipped.get('ads/sample.jpg'), binaryPayload);
});

test('buildCompletePackageZipAsync exports organized folders, rendered creatives, conditional originals, and manifest lineage', async () => {
  const profile = defaultBusinessJson as BusinessProfile;
  const fakePhotoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x11, 0x22, 0x33]);
  const fakeCreativeBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x99, 0x88, 0x77]);

  const ownerAsset: ImageAsset = {
    id: 'asset-sauna-1234',
    packageId: '11111111-1111-4111-8111-111111111111',
    name: 'Lake Sauna Dusk.jpg',
    source: 'owner_photo',
    mime: 'image/jpeg',
    width: 1600,
    height: 1200,
    blob: new Blob([fakePhotoBytes], { type: 'image/jpeg' }),
    altText: 'Wood-fired sauna overlooking calm lake at dusk',
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  const creativeSpec: CreativeSpec = {
    id: 'creative-1',
    packageId: '11111111-1111-4111-8111-111111111111',
    adDeliverableId: 'del-ad-1',
    variantIndex: 0,
    format: 'ig_feed_4x5',
    assetId: ownerAsset.id,
    crop: { x: 0, y: 0, w: 1, h: 1 },
    textLayers: [],
    lintIssues: [],
    updatedAt: '2026-12-01T10:05:00.000Z',
  };

  const pkg = makeSamplePackage({
    creatives: [creativeSpec],
    parentPackageId: '00000000-0000-4000-8000-000000000000',
    revisionOf: 2,
    relation: 'revision',
  });

  // Without includeOriginalImages: creatives rendered, originals excluded
  const withoutOriginals = await buildCompletePackageZipAsync(pkg, profile, {
    scope: 'all',
    enforceOutreachConsent: true,
    assets: [ownerAsset],
    includeOriginalImages: false,
    renderCreativeBytes: async () => ({ bytes: fakeCreativeBytes, ext: 'jpg' }),
  });

  const decoder = new TextDecoder();
  const entriesNoOrig = decodeBinaryStoreZip(withoutOriginals.bytes);

  assert.equal(entriesNoOrig.has('README.md'), true);
  assert.equal(entriesNoOrig.has('plan.md'), true);
  assert.equal(entriesNoOrig.has('strategy.md'), true);
  assert.equal(entriesNoOrig.has('publishing-calendar.ics'), true);
  assert.equal(entriesNoOrig.has('calendar.ics'), true);
  assert.equal(entriesNoOrig.has('publishing-calendar.md'), true);
  assert.equal(entriesNoOrig.has('landing/landing-sv.html'), true);
  assert.equal(entriesNoOrig.has('landing/landing-blocks-en.txt'), true);
  assert.equal(entriesNoOrig.has('ads/copy.md'), true);
  assert.equal(entriesNoOrig.has('ads/variant-1_ig_feed_4x5.jpg'), true);
  assert.deepEqual(entriesNoOrig.get('ads/variant-1_ig_feed_4x5.jpg'), fakeCreativeBytes);
  assert.equal(entriesNoOrig.has('emails/past_guests_sv.txt'), true);
  assert.equal(entriesNoOrig.has('video/prompts.md'), true);
  assert.equal(entriesNoOrig.has('video/shot-01.md'), true);
  assert.equal(entriesNoOrig.has('video/shot-02.md'), true);
  assert.equal(entriesNoOrig.has('images/prompts.md'), true);
  assert.equal(entriesNoOrig.has('UNAPPROVED.md'), true);

  for (const name of entriesNoOrig.keys()) {
    assert.ok(!name.startsWith('images/originals/'), `unexpected original file ${name}`);
  }

  const manifestNoOrig = JSON.parse(decoder.decode(entriesNoOrig.get('manifest.json')!));
  assert.equal(manifestNoOrig.lineage.revisionOf, 2);
  assert.equal(manifestNoOrig.lineage.relation, 'revision');
  assert.equal(manifestNoOrig.includeOriginalImages, false);
  assert.equal(manifestNoOrig.creatives.length, 1);
  assert.equal(manifestNoOrig.creatives[0].file, 'ads/variant-1_ig_feed_4x5.jpg');
  assert.equal(manifestNoOrig.assetProvenance.length, 1);
  assert.equal(manifestNoOrig.assetProvenance[0].name, 'Lake Sauna Dusk.jpg');
  assert.equal(manifestNoOrig.assetProvenance[0].originalFile, undefined);

  // With includeOriginalImages: originals included under images/originals/ & provenance links file
  const withOriginals = await buildCompletePackageZipAsync(pkg, profile, {
    scope: 'all',
    enforceOutreachConsent: true,
    assets: [ownerAsset],
    includeOriginalImages: true,
    renderCreativeBytes: async () => ({ bytes: fakeCreativeBytes, ext: 'jpg' }),
  });

  const entriesWithOrig = decodeBinaryStoreZip(withOriginals.bytes);
  const origFiles = Array.from(entriesWithOrig.keys()).filter((n) =>
    n.startsWith('images/originals/')
  );
  assert.equal(origFiles.length, 1);
  assert.deepEqual(entriesWithOrig.get(origFiles[0]), fakePhotoBytes);

  const manifestWithOrig = JSON.parse(decoder.decode(entriesWithOrig.get('manifest.json')!));
  assert.equal(manifestWithOrig.includeOriginalImages, true);
  assert.equal(manifestWithOrig.assetProvenance[0].originalFile, origFiles[0]);
});

test('resolveEditTarget resolves explicit index, audience, single-deliverable variants, and flags ambiguity', () => {
  const pkg = makeSamplePackage();

  // "make email 2 shorter" -> resolves to 2nd email (b2b_partners)
  const email2Res = resolveEditTarget('make email 2 shorter', pkg.deliverables);
  assert.equal(email2Res.type, 'match');
  if (email2Res.type === 'match') {
    assert.equal(email2Res.deliverable.id, 'del-email-2');
  }

  // Swedish ordinal / phrasing -> resolves to 1st email
  const email1Sv = resolveEditTarget('gör första mejlet kortare', pkg.deliverables);
  assert.equal(email1Sv.type, 'match');
  if (email1Sv.type === 'match') {
    assert.equal(email1Sv.deliverable.id, 'del-email-1');
  }

  // Audience disambiguation
  const audMatch = resolveEditTarget('make the past guests email warmer', pkg.deliverables);
  assert.equal(audMatch.type, 'match');
  if (audMatch.type === 'match') {
    assert.equal(audMatch.deliverable.id, 'del-email-1');
  }

  // Ambiguous when 2 emails exist and neither index nor audience is named
  const ambiguous = resolveEditTarget('make the email shorter', pkg.deliverables);
  assert.equal(ambiguous.type, 'ambiguous');
  if (ambiguous.type === 'ambiguous') {
    assert.equal(ambiguous.candidates.length, 2);
    assert.match(ambiguous.clarifyMessage, /1\..*past guests/i);
    assert.match(ambiguous.clarifyMessage, /2\..*outreach/i);
  }

  // "change the headline on ad 3" -> resolves single `ad` deliverable containing variants
  const adRes = resolveEditTarget('change the headline on ad 3', pkg.deliverables);
  assert.equal(adRes.type, 'match');
  if (adRes.type === 'match') {
    assert.equal(adRes.deliverable.id, 'del-ad-1');
  }
});

test('detectFollowUpIntent detects edit_part, continue_campaign, and new_campaign with reuse', () => {
  const profile = defaultBusinessJson as BusinessProfile;
  const pkg = makeSamplePackage();

  const editIntent = detectFollowUpIntent('make email 2 shorter', pkg, [pkg], profile);
  assert.equal(editIntent?.type, 'edit_part');

  const continueIntent = detectFollowUpIntent(
    'extend the campaign into January',
    pkg,
    [pkg],
    profile
  );
  assert.equal(continueIntent?.type, 'continue_campaign');

  const newRelated = detectFollowUpIntent(
    'start a new campaign reusing the tone and offer from Winter bookings',
    pkg,
    [pkg],
    profile
  );
  assert.equal(newRelated?.type, 'new_campaign');
  if (newRelated?.type === 'new_campaign') {
    assert.equal(newRelated.reuseFromPackage?.id, pkg.id);
    assert.equal(newRelated.routeSuggestion.prefill.coreOffer, pkg.intake.coreOffer);
  }

  const normalQuestion = detectFollowUpIntent(
    'What should we highlight first in January?',
    pkg,
    [pkg],
    profile
  );
  assert.equal(normalQuestion, null);
});

test('confirm-before-apply leaves package untouched until applied and pushes prior revision to history', () => {
  const pkg = makeSamplePackage();
  const originalEmail = pkg.deliverables.find((d) => d.id === 'del-email-1')!;

  const proposal: DeliverableEditProposal = {
    id: '22222222-2222-4222-8222-222222222222',
    packageId: pkg.id,
    deliverableId: originalEmail.id,
    deliverableTitle: originalEmail.title,
    instruction: 'make email 1 shorter',
    beforeMarkdown: originalEmail.markdown,
    afterMarkdown: 'SV: Ämne: Kort vinterbastu\nEN: Subject: Short winter sauna',
    afterStructured: originalEmail.structured,
    afterLintIssues: [],
    afterRepaired: false,
    status: 'pending',
    createdAt: '2026-12-03T12:00:00.000Z',
  };

  // Validate chat message holding proposal against MESSAGE_SCHEMA
  const proposalMsg: ChatMessage = {
    id: '33333333-3333-4333-8333-333333333333',
    chatId: '44444444-4444-4444-8444-444444444444',
    role: 'jennifer',
    kind: 'edit_proposal',
    editProposal: proposal,
    content: 'Proposed change for Email: past guests',
    timestamp: '2026-12-03T12:00:00.000Z',
  };
  const msgCheck = validateSchema(proposalMsg, MESSAGE_SCHEMA);
  assert.equal(msgCheck.valid, true, JSON.stringify(msgCheck.errors));

  // Before apply, original package is untouched
  assert.equal(pkg.deliverables[0].markdown, originalEmail.markdown);
  assert.equal(pkg.deliverables[0].history, undefined);

  // Apply proposal -> writes updated content and pushes previous version into history, resetting approved -> draft
  const updated = applyProposedDeliverableEdit(pkg, proposal, '2026-12-03T12:01:00.000Z');
  const updatedDeliv = updated.deliverables.find((d) => d.id === originalEmail.id)!;
  assert.equal(updatedDeliv.markdown, proposal.afterMarkdown);
  assert.equal(updatedDeliv.status, 'draft');
  assert.equal(updatedDeliv.history?.length, 1);
  assert.equal(updatedDeliv.history?.[0].markdown, originalEmail.markdown);
});

test('lineage: buildRevisionPackageFromSource creates v2 revision carrying approved deliverables and persists through IndexedDB fallback', async () => {
  await ensureSeedData();
  const profile = defaultBusinessJson as BusinessProfile;
  const parentPkg = makeSamplePackage();
  await savePackage(parentPkg);

  const childPkg = buildRevisionPackageFromSource({
    sourcePkg: parentPkg,
    additionNote: 'extend the campaign into January with weekly social posts',
    businessProfile: profile,
    newPackageId: '55555555-5555-4555-8555-555555555555',
    now: '2026-12-20T10:00:00.000Z',
  });

  assert.equal(childPkg.parentPackageId, parentPkg.id);
  assert.equal(childPkg.revisionOf, 2);
  assert.equal(childPkg.relation, 'revision');
  // Approved deliverables copied over, draft deliverables omitted
  assert.equal(
    childPkg.deliverables.every((d) => d.status === 'approved'),
    true
  );
  assert.equal(childPkg.deliverables.length, 2);
  assert.equal(childPkg.plan?.status, 'proposed');
  assert.equal(childPkg.plan?.publishWindow.startDate, '2027-01-01');

  const schemaRes = validateSchema(childPkg, CAMPAIGN_PACKAGE_SCHEMA);
  assert.equal(schemaRes.valid, true, JSON.stringify(schemaRes.errors));

  await savePackage(childPkg);
  const reloaded = await loadPackages();
  const savedChild = reloaded.find((p) => p.id === childPkg.id);
  assert.ok(savedChild);
  assert.equal(savedChild.parentPackageId, parentPkg.id);
  assert.equal(savedChild.revisionOf, 2);
  assert.equal(savedChild.relation, 'revision');

  // Jennifer prompt context reflects lineage & approved flags
  const promptXml = buildActivePackageBlock(savedChild);
  assert.match(promptXml, /<lineage revision="2" relation="revision"/);
  assert.match(promptXml, /approved="true"/);
});
