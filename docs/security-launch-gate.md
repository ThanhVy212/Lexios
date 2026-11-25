# Security launch gate

Date: 2026-11-26

Branch: `security/hardening`

This checklist is the last gate before merging the hardening branch and
deploying it. Run every command, then perform the smoke checks against the
deployed URL.

## 1. Required configuration

Set these in the deployment environment before the first build:

| Variable                  | Requirement                                                              |
| ------------------------- | ------------------------------------------------------------------------ |
| `MONGODB_URI`             | Production database.                                                     |
| `AUTH_JWT_SECRET`         | At least 32 random bytes, not a placeholder. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. |
| `AUTH_ACCESS_TTL_MINUTES` | Optional. Capped at 60 minutes.                                          |
| `AUTH_REFRESH_TTL_DAYS`   | Optional. Capped at 90 days.                                             |
| `APP_URL`                 | Exact public origin, e.g. `https://lexio.example`. Used for OAuth redirects. |
| `GOOGLE_CLIENT_ID`        | Required only for Google sign-in.                                        |
| `GOOGLE_CLIENT_SECRET`    | Required only for Google sign-in.                                        |
| `GOOGLE_REDIRECT_URI`     | Optional. Defaults to `{APP_URL}/api/auth/callback/google`.              |
| `UPSTASH_REDIS_REST_URL`  | Required for rate limits shared by multiple instances.                   |
| `UPSTASH_REDIS_REST_TOKEN`| Required with the URL above.                                             |
| `TRUST_PROXY_HEADERS`     | `true` only when a proxy you control overwrites/appends `X-Forwarded-For`. Vercel is detected automatically. |
| `TRUSTED_PROXY_HOPS`      | Number of proxies in front of the app. Default `1`; use `2` for e.g. Cloudflare in front of Vercel. |
| `SEED_SECRET`             | Optional. If set, at least 16 characters. Admins can seed without it.    |
| `RATE_LIMIT_DISABLED`     | Must be unset or `false`. Only `true` during an incident.                |

`TRUST_PROXY_HEADERS=false` is the safe default: forwarding headers are ignored
and every caller shares one rate-limit bucket. Do not enable it on a host that a
client can reach directly, or the client can choose its own bucket key.

## 2. Pre-flight checks

```bash
npm ci
npx tsc --noEmit
npm test
npm run build
npm run security:check:full
npm audit --omit=dev
```

Expected results:

- Type check and build pass.
- Tests pass (59 tests in 10 files at the time of writing).
- `security:check:full` passes with 0 production vulnerabilities.
- `npm audit --omit=dev` reports 0 vulnerabilities.
- `npm run lint` is still expected to fail on pre-existing React hook issues;
  lint is not part of this gate. See `docs/security-baseline.md`.

## 3. Post-deploy smoke checks

Replace `$BASE` with the deployed origin and run:

```bash
# Security headers present, framework banner absent.
curl -sI "$BASE/" | grep -iE 'content-security-policy|strict-transport-security|x-content-type-options|x-frame-options|referrer-policy|permissions-policy'
curl -sI "$BASE/" | grep -i 'x-powered-by'   # must print nothing

# Guest-only page redirects to sign-in and is not cached.
curl -sI "$BASE/add" | grep -iE '^HTTP|^location|^cache-control'

# Auth JSON is not cacheable.
curl -sI "$BASE/api/auth/me" | grep -iE '^HTTP|^cache-control'

# Uploads and seeds reject anonymous callers.
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/api/upload"
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/api/seed"
```

Then verify manually in a browser:

1. Sign in with a password account; reload; confirm the session survives an
   access-token expiry (refresh rotation).
2. Sign in with Google; confirm the callback returns to `/` and the state cookie
   is gone.
3. Open `/signin?next=//example.com` and `/signin?next=/\example.com`; after
   signing in, the app must stay on its own origin.
4. Sign out; confirm both auth cookies are cleared.
5. Send more than 12 sign-in attempts in a minute from one address; expect a
   `429` JSON response (or the sign-in redirect for the browser OAuth routes).
6. Upload a PNG while signed in; upload an SVG and confirm it is rejected.

## 4. Rollback

Deployments are immutable; roll back by redeploying the previous build. The
hardening work is split into reviewable commits:

| Commit    | Scope                                             |
| --------- | ------------------------------------------------- |
| `b938fbc` | Phase 0 — tests, CI, security checks              |
| `f505d6b` | Phase 1 — auth, JWT, refresh rotation, cookies    |
| `48c3a47` | Phase 2 — upload/seed auth, import limits         |
| `2736978` | Phase 3 — input validation and mass assignment    |
| `27f8e4b` | Phase 4 — headers, proxy IPs, safe redirects      |
| Phase 5   | Dependency override, launch gate, final checks    |

Use `git revert <commit>` for a targeted rollback instead of resetting the
branch, so the audit trail stays intact.

Notes:

- There are no database migrations. Reverting code does not require a schema
  rollback. Refresh-session rows remain valid.
- Access tokens minted after Phase 1 carry `iss`, `aud`, and `token_use`. The
  pre-Phase-1 verifier ignores extra claims, so a short rollback does not sign
  everyone out, but it also restores the old weak-secret fallback. Treat any
  rollback of Phase 1 as temporary and rotate `AUTH_JWT_SECRET` afterwards.
- Rotating `AUTH_JWT_SECRET` invalidates access tokens but not refresh tokens.
  If the secret may have leaked, also clear the `RefreshSession` collection so
  every refresh cookie is rejected.
- Cookie names and paths did not change, so a rollback keeps existing sessions.
  Production cookies are `Secure`; never roll back to a deployment served over
  plain HTTP.

## 5. Known non-blocking items

- `npm run lint` still reports the pre-existing React hook findings listed in
  `docs/security-baseline.md`. CI does not gate on lint yet.
- The CSP is static (no nonce) to keep the existing static pages. Revisit a
  nonce-based policy only together with a deliberate move to dynamic rendering.
- The ExcelJS `uuid` override must be re-checked when ExcelJS releases a version
  that accepts `uuid >= 11` directly.
