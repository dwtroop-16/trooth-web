# Trooth

Public forecasts, scored against official prints. Schema v1.1.0, rubric v1.2.0, page map v1.1.0.

Vite + React 18 SPA. Politics is in. Partial and community-vote grades are out.

## Page map

- `/` Home: Finance / Sports / Weather / Politics tabs, search, leaderboard (speaker, domain, n resolved, hit rate, pending), recent resolved
- `/person/:speaker_id` Person scorecard: counts, hit rate on resolved only, MAE / APE / Brier, track record
- `/claim/:forecast_id` Claim: eight required fields in order
- `/method` Methodology
- `/changelog` Corrections (empty state: No corrections yet)

Claim cards always show, in this order: speaker (name; org), exact claim text, source URL, date said, horizon, actual or pending, actual source (name + URL), grade.

Kickoff status (schema-v1.md v1.3.2): a game whose `kickoff_status` is `pending` in `games-2026-fbs.json` / `games-2026-nfl.json` shows the text "kickoff pending" in the horizon slot, never a time. Hit and Miss cards hide the horizon line in that case. The build drops `horizon_end` for pending games, so no placeholder time reaches the bundle.

Public grades: Hit / Miss / Pending / Unscorable / In review. No Partial. No community verified. Pending is not a miss and is not folded into hit rate.

Ranking (rubric v1.3.10): a person is ranked on one board after 3 Hit or Miss results on that board. Pending, In review, and Unscorable do not count. Boards are not pooled. Models are never ranked; `eligible: true` on a model is not a rank. `npm run build:live-data` reads Scorer board files (default `scorer/results`, override `TROOTH_BOARD_DIR`) and writes only `src/generated/boards.json`. It accepts rubric `1.3.10` and `min_resolved` 3, stores sha256 of each input, and refuses a min-10 file. It does not write `scorer/results`. The committed snapshot stays on the last ingested file until that command is run against the corrected outputs.

Politics actuals: certified SOS / FEC / congress.gov only. Never AP called, 538, Wikipedia, betting, polls, or community votes.

Tip a source is not ingest and is never scored.

## Run it
Install, test, and start the Vite dev server via package.json scripts.
See DEPLOY.md before any host publish. Production deploy and DNS changes are forbidden without user approval. Visitor password is off (removed 2026-09-05).

## Data

Sample forecasts in src/data.js are schema-complete. ACTUALS is empty. Official prints are not invented. Visible cards that lack an official actual show Pending, Unscorable, or In review.

## Tests

src/claimCard.test.js: public card renderer throws if any of the eight required fields is missing.
