# Settu Deployment Guide

## Environment Variables

Configure via `.env` (or platform Secrets manager; never commit `.env`):

- `APP_URL`: Public service URL.
- `SETTU_DB_PATH`: Path to persistent SQLite database file (default `data/settu.db`).
- `SESSION_SECRET` (optional in dev; recommended in production): At least 16 random characters used for HMAC-SHA256 session token signing.

## Build & Run Production Server

```bash
npm install
npm run lint
npm test
npm run build
NODE_ENV=production npm start
```

The Express server (`server.ts`) serves static built assets from `dist/` and REST endpoints under `/api/*` on port `3000` (or `process.env.PORT`).

## Pre-Deployment Checklist

1. Replace demo accounts and passwords before exposing to external users.
2. Configure a strong `SESSION_SECRET` environment variable.
3. Attach persistent volume storage for `data/` and `uploads/` if deploying to container platforms.
