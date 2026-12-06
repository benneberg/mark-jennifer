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
  type LandingDeliverableData,
  type VideoShotItem,
} from './schemas';
import { renderLandingHtml } from './renderLanding';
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

function slugifyFilePart(value: string, fallback = 'item'): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || fallback
  );
}

export function buildPlanMarkdown(pkg: CampaignPackage): string | null {
  if (!pkg.plan) return null;
  const p = pkg.plan;
  const lines = [
    `# Campaign Plan — ${p.title}`,
    '',
    `> Status: \`${p.status}\` · Window: ${p.publishWindow.startDate} to ${p.publishWindow.endDate} (${p.publishWindow.timezone})`,
    '',
    p.summary,
    '',
    '## Planned Deliverables',
    '',
    ...p.specs.map((s) => {
      const details = [
        s.count !== undefined ? `count: ${s.count}` : '',
        s.audience ? `audience: ${s.audience}` : '',
        s.formats?.length ? `formats: ${s.formats.join(', ')}` : '',
        s.note ? `note: ${s.note}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `- [${s.enabled ? 'x' : ' '}] **${s.kind}**${details ? ` (${details})` : ''}`;
    }),
    '',
  ];
  return lines.join('\n');
}

export function buildCalendarMarkdown(
  items: CampaignCalendarItem[],
  campaignName: string
): string | null {
  if (items.length === 0) return null;
  const escCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
  const rows = items.map(
    (it) =>
      `| ${escCell(it.date)} | ${escCell(it.channel)} | ${escCell(it.item)} | ${escCell(it.notes)} | ${escCell(it.cta ?? '')} |`
  );
  return [
    `# Publishing Calendar — ${campaignName}`,
    '',
    '| Date | Channel | Item | Notes | CTA |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

export function buildAdsCopyMarkdown(
  deliverables: CampaignDeliverable[]
): string | null {
  const adDeliverables = deliverables.filter((d) => d.kind === 'ad');
  if (adDeliverables.length === 0) return null;
  const sections = adDeliverables.map((d) => {
    const statusBanner =
      d.status === 'approved' ? '' : `> **Status: DRAFT (${d.status})**\n\n`;
    return `## ${d.title}\n\n${statusBanner}${d.markdown || '_Pending generation._'}`;
  });
  return ['# Ad Copy Variants', '', ...sections, ''].join('\n\n');
}

export function buildVideoShotFiles(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile
): { promptsMd: string; shots: Array<{ name: string; content: string }> } | null {
  const videoDeliverables = pkg.deliverables.filter(
    (d) => d.kind === 'video' && d.structured && typeof d.structured === 'object'
  );
  if (videoDeliverables.length === 0) return null;

  const hasRef = Boolean(pkg.intake.referencePhoto?.trim());
  const negativePrompt = hasRef
    ? 'unverified extra structures, crowds, posed models, bright neon, oversaturated look, fast cuts, text overlays, logos, watermarks'
    : 'buildings, huts, cottages, cabins, docks, piers, jetties, boats, crowds, posed models, bright neon, oversaturated look, fast cuts, text overlays, logos, watermarks';

  const header = [
    `# ${pkg.name} — Video Prompts`,
    '',
    `- **Business:** ${businessProfile?.businessName ?? 'Studio'}`,
    `- **Visual rule:** ${
      hasRef
        ? `Reference photo supplied (${pkg.intake.referencePhoto?.trim()})`
        : 'Atmosphere-only mode (no reference photo — zero structures)'
    }`,
    '',
  ];

  const shotFiles: Array<{ name: string; content: string }> = [];
  const allShotSections: string[] = [...header];
  let idx = 0;

  for (const d of videoDeliverables) {
    const shots = (d.structured as { shots?: VideoShotItem[] }).shots ?? [];
    for (const s of shots) {
      idx++;
      const promptText = `${s.scene}. Mood: ${s.feeling}. Camera: ${s.camera}. Lighting & palette: ${s.lightAndColor}. Photorealistic natural Scandinavian nature cinematography, no music, no text.`;
      const block = [
        `## Shot ${s.shotNumber} (${s.durationSec}s)`,
        '',
        '### Copy-ready prompt',
        '```',
        promptText,
        '```',
        '',
        '### Negative prompt',
        '```',
        negativePrompt,
        '```',
        '',
        `- **Reference photo required:** ${s.referenceRequired ? 'Yes' : 'No'}`,
        '',
      ];
      allShotSections.push(...block);
      shotFiles.push({
        name: `video/shot-${pad2(idx)}.md`,
        content: [`# ${pkg.name} — Shot ${s.shotNumber}`, '', ...block].join('\n'),
      });
    }
  }

  if (shotFiles.length === 0) return null;
  return {
    promptsMd: allShotSections.join('\n'),
    shots: shotFiles,
  };
}

export function buildImagePromptsMarkdown(
  deliverables: CampaignDeliverable[]
): string | null {
  const imgDeliverables = deliverables.filter((d) => d.kind === 'image_prompts');
  if (imgDeliverables.length === 0) return null;
  const sections = imgDeliverables.map((d) => {
    const structured = d.structured as { prompts?: import('../types').ImagePromptItem[] } | null;
    if (structured?.prompts && Array.isArray(structured.prompts) && structured.prompts.length > 0) {
      return structured.prompts
        .map((p, idx) =>
          [
            `## Prompt ${idx + 1} (${p.purpose}${p.forVariantIndex !== undefined ? ` · variant ${p.forVariantIndex + 1}` : ''} · ${p.aspect})`,
            '',
            '```',
            p.promptEn,
            '```',
            p.promptSv ? `\n**SV:** ${p.promptSv}` : '',
            p.negativePromptEn ? `\n**Negative prompt:** \`${p.negativePromptEn}\`` : '',
            `\n- **Reference photo required:** ${p.referenceRequired ? 'Yes' : 'No'}`,
            `- **Honesty note:** ${p.honestyNote}`,
            '',
          ]
            .filter(Boolean)
            .join('\n')
        )
        .join('\n');
    }
    return d.markdown || '';
  });
  return ['# Image Prompts (Copy-Ready)', '', ...sections].join('\n\n');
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

export function crc32(bytes: Uint8Array): number {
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
  includeOriginalImages?: boolean;
}

export interface BuildCompletePackageZipAsyncOptions extends BuildCompletePackageZipOptions {
  assets?: import('../types').ImageAsset[];
  renderCreativeBytes?: (
    spec: import('../types').CreativeSpec,
    photoAsset: import('../types').ImageAsset | undefined,
    logoAsset: import('../types').ImageAsset | undefined
  ) => Promise<{ bytes: Uint8Array; ext: 'jpg' | 'png' }>;
}

function deliverableExportPath(d: CampaignDeliverable, idx: number): string {
  const aud =
    d.kind === 'email'
      ? d.audience ?? (d.structured as { audience?: string } | null)?.audience
      : undefined;
  const suffix = aud ? `-${aud.replace(/_/g, '-')}` : '';
  return `content/${pad2(idx + 1)}-${d.kind}${suffix}.md`;
}

interface ManifestCreativeEntry {
  id: string;
  adDeliverableId: string;
  variantIndex: number;
  format: import('../types').AdFormatId;
  file: string;
  assetId?: string;
  logoAssetId?: string;
  updatedAt: string;
}

interface ManifestAssetProvenanceEntry {
  id: string;
  name: string;
  source: import('../types').ImageAssetSource;
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  altText?: string;
  originalFile?: string;
}

function preparePackageArchiveEntries(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile,
  options?: BuildCompletePackageZipOptions,
  extras?: {
    renderedCreatives?: Array<{
      spec: import('../types').CreativeSpec;
      file: string;
      bytes: Uint8Array;
    }>;
    assetProvenance?: ManifestAssetProvenanceEntry[];
    originalImageFiles?: Array<{ name: string; content: Uint8Array }>;
  }
): {
  filename: string;
  files: Array<{ name: string; content: string | Uint8Array }>;
} {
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

  const slug = slugifyFilePart(pkg.name, 'campaign-package');
  const calItems = extractCalendarItems(includedDeliverables);
  const calMarkdown = buildCalendarMarkdown(calItems, pkg.name);
  const videoPromptPack = buildVideoPromptPack(scopedPkg, businessProfile);
  const videoShots = buildVideoShotFiles(scopedPkg, businessProfile);
  const adsCopyMd = buildAdsCopyMarkdown(includedDeliverables);
  const imagePromptsMd = buildImagePromptsMarkdown(includedDeliverables);
  const planMd = buildPlanMarkdown(pkg);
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
      const uniqueTag =
        d.id.replace(/[^a-z0-9]/gi, '').slice(0, 4) || String(emailPlainFiles.length + 1);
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

  const landingExportFiles: Array<{ name: string; content: string }> = [];
  const landingFilesByDeliverableId = new Map<string, string[]>();
  for (const d of includedDeliverables) {
    if (d.kind !== 'landing' || !d.structured || typeof d.structured !== 'object') continue;
    const raw = d.structured as Partial<LandingDeliverableData>;
    if (!raw.heroHeadlineSv || !raw.heroHeadlineEn || !Array.isArray(raw.sections)) continue;

    const completeLanding: LandingDeliverableData = {
      heroHeadlineSv: raw.heroHeadlineSv,
      heroHeadlineEn: raw.heroHeadlineEn,
      subheadlineSv: raw.subheadlineSv ?? '',
      subheadlineEn: raw.subheadlineEn ?? '',
      sections: raw.sections,
      ctaSv: raw.ctaSv ?? 'Boka nu',
      ctaEn: raw.ctaEn ?? 'Book now',
    };
    const landingFacts = {
      dateWindow: pkg.intake.dateWindow,
      openNightsOrCapacity: pkg.intake.openNightsOrCapacity,
      priceAnchor: pkg.intake.priceAnchor,
    };

    const prefix =
      landingFilesByDeliverableId.size > 0
        ? `landing/${d.id.replace(/[^a-z0-9]/gi, '').slice(0, 4)}-`
        : 'landing/';
    const paths = [
      `${prefix}landing-sv.html`,
      `${prefix}landing-en.html`,
      `${prefix}landing-blocks-sv.txt`,
      `${prefix}landing-blocks-en.txt`,
    ];

    landingExportFiles.push(
      {
        name: paths[0],
        content: renderLandingHtml(completeLanding, emailProfileFallback, {
          lang: 'sv',
          mode: 'html_block',
          facts: landingFacts,
        }),
      },
      {
        name: paths[1],
        content: renderLandingHtml(completeLanding, emailProfileFallback, {
          lang: 'en',
          mode: 'html_block',
          facts: landingFacts,
        }),
      },
      {
        name: paths[2],
        content: renderLandingHtml(completeLanding, emailProfileFallback, {
          lang: 'sv',
          mode: 'gutenberg_blocks',
          facts: landingFacts,
        }),
      },
      {
        name: paths[3],
        content: renderLandingHtml(completeLanding, emailProfileFallback, {
          lang: 'en',
          mode: 'gutenberg_blocks',
          facts: landingFacts,
        }),
      }
    );
    landingFilesByDeliverableId.set(d.id, paths);
  }

  const renderedCreatives = extras?.renderedCreatives ?? [];
  const creativeManifestEntries: ManifestCreativeEntry[] = renderedCreatives.map((c) => ({
    id: c.spec.id,
    adDeliverableId: c.spec.adDeliverableId,
    variantIndex: c.spec.variantIndex,
    format: c.spec.format,
    file: c.file,
    ...(c.spec.assetId ? { assetId: c.spec.assetId } : {}),
    ...(c.spec.logoOverlay?.assetId ? { logoAssetId: c.spec.logoOverlay.assetId } : {}),
    updatedAt: c.spec.updatedAt,
  }));

  const assetProvenance = extras?.assetProvenance ?? [];
  const originalImageFiles = extras?.originalImageFiles ?? [];

  const lineage =
    pkg.parentPackageId || pkg.revisionOf || pkg.relation
      ? {
          ...(pkg.parentPackageId ? { parentPackageId: pkg.parentPackageId } : {}),
          ...(pkg.revisionOf ? { revisionOf: pkg.revisionOf } : {}),
          ...(pkg.relation ? { relation: pkg.relation } : {}),
        }
      : null;

  const manifest = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    exportScope: scope,
    packageId: pkg.id,
    packageName: pkg.name,
    packageStatus: pkg.status,
    lineage,
    includeOriginalImages: Boolean(options?.includeOriginalImages),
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
    creatives: creativeManifestEntries,
    assetProvenance,
    deliverables: includedDeliverables.map((d, idx) => {
      const emailFiles = emailFilesByDeliverableId.get(d.id);
      const landingFiles = landingFilesByDeliverableId.get(d.id);
      const needsConsent = requiresOutreachConsentConfirmation(d);
      return {
        id: d.id,
        ...(d.specId ? { specId: d.specId } : {}),
        kind: d.kind,
        title: d.title,
        ...(d.audience ? { audience: d.audience } : {}),
        file: deliverableExportPath(d, idx),
        ...(emailFiles?.length ? { emailFiles } : {}),
        ...(landingFiles?.length ? { landingFiles } : {}),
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

  const readmeLines = [
    `# ${pkg.name}`,
    '',
    `Prepared for **${businessProfile?.businessName ?? 'Studio'}** · ${pkg.intake.dateWindow}`,
    '',
    '## What to do first',
    '1. Open `manifest.json` (or `UNAPPROVED.md` if present) to confirm every item you plan to publish is approved.',
    landingExportFiles.length > 0
      ? '2. Paste `landing/landing-blocks-sv.txt` (editable Gutenberg blocks) or `landing/landing-sv.html` (Custom HTML block) into WordPress, and swap `{{HERO_IMAGE_URL}}` for your uploaded Media Library image.'
      : '2. Review `strategy.md` and `publishing-calendar.md` to confirm dates and channels.',
    emailPlainFiles.length > 0
      ? '3. Send the plain-text files in `emails/` only to confirmed audiences, and replace any `{{BOOKING_URL}}` / opt-out placeholders if needed.'
      : '',
    adsCopyMd
      ? '4. Use `ads/copy.md` together with any rendered images under `ads/`.'
      : '',
    '',
    '## Package summary',
    `- **Open capacity:** ${pkg.intake.openNightsOrCapacity}`,
    `- **Budget ceiling:** ${pkg.intake.budgetCeiling}`,
    `- **Export scope:** ${scope === 'approved' ? 'Approved deliverables only' : 'All deliverables (unapproved marked DRAFT)'}`,
    `- **Review status:** ${reviewCounts.approved} of ${reviewCounts.total} approved`,
    pkg.revisionOf ? `- **Version:** v${pkg.revisionOf}${pkg.relation ? ` (${pkg.relation})` : ''}` : '',
    '',
    '## Folder & file guide',
    '- `manifest.json` — Approvals, lint summary, override reasons, asset provenance, and lineage',
    planMd ? '- `plan.md` — Confirmed campaign plan & deliverable specs' : '',
    '- `strategy.md` — Campaign positioning, channel ranking, phases, and stop/spend threshold',
    '- `campaign-handbook.md` — Combined strategy, checklist, and all included deliverables',
    '- `content/*.md` — Individual copy-ready deliverables',
    landingExportFiles.length > 0
      ? '- `landing/*` — WordPress Custom HTML (`landing-*.html`) & Gutenberg block (`landing-blocks-*.txt`) exports'
      : '',
    adsCopyMd ? '- `ads/copy.md` — Ad variants copy & visual directions' : '',
    renderedCreatives.length > 0
      ? `- \`ads/*.jpg|png\` — ${renderedCreatives.length} rendered ad creative image(s)`
      : '',
    emailPlainFiles.length > 0
      ? '- `emails/*.txt` — Ready-to-send SV & EN plain-text email files'
      : '',
    calItems.length > 0
      ? '- `publishing-calendar.ics` / `calendar.ics` & `publishing-calendar.md` — Schedule for calendar apps and quick reading'
      : '',
    videoShots ? '- `video/prompts.md` & `video/shot-*.md` — Per-shot atmosphere prompts' : '',
    imagePromptsMd ? '- `images/prompts.md` — Copy-ready image prompts' : '',
    originalImageFiles.length > 0
      ? `- \`images/originals/*\` — ${originalImageFiles.length} original photo/logo file(s) used in creatives`
      : '',
    unapprovedIncluded.length > 0
      ? '- `UNAPPROVED.md` — Draft / changes-requested deliverables still requiring owner approval'
      : '',
    '- `package.json` — Full structured campaign backup & runLog',
    '',
  ].filter(Boolean);

  const files: Array<{ name: string; content: string | Uint8Array }> = [
    {
      name: 'README.md',
      content: readmeLines.join('\n'),
    },
    {
      name: 'manifest.json',
      content: JSON.stringify(manifest, null, 2),
    },
    {
      name: 'strategy.md',
      content: formatStrategyMarkdown(pkg.strategy),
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

  if (planMd) {
    files.push({ name: 'plan.md', content: planMd });
  }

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
    const ics = calendarToICS(calItems, pkg.name);
    files.push(
      { name: 'calendar.ics', content: ics },
      { name: 'publishing-calendar.ics', content: ics }
    );
    if (calMarkdown) {
      files.push({ name: 'publishing-calendar.md', content: calMarkdown });
    }
  }

  if (adsCopyMd) {
    files.push({ name: 'ads/copy.md', content: adsCopyMd });
  }

  if (renderedCreatives.length > 0) {
    for (const creative of renderedCreatives) {
      files.push({ name: creative.file, content: creative.bytes });
    }
  }

  if (emailPlainFiles.length > 0) {
    files.push(...emailPlainFiles);
  }

  if (landingExportFiles.length > 0) {
    files.push(...landingExportFiles);
  }

  if (videoPromptPack) {
    files.push({ name: 'video-prompts.txt', content: videoPromptPack });
  }

  if (videoShots) {
    files.push({ name: 'video/prompts.md', content: videoShots.promptsMd });
    files.push(...videoShots.shots);
  }

  if (imagePromptsMd) {
    files.push({ name: 'images/prompts.md', content: imagePromptsMd });
  }

  if (originalImageFiles.length > 0) {
    files.push(...originalImageFiles);
  }

  const filename =
    scope === 'approved' ? `${slug}-approved-package.zip` : `${slug}-package.zip`;

  return { filename, files };
}

export function buildCompletePackageZip(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile,
  options?: BuildCompletePackageZipOptions
): { filename: string; bytes: Uint8Array } {
  const prepared = preparePackageArchiveEntries(pkg, businessProfile, options);
  return {
    filename: prepared.filename,
    bytes: createZipBytes(prepared.files),
  };
}

export async function buildCompletePackageZipAsync(
  pkg: CampaignPackage,
  businessProfile?: BusinessProfile,
  options?: BuildCompletePackageZipAsyncOptions
): Promise<{ filename: string; bytes: Uint8Array }> {
  const scope: PackageExportScope = options?.scope ?? 'all';
  const includedDeliverables = filterDeliverablesForExport(pkg.deliverables, scope);
  const includedIds = new Set(includedDeliverables.map((d) => d.id));
  const includedCreatives = (pkg.creatives ?? []).filter((c) =>
    includedIds.has(c.adDeliverableId)
  );
  const allAssets = options?.assets ?? [];
  const assetById = new Map(allAssets.map((a) => [a.id, a]));

  const renderedCreatives: Array<{
    spec: import('../types').CreativeSpec;
    file: string;
    bytes: Uint8Array;
  }> = [];
  const usedCreativePaths = new Set<string>();

  if (includedCreatives.length > 0) {
    let defaultRenderer:
      | ((
          spec: import('../types').CreativeSpec,
          photoAsset: import('../types').ImageAsset | undefined,
          logoAsset: import('../types').ImageAsset | undefined
        ) => Promise<{ bytes: Uint8Array; ext: 'jpg' | 'png' }>)
      | undefined = options?.renderCreativeBytes;

    if (!defaultRenderer && typeof document !== 'undefined') {
      const { renderCreative } = await import('../media/renderCreative');
      defaultRenderer = async (spec, photoAsset, logoAsset) => {
        const blob = await renderCreative(spec, photoAsset ?? null, spec.format, {
          logoAsset: logoAsset ?? null,
          showSafeZone: false,
          mime: 'image/jpeg',
          quality: 0.92,
        });
        return {
          bytes: new Uint8Array(await blob.arrayBuffer()),
          ext: 'jpg',
        };
      };
    }

    if (defaultRenderer) {
      for (const spec of includedCreatives) {
        const photoAsset = spec.assetId ? assetById.get(spec.assetId) : undefined;
        const logoAsset = spec.logoOverlay?.assetId
          ? assetById.get(spec.logoOverlay.assetId)
          : undefined;
        try {
          const rendered = await defaultRenderer(spec, photoAsset, logoAsset);
          let file = `ads/variant-${spec.variantIndex + 1}_${spec.format}.${rendered.ext}`;
          if (usedCreativePaths.has(file)) {
            const tag = spec.id.replace(/[^a-z0-9]/gi, '').slice(0, 4) || String(renderedCreatives.length + 1);
            file = `ads/variant-${spec.variantIndex + 1}_${spec.format}_${tag}.${rendered.ext}`;
          }
          usedCreativePaths.add(file);
          renderedCreatives.push({ spec, file, bytes: rendered.bytes });
        } catch {
          // Skip unreadable canvas renders cleanly without aborting text/HTML exports
        }
      }
    }
  }

  const referencedAssetIds = new Set<string>();
  for (const spec of includedCreatives) {
    if (spec.assetId) referencedAssetIds.add(spec.assetId);
    if (spec.logoOverlay?.assetId) referencedAssetIds.add(spec.logoOverlay.assetId);
  }
  for (const asset of allAssets) {
    if (asset.packageId === pkg.id) {
      referencedAssetIds.add(asset.id);
    }
  }

  const assetProvenance: ManifestAssetProvenanceEntry[] = [];
  const originalImageFiles: Array<{ name: string; content: Uint8Array }> = [];
  const usedOriginalPaths = new Set<string>();

  for (const assetId of referencedAssetIds) {
    const asset = assetById.get(assetId);
    if (!asset) continue;

    let originalFile: string | undefined;
    if (options?.includeOriginalImages && asset.blob) {
      const ext = asset.mime === 'image/png' ? 'png' : 'jpg';
      const baseSlug = slugifyFilePart(asset.name.replace(/\.[^.]+$/, ''), 'image');
      const shortId = asset.id.replace(/[^a-z0-9]/gi, '').slice(0, 4) || 'asset';
      let candidate = `images/originals/${baseSlug}-${shortId}.${ext}`;
      if (usedOriginalPaths.has(candidate)) {
        candidate = `images/originals/${baseSlug}-${originalImageFiles.length + 1}.${ext}`;
      }
      usedOriginalPaths.add(candidate);
      originalFile = candidate;
      originalImageFiles.push({
        name: candidate,
        content: new Uint8Array(await asset.blob.arrayBuffer()),
      });
    }

    assetProvenance.push({
      id: asset.id,
      name: asset.name,
      source: asset.source,
      mime: asset.mime,
      width: asset.width,
      height: asset.height,
      ...(asset.altText ? { altText: asset.altText } : {}),
      ...(originalFile ? { originalFile } : {}),
    });
  }

  const prepared = preparePackageArchiveEntries(pkg, businessProfile, options, {
    renderedCreatives,
    assetProvenance,
    originalImageFiles,
  });

  return {
    filename: prepared.filename,
    bytes: createZipBytes(prepared.files),
  };
}
