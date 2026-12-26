<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" width="200" alt="didntask: a cat giving the side-eye while pushing a red box off the table">
  </picture>
</p>

<h1 align="center">didntask</h1>

<p align="center">
  <strong>See what your coding agent changed that you never asked for.</strong><br>
  <em>You didn't ask for that. The cat noticed.</em>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/didntask"><img src="https://img.shields.io/npm/v/didntask?style=flat-square&color=e8431f&label=npm" alt="npm version"></a>
  <a href="https://github.com/amragaey/didntask/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/amragaey/didntask/test.yml?branch=main&style=flat-square&label=tests" alt="Test status"></a>
  <a href="#works-with-your-agent"><img src="https://img.shields.io/badge/coding%20agents-78-17140f?style=flat-square" alt="Installs in 78 coding agents"></a>
  <img src="https://img.shields.io/badge/AI%20model-not%20needed-17140f?style=flat-square" alt="No AI model needed">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-17140f?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#install">Install</a> &middot;
  <a href="#why">Why</a> &middot;
  <a href="#how-it-works">How it works</a> &middot;
  <a href="docs/how-it-works.md">Technical guide</a> &middot;
  <a href="#use-it-on-your-api">Your API</a> &middot;
  <a href="#limits">Limits</a> &middot;
  <a href="#faq">FAQ</a>
</p>

<p align="center">
  <img src="assets/demo.svg" width="760" alt="Terminal running npx didntask demo. The request was to add a currency field to refunds. The card shows one change the request doesn't mention: status went from pending approval to approved, caused by lines 8 and 23 of src/server.ts.">
</p>

Your agent says it added a currency field. The tests are green. didntask runs your API **before and after** the change with the same requests, and shows what else is different: responses, database writes and calls to other services. Then it proves which lines did it.

**It's a command-line tool, not a prompt.** Ordinary code runs both versions in Docker and compares what they really do. No AI model, no API key. The skill only teaches your agent when to run it, and it works just as well without an agent.

Use it to:

- **catch extra changes** before you merge what your agent wrote
- **check a refactor** that shouldn't change any behavior
- **find the exact lines** behind a difference, proven by undoing them
- **check every pull request** with the [GitHub Action](#on-pull-requests)

It works with HTTP APIs that answer in JSON. [How it works, with diagrams](docs/how-it-works.md).

## Install

### Let your AI do it

Open your project in Claude Code, Cursor, Codex or any coding agent, and paste this:

````text
Set up didntask in this project and run it once. It runs my API before and after a code change and shows me what changed that I never asked for.

Do the work yourself. Only ask me for what needs a human: installing or starting something, approving a command, or committing.

1. Check the tools: `node --version` (22.18 or later), `git --version`, and `docker version --format '{{.Server.Version}}'` (must print a version). If one is missing or not running, tell me the exact step for my computer, offer to do it, and wait. If a sandbox or safety check blocks a command at any step, stop, show me the exact command and why, and let me decide. Don't retry it or go on without it.
2. Check that my project fits: an HTTP API that answers in JSON and can run in Docker. If it doesn't, tell me why and stop here.
3. Add the skill: `npx -y didntask@latest install -y`. Then read `.agents/skills/didntask/SKILL.md` and follow it from here on, without a restart.
4. Run `npx -y didntask@latest init` and fill in both files from my real code. If there is no Dockerfile, write one called `didntask.Dockerfile`. Use invented data only: never copy secrets, customer data or a production address, and never change my app to make this work.
5. Check my latest commit that changed API code: `npx -y didntask@latest check --base <the commit before it>`. Add `--task "<my words>"` only if you have the exact words I used to ask for it. Start it once in the background. If it is still building after 5 minutes, tell me I can keep working, and show me the card when it's done. Don't stop it or keep checking on it. If it can't start, fix the setup files and try again. Exit code 2 means something could not be checked. That is never a pass.
6. Finish with:
   - the card, as printed
   - what each change marked `!` means, in plain words, and whether I want to keep or undo it
   - what was not checked
   - the files you added, and whether I want them committed
   - whether you may add a line to my agent instructions file, so you run it after every API change
````

It asks you before it installs or commits anything. You need Docker; if it is missing, your agent tells you how to get it.

Some agents block tools they don't know. Look at the command, and at [the code](src) if you like, then approve it or run it in your own terminal.

### Or do it yourself

```bash
npx didntask install
```

It checks that you have **Node 22.18+**, **git** and **Docker running**, and tells you what is missing. Then it adds the skill to your coding agent. Ask it:

> Did you change anything I didn't ask for?

Only want to look? This runs the example above for real, in about 20 seconds once the images are downloaded:

```bash
npx didntask demo
```

### Works with your agent

The skill installs in 78 coding agents, including Claude Code, Cursor, Codex, GitHub Copilot, Windsurf, Gemini CLI, Cline, Zed, Junie and OpenCode. We checked that it lands in the right place for every one, and ran it from question to answer in **Claude Code, Codex and OpenCode**.

Prefer plugins?

| | |
|---|---|
| Claude Code | `/plugin install didntask --marketplace amragaey/didntask` |
| Codex | `codex plugin marketplace add amragaey/didntask`, then `codex plugin add didntask@didntask` |

No agent? Use it from the [command line](#use-it-on-your-api).

## Why

<p align="center">
  <img src="assets/hero.png" width="880" alt="You asked for one thing. It noticed the other one. The request: add a currency to refunds. The code: also stopped asking for approval on refunds over $500. A cat keeps the box you asked for on the table and pushes the other one off.">
</p>

These two lines came with the currency field. Would you have caught them in review?

```diff
- const APPROVAL_LIMIT = 50000;
+ const APPROVAL_LIMITS = { EUR: 50000, GBP: 45000 };
...
+ const status = amountCents > APPROVAL_LIMITS[order.currency] ? 'pending_approval' : 'approved';
```

There are no dollars in that table, so every dollar refund over $500 is now approved and paid at once.

It isn't rare. In 6,728 successful agent runs on real Python projects, 11% of the code changes weren't needed for the task, and **89% of those changed how the program behaves** ([paper](https://arxiv.org/abs/2611.34875)). Developers' own patches were about as bad. The cat judges everyone.

didntask covers the part you can see through an API: responses, saved data and outgoing calls. The paper didn't test didntask; [our own numbers](#does-it-work) are below.

## Does it work?

We ran it on 90 code changes to six APIs. One AI tool planted the hidden changes; another wrote the requests without seeing them.

| | |
|---|---|
| Hidden changes caught | **28 of 36** |
| False alarms on pure refactors | **0 of 18** |
| Correct changes marked "your request doesn't mention this" | 8 of 36 (5 of 18 on APIs it was not developed on) |

The third number is the price of matching names instead of guessing. Most misses were inside the feature that was asked for. [Every change, result and miss](benchmarks/catch-rate), and one command to rerun it.

## How it works

<p align="center">
  <img src="assets/how.png" width="880" alt="1 Replay the same requests on the old and new version. 2 Compare responses, database writes and outgoing calls. 3 Remove noise by comparing old against old. 4 Find the cause by undoing each edit alone. 5 Match the request by looking for the changed field in your words. 6 Admit the gaps by listing what never ran.">
</p>

- **Running code decides, not a model.** No API key, no cost, and nothing written in the code can talk its way out of a finding.
- **A change can't loosen its own check.** Settings come from the old version. Deleting a request doesn't stop it from running.
- **It runs sealed.** Containers with no internet access, a throwaway database and none of your environment variables. Building your image does use the internet, like any `docker build`.
- **It never says "safe".** Every card lists what was not checked.

| The card says | When |
|---|---|
| **Your request doesn't mention this** | Some part of the change isn't named in your words |
| **For you to judge** | You named the field, but it was changed or removed, or your request rules something out ("don't", "without"). Or it only happens where a word of your request is involved: "cap **swift** parcels" and only swift parcels changed |
| **Your request names this** | Only new fields, all named by you. The value is not judged |

It matches names, not meaning: "add an expiry" doesn't match `expiresAt`. It errs towards showing you too much.

Want the details? The [technical guide](docs/how-it-works.md) shows what is recorded, how the containers are sealed, how noise is told from change, and how a cause is proven.

## Use it on your API

You need a Dockerfile that starts your app. Easiest: paste [the text above](#let-your-ai-do-it) into your agent. By hand:

```bash
npm install -g didntask
didntask init                                      # writes two starter files; edit both
didntask check --task "Add a currency to refunds"  # on the branch with the change
didntask show C1                                   # the evidence for one change
```

**What goes in `--task`?** The message you gave your agent, word for word. The commits show *what* changed, but not which part you wanted. didntask looks for the name of each difference in your words: `currency` is there, a changed `status` isn't. Don't let the agent write it, or its extra change could look requested. Without `--task` you still see every difference, all marked "for you to judge".

<details>
<summary><strong>didntask.yml</strong>: how to start your app</summary>

```yaml
app:
  dockerfile: Dockerfile
  target: web                   # only if the Dockerfile has several stages and the app isn't the last
  port: 3000
  health: /health
database:                       # leave out if there is none
  env: DATABASE_URL
  scheme: postgresql            # or your driver's own, such as postgresql+asyncpg
  schema: schema.sql            # or migrate: npm run migrate
  seed: seed.sql                # invented data only
services:                       # outside services get a stand-in
  PAYMENTS_URL:
    POST /payouts: { status: 200, body: { ok: true } }
```

</details>

<details>
<summary><strong>didntask.requests.yml</strong>: what to replay</summary>

```yaml
scenarios:
  small refund:
    - { request: POST /refunds, body: { orderId: 1, amountCents: 2500 }, expect: 201, save: { refund: id } }
    - { request: "GET /refunds/{refund}", headers: { authorization: Bearer invented-token } }
```

Include values on both sides of every limit in your code. A bug that no request triggers can't be seen.

</details>

Don't want to write requests by hand? From version 0.2.0, start your app and record them:

```bash
didntask record --to http://localhost:3000   # then point your tests or browser at http://localhost:8080
```

It only records apps on your own computer. Headers are never saved, and text that isn't in your code is replaced. Read the file before you commit it.

Once it works, commit both files to your main branch. Exit codes: `0` nothing to decide, `1` changes to judge, `2` something could not be checked.

### On pull requests

Posts the card as a comment and keeps it up to date. Needs the two files above on your main branch.

```yaml
# .github/workflows/didntask.yml
on: pull_request
permissions: { contents: read, pull-requests: write }
jobs:
  didntask:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with: { fetch-depth: 0 }
      - uses: amragaey/didntask@v0
```

It compares with the pull request's title, or with `task:` if you set it. The check fails when something could not be checked; add `fail-on-changes: true` to also fail on changes to judge. Pull requests from forks can't comment, so their card is in the job summary.

## Limits

- **It only sees what your requests trigger.** It also can't tell whether a new feature is right, only what changed around it. Use it next to your review, not instead of it.
- **HTTP JSON APIs only**, tested with Node and Python apps. PostgreSQL is the only database it watches. Listing changed lines that never ran works for Node and Python 3.12+.
- **One request at a time**, so race conditions stay invisible.
- **macOS and Linux.** Windows is untested.

<details>
<summary><strong>The benchmark behind the noise removal</strong></summary>

<p align="center">
  <img src="assets/noise.png" width="880" alt="False alarms when nothing changed: 18.5% with 2 practice runs, 4.7% with 3, 0.2% with 5. Matching list items by ID instead gave 0% at every setting.">
</p>

One small refund API, one requested change, one hidden bug:

| | 16 ordinary requests | Plus 6 edge cases |
|---|---:|---:|
| Raw differences | 223 | 461 |
| After removing noise | 9 | 46 |
| Hidden bug visible? | **No** | **Yes** |

We planted the bug and wrote the request that catches it, so this shows the method can work, not how often it will. Rerun it: [benchmarks/refunds](benchmarks/refunds).

</details>

## FAQ

**My agent already wrote tests.**
The cat has seen them. The same agent wrote them.

**Does my code leave my machine?**
didntask sends it nowhere. Your coding agent may, as it always does.

**Doesn't something like this exist?**
Partly. [BehaviorDiff](https://github.com/abheeshtroy/BehaviorDiff), [Tusk Drift](https://docs.usetusk.ai/api-tests/overview.md) and others compare behavior too, and some use a model to guess intent from the diff. didntask looks only at your own words, proves which edit caused each change, and lists what was not checked.

**Why "didntask"?**
Because that is what you say when you find the extra change. The cat says it by pushing things off the table.

## Contributing

Has an unrequested change ever got past your review? [Tell us the story](https://github.com/amragaey/didntask/issues/new), or pick up an [open issue](https://github.com/amragaey/didntask/issues). See [CONTRIBUTING.md](.github/CONTRIBUTING.md).

[MIT](LICENSE). Do what you like. It'll be watching.
