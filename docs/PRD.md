# Product Requirement Document (PRD): Stumpr — Offline-First Cricket Scoring Ecosystem

## 1. Product Vision & Overview

**Stumpr** is an offline-first, multi-platform cricket scoring and organization management platform built for local leagues, indoor cricket venues, clubs, and tournament organizers. It allows authorized scorers to create matches, manage rosters, and record ball-by-ball deliveries with zero network latency—even in areas with zero cellular or Wi-Fi connectivity—while automatically syncing live scorecards to spectators and cloud backups once online.

### Problem Statement

Local and indoor cricket matches frequently occur in venues or grounds with unreliable or nonexistent internet connectivity. Traditional cloud-only scoring apps fail when offline, risking lost match data, delayed scoring, and broken scorecards. Conversely, purely local spreadsheets or standalone apps lack live spectator sharing, multi-device continuity, and centralized organization management.

### Solution

A local-first architecture powered by local SQLite databases on every client device, synchronized bidirectionally with a central PostgreSQL database via PowerSync. Scorers work locally at 0ms latency, while spectators receive real-time WebSocket updates without overloading the application server.

---

## 2. Target Platforms

1. **Web (Progressive Web App / PWA):** Browser-based SPA built with React and TanStack Router, using Vite PWA service workers and WASM/OPFS SQLite for full offline boot and usage.
2. **Desktop (Tauri v2):** Lightweight cross-platform desktop application (`~10–15 MB` footprint) sharing the Web React frontend codebase, using Tauri v2 and OS-level secure storage.
3. **Mobile (React Native / Bare Expo):** Native iOS and Android application using native SQLite (`op-sqlite`) and hardware-backed secure storage (`expo-secure-store`).

---

## 3. User Roles & Permissions

- **Organization Owner / Admin (`admin`):**
  - Creates and manages cricket organizations, tournaments, teams, and player rosters.
  - Invites and manages organization members and assigns scorer permissions.
  - Manages Polar billing subscriptions for the organization.
  - Full create/update/delete access to matches, innings, balls, and media uploads.
- **Scorer (`scorer` / authorized `member`):**
  - Initiates matches, configures toss/playing XIs, and records ball-by-ball scoring events offline or online.
  - Uploads player and team photos (queued locally when offline).
- **Spectator (Public / Unauthenticated or Read-Only Viewer):**
  - Views live match scorecards, ball-by-ball commentary/logs, batting/bowling figures, and tournament standings in real time via Web/PWA.

---

## 4. Core Functional Requirements

### 4.1 Offline-First Match & Ball-by-Ball Scoring

- **Zero-Latency Local Writes:** Every ball bowled (runs, extras, wickets, batsman/bowler changes, innings transitions) writes immediately to local SQLite.
- **Cricket Scoring Domain Rules:**
  - Track runs off the bat, extras (wides, no-balls, byes, leg-byes, penalty runs), legal vs. illegal deliveries, over progression, strike rotation, fall of wickets, and dismissal types.
  - Support customizable match formats (e.g., standard overs, indoor cricket rules/dimensions, custom players per side).
  - Calculate live batting summaries (Runs, Balls, 4s, 6s, Strike Rate, Not Out `*`) and bowling figures (Overs, Maidens, Runs, Wickets, Economy).
  - Support Player of the Match selection and match result calculation (e.g., "Gladiators won by 4 wickets").

### 4.2 Offline Authentication & Tamper-Resistant Role Verification

- **Online Login, Offline Trust:** Users authenticate via Better-Auth while online. The server issues a cryptographically signed Ed25519 offline badge (JWT) containing `userId`, `orgId`, `role`, and expiration timestamp (e.g., 30 days).
- **Cryptographic Client Verification:** Client apps embed the server's Ed25519 public key and verify the stored badge locally via `jose.jwtVerify()` without network access, preventing DevTools/storage tampering with user roles.
- **Server-Side Authority:** Upon reconnection, the server ignores client role claims and re-validates session tokens, organization membership, roles, and active Polar subscriptions against PostgreSQL before committing synced writes.

### 4.3 Multi-Device Scoring & Conflict Resolution

- **Multiple Logins Allowed:** Admins can stay logged into the same account across both Mobile and Desktop devices.
- **Deterministic Ball Primary Keys:** Deliveries use deterministic composite IDs (`${matchId}_inn${innings}_ov${overNumber}_b${ballNumber}`) rather than random UUIDs, making duplicate ball rows mathematically impossible.
- **Device Lock Warnings & Upsert Resolution:** Tracks `active_scorer_device_id` on matches to warn if another device is actively scoring offline; server upload handlers perform timestamp-based `ON CONFLICT DO UPDATE` upserts so the latest state wins cleanly.

### 4.4 Offline Media Uploads (Player & Team Photos)

- **Decoupled Storage:** Binary images are never stored in SQLite/PostgreSQL or synced over PowerSync.
- **Local-First Preview & Queue:** Photos selected offline are saved to local persistent disk (`expo-file-system`, Tauri `appDataDir`, or PWA IndexedDB) and rendered immediately via `localImageUri` with `uploadStatus = 'pending'`.
- **Direct-to-R2 Presigned Uploads:** When online, a background worker fetches a presigned `PUT` URL from the server via oRPC and uploads directly to Cloudflare R2.

### 4.5 Organization & Subscription Management

- **Multi-Tenant Organizations:** Powered by Better-Auth's `organization` plugin; users can belong to multiple clubs/leagues and switch active organizations.
- **Billing Integration:** Powered by Polar (`@better-auth/polar` / Polar webhooks) to gate premium organization features (e.g., unlimited tournaments, multi-scorer orgs) while respecting cached offline entitlements.

---

## 5. Non-Functional Requirements

- **Offline Resilience:** App shell and SQLite database must boot and function 100% offline across PWA, Tauri Desktop, and Expo Mobile.
- **Scalability:** Spectator traffic (99% reads) must scale via PowerSync WebSockets and Cloudflare R2 CDN without hitting the Bun API server.
- **End-to-End Type Safety:** Strict TypeScript 6 across the entire monorepo with zero manual REST/Axios boilerplate.
