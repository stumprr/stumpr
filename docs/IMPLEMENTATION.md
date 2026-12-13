# Implementation Plan: Stumpr

Execute the build in strict sequential phases so each layer is verified before adding offline sync and multi-platform packaging.

---

## Phase 1: Monorepo Scaffolding & Local Infrastructure

1. **Initialize Turborepo with Better-T-Stack:**
   - Scaffold the monorepo with `bun`, `tanstack-router`, `native-bare` (Expo), `orpc`, `better-auth`, `polar`, `postgres`, `drizzle`, `pwa`, and `turborepo`.
   - Pin TypeScript to `6.x` across workspace packages; configure `"types": ["bun"]` in `apps/server/tsconfig.json`.
   - Configure Tauri v2 inside `apps/web` (`src-tauri/`) so `apps/web` builds both as a Cloudflare Pages PWA and a Tauri Desktop app.
2. **Local Docker PostgreSQL Setup:**
   - Configure `docker-compose.yml` running `postgres:16-alpine` with `command: ["postgres", "-c", "wal_level=logical"]` on port `5432`.
3. **Create `packages/sync`:**
   - Initialize workspace package `@repo/sync` to house shared client SQLite Drizzle schemas, PowerSync schema definitions, and offline crypto helpers.

---

## Phase 2: Database Schemas (`packages/db` & `packages/sync`)

1. **Server PostgreSQL Schema (`packages/db`):**
   - Generate Better-Auth core + `organization` tables.
   - Define `tournaments`, `teams`, `players`, `matches`, `innings`, and `balls` (using deterministic composite primary keys `${matchId}_inn${innings}_ov${overNumber}_b${ballNumber}`).
   - Run `bun drizzle-kit push` against local Docker Postgres and verify tables.
2. **Client SQLite Schema (`packages/sync`):**
   - Mirror `tournaments`, `teams`, `players`, `matches`, `innings`, and `balls` for PowerSync SQLite, adding client-only local columns (`local_image_uri`, `upload_status`).

---

## Phase 3: Authentication, Offline Badges & Polar Billing

1. **Server Auth Setup (`packages/auth` & `apps/server`):**
   - Configure Better-Auth with Drizzle PG adapter, `organization()`, `polar()`, and `expo()` plugins.
   - Generate an Ed25519 keypair; store `SERVER_PRIVATE_KEY` in `apps/server/.env` and export `APP_PUBLIC_KEY` in `packages/sync`.
   - Create oRPC procedure `auth.getOfflineBadge` that verifies the active Better-Auth session and returns an `EdDSA`-signed JWT (`userId`, `orgId`, `role`, `exp`).
2. **Client Auth Clients (`apps/web` & `apps/mobile`):**
   - Configure `better-auth/react` in `apps/web` (with IndexedDB/Stronghold persistence) and `apps/mobile` (with `expoClient` + `expo-secure-store`).
   - Implement `verifyOfflineRole()` in `packages/sync` using `jose.jwtVerify()` so UI permissions work offline.

---

## Phase 4: oRPC API Routes & Media Upload Pipeline

1. **oRPC Contracts (`@stumpr/api`) & Express Handlers (`apps/server`):**
   - Define procedure contracts and typed errors (`UNAUTHORIZED`, `FORBIDDEN`, `SUBSCRIPTION_REQUIRED`, `NOT_FOUND`) inside `packages/api` (`@stumpr/api`).
   - Implement `protectedProcedure` and `orgAdminProcedure` middlewares in `apps/server` checking Better-Auth session + Postgres organization role, and mount the oRPC Express handler onto `apps/server`.
2. **PowerSync Token & Upload Procedures:**
   - `sync.getToken`: Issues a short-lived PowerSync JWT scoped to the user's `orgId`.
   - `sync.uploadBatch`: Receives PowerSync CRUD batches, validates user role in Postgres, and executes `ON CONFLICT DO UPDATE` upserts (with timestamp checks on `balls`).
3. **Cloudflare R2 Presigned Media Endpoint:**
   - `media.getPresignedUploadUrl`: Generates R2 `PUT` presigned URLs for `teams/` and `players/` object keys.

---

## Phase 5: PowerSync Cloud & Client Database Integration

1. **PowerSync Cloud Configuration:**
   - Connect PowerSync Cloud to PostgreSQL (via direct port `5432` logical replication slot).
   - Write `powersync.yaml` sync rules partitioning data by `org_id` for authenticated members and allowing public read buckets for live match scorecards.
2. **Wire Client Adapters (`packages/sync`):**
   - Configure `@powersync/web` (OPFS/WASM SQLite) in `apps/web` (shared by PWA & Tauri).
   - Configure `@powersync/react-native` (`op-sqlite`) in `apps/mobile`.
   - Build the background media sync worker in `packages/sync` to flush `upload_status = 'pending'` photos to R2 when online.

---

## Phase 6: Cricket Scoring Engine & UI Implementation

1. **Deterministic Scoring State Engine (`packages/sync`):**
   - Implement pure TypeScript cricket scoring functions: ball key generation, over/ball increment logic (handling wides/no-balls), strike rotation, wicket handling, and live batting/bowling aggregation queries.
2. **Build Shared UI & Screens (`packages/ui`, `apps/web`, `apps/mobile`):**
   - Build Auth/Org switcher screens, Team & Player roster managers (with offline image picker), 3-step Match Setup Wizard, Live Scoring Keypad Console (with device-lock warning banner), and Broadcast-style Match Scorecard & Spectator View.

---

## Phase 7: Offline Hardening & Production Deployment

1. **Offline Verification Tests:**
   - Test airplane-mode boot on PWA (Vite service worker cache), Tauri Desktop, and Expo Mobile.
   - Test multi-device concurrent offline scoring between Mobile and Desktop to verify deterministic key deduplication and timestamp conflict resolution.
   - Test offline photo capture and automatic background R2 upload upon reconnection.
2. **Production Rollout:**
   - Provision **PlanetScale Postgres** (enable logical replication) and **Cloudflare R2** bucket + custom CDN domain.
   - Build and deploy `apps/server` Docker image to cloud host.
   - Deploy `apps/web` SPA to **Cloudflare Pages** and package desktop/mobile binaries via Tauri v2 and Expo EAS.
