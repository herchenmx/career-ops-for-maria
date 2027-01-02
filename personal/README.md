# Customised career-ops

A copy of [career-ops](https://github.com/career-ops-hq/career-ops) with its own web app in
`app/` (see the top of the [README](../README.md)), set up to run on Render, with changes made in
Claude Code cloud sessions. career-ops is by its original authors under the MIT licence (`LICENSE`).
Personal files are kept in a separate private repository.

## Use the app
Visit the Render address and sign in with the `APP_PASSWORD`; a device stays signed in for 180 days.
Render builds `deploy/Dockerfile` as described in `render.yaml` and redeploys on each commit to `main`,
except commits that change only the files under `buildFilter` in `render.yaml`.
The build runs the tests in `app/tests/`; if one fails, the previous version stays live.
Saves are pushed to the private repo within seconds; it is pulled every minute.

## What each file does
| File | Purpose |
|---|---|
| `render.yaml` | Render Blueprint: service `career-ops`, Docker, free plan, Frankfurt, deploys on each commit |
| `deploy/Dockerfile`, `deploy/start.sh` | Build the server; fetch the private repo, link the files, start everything |
| `deploy/gate.mjs` | The front door: health check, passes requests to the app, and refuses to start unless `APP_PASSWORD` is at least 15 characters. Pings its own public address every 12.5 minutes from 8:30 to midnight (German time) so the free server does not sleep; a workflow in the private repo wakes it in the morning |
| `app/` | The job tracker app, at `/app` on the website. Reads the same files as career-ops. Jobs are added from a link (LinkedIn through BrightData, `BRIGHTDATA_API_KEY`), merged with `merge-tracker.mjs`, with the description in `jds/`. Status and notes changes go through `set-status.mjs`; the time of each status change is in `data/app-status-log.csv`. Evaluations (`app/lib/evaluate.mjs`) send `cv.md`, the profile files and the saved description to Claude and write `reports/`; the description file is then renamed to start with the report number. Tailored CVs and cover letters (`app/lib/documents.mjs`) are drafted by Claude, edited in the app and printed by `generate-pdf.mjs`; drafts and PDFs are in `output/`. The CV layout in `app/lib/cv-markdown.mjs` is copied from career-ops-ui. The app's own packages are in `app/package.json`: run `npm install --prefix app` first. `cv.md`, `config/profile.yml` and `modes/_profile.md` can be edited in the app. Scans the job boards in `portals.yml` (off until switched on; matches are added as `Speculative`, shown as "New"), edits companies and keywords, and can send a notification when a scan finishes and a 4pm reminder about new jobs. Shows how long it was in use (Usage, at the bottom). Logs when it is opened and closed to `data/app-usage.csv`. "Connect LinkedIn" (`app/lib/routes/linkedin.mjs`, needs `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and the callback address `/app/linkedin/callback` in the LinkedIn developer app) shows a data portability token once, to enter in Render as `LINKEDIN_KEY`. Tests: `node --test app/tests/*.test.mjs` |
| `personal/gmail-forward.gs` | Google Apps Script, run in the owner's Google account: forwards emails with one label to a GMX mailbox, original attached. The app reads that mailbox (`GMX_EMAIL`, `GMX_APP_PASSWORD` in Render; only mail sent from `GMAIL_1` or `GMAIL_2` is read, whether forwarded by hand or by the script; `app/lib/mail.mjs`), matches each email to a job by plain text matching (`app/lib/mail-match.mjs`, no AI) and keeps them in `data/app-emails.json`. Unmatched ones are picked by hand under Emails |
| `app/lib/linkedin-jobs.mjs` | "Import from LinkedIn" (bottom of the app): reads all saved and applied jobs through LinkedIn's data portability API (`LINKEDIN_KEY`), keeps those from a chosen date, matches them to the tracker by job number, then company and title (no AI), and adds only what is ticked. Answers are kept in `data/app-linkedin.json` |
| `deploy/sync.sh` | Commits and pushes the app's changes to the private repo every 5 seconds; pulls every 60 seconds |
| `personal/link.sh` | Links personal files into the private repo |
| `personal/session-start.sh`, `.claude/settings.json` | Set up Claude Code cloud sessions |
| `personal/test-core.sh` | Runs career-ops' tests on a copy without the files in this table and `app/` |
| `.githooks/pre-commit` | Blocks personal files from this public repo |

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

Do not use `update-system.mjs apply`.

## Local changes to upstream files
Check these when an update conflicts, and re-apply them if the update overwrote them.
Add a line whenever an upstream file is changed.

| File | Change | Why, and how to check |
|---|---|---|
| `CLAUDE.md` | "This customised copy" section | Instructions for Claude sessions |
| `README.md` | Note and a section about `app/` at the top | Attribution |
| `.github/workflows/codeql.yml` | All three CodeQL steps on v4.39.7 (ahead of upstream) | The parts must be on one version. Keep the newer version on conflict |
| `Dockerfile`, `tests/cv-visual/Dockerfile` | Playwright 1.66.1 (ahead of upstream) | Must match `package.json`. Check: `node test-all.mjs` reports the pins as matching |
| `generate-pdf.mjs` | Also allows writing to where `output/` links to (`isInsideLinkedOutput`, used by both folder checks). **Re-apply after upstream merges** unless upstream handles it | On the server `output/` links into the private repo, so PDFs were refused. Check: saving a CV as PDF works in the app |

All other additions are new files (`deploy/`, `personal/`, `.githooks/`, `.claude/settings.json`, `render.yaml`).
