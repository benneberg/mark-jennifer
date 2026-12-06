import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';

(globalThis as unknown as { window: unknown }).window = {
  isSecureContext: true,
  crypto: globalThis.crypto,
};

import { buildCompletePackageZip } from '../src/campaign/exportPackage.ts';
import {
  addCommentToDeliverable,
  applyRegenerationWithCommentResolution,
  applyUndoDeliverableRevision,
  computeReviewCounts,
  createKeyedAsyncQueue,
  filterDeliverablesForExport,
  toggleDeliverableCommentResolved,
} from '../src/campaign/review.ts';
import { STRINGS } from '../src/i18n/strings.ts';
import { idbGet } from '../src/storage/db.ts';
import { getDefaultBusinessProfile, savePackage } from '../src/storage/entities.ts';
import type { CampaignDeliverable, CampaignPackage } from '../src/types.ts';
import { generateId } from '../src/utils/id.ts';
import { CAMPAIGN_PACKAGE_SCHEMA, validateSchema } from '../src/utils/validate.ts';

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

function makeDeliverable(overrides: Partial<CampaignDeliverable> = {}): CampaignDeliverable {
  return {
    id: generateId(),
    kind: 'social',
    title: 'Social posts (SV & EN)',
    markdown: 'Quiet winter sauna by the lake.',
    structured: { posts: [] },
    lintIssues: [],
    repaired: false,
    status: 'draft',
    step: 'ready',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function makePackage(deliverables: CampaignDeliverable[]): CampaignPackage {
  const counts = deliverables.length;
  return {
    id: generateId(),
    name: 'Winter Quiet Lake Campaign',
    status: 'ready',
    intake: {
      goal: 'Bookings',
      audiences: ['Past guests & warm inquiries'],
      language: 'bilingual',
      channels: ['Email', 'Instagram'],
      deliverables: Array.from(new Set(deliverables.map((d) => d.kind))),
      dateWindow: 'Dec 1 – Jan 12',
      openNightsOrCapacity: '10 weekend nights',
      coreOffer: 'Wood-fired sauna and overnight stay',
      budgetCeiling: '0 SEK',
      hoursPerWeek: '3–5 hrs/week',
    },
    strategy: {
      headline: 'Quiet lakeside winter reset',
      positioning: 'Private wood-fired sauna with honest winter calm.',
      rankedChannels: [{ channel: 'Email', priority: 1, rationale: 'Warm past guests' }],
      phases: [{ title: 'Launch', timing: 'Week 1', tasks: ['Send email'] }],
      assumptions: ['Owned list only'],
      risks: ['Cold snap schedule adjustments'],
      stopSpendThreshold: 'Pause paid ads if cost per booking exceeds target',
    },
    checklist: [{ id: generateId(), phase: 'Launch', text: 'Send email', done: false }],
    deliverables,
    lintSummary: {
      passed: counts >= 0,
      errorCount: 0,
      warningCount: 0,
    },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
}

test('addCommentToDeliverable & toggleDeliverableCommentResolved handle status transitions cleanly', () => {
  const approvedItem = makeDeliverable({
    status: 'approved',
    overrideReason: 'Verified editorial reference',
  });

  // Reject empty/whitespace comments
  assert.throws(() => addCommentToDeliverable(approvedItem, '   '));

  // Adding a comment moves approved -> changes_requested and signals reopenedFromApproved
  const step1 = addCommentToDeliverable(approvedItem, 'Make the opening calmer.', {
    id: 'c1',
    createdAt: '2026-12-01T10:05:00.000Z',
  });
  assert.equal(step1.reopenedFromApproved, true);
  assert.equal(step1.deliverable.status, 'changes_requested');
  assert.equal(step1.deliverable.overrideReason, undefined);
  assert.equal(step1.deliverable.comments?.length, 1);
  assert.equal(step1.deliverable.comments?.[0].resolved, false);

  // Adding a second comment while already changes_requested keeps reopenedFromApproved = false
  const step2 = addCommentToDeliverable(step1.deliverable, 'Also shorten the CTA.', {
    id: 'c2',
    createdAt: '2026-12-01T10:06:00.000Z',
  });
  assert.equal(step2.reopenedFromApproved, false);
  assert.equal(step2.deliverable.status, 'changes_requested');
  assert.equal(step2.deliverable.comments?.length, 2);

  // Resolving 1 of 2 keeps status as changes_requested
  const step3 = toggleDeliverableCommentResolved(step2.deliverable, 'c1', true);
  assert.equal(step3.status, 'changes_requested');

  // Resolving the last open comment moves status back to draft
  const step4 = toggleDeliverableCommentResolved(step3, 'c2', true);
  assert.equal(step4.status, 'draft');

  // Reopening a resolved comment moves status back to changes_requested
  const step5 = toggleDeliverableCommentResolved(step4, 'c1', false);
  assert.equal(step5.status, 'changes_requested');
});

test('queue serialization preserves concurrent comment added while regeneration is in flight', async () => {
  const target = makeDeliverable({
    markdown: 'Original draft copy v1',
    comments: [
      {
        id: 'c1',
        text: 'Tone down urgency',
        createdAt: '2026-12-01T10:01:00.000Z',
        resolved: false,
        author: 'owner',
      },
    ],
    status: 'changes_requested',
  });
  const pkg = makePackage([target]);
  await savePackage(pkg);

  const pkgValidation = validateSchema(pkg, CAMPAIGN_PACKAGE_SCHEMA);
  assert.equal(pkgValidation.valid, true, JSON.stringify(pkgValidation.errors));

  const queue = createKeyedAsyncQueue();

  let releaseModelCall!: () => void;
  const modelCallGate = new Promise<void>((resolve) => {
    releaseModelCall = resolve;
  });

  // 1. Start regeneration for comment c1 (slow async model step)
  const regenPromise = (async () => {
    await modelCallGate;
    const regenerated = makeDeliverable({
      id: target.id,
      markdown: 'Revised calm winter sauna copy v2',
      createdAt: '2026-12-01T10:10:00.000Z',
    });
    return queue.enqueue(pkg.id, async () => {
      const fresh = await idbGet<CampaignPackage>('packages', pkg.id);
      assert.ok(fresh);
      const updatedDeliverables = fresh.deliverables.map((d) =>
        d.id === target.id
          ? applyRegenerationWithCommentResolution(d, regenerated, 'c1')
          : d
      );
      const nextPkg: CampaignPackage = {
        ...fresh,
        deliverables: updatedDeliverables,
        updatedAt: '2026-12-01T10:10:00.000Z',
      };
      await savePackage(nextPkg);
      return nextPkg;
    });
  })();

  // 2. While regeneration is waiting on the model, owner adds comment c2
  await queue.enqueue(pkg.id, async () => {
    const fresh = await idbGet<CampaignPackage>('packages', pkg.id);
    assert.ok(fresh);
    const updatedDeliverables = fresh.deliverables.map((d) =>
      d.id === target.id
        ? addCommentToDeliverable(d, 'Mention wood-fired heat explicitly', {
            id: 'c2',
            createdAt: '2026-12-01T10:08:00.000Z',
          }).deliverable
        : d
    );
    const nextPkg: CampaignPackage = {
      ...fresh,
      deliverables: updatedDeliverables,
      updatedAt: '2026-12-01T10:08:00.000Z',
    };
    await savePackage(nextPkg);
    return nextPkg;
  });

  // 3. Complete model call and let regeneration commit through the same queue
  releaseModelCall();
  const committed = await regenPromise;
  assert.ok(committed);

  const saved = committed.deliverables[0];
  assert.equal(saved.markdown, 'Revised calm winter sauna copy v2');
  assert.equal(saved.history?.length, 1);
  assert.equal(saved.history?.[0].markdown, 'Original draft copy v1');
  assert.equal(saved.comments?.length, 2);
  assert.equal(saved.comments?.find((c) => c.id === 'c1')?.resolved, true);
  assert.equal(saved.comments?.find((c) => c.id === 'c2')?.resolved, false);
  // Because c2 arrived concurrently and is still open, status stays changes_requested
  assert.equal(saved.status, 'changes_requested');

  // Undo restores original copy while preserving both comments & unresolved status
  const undone = applyUndoDeliverableRevision(saved);
  assert.equal(undone.markdown, 'Original draft copy v1');
  assert.equal(undone.history?.length, 0);
  assert.equal(undone.comments?.length, 2);
  assert.equal(undone.status, 'changes_requested');

  // When only resolved comments remain, regeneration transitions to draft
  const singleResolved = applyRegenerationWithCommentResolution(
    toggleDeliverableCommentResolved(saved, 'c2', true),
    makeDeliverable({ id: target.id, markdown: 'Final v3' }),
    'c1'
  );
  assert.equal(singleResolved.status, 'draft');
});

test('review counts and ZIP export filtering separate approved-only vs full draft export', () => {
  const profile = getDefaultBusinessProfile();

  const approvedSocial = makeDeliverable({
    kind: 'social',
    title: 'Social posts (SV & EN)',
    status: 'approved',
    markdown: 'Approved winter sauna social post.',
  });
  const changesEmail = makeDeliverable({
    kind: 'email',
    audience: 'past_guests',
    title: 'Email: past guests',
    status: 'changes_requested',
    markdown: 'Draft email awaiting wording update.',
    comments: [
      {
        id: 'comment-email-1',
        text: 'Add check-in time details',
        createdAt: '2026-12-01T11:00:00.000Z',
        resolved: false,
        author: 'owner',
      },
    ],
  });
  const draftCalendar = makeDeliverable({
    kind: 'calendar',
    title: 'Publishing calendar',
    status: 'draft',
    markdown: 'Draft publishing schedule',
    structured: {
      items: [
        {
          date: '2026-12-05',
          channel: 'Instagram',
          item: 'Winter lake sauna post',
          notes: 'Morning slot',
        },
      ],
    },
  });

  const pkg = makePackage([approvedSocial, changesEmail, draftCalendar]);
  const counts = computeReviewCounts(pkg.deliverables);
  assert.equal(counts.approved, 1);
  assert.equal(counts.changesRequested, 1);
  assert.equal(counts.draft, 1);
  assert.equal(counts.total, 3);
  assert.equal(STRINGS.review.approvedOfTotal(3, 8), '3 of 8 approved');

  assert.equal(filterDeliverablesForExport(pkg.deliverables, 'approved').length, 1);
  assert.equal(filterDeliverablesForExport(pkg.deliverables, 'all').length, 3);

  // Approved-only export excludes draft/changes_requested items and unapproved calendar.ics
  const approvedZip = buildCompletePackageZip(pkg, profile, { scope: 'approved' });
  assert.ok(approvedZip.filename.endsWith('-approved-package.zip'));
  const approvedFiles = decodeStoreZip(approvedZip.bytes);

  assert.equal(approvedFiles.has('content/01-social.md'), true);
  assert.equal(approvedFiles.has('content/02-email-past-guests.md'), false);
  assert.equal(approvedFiles.has('content/03-calendar.md'), false);
  assert.equal(approvedFiles.has('UNAPPROVED.md'), false);
  assert.equal(approvedFiles.has('calendar.ics'), false);
  assert.ok(!approvedFiles.get('content/01-social.md')?.includes('Status: DRAFT'));

  const approvedManifest = JSON.parse(approvedFiles.get('manifest.json') ?? '{}');
  assert.equal(approvedManifest.exportScope, 'approved');
  assert.equal(approvedManifest.includedCount, 1);
  assert.equal(approvedManifest.unapprovedIncludedCount, 0);
  assert.equal(approvedManifest.reviewSummary.approved, 1);
  assert.equal(approvedManifest.reviewSummary.total, 3);
  assert.equal(approvedManifest.deliverables[0].reviewState, 'approved');
  assert.equal(approvedManifest.deliverables[0].draft, false);

  // Full export includes all deliverables, UNAPPROVED.md, and marks unapproved as DRAFT in manifest.json
  const allZip = buildCompletePackageZip(pkg, profile, { scope: 'all' });
  assert.ok(allZip.filename.endsWith('-package.zip'));
  const allFiles = decodeStoreZip(allZip.bytes);

  assert.equal(allFiles.has('content/01-social.md'), true);
  assert.equal(allFiles.has('content/02-email-past-guests.md'), true);
  assert.equal(allFiles.has('content/03-calendar.md'), true);
  assert.equal(allFiles.has('UNAPPROVED.md'), true);
  assert.equal(allFiles.has('calendar.ics'), true);
  assert.ok(allFiles.get('content/02-email-past-guests.md')?.includes('Status: DRAFT (Changes requested)'));
  assert.ok(allFiles.get('UNAPPROVED.md')?.includes('Email: past guests'));

  const allManifest = JSON.parse(allFiles.get('manifest.json') ?? '{}');
  assert.equal(allManifest.exportScope, 'all');
  assert.equal(allManifest.includedCount, 3);
  assert.equal(allManifest.unapprovedIncludedCount, 2);
  assert.equal(allManifest.deliverables[0].reviewState, 'approved');
  assert.equal(allManifest.deliverables[1].reviewState, 'DRAFT');
  assert.equal(allManifest.deliverables[1].draft, true);
  assert.equal(allManifest.deliverables[1].status, 'changes_requested');
  assert.equal(allManifest.deliverables[1].unresolvedCommentCount, 1);
  assert.equal(allManifest.deliverables[2].reviewState, 'DRAFT');
  assert.equal(allManifest.deliverables[2].draft, true);
});
