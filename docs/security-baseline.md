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
  so another tab's freshly rotated session is not wiped. The session stores the
  hash it just replaced, so the losing request can resolve the account for 15
  seconds and return a fresh access cookie. Opening the app after the access
  token expired therefore hydrates on the first paint instead of showing a
  signed-out header until a manual reload.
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

## Phase 6 — Cost guards for translation and TTS

Public endpoints that reach paid third parties now have request windows and
daily character budgets:

- `GET /api/tts` allows 30 requests per IP per minute and 200,000 characters
  per UTC day. Only uncached, unique clips spend the daily budget; identical
  requests join the in-flight generation and cached clips are served for free.
- `POST /api/words/localize` allows 20 requests per IP per minute and 60 per
  signed-in account. Before translating, it reserves the pending text against
  the shared 500,000-character daily translation budget.
- `GET`/`POST /api/translate` use the same 500,000-character daily budget. The
  budget is checked after the in-process cache, so repeated words do not consume
  it. When the budget is exhausted the route returns `429` with `Retry-After`.
- Localize stays best-effort: if the budget is exhausted it returns the meanings
  that were already cached with `budgetExceeded: true` instead of failing the
  whole page.
- Counters live in Upstash Redis when `UPSTASH_REDIS_REST_URL`/`TOKEN` are set,
  so the daily budget is shared across server instances. Without Redis the
  fallback is per-process memory.
- New environment knobs: `TTS_IP_PER_MINUTE`, `TTS_DAILY_CHAR_BUDGET`,
  `LOCALIZE_IP_PER_MINUTE`, `LOCALIZE_USER_PER_MINUTE`, and
  `TRANSLATE_DAILY_CHAR_BUDGET`.
- `/api/translate` also rejects text longer than 500 characters and returns a
  generic `translation_failed` error instead of the upstream message.

Tests cover window exhaustion, daily-budget rejection, cache hits not spending
budget, localize budget fallback, and the environment fallbacks.

## Phase 7 — Upload quotas

Image uploads are now counted per account so one signed-in user cannot exhaust
the shared Cloudinary allowance:

- `src/lib/models/UserUsage.ts` stores `images` and `bytes` per account. Older
  accounts get a row lazily on their first upload; the unique index makes the
  first-upload race harmless.
- Defaults are 50 images and 100 MB per account (`UPLOAD_MAX_PER_USER`,
  `UPLOAD_MAX_BYTES_PER_USER`). A single file is capped at 8 MB
  (`UPLOAD_MAX_BYTES`).
- `reserveUpload` performs both checks in one atomic MongoDB update, so parallel
  requests cannot exceed either cap. If Cloudinary rejects the upload, the
  reservation is released again.
- A full account receives `429 { code: "upload_quota_exceeded", quota }`; an
  oversized file receives `413 { code: "file_too_large", maxBytes }`.
- The add-word page, the edit modal, and the admin word editor translate both
  codes into the active language (`add.uploadQuota`, `add.uploadTooLarge`)
  instead of showing the server's English fallback.
- Deleting a Cloudinary asset when its word is deleted is intentionally left for
  a follow-up, because it needs the `public_id` persisted on the word and a
  backfill for existing images.

Tests cover limit parsing, atomic reservation, rejected reservations, quota
release on failure, and the route's 413/429 responses.

## Phase 8 — Require a verified Google email

Google sign-in now fails closed when the account's email is not verified:

- `exchangeGoogleCode` returns an explicit result (`ok`, `unverified`, `failed`)
  instead of a nullable profile, so the callback can react to each case.
- `email_verified` must be `true` (or the legacy string `"true"`). A missing or
  false value returns `unverified` before any user row is read or created.
- The callback redirects unverified accounts to `/signin?error=google_unverified`;
  the sign-in form maps that code to `auth.googleUnverified` in Vietnamese,
  English, and Chinese.
- This prevents an unverified Google address from claiming an existing password
  account with the same email during the automatic account-link step.

Tests cover verified success, the string form, false/missing verification,
token-exchange failure, and the callback's error redirects.

## Phase 9 — Progress write hardening

Progress and activity counters are now derived from server-verified input:

- `wordId` must match `ID_PATTERN` and resolve to a shared dictionary word or
  one of the account's own words. Unknown ids return `404` instead of creating a
  progress row, so invented ids cannot inflate the new-word counters.
- Cached metadata is sanitized: `level` must be one of `A1`–`C2`, while `topic`
  and `word` are trimmed and bounded (80/160 characters).
- A review only advances the Golden schedule when the word is actually due. An
  early, repeated, or already-mastered answer returns
  `409 { error: "review_not_due" }`, which prevents skipping rounds or farming
  review counters with repeated requests.
- `POST /api/progress/practice` ignores the client-supplied `count` and records
  one answer per request, so a single call cannot add 500 reviews to the
  calendar or the achievements.
- The existing proxy limit still caps API writes at 60 requests per minute per
  IP; this phase adds correctness checks that survive within that budget.

Tests cover id validation, metadata sanitization, unknown words, not-due
reviews, and the ignored practice count.

## Phase 10 — Origin checks for state-changing requests

The proxy now rejects cross-origin writes before they reach a route handler:

- `src/lib/csrf.ts` treats `POST`, `PUT`, `PATCH`, and `DELETE` as writes and
  compares the `Origin` header with the request's own origin and `APP_URL`.
- Missing `Origin` falls back to `Sec-Fetch-Site`; `cross-site` and `same-site`
  (a sibling subdomain) are rejected, while `same-origin`/`none` pass. Older
  clients without Fetch Metadata fall back to `Referer`.
- A request with none of those headers cannot have been sent by another website,
  so non-browser tooling keeps working. A configured `APP_URL` also covers
  reverse proxies that rewrite the internal request host.
- Rejected writes receive
  `403 { error: "cross_origin_request", code: "cross_origin_request" }` with
  `Cache-Control: no-store`, before any rate-limit budget is spent.
- Safe methods stay readable; this is a CSRF layer, not a replacement for
  authentication. `SameSite=Lax` cookies remain in place as the first line of
  defence.

Tests cover safe methods, mismatched and opaque origins, the Fetch Metadata and
Referer fallbacks, `APP_URL`, and the proxy's 403/200 responses.

## Phase 11 — Final small hardening

A last pass closed the remaining low-risk gaps:

- `POST /api/seed` only accepts the secret through `x-seed-secret` or an
  `Authorization: Bearer` header. The `?secret=` query parameter was removed so
  the secret cannot appear in access logs, browser history, or a Referer header.
- `GET /api/images` caps `q` at 100 characters before calling Wikimedia or
  Openverse, so a huge query cannot be forwarded upstream.
- Personal GET responses are explicitly `Cache-Control: no-store`: progress,
  deck list/detail/export, achievements, stats, and the word list/detail (which
  can include the account's own words). This keeps one learner's data out of
  shared browser caches and intermediary storage.

Tests cover the rejected query secret, the image-query bound, and the no-store
header on the progress payload.

## Phase 12 — Cloudinary cleanup and admin upload exemption

Uploaded images used to stay in Cloudinary after the word was deleted. That is
now handled for every image uploaded from this version onward:

- `UploadedAsset` records `userId`, `publicId`, `url`, and `bytes` at upload
  time. The client still only receives the URL, so a delete never trusts a
  `public_id` supplied in a word payload and cannot remove another account's
  asset.
- `src/lib/uploaded-assets.ts` writes the mapping after a successful upload and
  destroys the matching asset (`resource_type: image`, `invalidate: true`) when
  the word is deleted. Personal words match on owner and URL; dictionary rows
  match on URL because only admins can delete them.
- Single delete (`deleteWord`, `deleteAdminWord`) and the admin bulk delete run
  the cleanup. A missing mapping, missing Cloudinary credentials, or a
  Cloudinary error is logged and never fails the word deletion.
- Images and words created before this mapping existed have no row, so they are
  intentionally left untouched; no backfill is performed.
- Admins no longer spend the per-account upload quota
  (`UPLOAD_MAX_PER_USER` / `UPLOAD_MAX_BYTES_PER_USER`). The per-file
  `UPLOAD_MAX_BYTES` limit still applies to every account.

Tests cover the admin bypass, the mapping written on upload, the mapping
surviving a failed cleanup, owner-scoped and URL-only lookups, an unconfigured
Cloudinary, and bulk cleanup.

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
| 6     | Cost guards for translation and TTS            | Complete    |
| 7     | Upload quotas and learner-facing limit notices | Complete    |
| 8     | Verified Google email required for OAuth sign-in | Complete |
| 9     | Progress writes verified against real words     | Complete    |
| 10    | Origin checks for state-changing API requests   | Complete    |
| 11    | Final small hardening (seed secret, query bound, cache headers) | Complete |
| 12    | Cloudinary cleanup and admin upload exemption    | Complete    |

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
