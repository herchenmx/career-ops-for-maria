@AGENTS.md

<!-- Add Claude Code-specific guidance here only when it has no AGENTS.md counterpart. -->

## This customised copy

Pending features and patches are listed in `BACKLOG.md` in the private `career-ops-tracker` repo (cloned beside this one, at `../career-ops-tracker/BACKLOG.md`). Read it before planning changes. If that repo is not attached, ask the user to add it.

**Before any other work in a cloud session**, run `bash personal/session-start.sh` from this repo. Run it again after adding the private repo to a running session. It is safe to run again. The `SessionStart` hook in `.claude/settings.json` runs it only when this repo is the session's only one: with both repos attached, Claude Code does not run the hook.
