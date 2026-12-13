# Design & User Flow Document: Stumpr

## 1. Design Philosophy & Visual Direction

- **Broadcast-Inspired Clarity:** Scorecards should look clean, high-contrast, and legible outdoors in bright sunlight—modeled after broadcast TV summary graphics (clear team headers, batting summary card, bowling figures card, match status pill, and Player of the Match footer).
- **One-Handed Field Ergonomics (Mobile):** Scoring buttons (0, 1, 2, 3, 4, 6, Wicket, Wide, No-Ball, Undo) must be large, thumb-accessible, and provide instant visual feedback (<16ms) backed by local SQLite.
- **Sync & Device Status Transparency:** Clear, non-intrusive indicators showing sync state (`Synced`, `Offline — Queued (14 balls)`, `Syncing...`) and active scoring device ownership.

---

## 2. Screen Inventory & Navigation Map

### 2.1 Authentication & Onboarding Screens

1. **Splash / Boot Screen:**
   - Initializes local SQLite database (`packages/sync`) and checks persistent storage for a cached offline session badge.
   - **Offline Branch:** If a valid, unexpired Ed25519-signed badge exists, bypasses network checks and routes straight to the Organization Dashboard.
   - **Unauthenticated / Expired Branch:** Routes to Sign In (requires internet).
2. **Sign In / Sign Up Screen:**
   - Email/password and OAuth login via Better-Auth (`expoClient` deep linking on mobile).
   - On success: fetches user organizations, stores the signed offline badge in hardware/OS storage, and initiates PowerSync connection.
3. **Organization Switcher / Create Organization Screen:**
   - Lists all organizations the user has joined (with role badges: `Admin` / `Scorer` and Polar plan tier).
   - Allows creating a new club/league or switching the active workspace.

### 2.2 Main Hub & Management Screens

4. **Dashboard (Matches & Tournaments Hub):**
   - **Tabs:** `Live`, `Upcoming`, `Completed`.
   - **Sync Status Pill:** Top bar indicator showing network/PowerSync status and pending media upload count.
   - **Primary CTA (Admins):** `+ New Match` / `+ New Tournament`.
5. **Teams & Players Directory:**
   - Grid/list of teams with team logos (`localImageUri ?? CDN URL`).
   - **Team Detail / Roster Screen:** Lists players with avatars, batting/bowling styles, and quick `+ Add Player` modal (supports offline photo capture/selection).
6. **Organization Settings & Billing Screen (Admin Only):**
   - Manage organization members, invite scorers, view/upgrade Polar subscription tier (triggers oRPC checkout mutation when online).

### 2.3 Match Setup & Live Scoring Flow

7. **Match Setup Wizard (3 Steps):**
   - **Step 1 — Match Details:** Select Team A & Team B, venue, overs per innings, ball type, and tournament (optional).
   - **Step 2 — Toss & Playing XI:** Record toss winner, toss decision (Bat/Bowl), and select playing squad from each roster.
   - **Step 3 — Opening Players:** Select Striker, Non-Striker, and Opening Bowler $\rightarrow$ transitions match status to `LIVE`.
8. **Live Scoring Console (Scorer / Admin View):**
   - **Top Header:** Match title, current score (`55-2`), overs (`5.0`), CRR / RRR, and target equation.
   - **Active Players Strip:** Striker (`*`), Non-Striker, and Current Bowler live stats.
   - **Current Over Timeline:** Visual pills for each delivery in the current over (`1`, `0`, `4`, `WD`, `W`, `6`).
   - **Scoring Keypad:**
     - Run buttons: `0`, `1`, `2`, `3`, `4`, `6` (plus `5`/`7` overflow).
     - Extras toggles/modals: `Wide`, `No Ball`, `Bye`, `Leg Bye`.
     - `Wicket` button $\rightarrow$ opens **Dismissal Modal** (Bowled, Caught, Run Out, LBW, Stumped, Fielder select, Next Batsman select).
     - `Undo Last Ball` button (deletes/reverts the latest deterministic ball record in local SQLite).
   - **Device Lock Banner:** If `active_scorer_device_id !== localDeviceId`, displays warning banner with a `"Take Over Scoring"` confirmation action.

### 2.4 Spectator & Post-Match Screens

9. **Live Match Scorecard (Spectator & Summary View):**
   - Mirrors broadcast match summary layout:
     - Top match pill (e.g., `MATCH 01`).
     - Side-by-side or tabbed **Innings Batting Cards** (Batter name, runs, balls faced, not-out `*` indicator).
     - **Bowling Figures Cards** (Bowler name, wickets-runs `1-18`, overs `1.0`).
     - **Match Result Banner** (e.g., `GLADIATORS WON BY 4 WICKETS`).
     - **Player of the Match Badge** at bottom left (e.g., `AHAD` with avatar).
   - **Sub-tabs:** `Summary`, `Full Scorecard`, `Ball-by-Ball`, `Squads`.

---

## 3. End-to-End User Flows

### Flow A: Offline Field Scoring & Reconnection

```text
[Open App at Ground (Offline)]
       │
       ▼
[Verify Ed25519 Offline Badge] ──(Valid)──► [Load Local SQLite Matches]
                                                    │
                                                    ▼
                                          [Create/Open Match & Score]
                                                    │
                                     (Every ball writes to local SQLite
                                      with key: match_inn_ov_ball)
                                                    │
                                                    ▼
[Internet Reconnects] ──► [PowerSync Flushes Upload Queue via oRPC]
                                                    │
                                                    ▼
                          [Server Verifies Session & Upserts Postgres]
                                                    │
                                                    ▼
                          [PowerSync Broadcasts to All Spectators]
```

### Flow B: Offline Player Photo Upload

```text
[Admin Adds Player Photo Offline]
       │
       ▼
[Copy Image to Local Persistent Storage] ──► [Save localImageUri + status='pending' in SQLite]
                                                    │
                                                    ▼
                                        [UI Renders Photo Immediately]
                                                    │
[Internet Reconnects] ──► [Background Worker Requests Presigned R2 URL via oRPC]
                                                    │
                                                    ▼
                          [Direct HTTP PUT to Cloudflare R2] ──► [Mark status='uploaded']
```
