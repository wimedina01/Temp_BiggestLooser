# SHRED — BMI Biggest-Loser Challenge

An arcade-styled group challenge: log your weigh-ins and race to drop the most BMI.
The public board shows a podium (crown on the leader), a ranked field, and a
"descent lines" chart of everyone's BMI over time. Players **log in with just a PIN**,
add a profile photo, and get a private view of their own entries, weight, and trends —
with confetti and hype when they drop, and kind encouragement when they don't.

Backend is Supabase (Postgres); host is Netlify.

## What's where

```
supabase/schema.sql    ← run this once in the Supabase SQL editor
supabase/fix-pin-login.sql ← repair script if PIN login breaks (see Troubleshooting)
src/App.jsx            ← the whole UI
src/api.js             ← wrappers over the Postgres RPC functions
src/effects.js         ← confetti + count-up animations (no dependencies)
src/image.js           ← client-side avatar crop/compress
src/supabaseClient.js  ← reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
netlify.toml           ← build command + SPA redirect
```

## 1. Set up Supabase
1. Create a project at supabase.com.
2. **SQL Editor → New query**, paste all of `supabase/schema.sql`, run it.
3. **Project Settings**: copy the **Project URL** and the **anon / public** API key.

If you set the project up before this fix landed, also run
`supabase/fix-pin-login.sql` once — see Troubleshooting below.

## 2. Run locally
```bash
npm install
cp .env.example .env      # paste your URL + anon key
npm run dev
```

## 3. Deploy to Netlify
1. Push this folder to a GitHub repo.
2. Netlify: **Add new site → Import from Git**. Build settings come from `netlify.toml`.
3. **Site settings → Environment variables** → add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`, then deploy (re-deploy if the first build ran without them).

## How it plays
- **Join:** pick a display name, a **unique 4-digit PIN**, and (optionally) a photo.
- **Log in:** just the PIN.
- **Score:** BMI drop = your first entry's BMI − your latest. Highest drop leads; the
  lowest is flagged as the "red lantern" (last). One weigh-in per day; re-saving a date
  overwrites it.
- **Feedback:** a drop triggers confetti + hype; matching/passing the leader's drop calls
  out a crown run; an off day gets a supportive nudge, never a scold.

To rename the app, edit `APP_NAME` / `APP_TAGLINE` at the top of `src/App.jsx`.

## Security notes — please read
Built for a **friendly group challenge**, and the trade-offs reflect that:

- **PINs are bcrypt-hashed** (`pgcrypto`) and never sent to the browser. Login/register
  return a rotating session **token**; only the token is stored in `localStorage`.
- **Row Level Security is on with no policies**, so the public anon key can't read or
  write tables directly. Every operation goes through `SECURITY DEFINER` RPCs.
- **Only name, avatar, and BMI are public.** Weight is returned solely to the signed-in
  owner via `my_entries`.
- **PIN-only login is deliberately low-security.** With PINs unique across players, a
  4-digit space holds at most 10,000 accounts, guessing a *valid* PIN logs into that
  account, and there's **no rate limiting**. Fine for an office/friends challenge; not
  for anything sensitive. For real security, move to Supabase Auth (email/magic-link)
  and gate the RPCs on `auth.uid()`.
- Avatars are small base64 JPEGs on the player row (no storage bucket). Great for small
  groups; for a large roster, switch avatars to Supabase Storage to keep payloads light.

BMI is a rough screening number, not a verdict on anyone — worth keeping the tone light
if the group takes the ranking too seriously.

## Troubleshooting

### "Database setup is incomplete. Run supabase/fix-pin-login.sql..."

Registering or logging in with a PIN failed because Postgres could not resolve
`crypt()` / `gen_salt()`. Those come from the **pgcrypto** extension, which
Supabase installs into the `extensions` schema — but the PIN functions were
originally created with `set search_path = public`, and inside a
`SECURITY DEFINER` function that search_path is the only one that counts. So
pgcrypto was installed and still invisible.

Fix: **SQL Editor → New query**, paste all of `supabase/fix-pin-login.sql`, run
it. It reinstalls pgcrypto if needed, recreates `register_player` and
`login_by_pin` with `search_path = public, extensions`, re-applies the grants,
and prints a self-check row (`crypt_visible` should be `true`). It is safe to
re-run and does not touch player rows or weigh-ins.

`supabase/schema.sql` now carries the same fix, so a fresh project won't hit it.
