# Webapp Lighthouse

Private, owner-only tracker for how many people use your web apps and how active they are.
No build step: plain HTML served by GitHub Pages. Add it to your phone's Home Screen to use it like an app.

- Sign in with your app account. Stats come from Supabase RPC `admin_app_stats()`, which only answers the owner account.
- Add another app: add an entry to `APPS` at the top of the script in `index.html` (publishable key only, never a secret key) and run the same admin SQL in that app's Supabase project.
  If the app shares a Supabase project with another app, give its admin functions a prefix and set `rpcPrefix` (AI Matchmaker uses `am_`).
- `?demo` in the URL shows sample data.

## Hub: all apps, users and affiliates

One-time setup, in the MindVault Supabase project:

1. Run `supabase/hub.sql` in the SQL editor.
2. Deploy `supabase/functions/lh-ingest` with JWT verification **off**.

Connect an app: in **Apps**, save a signing key for it (or paste the key the app already shows). The app then sends
one POST per event to the address shown there, with header `X-Signature: sha256=<HMAC-SHA256 of the raw body>`:

    {"id": "unique-per-app", "type": "payment.received", "at": "2026-12-27T10:00:00Z",
     "data": {"user_id": "u1", "name": "Ana", "email": "ana@example.com", "affiliate": "MARIA10", "amount": 299}}

Types: `affiliate.created` (`code`, `name`), `user.signed_up`, `user.active`, `payment.received`.
The cafe POS events (`cafe.created`, `subscription.paid`, ...) are understood as they are.
A user's first affiliate keeps them. Commission is the app's percent unless the event sends `commission`.
**Mark paid** only records a payout; it does not send money.
