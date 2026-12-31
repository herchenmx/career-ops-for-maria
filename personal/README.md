# Customised career-ops

A copy of [career-ops](https://github.com/career-ops-hq/career-ops) with
[career-ops-ui](https://github.com/Fighter90/career-ops-ui) in `web-ui/`, set up to run
on Render, with changes made in Claude Code cloud sessions. Both are by their original authors
under the MIT licence (see `LICENSE` and `web-ui/LICENSE`). Personal files are kept in a
separate private repository.

## Use the web UI
Visit the Render address and sign in (any username, the `APP_PASSWORD`). Render builds
`deploy/Dockerfile` as described in `render.yaml` and redeploys on each commit to `main`,
except commits that change only the files under `buildFilter` in `render.yaml`.
The build runs the tests in `app/tests/`; if one fails, the previous version stays live.
Saves are pushed to the private repo within seconds; it is pulled every minute.

## What each file does
| File | Purpose |
|---|---|
| `render.yaml` | Render Blueprint: service `career-ops`, Docker, free plan, Frankfurt, deploys on each commit |
| `deploy/Dockerfile`, `deploy/start.sh` | Build the server; fetch the private repo, link the files, start everything |
| `deploy/gate.mjs` | Password gate (any username, `APP_PASSWORD` of at least 15 characters) and a red warning bar if saving fails. Pings its own public address every 12.5 minutes from 8:30 to midnight (German time) so the free server does not sleep; a workflow in the private repo wakes it in the morning |
| `app/` | The job tracker app, at `/app` on the website, with its own sign-in (the `APP_PASSWORD`; a device stays signed in for 180 days). Reads the same files as career-ops. Jobs are added from a link (LinkedIn through BrightData, `BRIGHTDATA_API_KEY`), merged with `merge-tracker.mjs`, with the description in `jds/`. Status and notes changes go through `set-status.mjs`; the time of each status change is in `data/app-status-log.csv`. Evaluations (`app/lib/evaluate.mjs`) send `cv.md`, the profile files and the saved description to Claude and write `reports/`; the description file is then renamed to start with the report number. Tailored CVs and cover letters (`app/lib/documents.mjs`) are drafted by Claude, edited in the app and printed by `generate-pdf.mjs`; drafts and PDFs are in `output/`. The CV layout in `app/lib/cv-markdown.mjs` is a copy of the one in `web-ui/`. The app's own packages are in `app/package.json`: run `npm install --prefix app` first. `cv.md`, `config/profile.yml` and `modes/_profile.md` can be edited in the app. Scans the job boards in `portals.yml` (off until switched on; matches are added as `Speculative`, shown as "New"), edits companies and keywords, and can send a notification when a scan finishes and a 4pm reminder about new jobs. Shows how long it was in use (Usage, at the bottom). Logs when it is opened and closed to `data/app-usage.csv`. Tests: `node --test app/tests/*.test.mjs` |
| `deploy/sync.sh` | Commits and pushes web changes to the private repo every 5 seconds; pulls every 60 seconds |
| `personal/link.sh` | Links personal files into the private repo |
| `personal/session-start.sh`, `.claude/settings.json` | Set up Claude Code cloud sessions |
| `personal/test-core.sh` | Runs career-ops' tests on a copy without the files in this table `app/` and `web-ui/` |
| `.githooks/pre-commit` | Blocks personal files from this public repo |

Settings saved on the web UI's config page stay on the server only and are lost on restart.

## Try a branch on a phone
Create a second Render web service from that branch (Docker, `deploy/Dockerfile`, free plan) with
`APP_TEST_MODE=1` and its own `APP_PASSWORD`. It serves only the job tracker app, runs no automatic
scans and does not keep itself awake. It shows made-up data; with a `TRACKER_TOKEN` (make one that
can only read the private repo) it shows a copy of your data instead. Nothing is saved back, and
edits are lost when it restarts. Delete it afterwards.

## Change something
Use a Claude Code cloud session with both this repository and the private one attached.

## Take in upstream changes
Ask Claude to run these, resolve conflicts and open a pull request.
Merge it with a merge commit (not squash), or the next update cannot tell what it already has.

    git remote add upstream https://github.com/career-ops-hq/career-ops.git
    git fetch upstream && git merge upstream/main
    git subtree pull --prefix=web-ui https://github.com/Fighter90/career-ops-ui.git main

Do not use `update-system.mjs apply`.

## Local changes to upstream files
Check these when an update conflicts, and re-apply them if the update overwrote them.
Add a line whenever an upstream file is changed.

| File | Change | Why, and how to check |
|---|---|---|
| `web-ui/public/js/views/config.js` | On any host other than localhost, the "API Keys & runtime" tab shows a notice instead of the Save button (`hostedSite`) | Settings saved there are lost on restart. Check: on the website, that tab has no Save button |
| `CLAUDE.md` | "This customised copy" section | Instructions for Claude sessions |
| `README.md` | Note at the top saying this is a customised copy | Attribution |
| `.github/workflows/codeql.yml` | All three CodeQL steps on v4.39.7 (ahead of upstream) | The parts must be on one version. Keep the newer version on conflict |
| `Dockerfile`, `tests/cv-visual/Dockerfile` | Playwright 1.66.1 (ahead of upstream) | Must match `package.json`. Check: `node test-all.mjs` reports the pins as matching |
| `web-ui/server/lib/anthropic.mjs` | Sends `thinking: {type: 'between_tools'}` for `claude-sonnet-5-5`. **Re-apply after upstream merges** unless upstream handles it | Thinking could use up the 2000-token scoring limit. Check: one evaluation returns a score |
| `web-ui/server/lib/prompts.mjs`; new: `web-ui/tests/profile-note-in-context.test.mjs` | `bundleProjectContext` also sends `modes/_profile.md`. **Re-apply after upstream merges** unless upstream handles it | The website let you edit the file but never sent it to the model. Check: that test passes |
| `web-ui/server/lib/cv-markdown.mjs`; new: `web-ui/tests/cv-definition-rows.test.mjs` | Each term of a definition list is its own row with equal columns. **Re-apply after upstream merges** | Two header blocks in the CV ran into each other. Check: that test passes |
| `generate-pdf.mjs` | Also allows writing to where `output/` links to (`isInsideLinkedOutput`, used by both folder checks). **Re-apply after upstream merges** unless upstream handles it | On the server `output/` links into the private repo, so PDFs were refused. Check: Generate PDF works on the website |
| `web-ui/`: `package.json` and lock file, `public/index.html`, `public/js/views/cv.js`, `server/index.mjs`, `server/lib/routes/content.mjs`, `server/lib/routes/runners.mjs`, `tests/cv-single-h1.test.mjs`, `tests/car20-views-client-fixes.test.mjs` (stub), `tests/car85-bundle.test.mjs` (script count); new: `public/js/lib/cv-preview.js`, `server/lib/cv-markdown.mjs` | The CV preview and CV PDF are one server-made page: markdown-it, definition lists, `::set:name::` icons (`tabler`, `eva`, `ic`), filtered HTML. Other PDFs are unchanged. **Re-apply after upstream merges** (exact code changes: [PR #18](https://github.com/herchenmx/career-ops-for-maria/pull/18), merge commit `5199ef1`) | The CV's HTML showed as text and the preview did not match the PDF. Check: preview and Generate PDF look alike |
| `web-ui/public/js/views/tracker.js` | A "Notes" button on each table row opens the Kanban card's "Notes & interview time" pop-up (`openRowNotes`). **Re-apply after upstream merges** unless upstream handles it | The pop-up could only be opened from the Kanban view. Check: the table's Actions column has "Notes" |
| `web-ui/public/js/lib/tracker-kanban.js` (`otherNotes`), `public/css/kanban.css`, `public/js/lib/locales/` (`kanban.otherNotes`), `tests/fixtures/i18n-dict.snapshot.json`, `tests/tracker-kanban.test.mjs` | The pop-up also shows, read-only, the rest of the Notes cell. **Re-apply after upstream merges** unless upstream handles it | It showed only the notes it had saved itself, so job descriptions in Notes were invisible. Check: open a row with a description in Notes |
| `web-ui/server/lib/routes/auto-pipeline.mjs` (`POST /api/evaluate/save-to-tracker`), `public/js/views/evaluate.js`, `public/js/lib/locales/` (`eval.toTracker*`), `tests/fixtures/i18n-dict.snapshot.json`; new: `web-ui/tests/evaluate-save-to-tracker.test.mjs` | A "Save to Tracker" button on the Evaluate result saves the report (with the job description) and adds an `Evaluated` row. **Re-apply after upstream merges** unless upstream handles it | A manual evaluation saved neither. Check: that test passes |

All other additions are new files (`deploy/`, `personal/`, `.githooks/`, `.claude/settings.json`, `render.yaml`).
