# Customised career-ops

A copy of [career-ops](https://github.com/career-ops-hq/career-ops) with
[career-ops-ui](https://github.com/Fighter90/career-ops-ui) in `web-ui/`, set up to run
in GitHub Codespaces and Claude Code cloud sessions. Both are by their original authors
under the MIT licence (see `LICENSE` and `web-ui/LICENSE`). Personal files are kept in a
separate private repository.

## Use the web UI
Start the codespace at https://github.com/codespaces, then open port 4317 (Ports tab).
Logs: `/tmp/web-ui.log`, `/tmp/autosave.log`.

## Change something
Use a Claude Code cloud session with both this repository and the private one attached.

## Take in upstream changes
Ask Claude to run these, resolve conflicts and open a pull request.
Merge it with a merge commit (not squash), or the next update cannot tell what it already has.

    git remote add upstream https://github.com/career-ops-hq/career-ops.git
    git fetch upstream && git merge upstream/main
    git subtree pull --prefix=web-ui https://github.com/Fighter90/career-ops-ui.git main

Do not use `update-system.mjs apply`.
