import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSingleDeliverableModule } from '../src/campaign/engine.ts';
import { lintCampaignOutput } from '../src/campaign/honestyLint.ts';
import { IMAGE_PROMPTS_JSON_SCHEMA, formatDeliverableMarkdown } from '../src/campaign/schemas.ts';
import { DEFAULT_SETTINGS, getDefaultBusinessProfile } from '../src/storage/entities.ts';
import { createSeedGuardrails } from '../src/data/seed-guardrails.ts';
import {
  AD_FORMATS,
  SAFE_ZONE_DISCLAIMER,
  listAdFormatDefinitions,
} from '../src/media/formats.ts';
import {
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_FILE_BYTES,
  chooseReencodeMime,
  computeDownscaleDimensions,
  sanitizeAssetName,
  validateImageFileMeta,
} from '../src/media/importImage.ts';
import {
  BRAND_DNA_SWATCHES,
  clampCropRect,
  computeContainRect,
  computeCoverCrop,
  computeZoomedCrop,
  createDefaultCreativeSpec,
  lintCreativeTextLayers,
  syncCreativeLayersFromAdVariant,
  wrapTextLines,
} from '../src/media/renderCreative.ts';
import { CREATIVE_SPEC_SCHEMA, validateSchema } from '../src/utils/validate.ts';
import type { CampaignIntake } from '../src/types.ts';

const baseIntake: CampaignIntake = {
  goal: 'Bookings',
  audiences: ['Past guests & warm inquiries'],
  language: 'bilingual',
  channels: ['Email', 'Instagram', 'Website'],
  deliverables: ['ad', 'landing', 'image_prompts'],
  dateWindow: 'Next 6 weeks',
  openNightsOrCapacity: '12 open nights · 2 guests',
  coreOffer: 'Two-night winter sauna & lake reset',
  priceAnchor: '1750 SEK per person / night',
  budgetCeiling: '0 SEK (owned channels only)',
  hoursPerWeek: '3–5 hrs/week',
};

test('AD_FORMATS has unique non-empty labels, positive dimensions, and platform safe zones', () => {
  const defs = listAdFormatDefinitions();
  assert.equal(defs.length, 6);
  const labels = new Set<string>();
  for (const def of defs) {
    assert.ok(def.label.trim().length > 0);
    assert.ok(!labels.has(def.label), `Duplicate label: ${def.label}`);
    labels.add(def.label);
    assert.ok(def.width > 0 && Number.isInteger(def.width));
    assert.ok(def.height > 0 && Number.isInteger(def.height));
    if (def.id === 'tiktok_9x16' || def.id === 'ig_story_9x16') {
      assert.ok(def.safeZone, `${def.id} should define safeZone`);
    }
    if (def.safeZone) {
      assert.ok(def.safeZone.topPct >= 0 && def.safeZone.bottomPct >= 0 && def.safeZone.sidePct >= 0);
    }
  }
  assert.equal(AD_FORMATS.tiktok_9x16.width, 1080);
  assert.equal(AD_FORMATS.tiktok_9x16.height, 1920);
  assert.match(SAFE_ZONE_DISCLAIMER, /approximate/i);
});

test('importImage validation rejects oversized files and non-images and downscales cleanly', () => {
  assert.equal(
    validateImageFileMeta({ type: 'image/jpeg', size: 2_000_000, name: 'lake.jpg' }),
    null
  );
  assert.match(
    validateImageFileMeta({
      type: 'image/jpeg',
      size: MAX_IMAGE_FILE_BYTES + 1,
      name: 'huge.jpg',
    }) ?? '',
    /15 MB limit/
  );
  assert.match(
    validateImageFileMeta({ type: 'application/pdf', size: 1024, name: 'doc.pdf' }) ?? '',
    /not a supported image/
  );
  assert.match(
    validateImageFileMeta({ type: 'image/svg+xml', size: 1024, name: 'vector.svg' }) ?? '',
    /SVG/
  );

  // Downscale preserves aspect ratio capped at MAX_IMAGE_DIMENSION
  const wide = computeDownscaleDimensions(6000, 4000, MAX_IMAGE_DIMENSION);
  assert.deepEqual(wide, { width: 3000, height: 2000, scaled: true });

  const small = computeDownscaleDimensions(1200, 800, MAX_IMAGE_DIMENSION);
  assert.deepEqual(small, { width: 1200, height: 800, scaled: false });

  assert.equal(chooseReencodeMime('image/png', true, 'owner_photo'), 'image/png');
  assert.equal(chooseReencodeMime('image/png', false, 'logo'), 'image/png');
  assert.equal(chooseReencodeMime('image/jpeg', false, 'owner_photo'), 'image/jpeg');
  assert.equal(sanitizeAssetName('  sauna-lake.JPG '), 'sauna-lake');
});

test('crop math & contain layout preserve aspect ratios and clamp bounds cleanly', () => {
  // 16:9 photo cropped into 9:16 portrait should crop horizontally around center
  const portraitFromWide = computeCoverCrop(1600, 900, 1080, 1920);
  assert.ok(portraitFromWide.w < 0.5);
  assert.equal(portraitFromWide.h, 1);
  assert.ok(Math.abs(portraitFromWide.x - (1 - portraitFromWide.w) / 2) < 1e-6);

  // Zoomed crop stays clamped inside [0, 1]
  const zoomed = computeZoomedCrop(portraitFromWide, portraitFromWide, 2);
  assert.ok(Math.abs(zoomed.w - portraitFromWide.w / 2) < 1e-6);
  const clampedOutOfBounds = clampCropRect({ x: 0.9, y: 0.9, w: 0.4, h: 0.4 });
  assert.equal(clampedOutOfBounds.x, 0.6);
  assert.equal(clampedOutOfBounds.y, 0.6);

  // Contain rect preserves aspect inside target frame
  const fit = computeContainRect(1600, 800, 1080, 1080);
  assert.equal(fit.dw, 1080);
  assert.equal(fit.dh, 540);
  assert.equal(fit.dy, 270);
});

test('wrapTextLines wraps deterministically using supplied measureWidth', () => {
  // Synthetic fixed-width 10px per character
  const lines = wrapTextLines('Quiet warmth by the winter lake', 120, (s) => s.length * 10);
  assert.deepEqual(lines, ['Quiet warmth', 'by the', 'winter lake']);

  // Single token exceeding maxWidth is split cleanly without dropping chars
  const broken = wrapTextLines('NordicSaunaExperience', 80, (s) => s.length * 10);
  assert.equal(broken.join(''), 'NordicSaunaExperience');
  assert.ok(broken.length >= 2);
});

test('lintCreativeTextLayers catches invented structures without photo, weather guarantees, and unsupplied discounts', () => {
  const bp = getDefaultBusinessProfile();
  const guardrails = createSeedGuardrails();

  const specNoPhoto = createDefaultCreativeSpec({
    packageId: 'pkg-1',
    adDeliverableId: 'del-ad-1',
    variantIndex: 0,
    format: 'ig_feed_4x5',
    lang: 'en',
    intake: baseIntake,
    businessProfile: bp,
    guardrails,
  });

  specNoPhoto.textLayers[0] = {
    ...specNoPhoto.textLayers[0],
    text: 'Guaranteed northern lights from your cabin — 30% discount tonight!',
  };

  const issues = lintCreativeTextLayers(specNoPhoto, baseIntake, bp, guardrails);
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('INVENTED_STRUCTURE'));
  assert.ok(codes.has('WEATHER_GUARANTEE'));
  assert.ok(codes.has('UNSUPPLIED_PRICE_OR_DISCOUNT'));

  // Attaching an owner photo resolves INVENTED_STRUCTURE while keeping weather/discount checks active
  const withPhotoIssues = lintCreativeTextLayers(
    { ...specNoPhoto, assetId: 'asset-owner-1' },
    baseIntake,
    bp,
    guardrails
  );
  const withPhotoCodes = new Set(withPhotoIssues.map((i) => i.code));
  assert.equal(withPhotoCodes.has('INVENTED_STRUCTURE'), false);
  assert.ok(withPhotoCodes.has('WEATHER_GUARANTEE'));
  assert.ok(withPhotoCodes.has('UNSUPPLIED_PRICE_OR_DISCOUNT'));
});

test('CREATIVE_SPEC_SCHEMA validates CreativeSpec including logoOverlay & Brand DNA defaults', () => {
  const spec = createDefaultCreativeSpec({
    packageId: '11111111-1111-4111-8111-111111111111',
    adDeliverableId: 'del-ad-1',
    variantIndex: 0,
    format: 'tiktok_9x16',
    lang: 'sv',
  });
  spec.logoOverlay = {
    assetId: 'logo-asset-1',
    x: 0.72,
    y: 0.06,
    widthPct: 0.18,
    opacity: 0.9,
  };

  const check = validateSchema(spec, CREATIVE_SPEC_SCHEMA);
  assert.equal(check.valid, true, check.errors.map((e) => e.message).join('; '));
  assert.ok(BRAND_DNA_SWATCHES.includes('#EBEE2C'));
  assert.ok(BRAND_DNA_SWATCHES.includes('#181817'));

  // Explicit syncCreativeLayersFromAdVariant refreshes linked layers without wiping custom layers
  spec.textLayers.push({
    id: 'custom-note',
    text: 'Owner manual note',
    lang: 'en',
    source: { variantIndex: 0, field: 'custom' },
    fontFamily: 'sans',
    fontSize: 32,
    fontWeight: 600,
    color: '#F4EFE4',
    align: 'left',
    x: 0.1,
    y: 0.2,
    maxWidth: 0.8,
  });
  const synced = syncCreativeLayersFromAdVariant(
    spec,
    {
      angle: 'Winter Sauna',
      headlineSv: 'Bastuvärme vid sjön',
      headlineEn: 'Sauna warmth by the lake',
      primaryTextSv: 'Lugna vinterdagar vid vattnet.',
      primaryTextEn: 'Unhurried winter stillness.',
      cta: 'Boka nu',
      visualDirection: 'Rising steam over cold water.',
    },
    'sv'
  );
  assert.equal(synced.textLayers[0].text, 'Bastuvärme vid sjön');
  assert.equal(synced.textLayers[2].text, 'Owner manual note');
});

test('image_prompts deliverable generates schema-valid atmosphere-only prompts in Mock mode and flags invented structures in honestyLint', async () => {
  const bp = getDefaultBusinessProfile();
  const guardrails = createSeedGuardrails();

  const generated = await generateSingleDeliverableModule({
    kind: 'image_prompts',
    intake: baseIntake,
    settings: { ...DEFAULT_SETTINGS, provider: 'mock', model: 'demo-local-mock' },
    guardrails,
    businessProfile: bp,
    signal: new AbortController().signal,
  });

  assert.equal(generated.kind, 'image_prompts');
  assert.equal(generated.step, 'ready');
  const schemaCheck = validateSchema(generated.structured, IMAGE_PROMPTS_JSON_SCHEMA);
  assert.equal(schemaCheck.valid, true, schemaCheck.errors.map((e) => e.message).join('; '));
  assert.equal(
    generated.lintIssues.filter((i) => i.severity === 'error').length,
    0,
    JSON.stringify(generated.lintIssues)
  );
  assert.match(formatDeliverableMarkdown('image_prompts', generated.structured), /Atmosphere/i);

  // Honesty Lint rejects image_prompts that invent a cabin/pier when referenceRequired is false
  const badPayload = {
    prompts: [
      {
        purpose: 'ad',
        forVariantIndex: 0,
        aspect: 'ig_feed_4x5',
        promptEn: 'Wooden floating cabin moored by a wooden pier on a calm winter lake at dusk.',
        negativePromptEn: 'crowds, text overlays',
        referenceRequired: false,
        honestyNote: 'Atmosphere only',
      },
    ],
  };
  const badIssues = lintCampaignOutput({
    kind: 'image_prompts',
    markdown: formatDeliverableMarkdown('image_prompts', badPayload),
    structured: badPayload,
    intake: { ...baseIntake, referencePhoto: 'Owner reference photo' },
    businessProfile: bp,
    guardrails,
  });
  assert.ok(
    badIssues.some((i) => i.code === 'INVENTED_STRUCTURE'),
    'Even when package has a referenceNote, prompt with referenceRequired=false must forbid structures'
  );
});
