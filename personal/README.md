# Customised career-ops

A copy of [career-ops](https://github.com/career-ops-hq/career-ops) with
[career-ops-ui](https://github.com/Fighter90/career-ops-ui) in `web-ui/`, set up to run
on Render, with changes made in Claude Code cloud sessions. Both are by their original authors
under the MIT licence (see `LICENSE` and `web-ui/LICENSE`). Personal files are kept in a
separate private repository.

## Use the web UI
Visit the Render address and sign in (any username, the `APP_PASSWORD`). Render builds
`deploy/Dockerfile` as described in `render.yaml` and redeploys on every commit to `main`.
Saves are pushed to the private repo within seconds; it is pulled every minute.

## Change something
Use a Claude Code cloud session with both this repository and the private one attached.

## Take in upstream changes
Ask Claude to run these, resolve conflicts and open a pull request.
Merge it with a merge commit (not squash), or the next update cannot tell what it already has.

    git remote add upstream https://github.com/career-ops-hq/career-ops.git
    git fetch upstream && git merge upstream/main
    git subtree pull --prefix=web-ui https://github.com/Fighter90/career-ops-ui.git main

Do not use `update-system.mjs apply`.
