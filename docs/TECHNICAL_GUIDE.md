# Technical Guide — Hedetangen AI Marketing Studio

> **Authoritative Reference:** This guide documents the shipped **React 19 + TypeScript + Vite** codebase under `src/`, `tests/`, `scripts/`, and `.github/workflows/`. Legacy design specs in `docs/PRD.md` and `docs/ARCHITECTURE.md` describe pre-build vanilla JS intent and should be read as historical context.

---

## 1. Architecture Overview

Hedetangen AI Marketing Studio is a **100% client-side SPA** deployed as static assets to GitHub Pages (`https://benneberg.github.io/mark-jennifer/`). There is no backend server, user account database, or third-party telemetry.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Browser Runtime (SPA)                           │
│                                                                         │
│  Views & Drawers (React 19 + Tailwind CSS v4)                           │
│   ├── Chat Workspace       (ChatList, Composer, EyeEmblem)              │
│   ├── Campaign Packages v2 (Wizard ──► PackageView)                     │
│   ├── Studio Modules       (ModulesView: single deliverable runs)       │
│   └── Management Drawers   (Settings, Experts, Brand DNA, Profile,      │
│                             Library, Chats, Import/Export, DebugDrawer) │
│             │                                │                          │
│             ▼                                ▼                          │
│  Orchestration & Campaign Engine       Storage & Crypto Layer           │
│   ├── useChat.ts / jennifer.ts         ├── storage/db.ts (IDB v2)       │
│   ├── prompts.ts / delegation.ts       ├── storage/entities.ts          │
│   ├── campaign/engine.ts (JSON+Repair) ├── storage/crypto.ts (AES-GCM)  │
│   └── campaign/honestyLint.ts          └── utils/validate.ts            │
│             │                                                           │
│             ▼                                                           │
│  Provider Layer (providers/base.ts + groq | openrouter | openai | mock) │
└─────────────┼───────────────────────────────────────────────────────────┘
              │ Direct HTTPS fetch + SSE (BYOK Authorization header)
              ▼
  External AI APIs (api.groq.com / openrouter.ai / api.openai.com)
```

---

## 2. Directory Map

| Path | Responsibility |
| :--- | :--- |
| `src/App.tsx` | Root shell: boots seed data & crash recovery, manages workspace views (`chat` / `package` / `modules`), panel drawers, keyboard shortcuts, and diagnostics log (`DebugEntry[]`). |
| `src/constants.ts` | Version, `DB_NAME = 'hedetangen-studio'`, `DB_VERSION = 2`, `localStorage` keys (`LS_KEYS`), token caps, timeouts (`REQUEST_TIMEOUT_MS = 60000`, `STREAM_CHUNK_TIMEOUT_MS = 45000`), and privacy notice. |
| `src/types.ts` | Canonical TypeScript domain types (`Chat`, `ChatMessage`, `Expert`, `Guardrails`, `BusinessProfile`, `CampaignPackage`, `CampaignDeliverable`, `DebugEntry`, `ExportPackage`). |
| `src/hooks/useChat.ts` | Chat lifecycle, `AbortController` cancellation, retry logic, session-fact merging, and sanitized diagnostics emission. |
| `src/hooks/useCampaigns.ts` | Campaign package CRUD, serialized per-package updates (`updateQueueRef`), full build execution, retry-failed, single-deliverable regeneration, and delete guards. |
| `src/orchestration/` | Dual-mode chat orchestration (`jennifer.ts`, `delegation.ts`, `context.ts`, `prompts.ts`, `router.ts`). |
| `src/campaign/` | Structured JSON Campaign Engine (`engine.ts`), payload schemas & Markdown formatters (`schemas.ts`), `honestyLint.ts`, presets (`presets.ts`), and `.ics`/`.md`/`.zip` exporter (`exportPackage.ts`). |
| `src/providers/` | OpenAI-compatible SSE client + retry/timeout handling (`base.ts`), typed `AIError` taxonomy (`errors.ts`), provider registry (`index.ts`), and adapters (`groq.ts`, `openrouter.ts`, `openai.ts`, `mock.ts`). |
| `src/storage/` | IndexedDB promise wrapper & schema migrations (`db.ts`), non-extractable AES-GCM encryption (`crypto.ts`), and schema-validated CRUD + import/export (`entities.ts`). |
| `src/utils/` | Strict draft-07 subset validator with prototype-key protection (`validate.ts`), XSS-safe Markdown renderer (`markdown.tsx`), storage helpers, dates, IDs, downloads. |
| `src/data/` | Default business profile JSON (`business.json`), seed experts (`seed-experts.ts`), immutable Honesty Rule & Brand DNA (`seed-guardrails.ts`), curated model metadata (`model-metadata.ts`). |
| `scripts/eval.ts` | CLI evaluation harness running the golden winter booking preset (`--mock` or live keys). |
| `tests/` | `node:test` suites run with `tsx --test` + `fake-indexeddb`. |

---

## 3. Data & Persistence Layer

### 3.1 IndexedDB (`hedetangen-studio`, `DB_VERSION = 2`)
Managed in `src/storage/db.ts` via `openDB()` and `runMigrations(db, oldVersion)`:

| Store | KeyPath | Indexes | Purpose |
| :--- | :--- | :--- | :--- |
| `experts` | `id` | `name`, `enabled` | Built-in and user-created specialist prompts |
| `guardrails` | `id` (`"default"`) | — | Locked Honesty Rule + editable Brand DNA + 5-entry `history` |
| `chats` | `id` | `updatedAt` | Conversations + extracted `sessionFacts` |
| `messages` | `id` | `chatId`, `chatId_timestamp`, `timestamp` | Persistent chat turns (`streaming` recovers to `stopped` on reload) |
| `library` | `id` | `type`, `createdAt`, `tags` (`multiEntry`) | Saved outputs & artifacts |
| `packages` | `id` | `updatedAt` | **v2 store**: structured `CampaignPackage` workspaces (`runLog` capped at 30) |
| `settings` | `key` | — | Key-value `AppSettings` |
| `keys` | `provider` | — | AES-GCM `{ iv, ciphertext, createdAt }` encrypted API keys |
| `crypto` | `id` (`"master"`) | — | Non-extractable `CryptoKey` (`['encrypt', 'decrypt']`) |
| `meta` | `key` | — | `seeded`, `schemaVersion`, `seedPromptsVersion`, `businessProfile`, cached `models.<provider>` |

### 3.2 Startup Seeding & Crash Recovery (`ensureSeedData`)
On app boot (`src/storage/entities.ts`):
1. Seeds 6 default experts, default Brand DNA guardrails, and initial settings if missing (also upgrades untouched seed expert prompts via `meta.seedPromptsVersion`).
2. Rewrites any `ChatMessage` stuck in `status === 'streaming'` to `'stopped'`.
3. Recovers any `CampaignPackage` stuck in `status === 'generating'` or holding `'running'` / `'pending'` deliverables: marks interrupted deliverables as `'failed'` (`code: 'INTERRUPTED'`) and transitions package status to `'partial'` or `'failed'`.

### 3.3 Schema Validation & Import Safety (`src/utils/validate.ts`, `src/storage/entities.ts`)
- Every persisted record is validated by `validateSchema()` before write and filtered cleanly on load.
- `validateSchema()` rejects unsupported JSON Schema keywords rather than silently ignoring them, inspects object properties via `Object.prototype.hasOwnProperty.call(...)`, and recursively rejects `__proto__`, `constructor`, and `prototype` keys via `findForbiddenObjectKeys()`.
- `validateImportPackage()` validates top-level structure, checks for secret fields (`apiKey`, `ciphertext`, `masterKey`, `keys`), scans nested structures for forbidden prototype keys, validates `experts`, `guardrails`, `library`, `settings`, `businessProfile`, `packages`, and optional `chats`, and produces a non-destructive diff summary before `applyImportPackage()` executes an atomic IndexedDB transaction.

---

## 4. Security Architecture

- **API Key Lifecycle (`src/storage/crypto.ts`)**:
  - When `rememberKey` is enabled in a secure context (`HTTPS` or `localhost`), a single-flight `getOrCreateMasterKey()` generates a non-extractable 256-bit AES-GCM `CryptoKey` and stores it in `crypto`.
  - API keys are encrypted with a fresh 96-bit random IV (`crypto.getRandomValues(new Uint8Array(12))`) before storage in `keys`.
  - When `rememberKey` is disabled (or non-secure context fallback), keys live only in the module-level `sessionKeys` `Map` and are wiped by `clearAllApiKeyMaterial()` or page reload.
  - `SettingsPanel.tsx` validates newly pasted keys against the selected provider (`onValidateAndLoadModels`) **before** saving them via `saveApiKey()`.
- **Markdown XSS Mitigation (`src/utils/markdown.tsx`)**:
  - `SafeMarkdown` parses Markdown directly into React elements without `dangerouslySetInnerHTML`.
  - `isSafeUrl()` rejects empty URLs, protocol-relative (`//...`) paths, scheme-less relative (`/path`) links, and `javascript:` / `data:` URIs — only `http:`, `https:`, and `mailto:` parse into `<a>` links with `rel="noopener noreferrer"` and `target="_blank"`.
- **Prompt Injection Boundary (`src/orchestration/prompts.ts`)**:
  - `IMMUTABLE_HONESTY_RULE` is prepended at the top of system prompts and restored on guardrail save/load.
  - All user-editable strings (`guardrails.editable`, `settings.machinePrompt`, `businessProfile`, `sessionFacts`, `activePackage`, `experts`) are escaped via `escapeFactXml()` and `escapeAttrXml()` before insertion into XML-tagged prompt sections.
- **Build-Time Content-Security-Policy (`vite.config.ts`)**:
  - `contentSecurityPolicyPlugin()` injects `<meta http-equiv="Content-Security-Policy">` during `vite build` (keeping `vite` dev HMR functional).
  - `connect-src` restricts browser fetches strictly to `'self'`, `https://api.groq.com`, `https://openrouter.ai`, and `https://api.openai.com`.

---

## 5. Orchestration & Campaign Engine

### 5.1 Conversational Chat (`src/orchestration/jennifer.ts`)
Supports two runtime modes:
- **Direct Mode (default on live providers, 1 call)**: `buildDirectTeamPrompt()` merges Brand DNA, active experts summary, `BusinessProfile`, `activePackage`, and trimmed chat history (`HISTORY_MAX_MESSAGES = 8`, `HISTORY_MAX_TOKENS_APPROX = 3200`) into a single streaming request (`DIRECT_CHAT_MAX_TOKENS = 3200`).
- **Team Mode (enabled via Settings → Response Mode = Team, and always used in Demo Mode)**:
  1. **Planner pass (`stage: 'planner'`)**: Buffered / internal-streamed XML plan parsed by `parseDelegation()` (`DOMParser` + regex fallback) with anti-loop fallback directives (`buildFallbackDirectives`) if an actionable user prompt stalls.
  2. **Sequential Expert Passes (`stage: 'expert'`, max 3 delegates)**: Case-insensitive `resolveExpert()` + `trimExpertHistory()` (`HISTORY_MAX_EXPERT_MESSAGES = 2`).
  3. **Synthesis Pass (`stage: 'synthesis'`)**: Streams final Brand DNA-checked answer to the UI (or assembles completed expert outputs on non-mock synthesis failure so partial work is never lost).

### 5.2 Structured Campaign Packages (`src/campaign/engine.ts`)
Triggered from `Wizard.tsx` or `ModulesView.tsx`:
- Step 1 generates a typed `CampaignStrategy` spine (`primaryOffer`, `primaryCta`, `messagePillars`, `keyDates`, `forbiddenClaims`, `rankedChannels`, `phases`, `stopSpendThreshold`).
- Step 2 fans out selected deliverables (`social`, `email`, `ad`, `calendar`, `video`, `landing`, `research`) using `getRecommendedConcurrency()` (`1` for free OpenRouter / `<25 RPM` models; `2` otherwise) so free tiers do not hit immediate burst 429s.
- Each step runs `runStructuredJsonWithRepair()`:
  - Requests JSON (`responseFormat: 'json_object'`, automatically downgrading without `response_format` if the provider returns HTTP 400 or empty JSON-mode content and caching support in `LS_KEYS.JSON_MODE_SUPPORT`).
  - Parses JSON via `extractJsonObject()` (strips `<think>` blocks and markdown fences).
  - Validates shape against `schemas.ts` + semantic checks (`validateCalendarSemantics`, `validateLanguageSeparation`) + `lintCampaignOutput()`.
  - If validation or error-severity Honesty Lint issues fail, executes up to one targeted **repair pass** feeding exact error codes/messages back to the model.
- Completed telemetry is persisted into bounded `pkg.runLog` (`MAX_RUN_LOG_ENTRIES = 30`) via `appendRunLog()`.

### 5.3 Extending the Codebase

#### Adding a 4th AI Provider
1. Add the new ID to `ProviderId` in `src/types.ts`.
2. Create `src/providers/<name>.ts` implementing `AIProvider` (`id`, `validateKey`, `listModels`, `chat`) reusing `runOpenAICompatibleChat()` in `src/providers/base.ts` if OpenAI-compatible.
3. Register the adapter in `src/providers/index.ts`, add UI option in `SettingsPanel.tsx`, and add its API origin to `connect-src` in `vite.config.ts`.
4. Add unit tests under `tests/providers.test.ts`.

#### Adding a New Campaign Deliverable Kind
1. Add the literal kind to `CampaignDeliverableKind` in `src/types.ts` and `CAMPAIGN_PACKAGE_SCHEMA` in `src/utils/validate.ts`.
2. Define its JSON schema, semantic validation, and Markdown formatter in `src/campaign/schemas.ts`.
3. Add prompt instructions and schema shape in `src/campaign/engine.ts` (`DELIVERABLE_TITLES`, `buildSchemaShapeInstruction`, prompt builder).
4. Add mock output branch in `src/providers/mock.ts` (`structuredJsonResponse`) and Honesty Lint extraction in `src/campaign/honestyLint.ts`.
5. Add unit coverage in `tests/campaign-v2.test.ts`.

---

## 6. Testing, Evaluation & CI/CD

### Local Commands
```bash
bun install --frozen-lockfile   # Install pinned dependencies (or npm ci if lockfile added)
bun audit                       # Dependency advisory audit
npm run typecheck               # Strict TypeScript compilation (tsc --noEmit)
npm test                        # 8 test suites / 65 unit tests via tsx --test
npm run eval -- --mock          # Offline golden winter campaign eval (5/5 first-pass)
VITE_BASE_PATH=/mark-jennifer/ npm run build
```

### Live Eval Against Real Providers
```bash
OPENROUTER_API_KEY=... EVAL_MODEL="meta-llama/llama-3.3-70b-instruct:free" npm run eval
# or GROQ_API_KEY=... npm run eval
```

### CI/CD Pipeline (`.github/workflows/deploy.yml`)
- **Triggers**: pushes to `main`, PRs targeting `main`, and `workflow_dispatch`.
- **`validate` job**: Node from `.nvmrc` + Bun cached via `bun.lock`, `bun install --frozen-lockfile`, `bun audit`, `schemas/*.json` JSON parse validation, `npm run typecheck`, `npm test`, `npm run eval -- --mock`, `npm run build` + CSP `<meta>` verification.
- **`build` & `deploy` jobs** (non-PR): configure Pages subpath (`VITE_BASE_PATH`), build `dist/`, assert CSP, copy `dist/index.html` to `dist/404.html` for SPA fallback, and deploy via `actions/upload-pages-artifact@v4` + `actions/deploy-pages@v4`.
