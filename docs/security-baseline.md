# Security baseline

Date: 2026-11-24

Branch: `security/hardening`

Baseline tag: `security-baseline-2026-11-24`

## Environment

| Tool       | Version  |
| ---------- | -------- |
| Node.js    | v24.18.0 |
| npm        | 12.0.2   |
| Next.js    | 16.4.6   |
| TypeScript | 5.x      |

## Baseline check results

| Check                          | Result  | Notes                                                                 |
| ------------------------------ | ------- | --------------------------------------------------------------------- |
| `npx tsc --noEmit`             | Pass    | No type errors.                                                       |
| `npm run build`                | Pass    | Production build succeeds.                                            |
| `npm test`                     | Pass    | 35 tests in 5 files (Vitest 5.1.1).                                    |
| `npm run security:check`       | Pass    | Repository hygiene and secret-pattern scan.                           |
| `npm run security:check:full`  | Pass    | No high/critical production findings; 2 moderate remain.              |
| `npm run lint`                 | Fail    | 47 problems: 12 errors and 35 warnings. All pre-existing.             |
| `npm audit --omit=dev`         | Warning | 2 moderate vulnerabilities (`exceljs` -> `uuid < 11.1.1`).            |
| `npm audit` (including dev)    | Warning | Moderate `minimatch` / ESLint tooling findings in addition to above.  |

### Lint baseline

The lint failures pre-date remediation work and are not caused by security
changes. They are concentrated in React hooks rules (state updates inside
effects, ref access during render) in files such as:

- `src/app/(app)/learn/page.tsx`
- `src/app/(app)/review/page.tsx`
- `src/app/(app)/admin/reports/page.tsx`
- `src/app/(app)/add/page.tsx`
- `src/components/AdminWordEditorModal.tsx`
- `src/components/EditWordModal.tsx`

While the lint check is red, CI does not fail on lint yet. Fixing these issues is
tracked separately from security remediation so that security commits stay
small and reviewable.

### Build note

`next build` warns that it found `package-lock.json` in `C:\Users\145NTMK`
(outside this Git repository) and suggests setting `outputFileTracingRoot`.
The project lockfile is present and correct in the repository root; the warning
comes from a stray lockfile in the user home directory.

## Phase 0 preparation

Phase 0 added the safety net for the remediation work:

- Created branch `security/hardening` and tag
  `security-baseline-2026-11-24`.
- Added Vitest 5.1.1 with `vitest.config.mts` and initial tests in
  `src/lib/__tests__/utils.test.ts`.
- Upgraded `@types/node` to `^24.19.2` to match the Node.js 24 runtime and
  satisfy Vitest peer requirements.
- Added `scripts/security-check.mjs` with repository hygiene, tracked-secret
  file, and secret-pattern checks. `--full` also runs the production dependency
  audit and fails only on high or critical findings.
- Added `SECURITY.md`, `.github/dependabot.yml`, and
  `.github/workflows/security.yml`.
- Stopped tracking `.idea/` and added it to `.gitignore`.

Remaining non-blocking baseline issue: two moderate production vulnerabilities
from `exceljs` / `uuid`. They do not block Phase 0 and will be handled in
Phase 5.

## Phase 1 — Auth and secrets

Phase 1 hardens the session layer:

- Removed the hard-coded JWT fallback. `AUTH_JWT_SECRET` is now required at
  signing time and must be at least 32 bytes and not a known placeholder.
  Missing or weak secrets fail closed with a server error instead of silently
  using a public value.
- Access tokens now carry `iss`, `aud`, and a `token_use: "access"` marker. The
  verifier requires HS256, the expected issuer/audience, and the marker, so a
  token minted for another purpose cannot be replayed as an access token.
- Access-token lifetime is capped at 60 minutes and refresh lifetime at 90 days,
  even if the environment variables ask for more.
- Refresh rotation is now atomic: `findOneAndUpdate` accepts the old token hash
  once, so concurrent exchanges cannot both mint a session and a rotated token
  cannot be replayed. A new sign-in also revokes the browser's previous refresh
  session instead of orphaning it.
- A refresh request that loses a concurrent rotation no longer clears cookies,
  so another tab's freshly rotated session is not wiped.
- Session cookies are always `httpOnly`, `SameSite=Lax`, `Priority=High`, and
  `Secure` in production or when the forwarded protocol is HTTPS. Cookie-mutating
  auth responses send `Cache-Control: no-store`.
- The OAuth state cookie uses the same secure-flag detection.

Impact: access tokens issued before this change are rejected. Clients recover
transparently through the still-valid refresh cookie, or sign in again.

## Phase 2 — API authorization, upload, and seed

Phase 2 closes the unauthenticated write paths found by the audit:

- `POST /api/upload` now requires a signed-in account. It accepts only JPEG,
  PNG, GIF, WebP, or AVIF files by checking the file signature (not the
  browser-supplied MIME type), caps files at 8 MB, and no longer returns raw
  Cloudinary error messages. SVG is rejected.
- `POST /api/seed` fails closed. It requires either an admin session or a
  configured `SEED_SECRET` of at least 16 characters, compared in constant time.
  The secret can be sent as `x-seed-secret` or `Authorization: Bearer`.
  Internal seed errors are logged, not returned.
- Deck import now enforces an 8 MB file limit and a 2,000-row limit, and matches
  `.xlsx` / `.xls` extensions case-insensitively.
- Reviewed `words`, `decks`, `reports`, `progress`, `achievements`, and admin
  routes: authenticated writes are present and user-owned rows stay scoped by
  `userId`. Public report creation remains available for guests and is covered
  by the API rate limiter.

Tests cover anonymous upload rejection, non-image bytes, seed without a secret,
wrong secret, correct secret, and admin bypass.

## Phase 3 — Input validation and mass assignment

Phase 3 stops clients from choosing their own document fields and bounds every
write before it reaches MongoDB:

- Added `src/lib/validation.ts`, `word-input.ts`, `deck-input.ts`, and
  `report-input.ts`. They reject wrong types, overlong strings, invalid enums,
  unsafe image/audio URLs (`javascript:`, `data:`, protocol-relative), and
  malformed ids.
- Word writes now use a field whitelist. `id`, `source`, `createdAt`, `userId`,
  `personal`, `_id`, unknown keys, and translation-cache columns cannot be set
  through public `POST`/`PATCH /api/words`. Store-level guards repeat the check
  in `updateWord` and `updateUserWord`, so a future caller cannot reintroduce a
  raw `$set` of client fields.
- Admin create/update paths use the same whitelist. `ownerId` is validated, and
  an admin meaning change still clears cached translations internally.
- Deck create/update validates name, description, colour, tags, and word ids.
  `POST /api/decks/[id]/words` requires a valid `add`/`remove` action and a
  bounded id list. `deck-store` repeats the checks before writing.
- Public report creation validates ids, word text, reason enum, and description
  lengths. Admin report filters validate `status` and `reason`; page and limit
  are clamped. Admin notes are length-capped.
- Fixed paging and search helpers in `getWords`, `getAdminWords`, and
  `getWordReports`: `NaN` can no longer become a Mongo `skip`, and search terms
  are capped before building a regex.

Tests cover field stripping, enum/type rejection, unsafe URLs, deck ids and
ownership fields, report filters, bounded paging, and a route-level check that
`PATCH /api/words/[id]` passes only whitelisted fields to the store.

## Dependency audit detail

Production dependency findings:

- `exceljs@4.4.0` depends on `uuid < 11.1.1` (moderate).
- No high or critical production findings at baseline time.

Remediation options will be evaluated in a later phase without breaking the
Excel import/export flows.

## Known security findings from the audit

The audit identified the following areas for remediation. Each item is mapped to
a phase in the remediation plan.

### P0 - Critical

- JWT signing uses an insecure secret fallback when `JWT_SECRET` is missing.
- Upload endpoint accepts unauthenticated writes.
- Seed endpoint fails open in production-adjacent environments.
- Missing HTTP security headers.

### P1 - High

- Rate limiting trusts client-supplied forwarding headers.
- Word update route allows mass assignment of protected fields.
- User word updates are applied through a raw `$set`.
- Session cookie flags and refresh-token rotation need hardening.
- Authentication redirect accepts an unsafe `next` target (open redirect).

### P2 - Medium

- Deck update route passes raw request bodies to the data layer.
- Public report creation stores user email and needs rate limits and validation.
- Report listing parameters need bounds and validation.
- Newly discovered `decks` and `reports` modules need to be included in the
  remediation scope.

## Remediation phases

| Phase | Scope                                          | Status      |
| ----- | ---------------------------------------------- | ----------- |
| 0     | Preparation: branch, baseline, checks, CI      | Complete    |
| 1     | Authentication and secrets (P0)                | Complete    |
| 2     | API authorization, upload, and seed (P0)       | Complete    |
| 3     | Input validation and mass assignment (P1/P2)   | Complete    |
| 4     | Headers, cookies, rate limiting, redirects (P0/P1) | Not started |
| 5     | Dependencies, final verification, launch gate  | Not started |

## How to reproduce the baseline

```bash
git checkout security-baseline-2026-11-24
npm ci
npx tsc --noEmit
npm run build
npm run lint
npm audit --omit=dev
```

Record any deviation from the results above before starting remediation work.
