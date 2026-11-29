import { DELIVERABLE_MAX_TOKENS, STRATEGY_MAX_TOKENS } from '../constants';
import { MODEL_METADATA } from '../data/model-metadata';
import { buildBusinessProfileBlock, buildGuardrailsBlock } from '../orchestration/prompts';
import { createProvider } from '../providers';
import { AIError } from '../providers/errors';
import type {
  AppSettings,
  BusinessProfile,
  CampaignCalendarItem,
  CampaignChecklistTask,
  CampaignDeliverable,
  CampaignDeliverableKind,
  CampaignIntake,
  CampaignPackage,
  CampaignRunStepLog,
  CampaignStrategy,
  ChatCompletionMessage,
  Guardrails,
  HonestyLintIssue,
  PackageStatus,
  ProviderId,
} from '../types';
import { getLocalIsoDate, nowIso } from '../utils/dates';
import { generateId } from '../utils/id';
import { type JsonSchemaNode } from '../utils/validate';
import { lintCampaignOutput } from './honestyLint';
import {
  extractJsonObject,
  formatDeliverableMarkdown,
  formatStrategyMarkdown,
  getDeliverableSchema,
  STRATEGY_JSON_SCHEMA,
  validateCalendarSemantics,
  validateLanguageSeparation,
  validateParsedPayload,
} from './schemas';

export const DELIVERABLE_TITLES: Record<CampaignDeliverableKind, string> = {
  social: 'Social Posts (SV & EN)',
  email: 'Past-Guest & Inquiry Email',
  ad: 'Ad Copy Variants',
  calendar: 'Content Calendar',
  video: 'Atmospheric Video Shot List',
  landing: 'Landing Page Copy',
  research: 'Market & Competitor Brief',
};

export const MAX_RUN_LOG_ENTRIES = 30;

export function appendRunLog(
  existing: CampaignRunStepLog[] | undefined,
  entry: CampaignRunStepLog
): CampaignRunStepLog[] {
  return [...(existing ?? []), entry].slice(-MAX_RUN_LOG_ENTRIES);
}

export function getRecommendedConcurrency(providerId: ProviderId, modelId: string): number {
  if (providerId === 'mock') return 2;
  const providerMeta = MODEL_METADATA[providerId] ?? {};
  let meta = providerMeta[modelId];
  if (!meta) {
    const prefixKey = Object.keys(providerMeta).find((k) => k.endsWith('/') && modelId.startsWith(k));
    if (prefixKey) meta = providerMeta[prefixKey];
  }
  if (meta?.approxRpm !== undefined && meta.approxRpm < 25) return 1;
  if (providerId === 'openrouter' && (!meta || meta.free || modelId.includes(':free'))) {
    return 1;
  }
  return 2;
}

function buildSchemaShapeInstruction(kind: 'strategy' | CampaignDeliverableKind): string {
  switch (kind) {
    case 'strategy':
      return `{
  "schema_type": "strategy",
  "headline": "string",
  "positioning": "string",
  "primaryOffer": "string",
  "primaryCta": "string",
  "messagePillars": ["string", "string", "string"],
  "keyDates": ["string"],
  "forbiddenClaims": ["string"],
  "rankedChannels": [{"channel": "string", "priority": 1, "rationale": "string"}],
  "phases": [{"title": "string", "timing": "string", "tasks": ["string"]}],
  "assumptions": ["string"],
  "risks": ["string"],
  "stopSpendThreshold": "string"
}`;
    case 'social':
      return `{
  "schema_type": "social",
  "posts": [{
    "platform": "Instagram",
    "format": "Reel | Carousel | Static",
    "hook": "string",
    "bodySv": "string (max 2200 chars)",
    "bodyEn": "string (max 2200 chars)",
    "ctaSv": "string",
    "ctaEn": "string",
    "hashtags": ["#tag1 (max 8)"],
    "visualDirection": "string"
  }]
}`;
    case 'email':
      return `{
  "schema_type": "email",
  "subjectSv": "string (max 60 chars)",
  "subjectEn": "string (max 60 chars)",
  "previewText": "string",
  "bodySv": "string",
  "bodyEn": "string",
  "ctaSv": "string",
  "ctaEn": "string",
  "sendNotes": "string"
}`;
    case 'ad':
      return `{
  "schema_type": "ad",
  "variants": [{
    "angle": "string",
    "headlineSv": "string (max 40 chars)",
    "headlineEn": "string (max 40 chars)",
    "primaryTextSv": "string",
    "primaryTextEn": "string",
    "cta": "string",
    "visualDirection": "string"
  }]
}`;
    case 'calendar':
      return `{
  "schema_type": "calendar",
  "summary": "string",
  "items": [{
    "date": "YYYY-MM-DD",
    "channel": "Email | Instagram | Website",
    "item": "string",
    "notes": "string",
    "cta": "string"
  }]
}`;
    case 'video':
      return `{
  "schema_type": "video",
  "shots": [{
    "shotNumber": 1,
    "durationSec": 6,
    "scene": "string",
    "feeling": "string",
    "camera": "string",
    "lightAndColor": "string",
    "referenceRequired": false
  }]
}`;
    case 'landing':
      return `{
  "schema_type": "landing",
  "heroHeadlineSv": "string",
  "heroHeadlineEn": "string",
  "subheadlineSv": "string",
  "subheadlineEn": "string",
  "sections": [{"title": "string", "bodySv": "string", "bodyEn": "string"}],
  "ctaSv": "string",
  "ctaEn": "string"
}`;
    case 'research':
      return `{
  "schema_type": "research",
  "title": "string",
  "question": "string",
  "findings": [{"point": "string", "confidence": "high | medium | low", "dateContext": "string"}],
  "implications": ["string"],
  "toVerify": ["string"],
  "freshnessNote": "string"
}`;
  }
}

export function buildStrategyContextBlock(strategy: CampaignStrategy): string {
  const channels = strategy.rankedChannels
    .slice()
    .sort((a, b) => a.priority - b.priority)
    .map((c) => `${c.priority}. ${c.channel}`)
    .join(', ');
  const phases = strategy.phases
    .map((p) => `- ${p.title} (${p.timing}): ${p.tasks.slice(0, 3).join('; ')}`)
    .join('\n');

  const lines = [
    `Headline: ${strategy.headline}`,
    `Positioning: ${strategy.positioning}`,
    strategy.primaryOffer ? `Primary offer (spine): ${strategy.primaryOffer}` : '',
    strategy.primaryCta ? `Primary CTA (spine): ${strategy.primaryCta}` : '',
    strategy.messagePillars?.length
      ? `Message pillars (spine): ${strategy.messagePillars.join(' | ')}`
      : '',
    strategy.keyDates?.length ? `Key dates (spine): ${strategy.keyDates.join(' | ')}` : '',
    strategy.forbiddenClaims?.length
      ? `Forbidden claims (spine): ${strategy.forbiddenClaims.join(' | ')}`
      : '',
    `Ranked channels: ${channels}`,
    phases ? `Phases & timing:\n${phases}` : '',
    strategy.assumptions?.length ? `Assumptions: ${strategy.assumptions.join('; ')}` : '',
    strategy.stopSpendThreshold ? `Stop/spend threshold: ${strategy.stopSpendThreshold}` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

interface StructuredStepResult<T> {
  data: T;
  lintIssues: HonestyLintIssue[];
  repaired: boolean;
  attempts: number;
  firstPassValid: boolean;
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
}

class StructuredStepError extends Error {
  attempts: number;
  durationMs: number;
  code: string;

  constructor(code: string, message: string, attempts: number, durationMs: number) {
    super(message);
    this.name = 'StructuredStepError';
    this.code = code;
    this.attempts = attempts;
    this.durationMs = durationMs;
  }
}

async function runStructuredJsonWithRepair<T>(params: {
  providerId: AppSettings['provider'];
  modelId: string;
  systemPrompt: string;
  userPrompt: string;
  schema: JsonSchemaNode;
  temperature: number;
  maxTokens: number;
  signal: AbortSignal;
  semanticValidateFn?: (parsed: T) => string[];
  lintFn?: (parsed: T) => HonestyLintIssue[];
  onRetryWait?: (waitMs: number) => void;
}): Promise<StructuredStepResult<T>> {
  const stepStart = performance.now();
  const provider = await createProvider(params.providerId);
  const messages: ChatCompletionMessage[] = [
    { role: 'system', content: params.systemPrompt },
    { role: 'user', content: params.userPrompt },
  ];

  let lastErrors: string[] = [];
  let lastRaw = '';
  let repaired = false;
  let attempts = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let hasUsage = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (params.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    attempts = attempt + 1;
    const hadPriorText = Boolean(lastRaw.trim());
    const attemptMessages: ChatCompletionMessage[] =
      attempt === 0
        ? messages
        : !hadPriorText
          ? [
              ...messages,
              {
                role: 'user',
                content:
                  'Your previous attempt returned an empty response. Output ONLY a single valid JSON object matching the exact schema requested above — no thinking preamble, no markdown fences, and no prose.',
              },
            ]
          : [
              ...messages,
              { role: 'assistant', content: lastRaw },
              {
                role: 'user',
                content: `Your previous JSON failed validation or Brand Honesty checks:\n- ${lastErrors.join(
                  '\n- '
                )}\n\nReturn ONLY a corrected valid JSON object fixing every error above.`,
              },
            ];

    // Prefer JSON mode on attempts 0–1 (base.ts skips it automatically when cached unsupported).
    const useJsonMode = attempt < 2;
    const attemptMaxTokens =
      attempt === 0
        ? params.maxTokens
        : !hadPriorText
          ? Math.max(params.maxTokens * 2, 6144)
          : params.maxTokens;

    let res;
    try {
      res = await provider.chat({
        model: params.modelId,
        messages: attemptMessages,
        temperature: attempt === 0 ? params.temperature : 0.2,
        maxTokens: attemptMaxTokens,
        responseFormat: useJsonMode ? 'json_object' : undefined,
        signal: params.signal,
        onRetryWait: (waitMs) => params.onRetryWait?.(waitMs),
      });
    } catch (err) {
      if (params.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      const code = err instanceof AIError ? err.code : 'UNKNOWN';
      const msg = err instanceof Error ? err.message : 'Provider call failed.';
      throw new StructuredStepError(code, msg, attempts, Math.round(performance.now() - stepStart));
    }

    if (res.usage) {
      hasUsage = true;
      promptTokens += res.usage.promptTokens ?? 0;
      completionTokens += res.usage.completionTokens ?? 0;
    }

    lastRaw = res.content;
    const extracted = extractJsonObject(res.content);
    if (!extracted.parsed) {
      const lengthHint =
        !res.content.trim() && res.finishReason === 'length'
          ? 'Model hit its output token limit while reasoning before outputting JSON. Try increasing max tokens or selecting a non-reasoning model.'
          : !res.content.trim()
            ? 'Empty response from model (this model/route returned no text content — try another model).'
            : extracted.error || 'Could not parse JSON object.';
      lastErrors = [lengthHint];
      repaired = true;
      continue;
    }

    const check = validateParsedPayload(extracted.parsed, params.schema);
    if (!check.valid) {
      lastErrors = check.errors;
      repaired = true;
      continue;
    }

    const typed = extracted.parsed as T;
    const semanticErrors = params.semanticValidateFn ? params.semanticValidateFn(typed) : [];
    const lintIssues = params.lintFn ? params.lintFn(typed) : [];
    const lintErrors = lintIssues.filter((i) => i.severity === 'error');

    const combinedErrors = [
      ...semanticErrors,
      ...lintErrors.map((e) => `${e.code}: ${e.message}`),
    ];

    if (combinedErrors.length > 0 && attempt < 2) {
      lastErrors = combinedErrors;
      repaired = true;
      continue;
    }

    if (semanticErrors.length > 0) {
      throw new StructuredStepError(
        'VALIDATION_ERROR',
        `Could not produce valid structured output after repair retry: ${semanticErrors.join('; ')}`,
        attempts,
        Math.round(performance.now() - stepStart)
      );
    }

    return {
      data: typed,
      lintIssues,
      repaired,
      attempts,
      firstPassValid: attempt === 0,
      durationMs: Math.round(performance.now() - stepStart),
      ...(hasUsage ? { promptTokens, completionTokens } : {}),
    };
  }

  throw new StructuredStepError(
    'VALIDATION_ERROR',
    `Could not produce valid structured output after repair retry: ${lastErrors.join('; ')}`,
    attempts,
    Math.round(performance.now() - stepStart)
  );
}

function buildEngineSystemPrompt(params: {
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  intake: CampaignIntake;
}): string {
  const { guardrails, businessProfile, intake } = params;
  const hasRef = Boolean(intake.referencePhoto?.trim());

  return `You are a structured marketing campaign engine for ${businessProfile.businessName}.
Return ONLY a valid JSON object matching the exact requested schema. No prose outside JSON, no markdown code fences.

${buildGuardrailsBlock(guardrails, businessProfile)}

${buildBusinessProfileBlock(businessProfile)}

STRICT HONESTY & COPY RULES:
- Visual directions & video scenes: ${
    hasRef
      ? `Confirmed reference supplied: "${intake.referencePhoto?.trim()}". Only depict what that reference establishes plus atmospheric details.`
      : 'NO reference photo supplied. Visuals, video shots, and copy MUST describe ONLY atmosphere (water, steam, embers, frost, natural light, hands, stoneware). NEVER mention huts, cabins, buildings, docks, boats, boat rides, or island silhouettes.'
  }
- Weather & northern lights: NEVER promise or guarantee aurora, northern lights, snow, or ice ("guaranteed", "every night", "always visible" are banned). Keep seasonal phenomena conditional ("on clear nights", "when conditions allow").
- Pricing, capacity & awards: ONLY mention prices, discounts, unit capacity (${businessProfile.unitCapacityGuests} guests max), or press/awards in <business_profile> or intake. NEVER invent awards, deadlines, or superlatives ("world-class", "best", "#1").
- Privacy: Never include private personal, family, or health situations in marketing copy.
- Language preference: "${intake.language}". Whenever bilingual or auto is selected for customer-facing copy, fill BOTH Swedish (Sv) and English (En) fields natively and distinctly.`;
}

function computeLintSummary(
  strategyIssues: HonestyLintIssue[],
  deliverables: CampaignDeliverable[]
): CampaignPackage['lintSummary'] {
  const allIssues = [
    ...strategyIssues,
    ...deliverables
      .filter((d) => d.step !== 'pending' && d.step !== 'running' && d.step !== 'failed')
      .flatMap((d) => d.lintIssues),
  ];
  const errorCount = allIssues.filter((i) => i.severity === 'error').length;
  const warningCount = allIssues.filter((i) => i.severity === 'warning').length;
  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
  };
}

function computePackageStatus(deliverables: CampaignDeliverable[]): PackageStatus {
  if (deliverables.length === 0) return 'ready';
  const failedOrPending = deliverables.filter((d) => d.step === 'failed' || d.step === 'pending' || d.step === 'running');
  const ready = deliverables.filter((d) => d.step === 'ready' || d.step === undefined);
  if (failedOrPending.length === 0) return 'ready';
  if (ready.length > 0) return 'partial';
  return 'failed';
}

function buildDeliverableUserPrompt(params: {
  kind: CampaignDeliverableKind;
  intake: CampaignIntake;
  strategy: CampaignStrategy;
  localTodayIso: string;
  extraContext?: string;
}): string {
  const { kind, intake, strategy, localTodayIso, extraContext } = params;
  const intakeJson = JSON.stringify(intake, null, 2);
  const strategyContext = buildStrategyContextBlock(strategy);
  const effectiveStart =
    intake.startDate && intake.startDate > localTodayIso ? intake.startDate : localTodayIso;
  const endWindowNote = intake.endDate ? ` and on or before ${intake.endDate}` : '';
  const maxPostsNote = intake.maxPostsPerWeek
    ? `, max ${intake.maxPostsPerWeek} items per ISO week`
    : '';
  const selectedChannelsNote = intake.channels.length
    ? `, ONLY using selected channels (${intake.channels.join(', ')})`
    : '';

  const extraRule =
    kind === 'calendar'
      ? `\nSchedule rules: use valid YYYY-MM-DD dates on or after ${effectiveStart}${endWindowNote}${maxPostsNote}${selectedChannelsNote}.`
      : kind === 'video'
        ? '\nEach shot must use one continuous slow move or static frame, one sensory feeling, and obey the reference-photo rule strictly across scene, camera, lightAndColor, and feeling.'
        : '';

  return `Generate the "${kind}" deliverable JSON grounded in the intake and unified Campaign Spine below. Keep offer, CTA, and message pillars consistent with the strategy.

Intake:
${intakeJson}

Campaign Strategy & Spine:
${strategyContext}${extraRule}${extraContext ? `\n\nAdditional guidance:\n${extraContext}` : ''}

Required JSON schema shape:
${buildSchemaShapeInstruction(kind)}`;
}

async function executeDeliverablePool(params: {
  pkg: CampaignPackage;
  indicesToRun: number[];
  settings: AppSettings;
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  concurrency?: number;
  signal: AbortSignal;
  strategyLintIssues: HonestyLintIssue[];
  onProgress?: (stepLabel: string, current: number, total: number) => void;
  onUpdate?: (pkg: CampaignPackage) => Promise<void> | void;
}): Promise<CampaignPackage> {
  const {
    pkg,
    indicesToRun,
    settings,
    guardrails,
    businessProfile,
    signal,
    strategyLintIssues,
    onProgress,
    onUpdate,
  } = params;

  const modelId = settings.provider === 'mock' ? 'hedetangen-demo-v1' : settings.model;
  const concurrency = Math.max(
    1,
    params.concurrency ?? getRecommendedConcurrency(settings.provider, modelId)
  );
  const systemPrompt = buildEngineSystemPrompt({
    guardrails,
    businessProfile,
    intake: pkg.intake,
  });
  const localTodayIso = getLocalIsoDate();

  let workingPkg: CampaignPackage = structuredClone(pkg);
  let updateChain = Promise.resolve();
  const emitUpdate = async () => {
    workingPkg = {
      ...workingPkg,
      lintSummary: computeLintSummary(strategyLintIssues, workingPkg.deliverables),
      updatedAt: nowIso(),
    };
    const snapshot = structuredClone(workingPkg);
    updateChain = updateChain.then(() => Promise.resolve(onUpdate?.(snapshot)));
    await updateChain;
  };

  let cursor = 0;
  let completedCount = 0;
  const totalToRun = indicesToRun.length;

  const runWorker = async () => {
    while (true) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const nextPos = cursor++;
      if (nextPos >= indicesToRun.length) break;
      const idx = indicesToRun[nextPos];
      const target = workingPkg.deliverables[idx];
      const kind = target.kind;

      workingPkg.deliverables[idx] = {
        ...target,
        step: 'running',
        error: undefined,
      };
      onProgress?.(`Creating ${DELIVERABLE_TITLES[kind]}…`, completedCount + 1, totalToRun);
      await emitUpdate();

      const stepStart = performance.now();
      try {
        const res = await runStructuredJsonWithRepair<Record<string, unknown>>({
          providerId: settings.provider,
          modelId,
          systemPrompt,
          userPrompt: buildDeliverableUserPrompt({
            kind,
            intake: workingPkg.intake,
            strategy: workingPkg.strategy,
            localTodayIso,
          }),
          schema: getDeliverableSchema(kind),
          temperature: kind === 'calendar' || kind === 'research' ? 0.25 : 0.35,
          maxTokens: DELIVERABLE_MAX_TOKENS,
          signal,
          semanticValidateFn: (parsed) => {
            const errs = validateLanguageSeparation(kind, parsed, workingPkg.intake.language);
            if (kind === 'calendar') {
              const items = (parsed as { items?: CampaignCalendarItem[] }).items ?? [];
              errs.push(...validateCalendarSemantics(items, workingPkg.intake, localTodayIso));
            }
            return errs;
          },
          lintFn: (parsed) =>
            lintCampaignOutput({
              kind,
              markdown: formatDeliverableMarkdown(kind, parsed),
              structured: parsed,
              intake: workingPkg.intake,
              businessProfile,
              guardrails,
            }),
          onRetryWait: (waitMs) =>
            onProgress?.(
              `Rate-limit pause — resuming in ${Math.ceil(waitMs / 1000)}s…`,
              completedCount + 1,
              totalToRun
            ),
        });

        workingPkg.deliverables[idx] = {
          ...workingPkg.deliverables[idx],
          markdown: formatDeliverableMarkdown(kind, res.data),
          structured: res.data,
          lintIssues: res.lintIssues,
          repaired: res.repaired,
          step: 'ready',
          error: undefined,
          attempts: (workingPkg.deliverables[idx].attempts ?? 0) + res.attempts,
          createdAt: nowIso(),
        };

        const stepLog: CampaignRunStepLog = {
          step: kind,
          model: modelId,
          attempts: res.attempts,
          firstPassValid: res.firstPassValid,
          lintCodes: res.lintIssues.map((i) => i.code),
          durationMs: res.durationMs,
          ...(res.promptTokens !== undefined ? { promptTokens: res.promptTokens } : {}),
          ...(res.completionTokens !== undefined
            ? { completionTokens: res.completionTokens }
            : {}),
          status: 'ready',
        };
        workingPkg.runLog = appendRunLog(workingPkg.runLog, stepLog);
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          workingPkg.deliverables[idx] = {
            ...workingPkg.deliverables[idx],
            step: 'failed',
            error: { code: 'ABORTED', message: 'Cancelled by user.' },
          };
          workingPkg.status = computePackageStatus(workingPkg.deliverables);
          await emitUpdate();
          throw err;
        }

        const code =
          err instanceof StructuredStepError
            ? err.code
            : err instanceof AIError
              ? err.code
              : 'UNKNOWN';
        const message = err instanceof Error ? err.message : 'Deliverable step failed.';
        const attempts = err instanceof StructuredStepError ? err.attempts : 1;
        const durationMs =
          err instanceof StructuredStepError
            ? err.durationMs
            : Math.round(performance.now() - stepStart);

        workingPkg.deliverables[idx] = {
          ...workingPkg.deliverables[idx],
          step: 'failed',
          error: { code, message },
          attempts: (workingPkg.deliverables[idx].attempts ?? 0) + attempts,
        };
        workingPkg.runLog = appendRunLog(workingPkg.runLog, {
          step: kind,
          model: modelId,
          attempts,
          firstPassValid: false,
          lintCodes: [],
          durationMs,
          status: 'failed',
          error: message,
        });
      }

      completedCount++;
      await emitUpdate();
    }
  };

  const workerCount = Math.min(concurrency, indicesToRun.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  workingPkg.status = computePackageStatus(workingPkg.deliverables);
  await emitUpdate();
  return workingPkg;
}

export async function generateCampaignPackage(params: {
  intake: CampaignIntake;
  settings: AppSettings;
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  sourceChatId?: string;
  concurrency?: number;
  signal: AbortSignal;
  onProgress?: (stepLabel: string, current: number, total: number) => void;
  onUpdate?: (pkg: CampaignPackage) => Promise<void> | void;
}): Promise<CampaignPackage> {
  const {
    intake,
    settings,
    guardrails,
    businessProfile,
    sourceChatId,
    concurrency,
    signal,
    onProgress,
    onUpdate,
  } = params;
  const modelId = settings.provider === 'mock' ? 'hedetangen-demo-v1' : settings.model;

  if (!modelId) {
    throw new AIError({
      code: 'MODEL_NOT_FOUND',
      message: 'No model selected in Settings.',
      provider: settings.provider,
    });
  }

  const deliverablesList =
    intake.deliverables.length > 0
      ? intake.deliverables
      : (['social', 'email', 'video', 'calendar'] as CampaignDeliverableKind[]);
  const totalSteps = 1 + deliverablesList.length;
  const systemPrompt = buildEngineSystemPrompt({ guardrails, businessProfile, intake });
  const intakeJson = JSON.stringify(intake, null, 2);

  // Step 1: Strategy + Campaign Spine
  onProgress?.('Building campaign strategy & spine…', 1, totalSteps);
  const strategyRes = await runStructuredJsonWithRepair<CampaignStrategy>({
    providerId: settings.provider,
    modelId,
    systemPrompt,
    userPrompt: `Build the campaign strategy JSON (including the unified Campaign Spine: primaryOffer, primaryCta, messagePillars, keyDates, forbiddenClaims) for this intake:\n${intakeJson}\n\nRequired JSON schema shape:\n${buildSchemaShapeInstruction('strategy')}\n\nKeep channel ranking realistic for ${intake.hoursPerWeek} and budget "${intake.budgetCeiling}" (owned channels #1 if budget is tight or zero).`,
    schema: STRATEGY_JSON_SCHEMA,
    temperature: 0.25,
    maxTokens: STRATEGY_MAX_TOKENS,
    signal,
    lintFn: (s) =>
      lintCampaignOutput({
        kind: 'strategy',
        markdown: formatStrategyMarkdown(s),
        structured: s,
        intake,
        businessProfile,
        guardrails,
      }),
    onRetryWait: (waitMs) =>
      onProgress?.(`Rate-limit pause — resuming in ${Math.ceil(waitMs / 1000)}s…`, 1, totalSteps),
  });

  const strategy = strategyRes.data;
  const checklist: CampaignChecklistTask[] = [];
  for (const phase of strategy.phases) {
    for (const taskText of phase.tasks) {
      checklist.push({
        id: generateId(),
        phase: `${phase.title} (${phase.timing})`,
        text: taskText,
        done: false,
      });
    }
  }

  const ts = nowIso();
  const pendingDeliverables: CampaignDeliverable[] = deliverablesList.map((kind) => ({
    id: generateId(),
    kind,
    title: DELIVERABLE_TITLES[kind],
    markdown: '',
    structured: null,
    lintIssues: [],
    repaired: false,
    status: 'draft',
    step: 'pending',
    attempts: 0,
    createdAt: ts,
  }));

  const strategyLog: CampaignRunStepLog = {
    step: 'strategy',
    model: modelId,
    attempts: strategyRes.attempts,
    firstPassValid: strategyRes.firstPassValid,
    lintCodes: strategyRes.lintIssues.map((i) => i.code),
    durationMs: strategyRes.durationMs,
    ...(strategyRes.promptTokens !== undefined ? { promptTokens: strategyRes.promptTokens } : {}),
    ...(strategyRes.completionTokens !== undefined
      ? { completionTokens: strategyRes.completionTokens }
      : {}),
    status: 'ready',
  };

  const skeletonPkg: CampaignPackage = {
    id: generateId(),
    name: `${intake.goal} — ${intake.coreOffer.slice(0, 44)}`,
    status: 'generating',
    intake,
    strategy,
    checklist,
    deliverables: pendingDeliverables,
    lintSummary: computeLintSummary(strategyRes.lintIssues, []),
    runLog: [strategyLog],
    ...(sourceChatId ? { sourceChatId } : {}),
    createdAt: ts,
    updatedAt: ts,
  };

  await onUpdate?.(structuredClone(skeletonPkg));

  return executeDeliverablePool({
    pkg: skeletonPkg,
    indicesToRun: pendingDeliverables.map((_, i) => i),
    settings,
    guardrails,
    businessProfile,
    concurrency,
    signal,
    strategyLintIssues: strategyRes.lintIssues,
    onProgress: (label, done, total) => onProgress?.(label, done + 1, total + 1),
    onUpdate,
  });
}

export async function retryFailedDeliverables(params: {
  pkg: CampaignPackage;
  settings: AppSettings;
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  concurrency?: number;
  signal: AbortSignal;
  onProgress?: (stepLabel: string, current: number, total: number) => void;
  onUpdate?: (pkg: CampaignPackage) => Promise<void> | void;
}): Promise<CampaignPackage> {
  const { pkg, settings, guardrails, businessProfile, concurrency, signal, onProgress, onUpdate } =
    params;
  const modelId = settings.provider === 'mock' ? 'hedetangen-demo-v1' : settings.model;

  if (!modelId) {
    throw new AIError({
      code: 'MODEL_NOT_FOUND',
      message: 'No model selected in Settings.',
      provider: settings.provider,
    });
  }

  const indicesToRun = pkg.deliverables
    .map((d, idx) => (d.step === 'failed' || d.step === 'pending' || d.step === 'running' ? idx : -1))
    .filter((idx) => idx >= 0);

  if (indicesToRun.length === 0) {
    return {
      ...pkg,
      status: computePackageStatus(pkg.deliverables),
    };
  }

  const strategyLintIssues = lintCampaignOutput({
    kind: 'strategy',
    markdown: formatStrategyMarkdown(pkg.strategy),
    structured: pkg.strategy,
    intake: pkg.intake,
    businessProfile,
    guardrails,
  });

  const resumedPkg: CampaignPackage = {
    ...structuredClone(pkg),
    status: 'generating',
    updatedAt: nowIso(),
  };
  await onUpdate?.(structuredClone(resumedPkg));

  return executeDeliverablePool({
    pkg: resumedPkg,
    indicesToRun,
    settings,
    guardrails,
    businessProfile,
    concurrency,
    signal,
    strategyLintIssues,
    onProgress,
    onUpdate,
  });
}

export async function generateSingleDeliverableModule(params: {
  kind: CampaignDeliverableKind;
  intake: CampaignIntake;
  settings: AppSettings;
  guardrails: Guardrails;
  businessProfile: BusinessProfile;
  strategy?: CampaignStrategy;
  extraContext?: string;
  signal: AbortSignal;
  onStepComplete?: (stepLog: CampaignRunStepLog) => void;
}): Promise<CampaignDeliverable> {
  const {
    kind,
    intake,
    settings,
    guardrails,
    businessProfile,
    strategy,
    extraContext,
    signal,
    onStepComplete,
  } = params;
  const modelId = settings.provider === 'mock' ? 'hedetangen-demo-v1' : settings.model;
  if (!modelId) {
    throw new AIError({
      code: 'MODEL_NOT_FOUND',
      message: 'No model selected in Settings.',
      provider: settings.provider,
    });
  }

  const systemPrompt = buildEngineSystemPrompt({ guardrails, businessProfile, intake });
  const localTodayIso = getLocalIsoDate();

  const userPrompt = strategy
    ? buildDeliverableUserPrompt({
        kind,
        intake,
        strategy,
        localTodayIso,
        extraContext,
      })
    : `Generate a focused "${kind}" module JSON.\nIntake:\n${JSON.stringify(
        intake,
        null,
        2
      )}\n${extraContext ? `Additional context:\n${extraContext}\n` : ''}${
        kind === 'calendar' ? `Use valid YYYY-MM-DD dates on or after ${localTodayIso}.\n` : ''
      }\nRequired JSON schema shape:\n${buildSchemaShapeInstruction(kind)}`;

  const stepStart = performance.now();
  try {
    const res = await runStructuredJsonWithRepair<Record<string, unknown>>({
      providerId: settings.provider,
      modelId,
      systemPrompt,
      userPrompt,
      schema: getDeliverableSchema(kind),
      temperature: kind === 'calendar' || kind === 'research' ? 0.25 : 0.35,
      maxTokens: DELIVERABLE_MAX_TOKENS,
      signal,
      semanticValidateFn: (parsed) => {
        const errs = validateLanguageSeparation(kind, parsed, intake.language);
        if (kind === 'calendar') {
          const items = (parsed as { items?: CampaignCalendarItem[] }).items ?? [];
          errs.push(...validateCalendarSemantics(items, intake, localTodayIso));
        }
        return errs;
      },
      lintFn: (parsed) =>
        lintCampaignOutput({
          kind,
          markdown: formatDeliverableMarkdown(kind, parsed),
          structured: parsed,
          intake,
          businessProfile,
          guardrails,
        }),
    });

    onStepComplete?.({
      step: kind,
      model: modelId,
      attempts: res.attempts,
      firstPassValid: res.firstPassValid,
      lintCodes: res.lintIssues.map((i) => i.code),
      durationMs: res.durationMs,
      ...(res.promptTokens !== undefined ? { promptTokens: res.promptTokens } : {}),
      ...(res.completionTokens !== undefined
        ? { completionTokens: res.completionTokens }
        : {}),
      status: 'ready',
    });

    return {
      id: generateId(),
      kind,
      title: DELIVERABLE_TITLES[kind],
      markdown: formatDeliverableMarkdown(kind, res.data),
      structured: res.data,
      lintIssues: res.lintIssues,
      repaired: res.repaired,
      status: 'draft',
      step: 'ready',
      attempts: res.attempts,
      createdAt: nowIso(),
    };
  } catch (err) {
    if (!(signal.aborted || (err instanceof DOMException && err.name === 'AbortError'))) {
      onStepComplete?.({
        step: kind,
        model: modelId,
        attempts: err instanceof StructuredStepError ? err.attempts : 1,
        firstPassValid: false,
        lintCodes: [],
        durationMs:
          err instanceof StructuredStepError
            ? err.durationMs
            : Math.round(performance.now() - stepStart),
        status: 'failed',
        error: err instanceof Error ? err.message : 'Module step failed.',
      });
    }
    throw err;
  }
}

export { runStructuredJsonWithRepair, buildSchemaShapeInstruction };