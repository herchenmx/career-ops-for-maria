@AGENTS.md

<!-- Add Claude Code-specific guidance here only when it has no AGENTS.md counterpart. -->

## This customised copy

Pending features and patches are listed in `BACKLOG.md` in the private `career-ops-tracker` repo (cloned beside this one, at `../career-ops-tracker/BACKLOG.md`). Read it before planning changes. If that repo is not attached, ask the user to add it.

**Before any other work in a cloud session**, run `bash personal/session-start.sh` from this repo. Run it again after adding the private repo to a running session. It is safe to run again. The `SessionStart` hook in `.claude/settings.json` runs it only when this repo is the session's only one: with both repos attached, Claude Code does not run the hook.

### Rules for this copy

- Read `personal/README.md` before changing deployment or saving.
- This repo is public. Never commit personal files or data here; they belong in `career-ops-tracker`.
- Render deploys only `main`. Work on any other branch is not live.
- Merging: the owner does not want to be asked to approve merges into `main`, in this repo or in `career-ops-tracker`, as long as every rule in the `CLAUDE.md` files is followed (agreed 2026-12-23). In this repo, still go through a pull request. If a rule cannot be followed or a check fails, do not merge; say why. After a merge, say what was merged.
- Before merging a code or dependency change: run the tests, and for anything that affects the website, run it locally in your container with an empty scratch data folder and check it in a browser.
- One known test failure is ignored when deciding whether to merge, and only this exact message from `node test-all.mjs`, where `<name>` is a file in `web-ui/tests/` (agreed 2026-12-23): `web-ui/tests/<name>.test.mjs is a *.test.mjs outside tests/ and web/tests/: no runner discovers it, move it under tests/`. Any other wording, folder or check still counts. The web-ui tests themselves must still run and show no new failures.
- NEVER try to access the live Render website (no curl, no browser, no fetch). It is password protected and you cannot get in. Test locally instead. To see whether a deploy succeeded, use the read-only Render API (`api.render.com`), and ask the owner to check the live pages.
- Take in upstream changes with merge commits, never squash. Never run `update-system.mjs apply`.
- Keep non-secret server settings in `render.yaml`. Secrets are entered in Render's dashboard, never committed.
- `ANTHROPIC_MODEL` is `claude-sonnet-5-5`, a model the web UI lists as supported. `web-ui/server/lib/anthropic.mjs` turns its up-front thinking off (a local change; see `personal/README.md`). Before changing the model, check the token limits and what the new model accepts.
