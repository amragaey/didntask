---
name: didntask
description: Checks whether a code change to an HTTP JSON API did anything the user never asked for. Runs the old and new commits in Docker with the same requests and compares responses, database writes and outgoing calls. Use after changing API code and before opening or merging a pull request, or when the user asks "did you change anything else?", "check for side effects", "is this only what I asked for?" or names didntask.
license: MIT
compatibility: Requires git, Node.js 22.18 or later, and Docker installed and running. Needs internet access the first time.
---

# didntask

Run the check, then show the user the card. The user judges the changes, not you.

## First: is everything installed?

Run this before anything else, including Setup:

```bash
node --version && git --version && docker version --format '{{.Server.Version}}'
```

It needs Node 22.18 or later, git, and a running Docker. If anything is missing, too old or not running, **stop**: tell the user what to install or start, and create no files. Don't install it yourself unless they ask.

If a sandbox, permission or safety check blocks a command, stop there. Show the user the exact command and the reason, and let them approve it or run it themselves. Don't retry it, reword it, or go on without it. A blocked command is not a result.

## Before running

- It compares **commits**. Uncommitted edits are left out. If there are any, ask the user before committing them.
- It needs `didntask.yml`. If the project has none, see Setup.

## Run

```bash
npx -y didntask check --task "<the user's request>"
```

- `--task` must be the **user's own words, copied exactly**. Never your summary, plan or commit message: a change you describe there would be marked as requested. If you don't have their words, leave `--task` out.
- The old version is the commit where the branch started. On the main branch, add `--base <commit before the change>`.
- The first run builds the app and downloads its packages. Start it once in the background. If it is still building after 5 minutes, tell the user they can keep working, and show the card when it is done. Checking on it again and again wastes their usage, and stopping it loses the download.

| Exit code | Meaning |
|---|---|
| 0 | Nothing to decide. This covers only the requests that ran |
| 1 | There are changes for the user to judge |
| 2 | Something could not be checked. Never report this as a pass |

## Report

1. Show the card as printed, including what was not checked.
2. For each change under a `!` line, whether not mentioned or for the user to judge, run `npx -y didntask show C1` (with its id) and say in one or two sentences what it does and which lines cause it.
3. Ask whether to keep or undo it. Don't decide for the user, and don't leave a change out because you think it is harmless.

Never say the change is safe. Never edit `didntask.yml` or remove requests to make a result quieter.

## Setup

1. Run `npx -y didntask init`. It writes `didntask.yml` and `didntask.requests.yml`.
2. Fill in both from the project: the Dockerfile, port, health address, database schema, and requests that reach the changed code. If the Dockerfile has several stages and the app is not the last one, set `app.target`. The app runs without internet: install everything in the Dockerfile, and start the app directly, not through `npx`, `pnpm` or `corepack`. If there is no Dockerfile, write one as `didntask.Dockerfile`. Keep the download small: in a repository with several apps, install only the packages the API needs, and copy the lock file and install before copying the code, so later builds skip the download. Never change the app, or other files such as `AGENTS.md`, to make the check work. Include values on both sides of any limit in that code.
3. Use invented data only. Never copy customer data, secrets or a production address into these files.
4. Show the user the files before the first run. They work before they are committed. To check a change that is already committed, add `--base <the commit before it>`.
5. Once the check works, ask the user whether to commit them. They belong on the main branch, so that later changes can't edit their own check.
