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
| `npm test`                     | Pass    | 61 tests in 10 files (Vitest 5.1.1).                                   |
| `npm run security:check`       | Pass    | Repository hygiene and secret-pattern scan.                           |
| `npm run security:check:full`  | Pass    | 0 production vulnerabilities.                                         |
| `npm run lint`                 | Pass    | 0 problems.                                                           |
| `npm audit --omit=dev`         | Pass    | 0 vulnerabilities.                                                    |
| `npm audit` (including dev)    | Pass    | 0 vulnerabilities.                                                    |

### Lint cleanup

The baseline reported 12 errors and 35 warnings, mostly from the new React
Compiler rules (`react-hooks/set-state-in-effect`, `react-hooks/purity`,
`react-hooks/refs`). A follow-up cleanup removed them without behaviour
changes:

- Session duration is frozen into state when a learn/review session ends,
  instead of reading `Date.now()` and a ref during render.
- Initial data loads run inside their effects with an `alive` guard, so the
  first paint no longer triggers a synchronous state update.
- Modals are remounted by key when they open and initialise their form from the
  word prop, removing the form-reset effect.
- The review deck selector syncs from the URL with the documented "adjust state
  during render" pattern.
- Unused imports and dead state (`total`, `error`, `sessionSize`) were removed;
  the five deliberate local-asset `<img>` usages carry scoped disables, matching
  the existing convention.

`npm run lint` now reports 0 problems, and CI gates on it.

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
from `exceljs` / `uuid`. They do not block Phase 0 and were resolved in Phase 5.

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

## Phase 4 — Headers, cookies, rate limiting, and redirects

Phase 4 adds the response and request controls the P0/P1 audit items called for:

- `next.config.ts` sends a security header set on every response: a Content
  Security Policy, `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and
  `X-DNS-Prefetch-Control`. Production also sends HSTS (`max-age=63072000;
  includeSubDomains; preload`). `X-Powered-By` is disabled.
- The CSP is static (no per-request nonce) because most pages are statically
  rendered and a nonce would force them all into dynamic rendering. External
  script origins, plugins, child frames, and cross-origin form posts are
  blocked; inline scripts/styles remain allowed for the Next.js runtime. Images
  and media may use `https:`, `data:`, and `blob:` because word images and audio
  can be supplied by admins.
- `src/lib/client-ip.ts` fixes the rate-limit identity. Forwarding headers are
  ignored unless the deployment declares a trusted proxy
  (`TRUST_PROXY_HEADERS=true`, or Vercel, which is detected automatically).
  Trusted hops are counted from the right (`TRUSTED_PROXY_HOPS`, default 1), and
  addresses are validated with `net.isIP` before they become a Redis key or an
  audit value. Undeclared deployments share one `unknown` bucket, which fails
  closed instead of letting callers rotate a spoofed header.
- Refresh-session audit rows now use the same validated address instead of
  storing the raw `x-forwarded-for` string.
- `src/lib/safe-redirect.ts` validates `?next=` by parsing against a sentinel
  origin. Backslashes, control characters, protocol-relative paths, other
  schemes, and relative paths fall back to `/`. The helper is applied on the
  sign-in/sign-up server pages and again in `AuthForm` before navigation.
- The OAuth state cookie now uses `Priority=High`, OAuth responses send
  `Cache-Control: no-store`, and the state cookie is cleared on success and on
  every failure path.
- `/api/auth/me` and `/api/auth/session` responses, plus shared `unauthorized`
  and `forbidden` responses, send `Cache-Control: no-store`. Proxy auth
  redirects are also marked `no-store`.
- The proxy only redirects `/signin` and `/signup` when the access token actually
  verifies. Cookie presence alone is not enough: a stale cookie used to bounce
  the sign-in page back to `/` while the client had already resolved the visitor
  as a guest. An expired access token still recovers through the client-side
  refresh flow.

Tests cover the production/development header set, IP hop and validation
behavior, common open-redirect bypasses, proxy redirect targets, and stale-cookie
auth-page handling.

## Phase 5 — Dependencies, final verification, and launch gate

Phase 5 closes the remaining dependency finding and turns the remediation into a
repeatable release process:

- `exceljs@4.4.0` still declares `uuid ^8`, which includes
  GHSA-w5hq-g745-h8pq. Instead of downgrading ExcelJS to 3.4.0, `package.json`
  now overrides `exceljs`'s `uuid` to `^11.1.1`. UUID 11 keeps the CommonJS
  `require('uuid')` entry point used by ExcelJS. A round-trip test writes and
  reads a workbook with conditional formatting, which is the path that calls
  UUID, so the override cannot silently break Excel import/export.
- `typescript-eslint` was refreshed to 8.74.0, which moves its nested
  `minimatch` to a patched release. `npm audit` now reports 0 vulnerabilities
  for both production and development dependencies.
- Added `docs/security-launch-gate.md`: required environment variables,
  pre-flight commands, post-deploy smoke checks (headers, sessions, OAuth,
  redirects, uploads, rate limits), rollback steps, and known non-blocking
  items.
- Re-ran type checking, tests, the production build, lint, and
  `security:check:full`. Every check passes.

## Dependency audit detail

`npm audit --omit=dev` and the full `npm audit` both report 0 vulnerabilities.
The previous `exceljs -> uuid < 11.1.1` finding is resolved by the
`overrides.exceljs.uuid` entry. Revisit that override when ExcelJS publishes a
release that accepts UUID 11 directly.

## Known security findings from the audit

The audit identified the following areas for remediation. Each item is mapped to
a phase in the remediation plan.

### P0 - Critical

- JWT signing uses an insecure secret fallback when `AUTH_JWT_SECRET` is missing.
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
| 4     | Headers, cookies, rate limiting, redirects (P0/P1) | Complete |
| 5     | Dependencies, final verification, launch gate  | Complete    |

## How to reproduce the results

Run the commands below on the current `security/hardening` head to reproduce the
"Baseline check results" table. Add `git checkout security-baseline-2026-11-24`
first to see the original, pre-remediation state (which included the lint
backlog and the `exceljs`/`uuid` finding).

```bash
npm ci
npx tsc --noEmit
npm run build
npm run lint
npm audit --omit=dev
```

Record any deviation from the results above before starting remediation work.
