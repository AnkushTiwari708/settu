# Settu Testing Strategy & Report

## Test Suites

1. **Unit Tests (`tests/unit/workflow.test.ts`)**:
   - Inspection windows (`6h` perishable vs `24h` grain/pulse)
   - Itemised buyer pricing, delivery vs self-pickup fees, farmer commissions
   - State machine transitions (`canTransitionOrderState`)
   - Payout scheduling (`SCHEDULED_24H`) and dispute pausing (`PAUSED_DISPUTE`)
   - Weight & grade mismatch detection
   - RBAC role permissions matrix
   - DEMO AI quality grading disclosure & scoring
   - Hindi/English voice phrase parsing & Zod schema validation
2. **Integration & Security Tests (`tests/integration/api.test.ts`)**:
   - Real HTTP requests via `supertest` against `createApiApp({ dbPath: ':memory:' })`
   - CSRF header check, unauthenticated denial, privilege-escalation registration block, IDOR prevention, magic-byte file upload validation, session logout revocation
   - Complete happy-path lifecycle from Farmer listing creation through Admin approval, Buyer order/sandbox payment, Farmer confirmation, Field Agent verification, Driver pickup/delivery proofs, Buyer acceptance, and Farmer payout release
   - Weight mismatch, Buyer dispute pausing payout, Admin resolution, CSV export escaping, and Offer/Counter-Offer negotiation
3. **End-to-End UI Tests (`tests/e2e/workflows.test.tsx`)**:
   - Real React DOM (`@testing-library/react` + `jsdom`) wired directly to a live Express + SQLite test server (`tests/e2e/test-server-setup.ts`)
   - Verifies dark/light theme persistence, Hindi/English switch, Voice demo, AI Check DEMO, Admin moderation, Buyer checkout + sandbox payment, Farmer confirm, Field Agent weighment, Driver delivery proof, Buyer acceptance, Buyer dispute + Admin resolution, and unauthorized Ops console guard.

## Commands

- Run all tests: `npm test`
- Type checking: `npm run lint`
- Production build: `npm run build`
- Dependency audit: `bun audit`
