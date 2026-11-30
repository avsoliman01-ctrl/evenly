# Setup guide

From zero to the app running on three iPhones, with shared data. It takes about 20–30 minutes
and costs nothing (free tiers of GitHub and Supabase).

**You’ll need**

- A GitHub account (to host the app on GitHub Pages)
- A Supabase account (the shared database) — sign up at <https://supabase.com> with GitHub or email
- The email addresses of the three people who will use it
- Node.js 20+ only if you want to run or change the app on your computer (optional)

**Overview**

| Step | Where | What |
|---|---|---|
| 1 | Supabase | Create the project and run `schema.sql` |
| 2 | Supabase | Configure sign-in (email code) and lock it to your 3 emails |
| 3 | GitHub | Add two secrets, turn on Pages, deploy |
| 4 | Supabase | Point the Site URL at your new app |
| 5 | iPhones | Install from Safari and sign in |
| 6 | App | Create your group and bring the others in |

---

## 1. Create the Supabase database

1. Go to <https://supabase.com/dashboard> → **New project**.
   - **Name:** anything, e.g. `evenly`
   - **Database password:** click *Generate*; you won’t need it for the app (store it in your password manager anyway)
   - **Region:** the one closest to you
   - **Plan:** Free
2. Wait until the project finishes setting up (1–2 minutes).
3. Left sidebar → **SQL Editor** → **New query**.
4. Open [`schema.sql`](schema.sql) from this repo, copy **all** of it, paste it into the editor, click **Run**.
   You should see *Success. No rows returned*. (Running it again later is safe; it’s written to be re-runnable.)
5. Check it worked: left sidebar → **Table Editor**. You should see `groups`, `group_members`, `expenses`,
   `expense_payers`, `expense_splits`, `expense_items`, `settlements` and `app_allowlist`.

## 2. Configure sign-in

### 2a. Email sign-in

1. Left sidebar → **Authentication** → **Sign In / Providers** (called *Providers* in some versions).
2. Make sure **Email** is enabled and **Confirm email** is **on**.

### 2b. Put the one-time code in the sign-in email (important for iPhone)

The app signs people in with a code typed into the app, not a link. On iPhone, a link in an email opens in
Safari, which doesn’t share storage with the Home Screen app, so a link would sign in Safari instead of the app.

1. **Authentication** → **Emails** (or **Email Templates**) → **Magic Link**.
2. Replace the **Subject** with `Your Evenly sign-in code`.
3. Replace the **Body** with:

   ```html
   <h2>Your Evenly sign-in code</h2>
   <p>Enter this code in the app:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   <p>If you didn’t ask for this, you can ignore this email.</p>
   ```

4. Click **Save**.
5. Optional: do the same for the **Confirm signup** template, so first-time users also get a code.

> People can also choose **Password** on the sign-in screen instead of codes.

### 2c. Lock the app to your three people (recommended)

Back in **SQL Editor** → **New query**, run this with your real addresses (lowercase):

```sql
insert into public.app_allowlist (email) values
  ('you@example.com'),
  ('friend1@example.com'),
  ('friend2@example.com')
on conflict do nothing;
```

Now nobody else can create groups or join yours with an invite code, even if they sign up.
After all three of you have signed in once, you can also switch off
**Authentication → Sign In / Providers → Allow new users to sign up**.

### 2d. Copy your API details

**Project Settings** (gear icon) → **API** / **API Keys**. Copy two values into a note for step 3:

- **Project URL** — looks like `https://abcdefghijkl.supabase.co`
- **anon public** key (or **publishable** key, starts with `sb_publishable_`)

> The anon / publishable key is designed to be public; the database rules in `schema.sql` protect the data.
> **Never** use the `service_role` / secret key anywhere in this app.

## 3. Deploy the app with GitHub Pages

> **Free GitHub accounts can only use Pages with a public repository.** The code has no secrets in it
> (keys are stored as GitHub secrets, below), so public is fine. A private repo needs GitHub Pro for Pages.

1. Open your repository on GitHub → **Settings** → **Secrets and variables** → **Actions**.
2. Under **Secrets** → **New repository secret**, add:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon / publishable key |

3. Optional: under the **Variables** tab → **New repository variable**: `VITE_DEFAULT_CURRENCY` = `EUR`
   (or another code) to change the default currency for totals and new groups. Default is `USD`.
4. **Settings** → **Pages** → **Build and deployment** → **Source:** choose **GitHub Actions**.
5. **Actions** tab → **Deploy to GitHub Pages** → **Run workflow** (or push any commit to `main`).
   It runs the tests, builds and publishes in about 1–2 minutes. A green check means it worked.
6. Your app is now at **`https://<your-github-username>.github.io/<repo-name>/`**
   (also shown under **Settings → Pages** and in the workflow run).

## 4. Tell Supabase where the app lives

**Supabase → Authentication → URL Configuration**:

- **Site URL:** your app URL from step 3.6, e.g. `https://yourname.github.io/evenly/`
- **Redirect URLs:** add the same URL, and `http://localhost:5173` if you’ll develop locally

## 5. Install on each iPhone

Each of the three people does this:

1. Open the app URL in **Safari** (it must be Safari for Add to Home Screen to give the full-screen app).
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **Evenly** from the Home Screen (not from Safari).
4. Enter your email → **Send me a code** → type the code from the email → **Verify & sign in**.
5. Optional: **Account** tab → set your name as others should see it.

## 6. Create your group and bring everyone in

**Person A** (whoever sets it up):

1. **Groups** → **+** → name it, pick a type and currency.
2. Under **People**, add the other two **with their email addresses** (the same ones they sign in with).
3. **Create group**.

**People B and C** — either way works:

- **Automatic:** just sign in with the email A entered. The group appears on its own.
- **Invite code:** A opens the group → ⚙︎ **Settings** → **Invite** → **Share**. B/C tap the
  **person-plus** icon on the Groups screen → enter the code → choose their name → **Join**.

**Check that sync works:** A adds a test expense; within a second or two it appears on B’s and C’s phones
(if the app is open; otherwise as soon as they open it). Delete it on any phone and it disappears for everyone.

---

## Run it on your computer (optional)

```bash
git clone https://github.com/<you>/<repo>.git
cd <repo>
npm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
# edit .env.local: paste VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                  # opens on http://localhost:5173
npm test                     # unit tests for splitting, balances, receipts, sync
```

Leave both variables empty to try it in **local-only mode** (data stays in that browser, no sign-in).
To try a phone on the same Wi-Fi: `npm run dev -- --host`, then open the printed network address.

## Updating the app later

- Push to `main` → GitHub Actions redeploys automatically.
- Open apps show **“A new version is ready · Reload”**; otherwise they update on next launch.
- If a future version changes `schema.sql`, paste it into the SQL Editor and run it again (it’s re-runnable).

## Backups

**Account → Export full backup (.json)** saves everything you can see. **Import backup** merges a backup back in
(re-importing is harmless). **Export all ledgers (.csv)** gives a spreadsheet-friendly copy.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| The sign-in email doesn’t arrive | Check spam. Supabase’s built-in mailer allows only a few emails per hour; wait, or use **Password** sign-in, or add your own SMTP in **Authentication → Emails → SMTP Settings**. |
| The email has a link but no code | Step 2b: the template must contain `{{ .Token }}`. |
| “Token has expired or is invalid” | Codes expire after about an hour and work once. Tap **Use a different email**, then send a new code. |
| App shows “This device only” in **Account → Sync** | The build had no Supabase secrets. Check the two secret names in step 3.2 exactly, then re-run the workflow. |
| GitHub Pages shows 404 | **Settings → Pages → Source** must be **GitHub Actions**, and the workflow must have succeeded. Wait a minute after the first deploy. |
| Workflow fails at “Deploy” | Pages isn’t enabled, or the repo is private on a free plan (see the note in step 3). |
| Friend signed in but doesn’t see the group | The email A entered differs from the one they used. Use the invite code instead, or fix the email under group **Settings → People**. |
| “You don’t have access …” / “not allowed to join” | The email isn’t in `app_allowlist` (step 2c), or that person isn’t a member of the group. |
| Changes don’t appear on the other phone | Bring the app to the foreground (it re-syncs) or tap **Account → Sync**. If live updates never work, re-run `schema.sql` (it enables Realtime on the tables). |
| A change shows “couldn’t sync” | **Account → Sync** lists it with **Retry** and **Discard (undo locally)**. |
| Supabase says the project is **paused** | Free projects pause after about a week with no use. Dashboard → project → **Restore**. Data is kept. |
| Start over on one phone | **Account → Clear local cache & re-sync** (nothing online is deleted). |
| Start over completely | Delete groups from each group’s **Settings** (creator only), or in Supabase run `truncate public.groups cascade;`. |

## What’s protected

- Every table uses Row Level Security: a person can only read or change groups they belong to.
- Members can only link **their own** account to a group; account links can’t be removed by others.
- Only the group’s creator can permanently delete it; expenses and payments are soft-deleted and restorable.
- Receipt photos are read on the phone and never uploaded.
