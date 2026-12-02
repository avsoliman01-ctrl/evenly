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
| 2 | Supabase | Create the 3 accounts and lock the app to them |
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

## 2. Set up sign-in

> **Why passwords:** Supabase’s free built-in email only delivers to people on your Supabase team, and only
> about 2 emails an hour, so sign-in emails won’t reach your friends. The simplest setup for three people is to
> create the three accounts yourself and sign in with a password. Nobody needs to receive an email.

### 2a. Create the three accounts

1. Left sidebar → **Authentication** → **Users** → **Add user** → **Create new user**.
2. **Email:** the person’s email address (lowercase). **Password:** a strong password for them.
3. Keep **Auto Confirm User** ticked → **Create user**.
4. Repeat for all three people (including yourself).
5. Send each person their password privately (a text message, not a group chat).
6. **Authentication** → **Sign In / Providers** → switch **off** **Allow new users to sign up**, so nobody else
   can create an account.

> Forgot a password? In **SQL Editor**, set a new one (replace the password and email):
>
> ```sql
> update auth.users
>    set encrypted_password = extensions.crypt('new-password-here', extensions.gen_salt('bf'))
>  where email = 'friend1@example.com';
> ```

### 2b. Lock the app to your three people (recommended)

Back in **SQL Editor** → **New query**, run this with your real addresses (lowercase):

```sql
insert into public.app_allowlist (email) values
  ('you@example.com'),
  ('friend1@example.com'),
  ('friend2@example.com')
on conflict do nothing;
```

Now no other account can create groups or join yours with an invite code.

### Optional: sign-in codes by email instead of passwords

Only worth it if you set up your own email sender, because of the limits above.

1. Create a free account with an email provider (e.g. Resend or Brevo) and get its SMTP details.
2. Supabase → **Authentication** → **Emails** → **SMTP Settings** → enable custom SMTP and paste them in.
3. **Authentication** → **Emails** → **Templates** → **Magic Link**: set the subject to `Your Evenly sign-in code`
   and the body to:

   ```html
   <h2>Your Evenly sign-in code</h2>
   <p>Enter this code in the app:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   ```

   The code matters on iPhone: a *link* in an email opens Safari, which doesn’t share sign-ins with the
   Home Screen app. Typing the code into the app avoids that.
4. In the app, people then choose **Email code** on the sign-in screen.

### 2c. Copy your API details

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
4. Tap **Password**, enter your email and the password from step 2a → **Sign in**.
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

## 7. Zelle text alerts (optional, iPhone)

If your bank texts you when you get paid ("SAM SMITH sent you $25.00 with Zelle"), an iPhone Shortcut can forward
those texts to Evenly. They show up at the top of the **Groups** tab as **Payments to review**. Evenly reads the amount
and sender, matches the sender to a group member (preferring the group where they owe you exactly that amount), and
opens **Settle up** pre-filled. Nothing is recorded until you tap **Record payment**; the ✕ dismisses an alert.

Each person who wants this does it on their own phone:

1. In Evenly: **Account → Zelle text alerts → Set up**. It shows three values with copy buttons: the **URL**, the
   **apikey** header and your personal **key**. The key is shown once; **New key** replaces it, **Turn off** deletes it.
2. In the **Shortcuts** app: **Automation → + → Message**. Set **Message Contains** to `Zelle`, choose
   **Run Immediately**, then **Next → New Blank Automation**.
3. Add the action **Get Contents of URL** and paste the URL. Tap **Show More**:
   - **Method:** POST
   - **Headers:** add `apikey` = the apikey value
   - **Request Body:** JSON, with two Text fields: `key` = your key, and `text` = **Shortcut Input**
     (tap the variable and choose **Content** if it asks).
4. Test it: text yourself `Zelle: Test sent you $1`. Within a few seconds it should appear on the Groups tab
   (pull down or reopen the app if it was in the background). Dismiss it.
5. Back in the automation, set **Sender** to your bank's alert number so other texts mentioning Zelle aren't forwarded.

If someone's bank sends a different name than the one in Evenly (often their full legal name), add it under
**Group → ⚙︎ → tap the person → Other names**. If an alert matches nobody and you pick the payer yourself in
Settle up, Evenly remembers that name for them automatically.

Notes:

- If your bank only sends app notifications, switch it to text alerts in the bank's alert settings; Shortcuts can't
  read other apps' notifications.
- The key only lets someone **add** alerts to your review list (30 per hour at most); it can't read or change
  anything. If it leaks, tap **New key** and paste it into the Shortcut.
- Forwarded texts are kept for 90 days after you record or dismiss them, then deleted.
- Already set up the database before this feature? Run `schema.sql` again (it's re-runnable).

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
| No sign-in email / “Email address not authorized” | Supabase’s built-in mailer only sends to your Supabase team, about 2 emails an hour. Use passwords instead (step 2a), or set up your own email sender (optional section in step 2). |
| “Invalid login credentials” | Check the email and password from step 2a. To set a new password, use the SQL in the note under step 2a. |
| The email has a link but no code | Only applies to the optional email-code setup: the Magic Link template must contain `{{ .Token }}`. |
| App shows “This device only” in **Account → Sync** | The build had no Supabase secrets. Check the two secret names in step 3.2 exactly, then re-run the workflow. |
| GitHub Pages shows 404 | **Settings → Pages → Source** must be **GitHub Actions**, and the workflow must have succeeded. Wait a minute after the first deploy. |
| Workflow fails at “Deploy” | Pages isn’t enabled, or the repo is private on a free plan (see the note in step 3). |
| Friend signed in but doesn’t see the group | The email A entered differs from the one they used. Use the invite code instead, or fix the email under group **Settings → People**. |
| “You don’t have access …” / “not allowed to join” | The email isn’t in `app_allowlist` (step 2b), or that person isn’t a member of the group. |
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
- Zelle alert keys are stored only as a hash, can only add alerts to their owner's review list, and are rate limited.
