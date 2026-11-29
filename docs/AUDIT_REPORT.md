# Hedetangen AI Marketing Studio — Engineering, Security, Observability & Reliability Audit

**Date:** 2026-11-29  
**Repository:** `benneberg/mark-jennifer` (`hedetangen-ai-studio@1.0.0`)  
**Live Deployment:** <https://benneberg.github.io/mark-jennifer/>  
**Scope:** Full static-codebase audit (`src/`, `tests/`, `scripts/`, `schemas/`, `docs/`, `.github/workflows/deploy.yml`, `vite.config.ts`) plus verification of implemented remediations.

---

## 1. Executive Verdict

The shipped application is a **React 19 + TypeScript + Vite** single-page application that substantially delivers the core vision defined in `docs/PRD.md` **and** extends it with a v2 **Structured Campaign Packages** workflow (`src/campaign/`), an inline **Honesty Lint v2** rule checker, a customizable **Business Profile** (`src/data/business.json`), single-deliverable **Studio Modules** (`src/components/ModulesView.tsx`), `.ics` / Markdown / ZIP export (`src/campaign/exportPackage.ts`), and an automated mock/live **Eval Harness** (`scripts/eval.ts`).

Engineering discipline in the core flows (Web Crypto AES-GCM key handling, error taxonomy, structured JSON repair loops, schema validation, and HTML-escaping Markdown rendering) is strong. This audit also identified and patched concrete security, observability, and reliability gaps — verified by 7 new unit tests (bringing the suite to **65/65 passing tests**) and a hardened GitHub Actions CI/CD workflow.

| Area | Current State | Key Evidence |
| :--- | :--- | :--- |
| **Dependencies** | Clean (`0` advisories) | `bun audit` checked 134 packages (`bun.lock`) with 0 vulnerabilities. |
| **Type Safety** | Passing | `npm run typecheck` (`tsc --noEmit`) exits `0`. |
| **Automated Tests** | Passing (**65/65**) | `npm test` runs 8 test files via `tsx --test`. |
| **Campaign Eval (Offline)** | Passing (**5/5 first-pass**) | `npm run eval -- --mock` produces `status=ready`, `0` lint errors/warnings in `0.46s`. |
| **Production Build & CSP** | Passing (`dist/`) | `VITE_BASE_PATH=/mark-jennifer/ npm run build` emits `dist/index.html` with `<meta http-equiv="Content-Security-Policy">`. |

---

## 2. Implemented vs. Not Yet Implemented (Honest Inventory)

### 2.1 Implemented Beyond Original v1 Spec
- **Campaign Packages v2 (`src/campaign/`, `src/hooks/useCampaigns.ts`, `src/components/Wizard.tsx`, `src/components/PackageView.tsx`)**: Multi-step structured JSON generation (`strategy`, `social`, `email`, `ad`, `calendar`, `video`, `landing`, `research`) with schema repair retries, partial failure preservation, per-deliverable retry/regeneration, execution checklists, and `.ics` / `.md` / `.zip` bundle export.
- **Honesty Lint v2 (`src/campaign/honestyLint.ts`)**: Deterministic post-generation checks for invented structures/visuals without a reference photo, unconditional aurora/weather claims, unapproved prices/discounts, invented awards, generic luxury superlatives, personal/medical hooks (`DEFAULT_DO_NOT_MENTION`), guest capacity mismatches, and invented deadlines.
- **Studio Modules (`src/components/ModulesView.tsx`)**: Quick single-deliverable generation outside full campaign packages.
- **Editable Business Profile (`src/components/BusinessProfileEditor.tsx`)**: Owner-editable business metadata stored in IndexedDB `meta.businessProfile`, decoupling prompt logic from single-tenant constants.
- **Offline Evaluation CLI (`scripts/eval.ts`)**: Reproducible benchmark for the golden winter booking preset (`--mock` or live Groq/OpenRouter/OpenAI keys).

### 2.2 Not Yet Implemented / Deferred / Partial
1. **Live Web Search Execution (`docs/PRD.md` §6.1, §6.4, §12)** — **Not implemented**. The `Researcher` role and `research` deliverable synthesize from model knowledge and user-pasted URLs/context with explicit `toVerify` and `freshnessNote` caveats; there is no live search API or browser-side arbitrary URL fetcher (consistent with the strict `connect-src` CSP).
2. **Progressive Web App / Offline Service Worker (`docs/PRD.md` §12)** — **Not implemented**. No `manifest.json` or Service Worker is present. Demo Mode works without network once loaded, but cold-start offline caching is absent.
3. **Direct Channel Publishing, OAuth & Booking Analytics (`docs/PRD.md` §12)** — **Not implemented (out of scope for static SPA)**. Copy, emails, and calendar items are exported manually (copy, `.md`, `.ics`, `.zip`).
4. **Live-Provider Eval Scorecard & Manual E2E Matrix (`tests/TEST_CASE.md` §8)** — **Partial**. Automated tests verify MockProvider and mocked `fetch` SSE/error handling (`65/65`), and `scripts/eval.ts` supports live keys via env vars, but no committed benchmark log records live-provider pass rates across Groq/OpenRouter models or completed manual `TEST_CASE.md` browser runs across mobile/desktop viewports.
5. **Standalone JSON Schemas for v2 Entities (`schemas/`)** — **Partial**. `schemas/` publishes 7 draft-07 files (`chat`, `expert`, `export-package`, `guardrails`, `library-item`, `message`, `settings`). `BUSINESS_PROFILE_SCHEMA` and `CAMPAIGN_PACKAGE_SCHEMA` are enforced at runtime in `src/utils/validate.ts`, and `export-package.schema.json` does not yet mirror optional v2 `businessProfile` / `packages` fields as standalone JSON files.
6. **Residual Multi-Tenant / Bundle Refactoring**:
   - Main bundle chunk (`dist/assets/index-*.js`) is ~753–771 kB raw (~223 kB gzip), exceeding Vite's 500 kB chunk-size warning threshold (lazy splitting currently covers `PackageView`, `ModulesView`, `Wizard`, `ImportExportModal`, and `exportPackage`).
   - Seed defaults (`src/data/seed-guardrails.ts`, `src/data/seed-experts.ts`, `src/providers/mock.ts`, `src/constants.ts` `LS_KEYS`) still retain Hedetangen naming and defaults until overridden in Business Profile / Guardrails.
   - Pre-build specs in `docs/` (`PRD.md`, `SCHEMAS.md`, `PROMPTS.md`, `UI_SPEC.md`, `ARCHITECTURE.md`) reflect pre-build vanilla JS intent; `docs/TECHNICAL_GUIDE.md` now documents the live implementation.

---

## 3. Security Audit

### 3.1 Remediations Applied During This Audit
1. **Prototype-Key & `Object.prototype` Collision Hardening (`src/utils/validate.ts`, `src/storage/entities.ts`)**:
   - *Finding*: Prior schema validation checked `schema.properties[key]` via direct bracket indexing, which could resolve inherited `Object.prototype` keys (`toString`, `constructor`, `valueOf`), and allowed `__proto__`, `constructor`, or `prototype` keys inside schema-relaxed objects (`intake`, `strategy`, `guardrails.history[].snapshot`).
   - *Fix*: Added `FORBIDDEN_OBJECT_KEYS`, recursive `findForbiddenObjectKeys()`, and `Object.prototype.hasOwnProperty.call(...)` lookups across `validateSchema()`. `validateImportPackage()` now scans the entire imported tree before further processing.
2. **Import Package Coverage Gaps (`src/storage/entities.ts`)**:
   - *Finding*: `validateImportPackage()` validated `experts`, `guardrails`, `library`, `settings`, and `chats`, but bypassed schema checks for imported `businessProfile` and `packages`, and omitted `packagesCount` from its import preview summary.
   - *Fix*: Enforced `BUSINESS_PROFILE_SCHEMA` and `CAMPAIGN_PACKAGE_SCHEMA` validation during import preview and surfaced `packagesCount` in the confirmation summary.
3. **Protocol-Relative & Scheme-Less Link Restriction (`src/utils/markdown.tsx`)**:
   - *Finding*: `isSafeUrl()` previously permitted relative `/path` and could be probed with protocol-relative `//host` forms depending on parser context.
   - *Fix*: Tightened `isSafeUrl()` to reject empty strings, leading `//`, and non-`http:`/`https:`/`mailto:` protocols via regex pre-check + `new URL(trimmed)` verification.
4. **XML Delimiter Breakout Prevention in System Prompts (`src/orchestration/prompts.ts`)**:
   - *Finding*: User-editable guardrails (`editable.essence`, `materials`, `extraNotes`, etc.), `settings.machinePrompt`, expert `name`/`role`, and `activePackage.deliverables[].title` were interpolated into XML-delimited prompt blocks without escaping `<`, `>`, `&`, or `"`.
   - *Fix*: Added `escapeAttrXml()` and applied `escapeFactXml()` / `escapeAttrXml()` across all prompt sections.
5. **Pre-Validation Key Verification (`src/components/SettingsPanel.tsx`)**:
   - *Finding*: `handleValidateClick()` previously persisted a pasted API key to IndexedDB/session storage before validating it against the provider.
   - *Fix*: Reordered execution so `onValidateAndLoadModels()` succeeds before `saveApiKey()` writes encrypted ciphertext or session state.

### 3.2 Remaining Accepted & Environmental Limitations
- **Same-Origin Master Key (`src/storage/crypto.ts`, `SECURITY.md`)**: The non-extractable AES-GCM 256 `CryptoKey` is stored in IndexedDB store `crypto` under the same origin as ciphertext in `keys`. This raises the bar against casual DevTools inspection and accidental export leakage, **not** against same-origin XSS or malicious browser extensions.
- **Static Host CSP `<meta>` Limitations (`vite.config.ts`)**: Because GitHub Pages serves static files without custom HTTP response headers, CSP is injected via `<meta http-equiv="Content-Security-Policy">`. Browsers ignore `frame-ancestors 'none'` inside `<meta>` tags (enforced only via HTTP headers), and `'unsafe-inline'` remains required on `style-src` for runtime theme/CSS tokens.
- **External Network Surface**: Built `connect-src` restricts browser fetches to `'self'`, `https://api.groq.com`, `https://openrouter.ai`, and `https://api.openai.com`. Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) is loaded by `index.html` for UI typography.

---

## 4. Observability Audit

### 4.1 Remediations Applied During This Audit
- **End-to-End Token Usage Capture (`src/providers/base.ts`, `src/providers/mock.ts`, `src/orchestration/jennifer.ts`, `src/hooks/useChat.ts`, `src/types.ts`)**:
  - `runOpenAICompatibleChat()` now parses `chunk.usage` emitted in SSE streams (including `prompt_tokens`, `completion_tokens`, `total_tokens`) instead of discarding stream usage frames.
  - `MockProvider.chat()` attaches approximate `usage` metrics so Demo Mode mirrors live telemetry.
  - `runJenniferTurn()` aggregates token counts across Direct, Planner, Specialist, and Synthesis calls and stores them on `DebugEntry.usage`.
- **Sanitized Error Details (`src/hooks/useChat.ts`)**:
  - Error diagnostics now record structured, redacted metadata (`code`, `provider`, `status`, `retryAfterMs`, `modelId`, `hasPartialContent`) rather than attaching raw unredacted provider payloads (`AIError.raw`) directly into `DebugEntry.details`.
- **Unified Telemetry Across Campaign Modules & Deliverable Regeneration (`src/campaign/engine.ts`, `src/hooks/useCampaigns.ts`, `src/components/ModulesView.tsx`, `src/App.tsx`)**:
  - Added `onStepComplete` instrumentation to `generateSingleDeliverableModule()`.
  - Wired single-deliverable regeneration in `useCampaigns.ts` to append bounded `runLog` entries and emit diagnostics entries.
  - Wired `ModulesView` executions into `DebugDrawer`.
- **Actionable Debug UI (`src/components/DebugDrawer.tsx`)**:
  - Added per-entry token counters (`prompt/completion (total)`), expandable `<details>` inspection for `parse_warn` and error payloads, and a **Copy JSON** export button.

### 4.2 Remaining Observability Gaps
- **In-Memory Session Scope**: `debugEntries` live in React state (`App.tsx`) and reset on page reload; only `CampaignPackage.runLog` (capped at 30 entries) persists in IndexedDB.
- **No Automated Log Export on Hard Crash**: Fatal render errors caught by `ErrorBoundary.tsx` show a friendly reload/recovery screen, without persisted diagnostic breadcrumbs across reloads.

---

## 5. Reliability Audit

### 5.1 Remediations Applied During This Audit
- **CampaignPackage Startup Crash Recovery (`src/storage/entities.ts`)**:
  - Previously, `ensureSeedData()` recovered interrupted chat messages (`status: 'streaming'` -> `'stopped'`), while interrupted `CampaignPackage` builds remained stuck with `status: 'generating'` or deliverables in `'running'`/`'pending'` forever after reload.
  - Now `ensureSeedData()` transitions any in-flight deliverables to `'failed'` with `{ code: 'INTERRUPTED', message: 'Build interrupted by page reload. Use Retry failed to resume.' }` and recomputes package status (`'partial'` or `'failed'`).
- **Bounded `runLog` Growth (`src/campaign/engine.ts`)**:
  - Added `MAX_RUN_LOG_ENTRIES = 30` and `appendRunLog()`, keeping repeated retries/regenerations within `CAMPAIGN_PACKAGE_SCHEMA`'s `maxItems: 30` constraint so `savePackage()` cannot fail validation after extended retries.
- **Serialized Package State Mutations (`src/hooks/useCampaigns.ts`)**:
  - Serialized concurrent `updatePackage()` mutations per package ID via `updateQueueRef` promise chaining, preventing lost updates when checklist toggles and deliverable edits overlap.
- **Reproducible CI & Lockfile Alignment (`.github/workflows/deploy.yml`)**:
  - Upgraded the GitHub Actions workflow from an unpinned npm setup to `.nvmrc` + `oven-sh/setup-bun@v2` + `bun install --frozen-lockfile` (matching the committed `bun.lock`), `bun audit`, `schemas/*.json` syntax checks, `npm run typecheck`, `npm test`, `npm run eval -- --mock`, CSP `<meta>` assertion, `dist/404.html` SPA fallback creation, and `actions/deploy-pages@v4`.

### 5.2 Remaining Reliability Gaps
- **Browser Test Automation**: No Playwright/browser suite exercises real browser IndexedDB quota pressure, Web Crypto permission errors, SSE streaming in Chromium/WebKit, or responsive mobile (`375px`) drawer/focus-trap behavior against live DOM APIs.
- **Chunk Size Optimization**: Main bundle exceeds 500 kB (`753 kB` raw / `~223 kB` gzip); splitting `lucide-react` / Markdown / prompt seeds or tuning Vite `manualChunks` would improve cold-load time on mobile networks.
- **Single-Tab IDB Concurrency**: Multiple open tabs writing simultaneously to the same `hedetangen-studio` IndexedDB database can cause last-write-wins overwrites outside serialized in-tab React hooks.

---

## 6. Prioritized Recommendations

| Priority | Action | Impact |
| :--- | :--- | :--- |
| **P1** | Add `schemas/business-profile.schema.json` and `schemas/campaign-package.schema.json`, update `schemas/export-package.schema.json`, and cover them in `tests/schemas.test.ts`. | Keeps published JSON Schemas 100% aligned with `src/utils/validate.ts`. |
| **P1** | Add Playwright smoke E2E tests in CI against `vite preview` (welcome flow, Demo Mode team turn, Campaign Package generation + `.ics`/`.md` export, mobile viewport). | Validates real browser DOM, IndexedDB, focus traps, and CSS layout automatically. |
| **P2** | Record a live-provider evaluation scorecard (free OpenRouter & Groq models) using `scripts/eval.ts` and document recommended models in `src/data/model-metadata.ts`. | Gives owners empirical guidance on which free models reliably pass first-pass JSON schema + Honesty Lint. |
| **P2** | Configure Vite `build.rollupOptions.output.manualChunks` (e.g., splitting `react-vendor` and `lucide-icons`) to bring chunks below 500 kB. | Faster mobile first-load and cleaner Vite builds. |
| **P3** | Add a lightweight `BroadcastChannel` notification when a second tab mutates IndexedDB state, plus optional `manifest.json` + offline shell cache if installable PWA usage is desired. | Prevents cross-tab stale state and enables true offline cold-start in Demo Mode. |
