# Security Policy

## Supported Versions

Lexio is currently pre-1.0. Security fixes are applied to the latest code on the
`main` branch and, while a hardening effort is in progress, the
`security/hardening` branch.

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report issues privately through GitHub Security Advisories:

<https://github.com/ThanhVy212/Lexios/security/advisories/new>

Include as much detail as possible:

- The affected route, component, or file.
- Steps to reproduce, including request payloads or screenshots.
- The potential impact (for example account takeover, data exposure, or abuse).
- Any suggested fix or mitigation.

You can expect an acknowledgement within 72 hours. We will keep you informed
about the assessment and remediation timeline, and we will credit reporters in
the advisory unless you prefer to remain anonymous.

## Scope

In scope:

- Authentication, session handling, and authorization checks.
- API routes under `src/app/api/`.
- Server-side data access and input validation.
- File upload, import/export, and report submission flows.
- Security headers, cookies, and CORS behavior.
- Secrets handling and dependency vulnerabilities.

Out of scope:

- Denial-of-service attempts that require excessive traffic.
- Social engineering.
- Vulnerabilities in third-party services that are not caused by our
  integration.
- Findings that require a compromised device or browser extension.

## Secrets

- Never commit real credentials. `.env.local` and other `.env*` files are
  ignored by Git; only `.env.example` may be committed.
- Use strong, unique values for `AUTH_JWT_SECRET`, database URLs, and third-party
  API keys.
- Set `TRUST_PROXY_HEADERS` (and `TRUSTED_PROXY_HOPS`) only when a proxy you
  control manages forwarding headers; see
  [docs/security-launch-gate.md](docs/security-launch-gate.md).
- Rotate any credential that may have been exposed, then update the deployment
  environment.

## Security Checks

- `npm run test` runs the unit test suite.
- `npm run security:check` runs local repository hygiene checks.
- `npm run security:check:full` additionally runs the production dependency
  audit.
- GitHub Actions runs type checking, tests, hygiene checks, and the dependency
  audit on pushes and pull requests.

See [docs/security-baseline.md](docs/security-baseline.md) for the current
baseline and remediation status.
