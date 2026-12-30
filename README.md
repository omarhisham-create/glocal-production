# Glocal Production

A production planner for The Glocal team: a **Focus** page that tells each person what to do next, a **Production line** where every piece moves through Pre-production → Production → Post → Published, shows grouped by brand, and team management. Works on phones and laptops, can be installed on a phone like an app, and switches between English and Arabic (full right-to-left layout).

- **Admin**: everything, plus add/remove people and change roles
- **Editor**: create, edit, move and delete tasks and shows
- **Viewer**: read-only

Permissions are enforced by the database itself (row-level security), so a Viewer can't change anything even by calling the API directly.

**Runs on free plans:** [Supabase](https://supabase.com) (login + database) and [Cloudflare Pages](https://pages.cloudflare.com) (hosting). Optional: [Brevo](https://www.brevo.com) (free email sending, for invite emails, magic links and password resets).

## How the planner works

- **Focus** (home): your most urgent task as a big card with a countdown ring, its next step and a one-tap "done" button. Below: the next 7 days, and three lanes, **Now / Soon / Later**. A task due within 3 days (or late) jumps into Now by itself. "Mine" shows only tasks you're on; "Everyone" shows the whole team.
- **Production line**: four stations, Pre-production, Production, Post, Published. Drag a tile to the next station on a laptop, or use the arrows (on phones too). Tiles due within 3 days glow. Filter by brand, show, person or search. Small one-off jobs ("Other tasks", without stages) sit below the line.
- **Pictures**: every stage of a task (and Published) has an "Add pictures" box for references, moodboards, set photos, covers or results. Big photos are shrunk to 2000 px before upload, so the free 1 GB of storage lasts. Anyone on the team can view them; Admins and Editors add or remove them.
- **Templates** (Admins): reusable step lists, like "Long episode" and "Short / Reel". When you create a task you pick one, and its steps are added to each stage with dates counted back from the due date. If the due date moves, those step dates move with it. Admins add, edit, reorder and remove template steps on the Templates page.
- **Task details**: priority, due date (quick buttons: Tomorrow / Thursday / Next week), who's on it (team members, or anyone without an account, like crew, hosts or freelancers: just type their name), a date and its own steps for each stage (each step can have its own date and person; ticking all of a stage's steps moves the task to the next stage, up to Post-production), notes, and links (YouTube, Instagram, Drive, Figma… are labelled automatically).

---

## Set it up (about 20 minutes, no coding)

You'll need: this code in a GitHub repository, and free accounts at Supabase and Cloudflare.

### 1. Create the database (Supabase)

1. Go to <https://supabase.com/dashboard>, sign up, and click **New project**.
   - Name: `glocal-production`. Pick a strong database password (save it somewhere safe; you won't need it day to day).
   - Region: choose one close to Egypt, e.g. **Central EU (Frankfurt)**.
2. When the project is ready, open **SQL Editor** (left sidebar) → **New query**.
3. Open the file [`supabase/setup.sql`](supabase/setup.sql) in this repository, copy **all** of it, paste it into the editor and click **Run**. You should see "Success". This creates the tables, the permissions and the starting shows and tasks.
4. Open **Edge Functions** → **Deploy a new function** → **Via Editor**.
   - Name it exactly `admin-users`.
   - Delete the example code, paste in everything from [`supabase/functions/admin-users/index.ts`](supabase/functions/admin-users/index.ts), and click **Deploy**.
5. Open **Authentication** → **Sign In / Providers** (may be called **Providers** or **Settings**):
   - Turn **off** "Allow new users to sign up". (People only get in when an Admin adds them.)
   - Make sure **Email** is enabled.
6. Open **Project Settings** → **API** (or **API Keys**) and copy two values for step 2:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - The **anon / public** key (or the **publishable** key, starting `sb_publishable_`). **Never** use the `service_role` / secret key in the website.

### 2. Put the website online (Cloudflare Pages)

1. Go to <https://dash.cloudflare.com>, sign up, then **Workers & Pages** → **Create** → **Pages** → **Connect to Git**. (If you only see Workers options, look for the link to create a **Pages** project instead.)
2. Connect your GitHub account and choose the `glocal-production` repository.
3. Build settings:
   - Framework preset: **Vite** (or **None**)
   - Build command: `npm run build`
   - Build output directory: `dist`
4. Under **Environment variables**, add:
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon / publishable key
5. Click **Save and Deploy**. After a couple of minutes you get a web address like `https://glocal-production.pages.dev`.
6. Back in Supabase: **Authentication** → **URL Configuration**:
   - **Site URL**: your Cloudflare address, e.g. `https://glocal-production.pages.dev`
   - **Redirect URLs**: add `https://glocal-production.pages.dev/**`

From now on, every change pushed to GitHub is deployed automatically.

### 3. Make yourself the Admin

In Supabase: **Authentication** → **Users** → **Add user** → **Create new user**. Enter your email and a password, and tick **Auto Confirm User**.

**The very first account created always becomes the Admin.** Everyone after that gets the role you choose when you add them.

Open your Cloudflare address, sign in, and you'll see the Focus page with the starting tasks.

### 4. (Optional but recommended) Turn on email with Brevo

Without this step, everything works except emails: you add people with a temporary password (see below), and "Email me a link" / "Forgot password?" won't reach anyone. Supabase's built-in email only delivers to the Supabase account owners and only 2 emails an hour.

1. Sign up free at <https://www.brevo.com> (the free plan includes 300 emails a day).
2. In Brevo: **Senders, Domains & Dedicated IPs** → **Senders** → add and verify the address emails should come from.
   - A company domain (e.g. `team@theglocal.com`) is best. A Gmail address works, but emails are more likely to land in spam.
3. In Brevo: **SMTP & API** → **SMTP** tab. Note the **SMTP server**, **port**, **login**, and generate an **SMTP key**.
4. In Supabase: **Authentication** → **Emails** → **SMTP Settings** → enable **Custom SMTP** and fill in:
   - Sender email: the verified address from step 2. Sender name: `Glocal Production`
   - Host: `smtp-relay.brevo.com`, Port: `587`
   - Username: your Brevo SMTP login. Password: your Brevo SMTP key.
5. Save. Invite emails, magic links and password resets now work.

---

## Adding and removing people

Open the app → **Team** (only Admins see it).

- **Add a team member**: enter their email, pick a role, then choose how they get in:
  - **Set a temporary password** (recommended): works without any email setup. After you press **Add**, the app shows a ready-made message with the web address, their email and the password. Press **Copy** and send it to them (e.g. on WhatsApp). The first time they sign in, the app asks them to choose their own password.
  - **Email them an invite link**: needs step 4 (Brevo). They click the link, choose a password, and they're in.
- **Change a role**: use the dropdown next to their name. It takes effect immediately.
- **Remove**: click **Remove**. They lose access immediately.

You can't remove yourself or demote the last Admin (so the team is never locked out).

## Installing on a phone

- **iPhone (Safari)**: open the web address → Share button → **Add to Home Screen**.
- **Android (Chrome)**: open the web address → menu (⋮) → **Install app** / **Add to Home screen**.

## Good to know

- **Free-plan pause**: Supabase pauses free projects after 1 week with no activity. If the app ever stops loading after a quiet week, log in to Supabase and click **Restore project**. Normal daily use keeps it awake.
- **Language** is saved per person; **light/dark** is saved per device (default follows the phone/laptop setting).
- Changes made by one person show up for everyone else within a second or two, no refresh needed.
- On phones, use the bottom tab bar to switch pages, and the arrows on each tile to move it along the line. On laptops you can also drag tiles between stations.
- **Updating an existing live project** to a new version: if the update adds a file in `supabase/migrations/`, open Supabase → **SQL Editor**, paste that one file's contents and click **Run** before (or right after) the new site goes live.

---

## For developers

```bash
npm install
npx supabase start             # local Supabase (needs Docker)
cp .env.example .env.local      # fill in the local URL + anon key printed by `supabase status`
npm run dev
```

- Database changes go in `supabase/migrations/`. After adding one, run `./scripts/build-setup-sql.sh` to regenerate `supabase/setup.sql`. For an existing live project, run only the new migration's SQL in the SQL Editor (or use `npx supabase db push`).
- Deploy the function with the CLI instead of the dashboard: `npx supabase functions deploy admin-users`.

### Tests

With local Supabase and `npm run dev` running, and users created (`omar@test.local` first so it becomes Admin, then `editor@test.local`, `viewer@test.local`, and for 2.0 `shahenda@` (edit), `galal@` (approve), `hossieny@` (suggest), `maram@` (head, Sports), `sherif@` (head, Plus), all `@test.local` with password `Passw0rd!`):

```bash
export SUPABASE_ANON_KEY=<local anon key>
node tests/permissions.test.mjs     # database permissions per role (75 checks)
node tests/team-flow.mjs            # add member with temp password: typo check, copy box, first-sign-in password change
node tests/e2e.mjs                  # real browser (77 checks): Focus, Production line, drag/arrows, task details, links, people, Arabic/RTL, dark mode, phone, viewer read-only
node tests/auth-flows.local.mjs     # invite email, set password, magic link, remove member (uses local Mailpit)
node tests/v2-permissions.test.mjs  # 2.0: platform managers see one platform, requests, Galal's OK, ideas, who's who (37 checks)
node tests/v2-e2e.mjs               # 2.0 in a browser: request -> yes -> step with Galal's OK -> Omar's box, Arabic, phone
```

Stack: React + TypeScript + Vite, Tailwind CSS, dnd-kit, Supabase (Postgres, Auth, Realtime, Edge Functions), vite-plugin-pwa. Fonts: Inter + IBM Plex Sans Arabic (self-hosted).
