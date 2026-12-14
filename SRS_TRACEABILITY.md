# Settu SRS Traceability Matrix

*Note: No standalone SRS PDF file was attached to the starter repository; this matrix maps every requirement specified in the Master Product Build brief.*

| Req ID | Requirement | Interface / Screen | Component / API | Test Coverage | Status |
| --- | --- | --- | --- | --- | --- |
| SRS-F1 | Farmer registration, login, Hindi/EN switch | Farmer Portal & Auth | `AuthModal`, `FarmerWorkspace`, `POST /api/auth/*` | `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-F2 | Voice produce listing demo & crop form | Farmer New Listing | `parseVoiceListingPhrase`, `FarmerWorkspace` | `workflow.test.ts`, `workflows.test.tsx` | Implemented (DEMO) |
| SRS-F3 | Photo upload + DEMO AI quality grading | Farmer New Listing | `POST /api/uploads`, `POST /api/ai-grade-demo` | `workflow.test.ts`, `api.test.ts`, `workflows.test.tsx` | Implemented (DEMO) |
| SRS-F4 | Incoming orders confirm/reject & payouts | Farmer Orders & Earnings | `POST /api/orders/:id/farmer-decision` | `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-B1 | Buyer marketplace search & filters | Buyer Market | `BuyerWorkspace`, `GET /api/listings` | `workflows.test.tsx` | Implemented |
| SRS-B2 | Offer & counter-offer negotiation | Buyer PDP & Farmer Orders | `POST /api/offers`, `PATCH /api/offers/:id` | `api.test.ts` | Implemented |
| SRS-B3 | Itemised pricing, delivery/self-pickup, sandbox payment | Buyer Checkout & Modal | `computeOrderPricing`, `POST /api/orders/:id/pay-sandbox` | `workflow.test.ts`, `api.test.ts`, `workflows.test.tsx` | Implemented (Sandbox) |
| SRS-B4 | Order tracking, acceptance, rating & disputes | Buyer Orders | `OrderTimeline`, `POST /api/orders/:id/buyer-decision` | `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-O1 | Field Agent weighment & mismatch detection | Ops Verification Queue | `POST /api/orders/:id/agent-verify` | `workflow.test.ts`, `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-O2 | Pickup scheduling, driver assignment & proof | Ops Logistics | `POST /api/orders/:id/logistics` | `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-A1 | Analytics, CSV export, KYC, moderation, config, audit | Admin Console | `AdminOpsWorkspace`, `/api/admin/*` | `api.test.ts`, `workflows.test.tsx` | Implemented |
| SRS-W1 | 6h perishable / 24h grain inspection & 24h payout target | Shared Workflow | `getInspectionWindowHours`, `computePayoutDetails` | `workflow.test.ts`, `api.test.ts` | Implemented |
| SRS-UI | Light/Dark theme persistence & responsive layout | Global Shell | `src/index.css`, `src/App.tsx` | `workflows.test.tsx` | Implemented |
