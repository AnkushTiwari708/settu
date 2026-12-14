# Settu Known Limitations & Prototype Disclosures

1. **Simulated AI Quality Grading (DEMO)**: `evaluateDemoAiGrading` uses a deterministic heuristic rubric across checklist inputs and photo attachment status. No trained computer-vision ML model is executed or claimed.
2. **Payment Gateway Sandbox & Demo Payouts**: `POST /api/orders/:id/pay-sandbox` and `RELEASED_DEMO` / `REFUNDED_TO_BUYER_DEMO` payout statuses simulate payment lifecycle events in SQLite. Settu does not hold escrow funds, store card/UPI PINs, or connect to live UPI/NEFT rails.
3. **Sample Mandi Reference Prices**: Crop reference prices are static demonstration values explicitly labeled with their sample source and date (`2026-12-14`), not a live Agmarknet/eNAM feed.
4. **Demo KYC & Identity**: User KYC statuses represent administrative demo approvals only; no real Aadhaar, PAN, or government identity documents are collected or verified.
5. **Voice Input Compatibility**: Farmer Voice Listing uses the browser Web Speech API (`SpeechRecognition`) where supported and falls back to one-tap sample voice phrases in environments without microphone/speech recognition support.
6. **External SRS PDF**: No separate SRS PDF file was attached to the starter workspace; requirements were traced directly from the supplied Master Build prompt.
7. **Browser Binary E2E**: Chromium was not pre-installed in the container image; automated E2E workflows run via `@testing-library/react` + `jsdom` wired over live HTTP to the real Express + SQLite server (`tests/e2e/workflows.test.tsx`).
