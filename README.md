# Evenly — split bills, synced across your phones

A mobile-first Progressive Web App for sharing expenses with a small group (built for 3 people),
installable on iPhone from Safari and synced through a free Supabase database.
All the "Pro" features are on: itemized receipts with OCR, multi-currency, charts, search,
default splits, recurring expenses, and CSV/JSON export.

> Evenly is an independent project. It is not affiliated with or endorsed by Splitwise.

---

## Features

| Area | What you get |
|---|---|
| Groups | Trip / Home / Couple / Other, members with colors and emoji avatars, archive, per-group and overall balances |
| Expenses | One or **several payers**; split **equally, by exact amounts, percentages, shares, or itemized receipt** (per-item people, tax & tip spread proportionally) |
| Default splits | Save a split per group (e.g. rent by room size); every new expense in that group starts from it |
| Receipt OCR | Photo → line items, tax, tip, total with `tesseract.js`, **on the phone** (the image never leaves the device) |
| Currencies | 25 currencies; live rates cached for 12 h; manual rate override; the rate is stored with each expense |
| Recurring | Weekly, every 2 weeks, monthly, yearly; copies are created automatically on the due date (no duplicates across devices) |
| Settling up | Min-cash-flow **debt simplification** toggle per group; full or partial payments in one tap |
| Zelle alerts | An iPhone Shortcut forwards bank texts ("Sam sent you $25 with Zelle"); Evenly matches the sender and suggests the payment for you to confirm ([setup](SETUP.md#7-zelle-text-alerts-optional-iphone)) |
| Insights | Category breakdown, your share vs group total per month, who paid vs who spent; search & filters by text, group, category, payer, dates, amount |
| Data | CSV per group or for everything, full JSON backup/restore |
| Sync | Optimistic UI, offline queue with retry/rollback, realtime updates, refresh on app foreground, local cache |
| iOS | Standalone display, safe areas, no double-tap zoom, no rubber-band on the app shell, 16 px inputs (no zoom-on-focus) |

---

## Getting started

**Full step-by-step instructions (every click, plus troubleshooting): [SETUP.md](SETUP.md).**

The short version:

1. **Supabase:** create a free project, run [`schema.sql`](schema.sql) in the SQL Editor, create the three accounts under
   **Authentication → Users → Add user** (no emails needed), and (recommended) put your three emails in `app_allowlist`.
2. **GitHub:** add the repository secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, set
   **Settings → Pages → Source** to **GitHub Actions**, and push to `main`. The included
   [workflow](.github/workflows/deploy.yml) tests, builds and publishes the app to `https://<you>.github.io/<repo>/`.
3. **Supabase again:** set **Authentication → URL Configuration → Site URL** to that address.
4. **iPhones:** open the address in Safari → **Share → Add to Home Screen**, then sign in with your email and password.
5. **People:** one person creates a group and adds the others by email (they join automatically when they sign in),
   or shares the group’s invite code.

Run locally (Node.js 20+):

```bash
npm install
cp .env.example .env.local   # paste your Supabase URL and anon key, or leave empty for local-only mode
npm run dev                  # http://localhost:5173
npm test
```

---

## Sample data & resetting

- **Account → Load sample data** opens an isolated **demo sandbox** (stored only on that device, never sent to Supabase)
  with three groups covering every split type, multi-currency, a recurring rent and a receipt. **Exit demo** returns to
  your real data; **Reset demo** restores the samples.
- **Account → Clear local cache & re-sync** wipes this device’s cached copy and re-downloads (nothing online is deleted).
- To start clean online: archive old groups, or delete them permanently from the group’s settings (creator only).

---

## How sync works

```
 tap "Save"
     │
     ▼
 op added to outbox ──► UI updates instantly (state = server snapshot + pending ops)
     │                      │
     ▼                      ▼
 sent to Supabase      cached in localStorage (survives restarts and lost signal)
     │
     ├─ ok ────────────► refetch → snapshot replaces the op (others get it via Realtime)
     ├─ no signal ─────► stays queued, retried on reconnect / foreground / every 20 s
     └─ rejected ──────► marked failed → toast + Account › Sync: Retry or Discard (rollback)
```

- Each op has a client-generated id, so retries are idempotent; `save_expense` writes the expense, payers, splits and
  receipt lines in **one transaction** and checks that paid and owed amounts both equal the total.
- Concurrent edits to the same expense: last write wins (fine for three people).
- Recurring copies get deterministic ids (`hash(template id + date)`), so two phones generating “March rent” at the same
  time produce one expense.
- Every expense stores its exchange rate, so all phones compute identical balances forever.

### Swapping the backend

All database access goes through [`src/services/db`](src/services/db/index.js). A backend is an object with
`init / fetchAll / execute(op) / subscribe / auth…` methods; `localService.js` (localStorage) and `supabaseService.js`
are the two implementations. Write another one (Firebase, PocketBase, your API) and return it from `getMainService()`.

---

## Project structure

```
schema.sql                 Supabase tables, RLS, RPCs, realtime
index.html                 iOS/PWA meta tags
public/manifest.json       PWA manifest     public/sw.js   service worker
public/icons/*             app icons (regenerate with `npm run icons`)
src/
  lib/                     pure logic: money, splits, balances & simplification, currency, recurring,
                           receipt parser, CSV/JSON export, state ops, selectors, sample data
  services/db/             database abstraction (Supabase + localStorage)
  store/                   StoreProvider (sync engine), UIProvider (sheets, dialogs, toasts)
  components/              groups, expenses (form, split editors, OCR), settle, friends, activity (feed,
                           search, charts), account, auth, layout, ui
tests/logic.test.js        unit tests (node --test)
```

---

## Free-tier notes

- Supabase pauses free projects after about a week with **no activity**; open the dashboard and click **Restore** if that happens. Normal daily use keeps it awake.
- Supabase’s built-in email sender is heavily rate-limited (a few emails per hour). Sessions last a long time, so this rarely matters; if it does, use password sign-in or add your own SMTP under **Authentication → Emails → SMTP Settings**.
- Exchange rates come from open.er-api.com (fallback: frankfurter.app / ECB). Offline on first launch, a built-in approximate table is used and labelled as such.
- The OCR engine and English model (a few MB) download from jsDelivr on first scan and are then cached.
