# Hostel Ledger

**Hostel Ledger** is an offline-first Progressive Web App (PWA) for tracking shared hostel or mess meals, member deposits, kitchen expenses, and cash withdrawals. It automatically computes the meal rate, each member's net paid amount and remaining balance, and total cash in hand.

## Features

- **Overview & Member Statement**: Live meal rate (`total expense / total meals`), member balances (`net paid - meal cost`), `Balance in hand` with **Previous → Current** comparison and signed delta, shared pool (`Extra`), and an interactive daily cash flow chart with per-day balance readout.
- **Daily Log**: Read-only daily ledger table showing closing balance and daily cash delta per row, day filters (`All`, `Active`), and a full-day `Record entry` dialog featuring meal steppers, copy-yesterday shortcut, itemized cash withdrawals, and a live `Previous → Projected` Balance in hand preview.
- **Members Management**: Add, rename, or remove members (the starter `Demo User` placeholder is automatically removed once real members are added and it holds no entries).
- **Period Flexibility**: Navigate month-to-month or pick any custom period start date.
- **Offline-First Storage**: Primary persistence in IndexedDB (`hostel-ledger-db`) with automatic `localStorage` fallback and cross-tab `BroadcastChannel` synchronization.
- **Cloud Sync (Optional — Supabase)**:
  - Multi-device sync via Supabase REST, RPC (`save_days`), and Realtime WebSockets.
  - Three-way field-level merge so concurrent edits on different fields combine automatically, prompting only when the exact same figure clashes.
  - Automatic background sync when connectivity returns, including Service Worker Background Sync (`hl-cloud-sync`) in supported browsers so offline edits upload even after the app is closed.
- **Activity History & Push Alerts (Optional)**: Filterable activity timeline (`History`) by category (`Entries`, `Members`, `Sync & alerts`) or person, plus optional Web Push notifications when hostel mates sync updates.
- **Backups, Imports & Sharing**: Export/import `.json` backups, import/export `.xlsx`/`.csv` spreadsheets, generate printable PDF statements, and copy or share formatted summaries to WhatsApp or Messenger.
- **Themes & Silent Background PWA Updates**: System / light / dark themes, responsive desktop and mobile layouts, offline caching, and silent service worker updates (`sw.js` + `hl-app-update` Background Sync / Periodic Background Sync) without update popups.

## Project Structure

```text
.
├── hostel-ledger-pwa/        # Static PWA assets served in production
│   ├── index.html            # App shell, dialogs, and meta tags
│   ├── styles.css            # Responsive design system and print styles
│   ├── app.js                # Core ledger state, calculations, UI rendering
│   ├── storage.js            # IndexedDB + localStorage + BroadcastChannel layer
│   ├── cloud.js              # Foreground Supabase sync, Realtime, retry & lock orchestration
│   ├── cloud-bg.js           # Service Worker background sync engine
│   ├── push.js               # Web Push subscription and sync broadcast client
│   ├── pwa.js                # Install prompt and silent background update lifecycle
│   ├── sw.js                 # Service worker (caching, push notifications, background sync & updates)
│   ├── theme.js              # Theme initialization (system / light / dark)
│   ├── xlsx-io.js            # Spreadsheet (.xlsx / .csv) import & export
│   ├── pdf-export.js         # Printable PDF statement generator
│   ├── history-utils.js      # History category & person filtering helpers
│   ├── balance-utils.js      # Previous balance snapshot & live entry projection helpers
│   └── manifest.webmanifest  # Web App Manifest
├── scripts/
│   ├── stamp-sw.mjs          # Stamps sw.js VERSION with SHA-256 content hash of shell assets
│   ├── cloud-bg.test.mjs     # Unit tests for background sync engine
│   ├── history-utils.test.mjs # Unit tests for history filtering helpers
│   └── balance-utils.test.mjs # Unit tests for previous balance tracking & previews
├── server.js                 # Express server serving static assets & dynamic sw.js stamping
└── package.json
```

## Getting Started

### Prerequisites

- Node.js 20+ (with `npm`)

### Run Locally

```bash
npm install
npm run dev
```

The app runs at `http://localhost:3000`.

### Build, Lint & Test

```bash
# Run unit tests (background sync, history filtering, balance tracking)
node --test scripts/cloud-bg.test.mjs scripts/history-utils.test.mjs scripts/balance-utils.test.mjs

# Stamp service worker asset hash and syntax-check all JS files
npm run build

# Syntax-check all JS files
npm run lint
```

## Deployment

- **Static / Edge Hosting (e.g., Cloudflare Workers / Pages)**: Run `npm run build` before deploying `hostel-ledger-pwa/` so `sw.js` carries the latest content-hashed `VERSION`.
- **Node Server**: Run `npm run build && npm start`.
