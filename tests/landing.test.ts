import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompletePackageZip } from '../src/campaign/exportPackage.ts';
import {
  getLandingContrastAudit,
  landingExportFilename,
  renderLandingHtml,
  renderLandingPreviewDocument,
  sanitizeLandingImageSrc,
} from '../src/campaign/renderLanding.ts';
import type { LandingDeliverableData } from '../src/campaign/schemas.ts';
import { getDefaultBusinessProfile } from '../src/storage/entities.ts';
import type { CampaignDeliverable, CampaignPackage } from '../src/types.ts';

function decodeStoreZip(bytes: Uint8Array): Map<string, string> {
  const decoder = new TextDecoder();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, string>();
  let pos = 0;

  while (pos + 30 <= bytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;
    const dataLen = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const content = decoder.decode(bytes.subarray(dataStart, dataStart + dataLen));
    files.set(name, content);
    pos = dataStart + dataLen;
  }

  return files;
}

const sampleLanding: LandingDeliverableData = {
  heroHeadlineSv: 'Lugna vinternätter vid sjön',
  heroHeadlineEn: 'Quiet winter nights by the lake',
  subheadlineSv: 'Vedeldad bastu och stillhet för 2 gäster åt gången.',
  subheadlineEn: 'Wood-fired sauna and stillness for strictly 2 guests.',
  sections: [
    {
      title: 'The Experience',
      bodySv: 'Första stycket vid vattnet.\n\nAndra stycket med bastuvärme.',
      bodyEn: 'First quiet paragraph by the water.\n\nSecond paragraph with sauna warmth.',
    },
    {
      title: 'Practical Details',
      bodySv: 'Personligt värdskap utan krångel.',
      bodyEn: 'Unhurried owner-led hosting.',
    },
  ],
  ctaSv: 'Se lediga datum',
  ctaEn: 'View open dates',
};

test('html_block prefixes every CSS selector with .ht-landing, avoids wpautop double newlines, and meets WCAG >= 4.5 contrast', () => {
  const profile = {
    ...getDefaultBusinessProfile(),
    bookingUrl: 'https://hedetangen.com/book',
  };

  const html = renderLandingHtml(sampleLanding, profile, {
    lang: 'en',
    mode: 'html_block',
    embedImages: 'placeholders',
    facts: {
      dateWindow: 'Dec 1 – Jan 12',
      openNightsOrCapacity: '10 weekend nights · 2 guests',
      priceAnchor: '1750 SEK per person / night',
    },
  });

  assert.equal(html.startsWith('<div class="ht-landing">'), true);
  assert.equal(/<(html|head|body|script|video)\b/i.test(html), false);
  assert.equal(/\n\n/.test(html), false, 'Output must not contain double newlines for wpautop safety');
  assert.match(html, /href="https:\/\/hedetangen\.com\/book"/);
  assert.match(html, /src="\{\{HERO_IMAGE_URL\}\}"/);
  assert.equal((html.match(/<h1\b/gi) ?? []).length, 1);

  // Extract CSS inside <style> and check every rule selector starts with .ht-landing
  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/i);
  assert.ok(styleMatch, 'Expected <style> block in html_block');
  // Unwrap @media blocks so we inspect every inner rule as well
  const cssWithoutMediaWrappers = styleMatch[1].replace(/@media[^{]*\{([\s\S]*?)\}\}/g, '$1}');
  const selectors = cssWithoutMediaWrappers
    .split('}')
    .map((chunk) => chunk.split('{')[0]?.trim())
    .filter(Boolean);
  assert.ok(selectors.length >= 10);
  for (const selGroup of selectors) {
    for (const sel of selGroup.split(',')) {
      assert.match(
        sel.trim(),
        /^\.ht-landing\b/,
        `Unscoped CSS selector found: "${sel.trim()}"`
      );
    }
  }

  // Only bookingUrl may be an external URL
  const externalUrls = html.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  assert.ok(externalUrls.length >= 2);
  for (const url of externalUrls) {
    assert.equal(url, 'https://hedetangen.com/book');
  }

  // All Brand DNA palette text/surface combinations must pass WCAG AA (>= 4.5)
  const audit = getLandingContrastAudit();
  for (const item of audit) {
    assert.ok(
      item.ratio >= 4.5,
      `Expected WCAG >= 4.5 for ${item.pair}, got ${item.ratio}`
    );
  }
});

test('renderLandingHtml escapes XSS markup, rejects unsafe booking/image URLs, and supports Gutenberg + Base64', () => {
  const malicious: LandingDeliverableData = {
    heroHeadlineSv: '<script>alert(1)</script> Bastu & "Sjö"',
    heroHeadlineEn: '<img src=x onerror=alert(1)> "Lake" & Sauna',
    subheadlineSv: 'Varmt & \'stilla\'\n\nRad två',
    subheadlineEn: 'Warm & \'still\'\n\nLine two',
    sections: [
      {
        title: '<b>Sektion</b>',
        bodySv: 'Text <script>bad()</script>',
        bodyEn: 'Copy <script>bad()</script>',
      },
    ],
    ctaSv: 'Boka "nu"',
    ctaEn: 'Book <now>',
  };

  const profile = {
    ...getDefaultBusinessProfile(),
    bookingUrl: 'javascript:alert(1)',
    website: 'https://hedetangen.com',
  };

  const gutenberg = renderLandingHtml(malicious, profile, {
    lang: 'sv',
    mode: 'gutenberg_blocks',
    bookingUrl: 'javascript:alert(1)',
    images: {
      hero: {
        src: 'https://remote-untrusted.example/image.jpg',
        alt: 'Photo "alt" <tag>',
      },
    },
  });

  assert.match(gutenberg, /^<!-- wp:group /);
  assert.match(gutenberg, /<!-- wp:heading \{"level":1\} -->/);
  assert.match(gutenberg, /<!-- wp:buttons -->/);
  assert.match(gutenberg, /<!-- wp:image -->/);
  assert.equal(/<style\b|<script\b/i.test(gutenberg), false);
  assert.equal(/\n\n/.test(gutenberg), false);
  assert.equal(/javascript:/i.test(gutenberg), false);
  assert.equal(/remote-untrusted/i.test(gutenberg), false);
  assert.match(gutenberg, /src="\{\{HERO_IMAGE_URL\}\}"/);
  assert.match(gutenberg, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  // Valid base64 data:image passes sanitizeLandingImageSrc; SVG data URL is rejected
  const validDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  assert.equal(sanitizeLandingImageSrc(validDataUrl), validDataUrl);
  assert.equal(
    sanitizeLandingImageSrc('data:image/svg+xml,<svg onload=alert(1)/>'),
    '{{HERO_IMAGE_URL}}'
  );

  const withDataImg = renderLandingHtml(sampleLanding, { ...profile, bookingUrl: 'https://hedetangen.com' }, {
    lang: 'en',
    mode: 'html_block',
    embedImages: 'base64',
    images: {
      hero: { src: validDataUrl, alt: 'Winter dusk lake mist' },
    },
  });
  assert.match(withDataImg, /src="data:image\/jpeg;base64,\/9j\/4AAQSkZJRg=="/);
  assert.equal(landingExportFilename('gutenberg_blocks', 'sv'), 'landing-blocks-sv.txt');
  assert.equal(landingExportFilename('html_block', 'en'), 'landing-en.html');

  const previewDoc = renderLandingPreviewDocument(gutenberg, 'gutenberg_blocks');
  assert.match(previewDoc, /^<!doctype html>/i);
  assert.equal(/<script\b/i.test(previewDoc), false);
});

test('buildCompletePackageZip exports SV & EN Custom HTML and Gutenberg files under landing/ and records landingFiles in manifest', () => {
  const profile = getDefaultBusinessProfile();
  const landingDeliv: CampaignDeliverable = {
    id: 'del-landing-1',
    kind: 'landing',
    title: 'Campaign landing page',
    markdown: '# Hero',
    structured: sampleLanding,
    lintIssues: [],
    repaired: false,
    status: 'approved',
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  const pkg: CampaignPackage = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Winter Landing Test',
    status: 'ready',
    intake: {
      goal: 'Bookings',
      audiences: ['Couples'],
      language: 'bilingual',
      channels: ['Website'],
      deliverables: ['landing'],
      dateWindow: 'Dec 1 – Jan 12',
      openNightsOrCapacity: '10 nights · 2 guests',
      coreOffer: 'Two-night sauna reset',
      budgetCeiling: '0 SEK',
      hoursPerWeek: '3–5 hrs/week',
    },
    strategy: {
      headline: 'Quiet winter reset',
      positioning: 'Wood-fired sauna by the lake',
      rankedChannels: [{ channel: 'Website', priority: 1, rationale: 'Direct booking' }],
      phases: [{ title: 'Launch', timing: 'Week 1', tasks: ['Publish landing'] }],
      assumptions: ['WordPress editor'],
      risks: ['Unfiltered HTML disabled for non-admins'],
      stopSpendThreshold: '0 SEK',
    },
    checklist: [],
    deliverables: [landingDeliv],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };

  const zip = buildCompletePackageZip(pkg, profile, { scope: 'approved' });
  const entries = decodeStoreZip(zip.bytes);

  assert.equal(entries.has('landing/landing-sv.html'), true);
  assert.equal(entries.has('landing/landing-en.html'), true);
  assert.equal(entries.has('landing/landing-blocks-sv.txt'), true);
  assert.equal(entries.has('landing/landing-blocks-en.txt'), true);

  assert.match(entries.get('landing/landing-sv.html') ?? '', /Lugna vinternätter vid sjön/);
  assert.match(entries.get('landing/landing-blocks-en.txt') ?? '', /Quiet winter nights by the lake/);

  const manifest = JSON.parse(entries.get('manifest.json') ?? '{}');
  assert.deepEqual(manifest.deliverables[0].landingFiles, [
    'landing/landing-sv.html',
    'landing/landing-en.html',
    'landing/landing-blocks-sv.txt',
    'landing/landing-blocks-en.txt',
  ]);
});
