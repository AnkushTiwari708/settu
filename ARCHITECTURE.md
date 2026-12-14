# Settu Architecture

## Stack Overview

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`@custom-variant dark` + semantic CSS variables) + Lucide icons.
- **Backend**: Express 4 running on Node.js 22 (`server.ts` mounts Vite middleware in dev and serves `dist/` in production on port 3000).
- **Database**: Embedded SQLite via Node 22 built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, and parameterized prepared statements (`server/db.ts`).
- **Shared Domain Layer (`src/shared/`)**: Single source of truth for types (`types.ts`), Zod schemas (`validation.ts`), order state machine + pricing + inspection window + payout + RBAC logic (`workflow.ts`), and Hindi/English localization + voice phrase parser (`i18n.ts`).

## Key Architectural Decisions

1. **Shared State Machine & Pricing**: `ALLOWED_ORDER_TRANSITIONS`, `computeOrderPricing`, `getInspectionWindowHours`, and `computePayoutDetails` live in `src/shared/workflow.ts` so UI previews and server-side state transitions stay 100% consistent without duplicate logic.
2. **In-Memory Bearer Sessions**: Auth tokens (`HMAC-SHA256` signed + tracked in SQLite `sessions` table for logout revocation) are kept exclusively in React/JS memory (`src/lib/api.ts`), never written to `localStorage` or `sessionStorage`.
3. **Atomic Stock Deduction & Idempotency**: Order placement runs inside `BEGIN IMMEDIATE` SQLite transactions checking `available_kg` and deduplicating repeated submissions via `idempotency_key`.
4. **Strict Role-Scoped Queries**: Every `/api/orders` query filters rows by caller role (`farmer_id`, `buyer_id`, `field_agent`, `driver`, or `admin`) on the server to prevent horizontal or vertical privilege escalation.
