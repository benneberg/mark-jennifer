import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompletePackageZip } from '../src/campaign/exportPackage.ts';
import {
  EMAIL_PREVIEW_RECOMMENDED_MAX_CHARS,
  EMAIL_SUBJECT_MAX_CHARS,
  checkEmailCopyMetrics,
  emailExportFilename,
  getUnconfirmedOutreachEmails,
  renderEmailBundle,
  renderEmailCopyBlock,
  renderPlainEmail,
  requiresOutreachConsentConfirmation,
} from '../src/campaign/renderEmail.ts';
import { EMAIL_JSON_SCHEMA, type EmailDeliverableData } from '../src/campaign/schemas.ts';
import { STRINGS } from '../src/i18n/strings.ts';
import { getDefaultBusinessProfile } from '../src/storage/entities.ts';
import type { CampaignDeliverable, CampaignPackage } from '../src/types.ts';
import { escapeHtml, sanitizeBookingUrl } from '../src/utils/html.ts';
import { validateSchema } from '../src/utils/validate.ts';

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

const sampleEmail: EmailDeliverableData = {
  audience: 'past_guests',
  subjectSv: 'Vedeldad bastu vid sjön — lediga vinterdatum',
  subjectEn: 'Wood-fired sauna by the lake — open winter dates',
  previewText: 'Two-night winter sauna reset · limited dates open.',
  bodySv:
    'Hej igen!\n\nVi har öppnat ett fåtal stilla vinterdatum vid sjön med vedeldad bastu och kallt bad.',
  bodyEn:
    'Hello again,\n\nWe have opened a small set of quiet winter dates by the lake with a wood-fired sauna.',
  ctaSv: 'Se lediga datum',
  ctaEn: 'Explore open dates',
  sendNotes: 'Send to past guests first before opening paid reach.',
};

test('escapeHtml and sanitizeBookingUrl escape dangerous markup and block unsafe URLs', () => {
  assert.equal(
    escapeHtml('<script>alert("xss")</script> & \'test\''),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
  );
  assert.equal(sanitizeBookingUrl('https://hedetangen.com/book?lang=en'), 'https://hedetangen.com/book?lang=en');
  assert.equal(sanitizeBookingUrl('http://localhost:3000/test'), 'http://localhost:3000/test');
  assert.equal(sanitizeBookingUrl('mailto:hello@hedetangen.com'), 'mailto:hello@hedetangen.com');
  assert.equal(sanitizeBookingUrl('javascript:alert(1)', 'https://hedetangen.com'), 'https://hedetangen.com');
  assert.equal(sanitizeBookingUrl('data:text/html,<script>1</script>', ''), '');
  assert.equal(sanitizeBookingUrl(' https://example.com\n/bad', ''), '');
});

test('renderPlainEmail, renderEmailCopyBlock, and renderEmailBundle produce SV & EN plain emails cleanly', () => {
  const profile = {
    ...getDefaultBusinessProfile(),
    bookingUrl: 'https://hedetangen.com/book',
  };

  const svBundle = renderEmailBundle(sampleEmail, profile, { lang: 'sv' });
  const enBundle = renderEmailBundle(sampleEmail, profile, { lang: 'en' });

  assert.equal(svBundle.lang, 'sv');
  assert.equal(svBundle.subject, sampleEmail.subjectSv);
  assert.equal(svBundle.bookingUrl, 'https://hedetangen.com/book');
  assert.match(svBundle.plainText, /^Subject: Vedeldad bastu vid sjön/m);
  assert.match(svBundle.plainText, /https:\/\/hedetangen\.com\/book/);
  assert.match(svBundle.plainText, /Vill du inte få fler utskick/);
  assert.equal(/<script/i.test(svBundle.plainText), false);

  assert.equal(enBundle.lang, 'en');
  assert.equal(enBundle.subject, sampleEmail.subjectEn);
  assert.match(enBundle.plainText, /Prefer not to receive updates/);
  assert.notEqual(svBundle.plainText, enBundle.plainText);

  const plainFromFn = renderPlainEmail(sampleEmail, profile, { lang: 'en' });
  assert.equal(plainFromFn, enBundle.plainText);

  const copyBlock = renderEmailCopyBlock(sampleEmail, profile, { lang: 'sv' });
  assert.match(copyBlock, /^Subject:/m);
  assert.match(copyBlock, /^Preview text:/m);
  assert.match(copyBlock, /Se lediga datum — https:\/\/hedetangen\.com\/book/);

  assert.equal(emailExportFilename('b2b_partners', 'sv'), 'email-b2b-partners-sv.txt');
});

test('EMAIL_JSON_SCHEMA and checkEmailCopyMetrics enforce subject <= 60 and preview text limits', () => {
  const validCheck = validateSchema(sampleEmail, EMAIL_JSON_SCHEMA);
  assert.equal(validCheck.valid, true);

  const longSubject = 'A'.repeat(EMAIL_SUBJECT_MAX_CHARS + 1);
  const longPreview = 'B'.repeat(EMAIL_PREVIEW_RECOMMENDED_MAX_CHARS + 5);

  const badSubjectSchema = validateSchema({ ...sampleEmail, subjectEn: longSubject }, EMAIL_JSON_SCHEMA);
  assert.equal(badSubjectSchema.valid, false);

  const overMetrics = checkEmailCopyMetrics(
    { ...sampleEmail, subjectEn: longSubject, previewText: longPreview },
    'en'
  );
  assert.equal(overMetrics.subjectOverLimit, true);
  assert.equal(overMetrics.previewOverLimit, true);

  const okMetrics = checkEmailCopyMetrics(sampleEmail, 'en');
  assert.equal(okMetrics.subjectOverLimit, false);
  assert.equal(okMetrics.previewOverLimit, false);
});

test('outreach consent safeguards block unconfirmed b2b_partners ZIP/export and record consent in manifest', () => {
  const profile = getDefaultBusinessProfile();

  const warmDeliverable: CampaignDeliverable = {
    id: 'del-email-warm',
    kind: 'email',
    audience: 'past_guests',
    title: 'Email: past guests',
    markdown: 'Draft markdown',
    structured: sampleEmail,
    lintIssues: [],
    repaired: false,
    status: 'approved',
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  const outreachDeliverable: CampaignDeliverable = {
    id: 'del-email-b2b',
    kind: 'email',
    audience: 'b2b_partners',
    title: 'Email: B2B & partner outreach',
    markdown: 'Draft B2B outreach',
    structured: {
      ...sampleEmail,
      audience: 'b2b_partners',
      subjectSv: 'Vintersamarbete — Hedetangen',
      subjectEn: 'Winter partnership note — Hedetangen',
    },
    lintIssues: [],
    repaired: false,
    status: 'approved',
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  assert.equal(requiresOutreachConsentConfirmation(warmDeliverable), false);
  assert.equal(requiresOutreachConsentConfirmation(outreachDeliverable), true);
  assert.equal(getUnconfirmedOutreachEmails([warmDeliverable, outreachDeliverable]).length, 1);

  const basePkg: CampaignPackage = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Winter Outreach Test',
    status: 'ready',
    intake: {
      goal: 'Bookings',
      audiences: ['Past guests', 'B2B partners'],
      language: 'bilingual',
      channels: ['Email'],
      deliverables: ['email'],
      dateWindow: 'Dec 1 – Jan 12',
      openNightsOrCapacity: '10 nights',
      coreOffer: 'Winter sauna stay',
      budgetCeiling: '0 SEK',
      hoursPerWeek: '3–5 hrs/week',
    },
    strategy: {
      headline: 'Quiet winter stays',
      positioning: 'Wood-fired sauna by the lake',
      rankedChannels: [{ channel: 'Email', priority: 1, rationale: 'Direct' }],
      phases: [{ title: 'Launch', timing: 'Week 1', tasks: ['Send'] }],
      assumptions: ['Consent verified'],
      risks: ['Cold weather'],
      stopSpendThreshold: '0 SEK owned channels',
    },
    checklist: [],
    deliverables: [warmDeliverable, outreachDeliverable],
    lintSummary: { passed: true, errorCount: 0, warningCount: 0 },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };

  // Enforced export must throw before consent checkbox is ticked
  assert.throws(
    () =>
      buildCompletePackageZip(basePkg, profile, {
        scope: 'all',
        enforceOutreachConsent: true,
      }),
    /Confirm outreach consent/
  );

  // Confirm consent and re-export
  const confirmedPkg: CampaignPackage = {
    ...basePkg,
    deliverables: [
      warmDeliverable,
      {
        ...outreachDeliverable,
        outreachConfirmed: true,
        outreachConfirmedAt: '2026-12-02T09:00:00.000Z',
      },
    ],
  };

  assert.equal(getUnconfirmedOutreachEmails(confirmedPkg.deliverables).length, 0);

  const zip = buildCompletePackageZip(confirmedPkg, profile, {
    scope: 'all',
    enforceOutreachConsent: true,
  });
  const entries = decodeStoreZip(zip.bytes);

  assert.equal(entries.has('emails/past_guests_sv.txt'), true);
  assert.equal(entries.has('emails/past_guests_en.txt'), true);
  assert.equal(entries.has('emails/b2b_partners_sv.txt'), true);
  assert.equal(entries.has('emails/b2b_partners_en.txt'), true);

  const manifest = JSON.parse(entries.get('manifest.json') ?? '{}');
  assert.equal(manifest.outreachConsentPendingCount, 0);
  const b2bEntry = manifest.deliverables.find((d: { id: string }) => d.id === 'del-email-b2b');
  assert.equal(b2bEntry.outreachConsentRequired, true);
  assert.equal(b2bEntry.outreachConfirmed, true);
  assert.equal(b2bEntry.outreachConfirmedAt, '2026-12-02T09:00:00.000Z');
  assert.deepEqual(b2bEntry.emailFiles, [
    'emails/b2b_partners_sv.txt',
    'emails/b2b_partners_en.txt',
  ]);

  // Verify non-legal warning wording lives in STRINGS
  assert.match(STRINGS.email.outreachLegalWarning, /This is not legal advice/i);
  assert.match(
    STRINGS.email.outreachConfirmCheckbox,
    /I will only send this to businesses or people who agreed to receive it/i
  );
});
