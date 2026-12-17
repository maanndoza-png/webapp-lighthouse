# Webapp Lighthouse

Private, owner-only tracker for how many people use your web apps and how active they are.
No build step: plain HTML served by GitHub Pages. Add it to your phone's Home Screen to use it like an app.

- Sign in with your app account. Stats come from Supabase RPC `admin_app_stats()`, which only answers the owner account.
- Add another app: add an entry to `APPS` at the top of the script in `index.html` (publishable key only, never a secret key) and run the same admin SQL in that app's Supabase project.
- `?demo` in the URL shows sample data.
