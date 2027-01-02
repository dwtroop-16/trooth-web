# Trooth deploy notes

## Build

Use package.json scripts: install, test, build, preview.

Vite SPA. netlify.toml SPA fallback covers extra routes.

## Google Analytics 4

GA4 stays off until `VITE_GA4_MEASUREMENT_ID` is set. Leave it unset locally and in tests: no gtag script is injected and every tracking helper is a no-op.

1. In Netlify: Site configuration → Environment variables → add `VITE_GA4_MEASUREMENT_ID` with the GA4 measurement id (`G-XXXXXXXXXX`). Scope it to the contexts that should send hits (typically Production; Deploy Previews only if you want preview traffic).
2. Redeploy so Vite can inline the value at build time. Changing the variable without a rebuild does nothing.
3. Verify: open the deployed site, confirm `https://www.googletagmanager.com/gtag/js?id=G-…` loads, then in GA4 DebugView or Realtime check `page_view`, `view_forecast`, `view_speaker`, `filter_applied`, `site_search`, and `zero_result_search`.
4. Optional local check: put `VITE_GA4_MEASUREMENT_ID=G-XXXXXXXXXX` in `.env` and run the dev server.

Do not put emails or other PII in GA4 event parameters. Alert sign-up UI is not in the app yet; `trackAlertSignup` is exported from `src/ga4.js` for when that form is added.

## Production deploy and DNS are forbidden without user approval

Do not deploy this branch to the production Netlify site.
Do not change DNS.
Do not merge this PR as a deploy.

Visitor password was removed 2026-09-05 (user approved). Publishing a production build or pointing a domain at a new deploy still requires an explicit user go-ahead.

## Breaking database change

Phase-1 supabase/schema.sql mirrored the old UI: categories, forecasters, predictions with correct/incorrect/partial/pending and community verification.

v1 replaces that with Architect tables forecasts, actuals, scores (schema v1.1.0 / rubric v1.2.0), plus speakers (site scorecard index, not a scoring source) and source_tips (guest URL tips, never graded).

Partial grades and community-vote grades are not migrated. supabase/seed.sql no longer inserts invented actuals.

Apply the new SQL only on a non-production project, after a snapshot, and only with user approval.

## What this PR does not do

- No production Netlify deploy
- No DNS change
- No scrapers or live-TV capture
- No guest-submission scoring
