import { APP_NAME, APP_VERSION } from '../constants';
import type {
  BusinessProfile,
  CampaignCalendarItem,
  CampaignDeliverable,
  CampaignPackage,
} from '../types';
import {
  formatStrategyMarkdown,
  type EmailDeliverableData,
  type VideoShotItem,
} from './schemas';
import {
  getUnconfirmedOutreachEmails,
  renderPlainEmail,
  requiresOutreachConsentConfirmation,
  resolveEmailAudience,
} from './renderEmail';
import {
  computeReviewCounts,
  filterDeliverablesForExport,
  type PackageExportScope,
} from './review';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function extractCalendarItems(deliverables: CampaignDeliverable[]): CampaignCalendarItem[] {
  const out: CampaignCalendarItem[] = [];
  for (const d of deliverables) {
    if (d.kind !== 'calendar' || !d.structured || typeof d.structured !== 'object') continue;
    const items = (d.structured as { items?: CampaignCalendarItem[] }).items;
    if (Array.isArray(items)) {
      out.push(...items.filter((i) => i && typeof i.date === 'string' && typeof i.item === 'string'));
    }
  }
  return out;
}

export function buildVideoPromptPack(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile
): string | null {
  const videoDeliverables = pkg.deliverables.filter(
    (d) => d.kind === 'video' && d.structured && typeof d.structured === 'object'
  );
  if (videoDeliverables.length === 0) return null;

  const hasRef = Boolean(pkg.intake.referencePhoto?.trim());
  const negativePrompt = hasRef
    ? 'unverified extra structures, crowds, posed models, bright neon, oversaturated look, fast cuts, text overlays, logos, watermarks'
    : 'buildings, huts, cottages, cabins, docks, piers, jetties, boats, crowds, posed models, bright neon, oversaturated look, fast cuts, text overlays, logos, watermarks';

  const lines: string[] = [
    `${pkg.name.toUpperCase()} — VIDEO PROMPT PACK`,
    `Business: ${businessProfile?.businessName ?? 'Studio'}`,
    `Visual rule: ${
      hasRef
        ? `Reference photo supplied (${pkg.intake.referencePhoto?.trim()})`
        : 'Atmosphere-only mode (no reference photo — zero structures)'
    }`,
    '',
  ];

  let shotCount = 0;
  for (const d of videoDeliverables) {
    const shots = (d.structured as { shots?: VideoShotItem[] }).shots ?? [];
    for (const s of shots) {
      shotCount++;
      lines.push(
        `--- SHOT ${s.shotNumber} (${s.durationSec}s) ---`,
        `PROMPT: ${s.scene}. Mood: ${s.feeling}. Camera: ${s.camera}. Lighting & palette: ${s.lightAndColor}. Photorealistic natural Scandinavian nature cinematography, no music, no text.`,
        `NEGATIVE PROMPT: ${negativePrompt}`,
        `REFERENCE PHOTO REQUIRED: ${s.referenceRequired ? 'yes' : 'no'}`,
        ''
      );
    }
  }

  return shotCount > 0 ? lines.join('\n') : null;
}

export function calendarToICS(items: CampaignCalendarItem[], campaignName: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${APP_NAME}//Campaign Calendar//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  items.forEach((it, idx) => {
    const cleanDate = it.date.replace(/-/g, '');
    if (!/^\d{8}$/.test(cleanDate)) return;
    const year = Number(cleanDate.slice(0, 4));
    const month = Number(cleanDate.slice(4, 6)) - 1;
    const day = Number(cleanDate.slice(6, 8));
    const nextDay = new Date(Date.UTC(year, month, day + 1));
    const dtEnd = `${nextDay.getUTCFullYear()}${pad2(nextDay.getUTCMonth() + 1)}${pad2(
      nextDay.getUTCDate()
    )}`;
    const desc = [
      `Campaign: ${campaignName}`,
      `Channel: ${it.channel}`,
      it.notes,
      it.cta ? `CTA: ${it.cta}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:studio-${cleanDate}-${idx}@studio.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${cleanDate}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:${escapeIcsText(`[${it.channel}] ${it.item}`)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function buildPackageHandbookMarkdown(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile
): string {
  const doneCount = pkg.checklist.filter((c) => c.done).length;
  const parts: string[] = [
    `# ${pkg.name}`,
    '',
    `> Prepared for ${businessProfile?.businessName ?? 'Studio'} · ${pkg.intake.dateWindow} · Status: ${pkg.status} · Checklist ${doneCount}/${pkg.checklist.length} done`,
    '',
    '## Campaign Brief',
    `- **Goal:** ${pkg.intake.goal}`,
    `- **Window:** ${pkg.intake.dateWindow}`,
    `- **Open capacity:** ${pkg.intake.openNightsOrCapacity}`,
    `- **Core offer:** ${pkg.intake.coreOffer}`,
    pkg.intake.priceAnchor ? `- **Price / anchor:** ${pkg.intake.priceAnchor}` : '',
    `- **Budget ceiling:** ${pkg.intake.budgetCeiling}`,
    `- **Team time:** ${pkg.intake.hoursPerWeek}`,
    `- **Channels:** ${pkg.intake.channels.join(', ')}`,
    pkg.intake.referencePhoto?.trim()
      ? `- **Reference photo:** ${pkg.intake.referencePhoto.trim()}`
      : '- **Visual mode:** Atmosphere-only (no reference photo)',
    '',
    formatStrategyMarkdown(pkg.strategy),
    '',
    '## Action Checklist',
    ...pkg.checklist.map((t) => `- [${t.done ? 'x' : ' '}] **${t.phase}:** ${t.text}`),
    '',
  ];

  for (const d of pkg.deliverables) {
    const statusTag =
      d.status === 'approved'
        ? 'Approved'
        : d.status === 'changes_requested'
          ? 'DRAFT (Changes requested)'
          : 'DRAFT';
    parts.push('---', '', `## ${d.title}`);
    parts.push(`> **Review status:** ${statusTag}`, '');
    if (d.overrideReason) {
      parts.push(`> *Approved with override: ${d.overrideReason}*`, '');
    }
    parts.push('', d.markdown || '_Not generated yet._', '');
  }

  if (pkg.runLog && pkg.runLog.length > 0) {
    const totalMs = pkg.runLog.reduce((sum, r) => sum + r.durationMs, 0);
    const totalAttempts = pkg.runLog.reduce((sum, r) => sum + r.attempts, 0);
    parts.push(
      '---',
      '',
      '## Generation Run Log',
      `- **Steps logged:** ${pkg.runLog.length} (${totalAttempts} total calls, ${(totalMs / 1000).toFixed(1)}s)`,
      ...pkg.runLog.map(
        (r) =>
          `- **${r.step}** (${r.status}): ${r.model} · ${r.attempts} attempt(s) · first-pass valid: ${r.firstPassValid ? 'yes' : 'no'} · ${r.durationMs}ms${r.lintCodes.length ? ` · lint: ${r.lintCodes.join(', ')}` : ''}`
      ),
      ''
    );
  }

  parts.push(
    '---',
    '',
    `*Generated by ${APP_NAME} v${APP_VERSION} · Honesty Lint: ${
      pkg.lintSummary.passed
        ? 'Passed'
        : `${pkg.lintSummary.errorCount} error(s), ${pkg.lintSummary.warningCount} warning(s)`
    }*`
  );

  return parts.filter((line) => line !== undefined).join('\n');
}

// Minimal CRC32 + STORE ZIP encoder (no compression overhead, universally readable)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZipBytes(
  files: Array<{ name: string; content: string | Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes =
      typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + endRecord.length;
  const output = new Uint8Array(totalSize);
  let pos = 0;
  for (const chunk of localChunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  output.set(endRecord, pos);
  return output;
}

export interface BuildCompletePackageZipOptions {
  scope?: PackageExportScope;
  enforceOutreachConsent?: boolean;
}

function deliverableExportPath(d: CampaignDeliverable, idx: number): string {
  const aud =
    d.kind === 'email'
      ? d.audience ?? (d.structured as { audience?: string } | null)?.audience
      : undefined;
  const suffix = aud ? `-${aud.replace(/_/g, '-')}` : '';
  return `content/${pad2(idx + 1)}-${d.kind}${suffix}.md`;
}

export function buildCompletePackageZip(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile,
  options?: BuildCompletePackageZipOptions
): { filename: string; bytes: Uint8Array } {
  const scope: PackageExportScope = options?.scope ?? 'all';
  const includedDeliverables = filterDeliverablesForExport(pkg.deliverables, scope);
  const unconfirmedOutreach = getUnconfirmedOutreachEmails(includedDeliverables);
  if (options?.enforceOutreachConsent && unconfirmedOutreach.length > 0) {
    throw new Error(
      `Confirm outreach consent on "${unconfirmedOutreach[0].title}" before exporting.`
    );
  }

  const scopedPkg: CampaignPackage = {
    ...pkg,
    deliverables: includedDeliverables,
  };

  const slug =
    pkg.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || 'campaign-package';

  const calItems = extractCalendarItems(includedDeliverables);
  const videoPromptPack = buildVideoPromptPack(scopedPkg, businessProfile);
  const reviewCounts = computeReviewCounts(pkg.deliverables);
  const unapprovedIncluded = includedDeliverables.filter((d) => d.status !== 'approved');

  const emailProfileFallback = {
    businessName: businessProfile?.businessName ?? 'Studio',
    location: businessProfile?.location ?? '',
    bookingUrl: businessProfile?.bookingUrl,
    website: businessProfile?.website ?? '',
  };

  const emailPlainFiles: Array<{ name: string; content: string }> = [];
  const emailFilesByDeliverableId = new Map<string, string[]>();
  const usedEmailPaths = new Set<string>();

  for (const d of includedDeliverables) {
    if (d.kind !== 'email' || !d.structured || typeof d.structured !== 'object') continue;
    const raw = d.structured as Partial<EmailDeliverableData>;
    if (!raw.subjectSv || !raw.subjectEn || !raw.bodySv || !raw.bodyEn) continue;

    const aud = resolveEmailAudience(raw, d.audience);
    const completeData: EmailDeliverableData = {
      audience: aud,
      subjectSv: raw.subjectSv,
      subjectEn: raw.subjectEn,
      previewText: raw.previewText ?? '',
      bodySv: raw.bodySv,
      bodyEn: raw.bodyEn,
      ctaSv: raw.ctaSv ?? '',
      ctaEn: raw.ctaEn ?? '',
      sendNotes: raw.sendNotes ?? '',
    };

    let svPath = `emails/${aud}_sv.txt`;
    let enPath = `emails/${aud}_en.txt`;
    if (usedEmailPaths.has(svPath) || usedEmailPaths.has(enPath)) {
      const uniqueTag = d.id.replace(/[^a-z0-9]/gi, '').slice(0, 4) || String(emailPlainFiles.length + 1);
      svPath = `emails/${aud}_${uniqueTag}_sv.txt`;
      enPath = `emails/${aud}_${uniqueTag}_en.txt`;
    }
    usedEmailPaths.add(svPath);
    usedEmailPaths.add(enPath);

    emailPlainFiles.push(
      {
        name: svPath,
        content: renderPlainEmail(completeData, emailProfileFallback, { lang: 'sv' }),
      },
      {
        name: enPath,
        content: renderPlainEmail(completeData, emailProfileFallback, { lang: 'en' }),
      }
    );
    emailFilesByDeliverableId.set(d.id, [svPath, enPath]);
  }

  const manifest = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    exportScope: scope,
    packageId: pkg.id,
    packageName: pkg.name,
    packageStatus: pkg.status,
    reviewSummary: {
      approved: reviewCounts.approved,
      changesRequested: reviewCounts.changesRequested,
      draft: reviewCounts.draft,
      total: reviewCounts.total,
    },
    includedCount: includedDeliverables.length,
    unapprovedIncludedCount: unapprovedIncluded.length,
    outreachConsentPendingCount: unconfirmedOutreach.length,
    lintSummary: pkg.lintSummary,
    deliverables: includedDeliverables.map((d, idx) => {
      const emailFiles = emailFilesByDeliverableId.get(d.id);
      const needsConsent = requiresOutreachConsentConfirmation(d);
      return {
        id: d.id,
        ...(d.specId ? { specId: d.specId } : {}),
        kind: d.kind,
        title: d.title,
        ...(d.audience ? { audience: d.audience } : {}),
        file: deliverableExportPath(d, idx),
        ...(emailFiles?.length ? { emailFiles } : {}),
        status: d.status,
        draft: d.status !== 'approved',
        reviewState: d.status === 'approved' ? 'approved' : 'DRAFT',
        ...(d.overrideReason ? { overrideReason: d.overrideReason } : {}),
        ...(needsConsent
          ? {
              outreachConsentRequired: true,
              outreachConfirmed: Boolean(d.outreachConfirmed),
              ...(d.outreachConfirmedAt ? { outreachConfirmedAt: d.outreachConfirmedAt } : {}),
            }
          : {}),
        commentCount: d.comments?.length ?? 0,
        unresolvedCommentCount: (d.comments ?? []).filter((c) => !c.resolved).length,
      };
    }),
  };

  const files: Array<{ name: string; content: string }> = [
    {
      name: 'README.txt',
      content: [
        pkg.name.toUpperCase(),
        '='.repeat(Math.max(12, pkg.name.length)),
        '',
        `Prepared for: ${businessProfile?.businessName ?? 'Studio'}`,
        `Window: ${pkg.intake.dateWindow}`,
        `Open capacity: ${pkg.intake.openNightsOrCapacity}`,
        `Budget ceiling: ${pkg.intake.budgetCeiling}`,
        `Export scope: ${scope === 'approved' ? 'Approved deliverables only' : 'All deliverables (unapproved marked DRAFT)'}`,
        `Review status: ${reviewCounts.approved} of ${reviewCounts.total} approved`,
        '',
        'FILES INCLUDED:',
        '- manifest.json        : Approval & draft status manifest for every exported deliverable',
        '- campaign-handbook.md : Complete strategy, checklist, and included deliverables',
        '- content/*.md         : Individual copy-ready deliverables',
        emailPlainFiles.length > 0
          ? '- emails/*.txt         : Ready-to-send SV & EN plain-text email files'
          : '',
        unapprovedIncluded.length > 0
          ? '- UNAPPROVED.md        : List of draft / changes-requested deliverables requiring approval'
          : '',
        calItems.length ? '- calendar.ics         : Importable schedule for Google/Apple/Outlook' : '',
        videoPromptPack ? '- video-prompts.txt    : Per-shot atmosphere & negative prompts for video models' : '',
        '- package.json         : Full structured campaign backup & runLog',
      ]
        .filter(Boolean)
        .join('\n'),
    },
    {
      name: 'manifest.json',
      content: JSON.stringify(manifest, null, 2),
    },
    {
      name: 'campaign-handbook.md',
      content: buildPackageHandbookMarkdown(scopedPkg, businessProfile),
    },
    ...includedDeliverables.map((d, idx) => {
      const draftBanner =
        d.status === 'approved'
          ? ''
          : `> **Status: DRAFT (${
              d.status === 'changes_requested' ? 'Changes requested' : 'Draft'
            }) — Review and approve before publishing.**\n\n`;
      return {
        name: deliverableExportPath(d, idx),
        content: `# ${d.title}\n\n${draftBanner}${d.markdown || '_Pending generation._'}\n`,
      };
    }),
    {
      name: 'package.json',
      content: JSON.stringify(
        { businessProfile, exportScope: scope, campaignPackage: scopedPkg },
        null,
        2
      ),
    },
  ];

  if (unapprovedIncluded.length > 0) {
    files.push({
      name: 'UNAPPROVED.md',
      content: [
        `# Unapproved Deliverables (${unapprovedIncluded.length})`,
        '',
        'The deliverables below were exported as **DRAFT** and have not been approved yet:',
        '',
        ...unapprovedIncluded.map((d) => {
          const openComments = (d.comments ?? []).filter((c) => !c.resolved).length;
          return `- **${d.title}** — status: \`${d.status}\` (marked \`DRAFT\` in manifest.json${
            openComments > 0 ? `, ${openComments} open comment(s)` : ''
          })`;
        }),
        '',
      ].join('\n'),
    });
  }

  if (calItems.length > 0) {
    files.push({
      name: 'calendar.ics',
      content: calendarToICS(calItems, pkg.name),
    });
  }

  if (emailPlainFiles.length > 0) {
    files.push(...emailPlainFiles);
  }

  if (videoPromptPack) {
    files.push({
      name: 'video-prompts.txt',
      content: videoPromptPack,
    });
  }

  const filename =
    scope === 'approved' ? `${slug}-approved-package.zip` : `${slug}-package.zip`;

  return {
    filename,
    bytes: createZipBytes(files),
  };
}
