# Settu — Direct Farm-to-Buyer Marketplace (Prototype)

Settu is a multi-role direct agritech marketplace prototype connecting Indore & Malwa farmers, verified buyers, field quality agents, pickup drivers, and operations administrators across a unified full-stack web application.

## Connected Interfaces

1. **Farmer Application (Hindi-first + English toggle, mobile-optimized)**: Voice produce listing demo, crop selection with labeled sample mandi references, photo upload with preview, clearly labeled DEMO quality rubric check, incoming order confirmation/rejection, weighment/pickup details, and earnings/payout tracking.
2. **Buyer Marketplace (English-first)**: Search and multi-criteria filtering (crop, district, grade, max price, min quantity), listing details, verified farmer profiles, offer & counter-offer negotiation, Delivery vs Self-Pickup selection, itemized price breakdown, Payment Sandbox demo, order timeline tracking, inspection window (`6h` perishable / `24h` grain & pulse), delivery acceptance, ratings, and dispute submission.
3. **Admin & Operations Console**: Analytics dashboard, orders-by-state visualization, CSV export, KYC approval, listing moderation, Field Agent weight & grade verification, Driver & vehicle assignment, pickup & delivery proofs, dispute review & resolution (release payout vs refund buyer), crop catalogue & grading checklists, platform config, and audit logs.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

## Scripts

- `npm run dev` — Run Express + Vite development server on port 3000
- `npm run build` — Build frontend bundle into `dist/`
- `npm start` — Start production Express server (`node server.ts`)
- `npm run lint` — TypeScript strict type-checking (`tsc --noEmit`)
- `npm test` — Execute Unit, Integration, Security, and E2E test suites (`vitest run`)

## Demo Prototype Accounts

All seeded demo accounts use password `SettuDemo@2026` (verified server-side with `scrypt` hashing; quick-fill buttons are available in the Sign In modal):

| Role | Name | Email | Phone |
| --- | --- | --- | --- |
| Farmer (HI) | Ramesh Patidar | `ramesh.farmer@settu.demo` | `9826011111` |
| Farmer (HI) | Sunita Choudhary | `sunita.farmer@settu.demo` | `9826022222` |
| Buyer (EN) | Vikram Agarwal | `vikram.buyer@settu.demo` | `9826033333` |
| Buyer (Pending KYC) | Neha Joshi | `neha.buyer@settu.demo` | `9826044444` |
| Field Agent | Mahesh Verma | `mahesh.agent@settu.demo` | `9826055555` |
| Driver | Suresh Yadav | `suresh.driver@settu.demo` | `9826066666` |
| Operations Admin | Ananya Sharma | `admin@settu.demo` | `9826077777` |

## Prototype Disclosures

- AI quality grading is a **DEMO heuristic checklist simulation**, not a trained ML vision model.
- Payment checkout and farmer payouts are **sandbox simulations**; the application does not hold escrow funds, store card/UPI PINs, or execute real UPI/bank transfers.
- Reference mandi prices are **sample values** explicitly labeled with source and date.
