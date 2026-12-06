# Mark & Jennifer AI Marketing Studio — TODO & Honest Roadmap

This document tracks remaining honest engineering gaps from [`docs/AUDIT_REPORT.md`](docs/AUDIT_REPORT.md), planned implementation phases, and deferred integrations.

---

## 1. Web Search & Market Research Execution (Deferred — Needs Backend Proxy / Key Model)

Currently, the `Researcher` expert and `research` campaign deliverable synthesize from model knowledge and user-pasted URLs/context with explicit `toVerify` and `freshnessNote` caveats (`connect-src` CSP permits only `'self'`, Groq, OpenRouter, and OpenAI).

Planned architecture when live web research is added:
- **Web search**: Tavily
- **Website extraction**: Firecrawl (optional)
- **Output**: Structured JSON
- **Research history**: Reusable business intelligence

---

## 2. Campaign Studio Guided Flow (Phases 0–7)

- [x] **Phase 0 — Hygiene**: Remove remaining hardcoded single-tenant strings outside `src/data/*`, add `bookingUrl` and `timezone` to `BusinessProfile` (schema, seed, editor, prompts), split Vite vendor chunks (`react-vendor`, `lucide-react`) under 500 kB, align README product name with `APP_NAME`.
- [x] **Phase 1 — Campaign Plan Proposal**: Deterministic `buildDefaultWinterPlan()`, natural-language `planIntent` parser (SV/EN), inline editable `PlanCard` inside chat, multi-spec deliverables per kind (`audience`, `count`, `formats`).
- [x] **Phase 2 — Review & Comments**: Per-deliverable comment thread, `'changes_requested'` status transition, package-level review bar, approved-only vs full-draft ZIP export.
- [x] **Phase 3 — Images & Ad Creatives**: IndexedDB v3 `assets` store (`Blob`), EXIF-stripping Canvas re-encode import (`AssetLibrary`), `AD_FORMATS`, pure Canvas 2D `renderCreative` (**one photo per ad creative + logo overlay support**), mobile-friendly `CreativeEditor`, and `image_prompts` deliverable kind.
- [x] **Phase 4 — HTML & Plain-Text Emails**: (**Plain-text emails + Copy block**, bilingual SV/EN exports into `emails/*.txt`, shared `escapeHtml`/URL sanitization, subject/preview length metrics, and consent/outreach safeguards with manifest audit).
- [x] **Phase 5 — WordPress Landing Page**: Scoped `.ht-landing` **Gutenberg blocks markup** (default) + Custom HTML block, sandboxed `srcdoc` mobile/desktop preview (`frame-src` CSP), base64 > 300 kB warning, wpautop safety, and WCAG ≥ 4.5 contrast checks.
- [x] **Phase 6 — Binary ZIP Export, Follow-ups & Lineage**: Binary `Uint8Array` CRC32 ZIP builder (`crc32`, `buildCompletePackageZipAsync`), organized folder layout (`README.md`, `plan.md`, `strategy.md`, `publishing-calendar.ics/.md`, `ads/copy.md`, `ads/*.jpg`, `emails/*.txt`, `landing/*`, `video/prompts.md` + `shot-*.md`, `images/prompts.md`, conditional `images/originals/`), `manifest.json` lineage/provenance, chat follow-up edit-target resolver with before/after confirmation card, and campaign lineage (`parentPackageId`, `revisionOf`, `relation`).
- [x] **Onboarding & Information System (Prioritized Before Phase 7)**: 5-step guided `OnboardingStepper` with progress rail, quick actions, Skip/Previous/Next/Get Started controls, persistent completion & Settings reset (`src/storage/onboarding.ts`), plus `InfoPage` (`Guide` view) with 3 accessible tabs (**Overview**, **Detailed Manual** with visual schematics & quick-jump index, and searchable **FAQ Accordion** backed by modular `src/data/onboarding-and-info.ts`).
- [ ] **Phase 7 — Quality & Release**: Extended `scripts/eval.ts` golden scenario, committed `docs/EVAL_SCORECARD.md` (free Groq + OpenRouter benchmarks), Playwright smoke tests at 375 px, optional installable PWA shell, updated docs, accessibility pass.

---

## 3. Honest Audit Backlog (`docs/AUDIT_REPORT.md`)

### Schemas & Contracts
- [ ] Add standalone `schemas/business-profile.schema.json` and `schemas/campaign-package.schema.json` matching `src/utils/validate.ts` (including Phase 1–6 extensions: `specs`, `comments`, `creatives`, lineage).
- [ ] Update `schemas/export-package.schema.json` with optional `businessProfile` and `packages` definitions and cover parity in `tests/schemas.test.ts`.

### Quality, Testing & Benchmarks
- [ ] Record live-provider evaluation results (`docs/EVAL_SCORECARD.md`) across free Groq and OpenRouter models via `scripts/eval.ts`, and update recommended tags in `src/data/model-metadata.ts`.
- [ ] Add Playwright browser E2E suite in CI covering `375px` mobile viewport, real browser IndexedDB migrations, Web Crypto fallback, SSE streaming, focus traps, and ZIP/PNG downloads.
- [ ] Complete keyboard/screen-reader accessibility audit across all drawers, Plan Card, Creative Editor, and exports.

### Offline, Multi-Tab & Observability
- [ ] Optional installable PWA (`manifest.webmanifest`, icons, minimal app-shell Service Worker — never caching API requests).
- [ ] Cross-tab IndexedDB sync notification via `BroadcastChannel` so two open tabs do not overwrite packages or settings silently.
- [ ] Optional persisted crash breadcrumbs / local debug log export in `ErrorBoundary.tsx`.

### Explicitly Out of Scope (Client-Only Static SPA)
- **Direct channel publishing / OAuth / booking analytics**: Requires backend OAuth token exchange and third-party API webhooks (`Meta`, `TikTok`, `Mailchimp`, booking engines); handled via manual export (`.zip`, `.html`, `.ics`, `.png`/`.jpg`).
- **In-app image generation APIs**: Owners upload local photos or copy structured `image_prompts` into external image tools.
- **Server-side key vault**: AES-GCM encryption in IndexedDB protects against casual inspection and backup leakage only, not same-origin XSS or compromised browser extensions (see [`SECURITY.md`](SECURITY.md)).
