# Mark & Jennifer AI Marketing Studio

[![Validate, Build, and Deploy to GitHub Pages](https://github.com/benneberg/mark-jennifer/actions/workflows/deploy.yml/badge.svg)](https://github.com/benneberg/mark-jennifer/actions/workflows/deploy.yml)
[![GitHub Pages](https://img.shields.io/badge/demo-GitHub%20Pages-2ea44f?logo=githubpages&logoColor=white)](https://benneberg.github.io/mark-jennifer/)
[![Unit Tests](https://img.shields.io/badge/tests-66%20passing-brightgreen)](#quality-gates--eval)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](package.json)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000)](package.json)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](vite.config.ts)
[![Bun](https://img.shields.io/badge/Bun-frozen--lockfile-000000?logo=bun&logoColor=white)](bun.lock)
[![Architecture](https://img.shields.io/badge/architecture-Client--Only%20BYOK-C96F3B)](SECURITY.md)

A client-side, mobile-first AI marketing workspace built for small and medium hospitality and experience businesses (seeded by default with an example profile for **Hedetangen**, a family-run eco-tourism sanctuary in Värmland, Sweden, and fully editable via **Business Profile**).

All persistence, orchestration, schema validation, Honesty Lint rules, and Brand DNA enforcement run directly in your browser with zero backend servers and zero telemetry.

Live deployment: **<https://benneberg.github.io/mark-jennifer/>**

---

## Key Capabilities

- **Structured Campaign Packages v2 (`Wizard` → `PackageView`)**: 4-step guided intake (*Goal & Offer → Channels & Budget → Schedule & Constraints → Deliverables*) that generates a typed `CampaignStrategy` spine followed by schema-validated deliverables (`social`, `email`, `ad`, `calendar`, `video`, `landing`, `research`) with targeted JSON repair retries, per-step retry/regeneration, execution checklists, and `.ics` / Markdown / `.zip` export.
- **Studio Modules (`ModulesView`)**: Generate individual standalone deliverables (e.g., an email draft, ad set, or content calendar) without creating a full campaign package.
- **Single Point of Contact (Jennifer) + Dual Response Modes**:
  - **Direct Mode (default, 1 AI call)**: Streaming response applying specialist disciplines inline for speed and free-tier efficiency.
  - **Team Mode (3–5 calls, and always used in Demo Mode)**: Planner → sequential specialist execution (`Copywriter`, `Marketing Strategist`, `Social Media Strategist`, `Business & Pricing Analyst`, `Visual Director`, `Researcher`) → streaming synthesis.
- **Immutable Brand DNA & Honesty Lint v2**: Every turn and deliverable inherits the locked **Honesty Rule** (never invent buildings/structures without a reference photo; keep snow/ice/aurora conditional; no unapproved discounts or personal/medical copy hooks) plus deterministic post-generation linting (`src/campaign/honestyLint.ts`).
- **Editable Business Profile & Expert CRUD**: Customize company facts, `bookingUrl`, `timezone`, capacity, pricing anchor, offerings, verified press, and brand voice in IndexedDB (`meta.businessProfile`), and create/edit/toggle specialist prompts.
- **Bring Your Own Key (BYOK) + Local Encryption + Demo Mode**: Supports **Groq**, **OpenRouter** (free models highlighted), **OpenAI**, and an offline **Demo Mode**. Keys are validated prior to persistence and stored AES-GCM 256 encrypted in IndexedDB with a non-extractable `CryptoKey` (or held in session memory only).
- **Content Library & Full Studio Portability**: Save, tag, filter, search, and copy artifacts; export or import atomic, schema-validated JSON backups (API keys are never exported).

---

## Security & Privacy Model (Stated Plainly)

- **Zero Server Storage**: Keys never leave your browser except as `Authorization` headers to your chosen provider (`api.groq.com`, `openrouter.ai`, `api.openai.com`).
- **Honest Encryption Scope**: AES-GCM encryption in IndexedDB protects against casual storage inspection and backup leaks. Because the non-extractable `CryptoKey` resides in the same browser origin, it does **not** protect against XSS, malicious extensions, or a compromised browser (see [`SECURITY.md`](./SECURITY.md)).
- **Hardened Boundaries**:
  - Build-time `<meta http-equiv="Content-Security-Policy">` restricts scripts to `'self'` and outbound API requests to the three provider domains (plus Google Fonts CSS/woff2 for UI typography).
  - `SafeMarkdown` parses to React nodes with strict `http:` / `https:` / `mailto:` link filtering (blocking `javascript:`, `data:`, `//` protocol-relative, and scheme-less links).
  - `validateSchema()` rejects forbidden prototype keys (`__proto__`, `constructor`, `prototype`) and checks own properties across both storage and imports.
  - Prompt builders XML-escape user-editable guardrails, expert metadata, machine prompts, and package titles.

---

## Project Structure

```
/
├── .github/workflows/deploy.yml   # CI/CD: Bun audit, schema check, typecheck, tests, eval, CSP build & Pages deploy
├── docs/
│   ├── TECHNICAL_GUIDE.md         # Authoritative developer guide for the React 19 + TypeScript codebase
│   ├── AUDIT_REPORT.md            # Security, observability, reliability & feature-gap audit
│   ├── CI_WORKFLOW.md             # CI/CD stage breakdown & local parity commands
│   └── ...                        # Historical pre-build specs (PRD, ARCHITECTURE, SCHEMAS, PROMPTS, UI_SPEC)
├── TODO.md                        # Implementation roadmap, audit backlog & web research architecture notes
├── schemas/                       # Published JSON Schema definitions
├── scripts/eval.ts                # Offline (--mock) & live Campaign Engine benchmark harness
├── tests/                         # 8 node:test suites (unit tests via tsx + fake-indexeddb)
└── src/
    ├── App.tsx                    # Root shell: workspace views, panels, shortcuts, crash boundary
    ├── constants.ts               # DB_VERSION = 2, limits, timeouts, localStorage keys
    ├── types.ts                   # Shared TypeScript interfaces
    ├── campaign/                  # Structured Campaign Engine, Honesty Lint v2, schemas, presets, .ics/.zip export
    ├── components/                # UI views & drawers (Chat, Wizard, PackageView, ModulesView, DebugDrawer, etc.)
    ├── data/                      # Default Business Profile, seed experts, Brand DNA & model metadata
    ├── hooks/                     # React hooks (useChat, useCampaigns)
    ├── orchestration/             # Dual-mode Jennifer orchestrator, XML parser, context trimmer, prompt builders
    ├── providers/                 # Groq, OpenRouter, OpenAI, Mock + normalized AIError taxonomy
    ├── storage/                   # IndexedDB v2 wrapper & migrations, AES-GCM crypto, validated CRUD & import/export
    └── utils/                     # JSON Schema validator, SafeMarkdown, dates, IDs, safe localStorage
```

---

## Getting Started

### Prerequisites

- **Node.js 22** (see `.nvmrc`)
- **Bun** (lockfile in `bun.lock`)

### Local Development

```bash
bun install --frozen-lockfile
npm run dev
```

Open `http://localhost:3000`.

> **Secure Context Note**: Web Crypto key encryption requires HTTPS or `localhost`. Plain HTTP over a LAN IP automatically falls back to session-only memory keys.

### Quality Gates & Eval

```bash
bun audit                       # Dependency security audit (0 advisories)
npm run typecheck               # Strict TypeScript check (tsc --noEmit)
npm test                        # 66 unit tests across 8 suites (tsx --test)
npm run eval -- --mock          # Offline golden winter campaign eval (5/5 first-pass)
VITE_BASE_PATH=/mark-jennifer/ npm run build   # Production build + CSP <meta> injection
```

Run the evaluation harness against a live provider:

```bash
OPENROUTER_API_KEY=... EVAL_MODEL="meta-llama/llama-3.3-70b-instruct:free" npm run eval
```

---

## Try Without an API Key (Demo Mode)

1. Open the app and click **Try demo mode** on the welcome card (or open **Settings → Provider → Demo**).
2. Try **Chat** (full 3-step Jennifer → Specialist → Synthesis delegation) or click **Campaign Wizard** to generate a full Campaign Package with Honesty Lint and `.ics`/`.md`/`.zip` exports offline.

---

## Diagnostics (`?debug=1`)

Append `?debug=1` to the URL or tap the version label in **Settings → About** 7 times to inspect per-turn AI call counts, token usage (`prompt/completion (total)`), request durations, Campaign Engine step logs, collapsible `parse_warn`/error details, and **Copy JSON** diagnostics export.

---

## Keyboard Shortcuts (Desktop)

| Shortcut | Action |
| :--- | :--- |
| `Enter` | Send message |
| `Shift + Enter` | Insert newline |
| `Esc` | Close active drawer/modal or stop active generation |
| `Cmd / Ctrl + K` | Focus message composer |
| `Cmd / Ctrl + Shift + L` | Toggle Content Library panel |

---

## Documentation

- **[Technical Guide](docs/TECHNICAL_GUIDE.md)** — Detailed codebase architecture, IDB v2 schema, security internals, and extension points.
- **[Engineering, Security, Observability & Reliability Audit](docs/AUDIT_REPORT.md)** — Honest assessment of implemented vs. deferred features, fixes applied, and improvement roadmap.
- **[CI/CD Workflow](docs/CI_WORKFLOW.md)** — GitHub Actions pipeline stages and Pages deployment.
- **[Implementation Roadmap & Backlog](TODO.md)** — Phased implementation plan, Tavily/Firecrawl research architecture notes, and remaining audit gaps.
- **[Security Policy](SECURITY.md)** — Threat model, accepted client-only limitations, and responsible disclosure.
- **[Golden Path Test Case](tests/TEST_CASE.md)** — Manual 5-turn hospitality benchmark criteria.
