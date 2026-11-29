# CI/CD Workflow — GitHub Pages & Quality Gates

The active workflow in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) runs on every push to `main`, every pull request targeting `main`, and manual `workflow_dispatch`.

## Pipeline Stages

### 1. `validate` (Validate, Audit & Test)

Runs on `ubuntu-latest` with Node.js (pinned via `.nvmrc`) and Bun (`bun.lock` cached via `actions/cache@v4`):

1. `bun install --frozen-lockfile` — reproducible dependency install pinned to `bun.lock`.
2. `bun audit` — verifies zero known security advisories in installed packages.
3. JSON Schema parse check — validates all files in `schemas/*.json`.
4. `npm run typecheck` — strict TypeScript check (`tsc --noEmit`).
5. `npm test` — runs the full `node:test` suite via `tsx --test`.
6. `npm run eval -- --mock` — runs the structured campaign package & honesty-lint evaluation harness offline.
7. `npm run build` + CSP check — builds the production Vite bundle and asserts that `dist/index.html` includes `<meta http-equiv="Content-Security-Policy">`.

### 2. `build` (Build GitHub Pages Artifact)

Runs after `validate` on non-PR events (`push` to `main` or `workflow_dispatch`):

1. Resolves repository subpath with `actions/configure-pages@v5`.
2. Builds the bundle with `VITE_BASE_PATH=${{ steps.pages.outputs.base_path }}`.
3. Asserts CSP presence in `dist/index.html` and copies `dist/index.html` to `dist/404.html` for SPA fallback routing.
4. Uploads `./dist` via `actions/upload-pages-artifact@v4`.

### 3. `deploy` (Deploy to GitHub Pages)

Publishes the uploaded artifact to the `github-pages` environment using `actions/deploy-pages@v4` with least-privilege permissions (`contents: read`, `pages: write`, `id-token: write`).

## Local Equivalent

Run the full pre-push gate locally with:

```bash
bun audit
npm run typecheck
npm test
npm run eval -- --mock
VITE_BASE_PATH=/mark-jennifer/ npm run build
```
