# Settu Security Documentation

## Implemented Safeguards

1. **Authentication & Password Storage**:
   - Passwords are hashed using `crypto.scryptSync` with a 16-byte random per-user salt and verified via `crypto.timingSafeEqual`.
   - Sessions use HMAC-SHA256 signed tokens backed by a server-side `sessions` table supporting expiry and explicit logout revocation (`POST /api/auth/logout`).
   - Session tokens are held strictly in JS memory on the client (`src/lib/api.ts`), never stored in `localStorage` or `sessionStorage`.
   - Public registration (`POST /api/auth/register`) restricts self-assigned roles to `farmer` or `buyer` only.
2. **Server-Side RBAC & Ownership (IDOR Prevention)**:
   - Every protected route enforces `requireAuth` and role/ownership checks (`farmerId === user.id`, `buyerId === user.id`, assigned driver/agent, or `admin`).
3. **Input, Upload & Injection Protections**:
   - All request payloads are validated with strict Zod schemas (`src/shared/validation.ts`).
   - All SQL statements use parameterized prepared queries (`node:sqlite`).
   - File uploads (`POST /api/uploads`) enforce a 3 MB limit, validate actual file magic bytes (`JPEG`, `PNG`, `WEBP` only — rejecting SVG/HTML/executables), generate UUID filenames, confine paths via `path.resolve` + `path.sep` boundary checks, and serve files with `X-Content-Type-Options: nosniff`.
   - Mutating `/api/*` endpoints require `X-Requested-With: settu-spa` to block cross-site form CSRF.
   - Rate limiting (`createRateLimiter`) guards auth, uploads, and order/payment mutations.
   - CSV export (`GET /api/admin/export-csv`) escapes formula-leading characters (`=`, `+`, `-`, `@`) to prevent spreadsheet formula injection.
   - Errors are handled centrally without exposing stack traces or sensitive PII.

## Security Audit Status

- Dependency audit (`bun audit`): **0 vulnerabilities** found across 358 packages.
- Static checks & integration security tests verify: unauthenticated access (`401`), missing CSRF header (`403`), cross-user order access (`403`), rogue admin registration (`400`), malicious HTML-as-PNG upload (`400`), and session revocation after logout (`401`).
- **Disclaimer**: This prototype implements security-by-design controls for demonstration purposes and does not claim formal security certification.
