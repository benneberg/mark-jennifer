import 'fake-indexeddb/auto';
import { buildWinterBookingsPreset } from '../src/campaign/presets.ts';
import { generateCampaignPackage } from '../src/campaign/engine.ts';
import { DEMO_MODEL_ID } from '../src/constants.ts';
import { createSeedGuardrails } from '../src/data/seed-guardrails.ts';
import { getDefaultBusinessProfile } from '../src/storage/entities.ts';
import { saveApiKey } from '../src/storage/crypto.ts';
import type { AppSettings, ProviderId } from '../src/types.ts';

(globalThis as unknown as { window?: unknown }).window = {
  isSecureContext: true,
  crypto: globalThis.crypto,
};

async function main() {
  const args = process.argv.slice(2);
  const forceMock = args.includes('--mock');

  const envProvider = (process.env.EVAL_PROVIDER as ProviderId | undefined) ?? undefined;
  let provider: ProviderId = forceMock ? 'mock' : envProvider ?? 'mock';
  let apiKey = process.env.EVAL_API_KEY ?? '';
  let model = process.env.EVAL_MODEL ?? '';

  if (!forceMock) {
    if (!apiKey && process.env.GROQ_API_KEY) {
      provider = 'groq';
      apiKey = process.env.GROQ_API_KEY;
      model ||= 'llama-3.3-70b-versatile';
    } else if (!apiKey && process.env.OPENROUTER_API_KEY) {
      provider = 'openrouter';
      apiKey = process.env.OPENROUTER_API_KEY;
      model ||= 'meta-llama/llama-3.3-70b-instruct:free';
    } else if (!apiKey && process.env.OPENAI_API_KEY) {
      provider = 'openai';
      apiKey = process.env.OPENAI_API_KEY;
      model ||= 'gpt-4o-mini';
    }
  }

  if (provider !== 'mock' && apiKey) {
    await saveApiKey(provider, apiKey, false);
  } else {
    provider = 'mock';
    model = DEMO_MODEL_ID;
  }

  const businessProfile = getDefaultBusinessProfile();
  const guardrails = createSeedGuardrails();
  const intake = buildWinterBookingsPreset(businessProfile, 'bilingual');

  const settings: AppSettings = {
    provider,
    model,
    temperature: 0.3,
    language: 'bilingual',
    machinePrompt: '',
    theme: 'light',
    rememberKey: false,
    strictMode: true,
    debug: false,
  };

  console.log(`\nMark & Jennifer Campaign Engine Eval — Provider: ${provider} | Model: ${model}`);
  console.log('Running golden winter bookings preset...\n');

  const start = Date.now();
  const pkg = await generateCampaignPackage({
    intake,
    settings,
    guardrails,
    businessProfile,
    signal: new AbortController().signal,
    onProgress: (label, cur, total) => {
      console.log(`  [${cur}/${total}] ${label}`);
    },
  });
  const totalElapsedMs = Date.now() - start;

  const logs = pkg.runLog ?? [];
  const totalCalls = logs.reduce((s, r) => s + r.attempts, 0);
  const firstPassValid = logs.filter((r) => r.firstPassValid).length;
  const repaired = pkg.deliverables.filter((d) => d.repaired).length;
  const totalTokens = logs.reduce(
    (s, r) => s + (r.promptTokens ?? 0) + (r.completionTokens ?? 0),
    0
  );

  console.log('\n=== SCORECARD ===');
  console.log(`Status          : ${pkg.status}`);
  console.log(`Steps logged    : ${logs.length} (${totalCalls} API calls)`);
  console.log(
    `First-pass valid: ${firstPassValid}/${logs.length} (${
      logs.length ? Math.round((firstPassValid / logs.length) * 100) : 0
    }%)`
  );
  console.log(`Repaired steps  : ${repaired}/${pkg.deliverables.length}`);
  console.log(
    `Post-run lint   : ${pkg.lintSummary.errorCount} error(s), ${pkg.lintSummary.warningCount} warning(s)`
  );
  console.log(`Total tokens    : ${totalTokens || 'n/a'}`);
  console.log(`Total wall time : ${(totalElapsedMs / 1000).toFixed(2)}s\n`);

  for (const r of logs) {
    console.log(
      `  - ${r.step.padEnd(9)} | ${r.status.padEnd(6)} | attempts=${r.attempts} | firstPass=${r.firstPassValid} | ${r.durationMs}ms${r.lintCodes.length ? ` | lint=[${r.lintCodes.join(', ')}]` : ''}${r.error ? ` | err=${r.error}` : ''}`
    );
  }
  console.log('');

  if (pkg.status !== 'ready') {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Eval failed:', err);
  process.exit(1);
});
