# Settu API Documentation

All mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) require header `X-Requested-With: settu-spa`. Authenticated endpoints require `Authorization: Bearer <token>`.

## Authentication
- `GET /api/auth/demo-accounts` — Public demo account directory (no credentials exposed).
- `POST /api/auth/register` — Register `farmer` or `buyer` account (`scrypt` hashed password).
- `POST /api/auth/login` — Authenticate by phone or email + password; returns Bearer token + user profile.
- `GET /api/auth/me` — Return active authenticated user.
- `POST /api/auth/logout` — Revoke current session token.

## Catalogue, Uploads & Listings
- `GET /api/catalog` — Crop catalogue (with labeled sample mandi references), grading checklists, and platform config.
- `POST /api/uploads` — Authenticated multipart image upload (`file`, max 3 MB, JPEG/PNG/WEBP magic-byte verified).
- `GET /api/uploads/:filename` — Safe binary image serving with `nosniff`.
- `POST /api/ai-grade-demo` — Authenticated DEMO heuristic quality grading evaluation.
- `GET /api/listings` — Active listings (supports `cropId`, `district`, `grade`, `maxPrice`, `minQty`, `q`, `scope`).
- `POST /api/listings` — Farmer creates listing (`pending_review`).
- `PATCH /api/listings/:id/moderate` — Admin approves, pauses, or rejects listing.

## Offers, Orders & Workflow Transitions
- `GET /api/offers`, `POST /api/offers`, `PATCH /api/offers/:id` — Buyer offer and Farmer counter-offer negotiation.
- `GET /api/orders`, `GET /api/orders/:id` — Role-scoped order listing and detail (IDOR-protected).
- `POST /api/orders` — Buyer creates order with `idempotencyKey` and atomic stock deduction.
- `POST /api/orders/:id/pay-sandbox` — Idempotent sandbox payment capture (`PAYMENT_PENDING -> AWAITING_FARMER_CONFIRMATION`).
- `POST /api/orders/:id/farmer-decision` — Farmer confirms or rejects order.
- `POST /api/orders/:id/cancel` — Buyer cancels order before pickup.
- `POST /api/orders/:id/agent-verify` — Field Agent/Admin records weight & grade (auto-flags `WEIGHT_MISMATCH` if outside tolerance).
- `POST /api/orders/:id/logistics` — Admin `assign_pickup`; Driver `confirm_pickup`, `mark_in_transit`, `confirm_delivery` (starts 6h/24h inspection window).
- `POST /api/orders/:id/buyer-decision` — Buyer accepts delivery (`COMPLETED` + `RELEASED_DEMO`) or opens dispute (`DISPUTE_OPEN` + `PAUSED_DISPUTE`).
- `POST /api/disputes/:id/resolve` — Admin resolves open dispute (`release_to_farmer` or `refund_to_buyer`).

## Admin Console
- `GET /api/admin/analytics`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/kyc`, `POST /api/admin/catalog`, `PATCH /api/admin/config`, `GET /api/admin/audit-logs`, `GET /api/admin/export-csv`.
