# Technical Requirement Document (TRD): Stumpr

## 1. Monorepo & Toolchain Architecture

- **Monorepo Manager:** Turborepo (`turbo`)
- **Runtime & Package Manager:** Bun (`bun`)
- **Language:** TypeScript 6.x (staying on TS 6 until TS 7.1 stabilizes programmatic compiler APIs for ESLint/Vite/Expo compatibility). Note: explicitly set `"types": ["bun"]` in `apps/server/tsconfig.json`.
- **Linting & Formatting:** Oxlint + Ultracite + Lefthook git hooks.

### Repository Directory Structure

```text
stumpr/
├── apps/
│   ├── server/               # Bun runtime + Express + oRPC handler implementations + Polar webhooks
│   ├── web/                  # React + TanStack Router + Vite PWA + Tauri v2 Desktop shell
│   └── mobile/               # React Native (Bare Expo) + Expo Router / Navigation
│
└── packages/
    ├── api/                  # Shared oRPC contracts, Zod schemas & router types (@stumpr/api)
    ├── auth/                 # Server-only Better-Auth instance, Polar plugin, Expo plugin, Ed25519 signer (@stumpr/auth)
    ├── db/                   # Server-only PostgreSQL Drizzle schema, client, and migrations (@stumpr/db)
    ├── sync/                 # Client-shared SQLite Drizzle schema, PowerSync connectors, offline auth verifier (@stumpr/sync)
    └── ui/                   # Shared UI components, Tailwind theme, and scorecard primitives (@stumpr/ui)
```

---

## 2. Backend & Infrastructure Stack

- **Server Runtime & Framework:** Bun runtime executing **Express** (`express`), mounting Better-Auth (`/api/auth/*`) and oRPC handlers (`/rpc` and `/api-reference`).
- **API Layer (`@stumpr/api` & `apps/server`):** **oRPC** (`@orpc/server`, `@orpc/client`, `@orpc/tanstack-query`, `@orpc/openapi`):
  - **`packages/api` (`@stumpr/api`):** Holds shared oRPC procedure contracts, Zod input/output schemas, and typed errors (`.errors({ ... })`), imported safely by `apps/web`, `apps/mobile`, and `@stumpr/sync` with zero server code leakage.
  - **`apps/server`:** Implements the `@stumpr/api` contracts (`implement(contract)`) using `@stumpr/db` and `@stumpr/auth`, exposing both type-safe RPC calls and OpenAPI/Scalar docs on Express.
- **Primary Database**: PostgreSQL 16+ (Docker for local dev with `wal_level=logical`; PlanetScale Postgres in production with Logical Replication enabled on direct port `5432` for PowerSync and PgBouncer port `6432` for app queries).
- **ORM**: Drizzle ORM (`drizzle-orm` + `drizzle-kit`).
- **Sync Engine**: PowerSync Cloud:
  Reads Postgres Write-Ahead Log (WAL) directly via Logical Replication and streams deltas over WebSockets to client SQLite databases.
  `apps/server` does not handle downstream sync traffic; it only handles lightweight auth, billing, presigned URLs, and upstream batch write validation.
- **Object Storage**: Cloudflare R2 (S3-compatible API via `@aws-sdk/client-s3`, zero egress fees, global CDN).
- **Hosting & Deployment**:
  `apps/server`: Docker container deployed on Railway / Render / Fly.io / VPS.
  `apps/web` (PWA): Static SPA deployed on Cloudflare Pages.
  `apps/web` (Desktop): Packaged via Tauri v2 (`.dmg`, `.exe`, `.AppImage`).
  `apps/mobile`: Built via Expo / EAS (`.apk`, `.ipa`).

---

## 3. Authentication & Security Architecture

### 3.1 Server-Side Auth (`packages/auth`)

- **Better-Auth** configured with Drizzle PostgreSQL adapter and plugins:
- `organization()` — multi-tenant clubs/leagues and member roles (`admin`, `member`).
- `polar()` — subscription checkout, customer portal, and webhook entitlement syncing.
- `expo()` — Bearer token exchange and mobile deep-linking support.

- **Offline Asymmetric Credentialing (`jose`):**
- On login/session refresh, server signs an **Ed25519 (`EdDSA`) JWT** using `SERVER_PRIVATE_KEY` containing `{ sub: userId, orgId, role, exp: '30d' }`.

### 3.2 Client-Side Auth Isolation (`apps/web` & `apps/mobile`)

- Client apps **never** import runtime code from `@repo/auth` or `@repo/db` (only erased TypeScript types via `import type`).
- Each client instantiates its own `createAuthClient` from `better-auth/react`:
- **Web / Tauri:** `organizationClient()`, stores signed offline badge in IndexedDB (or `@tauri-apps/plugin-stronghold` on desktop).
- **Mobile:** `expoClient({ storage: SecureStore })`, stores signed offline badge in `expo-secure-store` (iOS Keychain / Android Keystore).

- **Offline Verification (`packages/sync`):**
- Embeds `APP_PUBLIC_KEY` (Ed25519 SPKI public key).
- Runs `jose.jwtVerify(token, publicKey, { algorithms: ['EdDSA'] })` locally to verify identity and role without network connectivity.

---

## 4. Database Schemas & Conflict Resolution

### 4.1 Core Tables (Mirrored in `packages/db` Postgres & `packages/sync` SQLite)

- `organizations`, `members`, `invitations` (managed by Better-Auth).
- `tournaments` (`id`, `org_id`, `name`, `format`, `start_date`, `status`).
- `teams` (`id`, `org_id`, `name`, `short_name`, `image_key`, `local_image_uri`, `upload_status`).
- `players` (`id`, `org_id`, `team_id`, `name`, `role`, `image_key`, `local_image_uri`, `upload_status`).
- `matches` (`id`, `org_id`, `tournament_id`, `team_a_id`, `team_b_id`, `overs`, `status`, `toss_winner_id`, `toss_decision`, `result_text`, `potm_player_id`, `active_scorer_device_id`, `session_version`, `updated_at`).
- `innings` (`id`, `match_id`, `innings_number`, `batting_team_id`, `bowling_team_id`, `total_runs`, `wickets`, `legal_balls`, `extras`).
- `balls` (Deterministic Primary Key):
- `id`: `text` primary key formatted as `${matchId}_inn${innings}_ov${overNumber}_b${ballNumber}`
- `match_id`, `innings_number`, `over_number`, `ball_number`
- `striker_id`, `non_striker_id`, `bowler_id`
- `runs_bat`, `runs_extras`, `extra_type` (`wide` | `noball` | `bye` | `legbye` | `null`)
- `is_legal_delivery`, `is_wicket`, `wicket_type`, `dismissed_player_id`, `fielder_id`
- `device_id`, `updated_at`

### 4.2 PowerSync Upload Connector & Upsert Logic

- Client PowerSync connector batches local CRUD operations and calls `orpc.sync.uploadBatch`.
- Server middleware verifies the Better-Auth session token, organization membership, `admin`/`scorer` role, and Polar entitlement.
- Ball mutations execute deterministic timestamp-guarded upserts:

```sql
INSERT INTO balls (...) VALUES (...)
ON CONFLICT (id) DO UPDATE SET
  runs_bat = EXCLUDED.runs_bat,
  runs_extras = EXCLUDED.runs_extras,
  is_wicket = EXCLUDED.is_wicket,
  device_id = EXCLUDED.device_id,
  updated_at = EXCLUDED.updated_at
WHERE EXCLUDED.updated_at > balls.updated_at;

```

---

## 5. Offline Media Pipeline

1. **Local Save:** Client copies picked image to persistent storage (`FileSystem.documentDirectory` on Expo, `appDataDir` on Tauri, IndexedDB Blob on Web) and updates `local_image_uri` and `upload_status = 'pending'`.
2. **Background Upload Worker:** When `navigator.onLine` / NetInfo triggers online state, queries `WHERE upload_status = 'pending'`.
3. **Presigned URL:** Calls `orpc.media.getPresignedUploadUrl({ key, contentType })`. Server verifies admin/scorer permission and returns an R2 presigned `PUT` URL.
4. **Direct Upload:** Client `PUT`s binary file directly to Cloudflare R2 and sets `upload_status = 'uploaded'` in SQLite.
