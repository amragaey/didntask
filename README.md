<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" width="200" alt="didntask: a cat giving the side-eye while pushing a red box off the table">
  </picture>
</p>

<h1 align="center">didntask</h1>

<p align="center">
  <em>You didn't ask for that. The cat noticed.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-early%20version-e8431f?style=flat-square" alt="Status: early version">
  <img src="https://img.shields.io/badge/for-HTTP%20JSON%20APIs-17140f?style=flat-square" alt="For HTTP JSON APIs">
  <img src="https://img.shields.io/badge/model-optional-17140f?style=flat-square" alt="Model optional">
  <img src="https://img.shields.io/badge/license-MIT-17140f?style=flat-square" alt="MIT license">
</p>

<p align="center">
  <img src="assets/hero.png" width="880" alt="You asked for one thing. It noticed the other one. The request: add a currency to refunds. The code: also stopped asking for approval on refunds over $500. A cat keeps the box you asked for on the table and pushes the other one off.">
</p>

<p align="center">
  <a href="#before--after">Before / after</a> &middot;
  <a href="#numbers">Numbers</a> &middot;
  <a href="#how-it-works">How it works</a> &middot;
  <a href="#install">Install</a> &middot;
  <a href="#what-it-wont-do">What it won't do</a> &middot;
  <a href="#faq">FAQ</a>
</p>

> [!IMPORTANT]
> **Early version.** Comparing, finding causes and the card work today. Matching changes to your request doesn't yet, so every change is yours to judge. How often it catches a hidden change has not been measured yet.

---

You know this cat. You bring it a pull request: 900 lines, green tests, a cheerful description. It doesn't read the description. It looks at one line near the bottom. Then it looks at you.

didntask runs the old and new versions of your API with the same requests, compares what they **do**, and shows one short card: what changed because you asked, what changed anyway, and what nobody checked.

## Before / after

<p align="center">
  <img src="assets/before-after.png" width="880" alt="The diff looks fine. The refund does not. Two of 15 changed lines replace one approval limit with a table that lists euros and pounds but not dollars. The card lists 2 changes to judge. The first: status went from pending approval to approved and a payment call is now made, caused by lines 8 and 23.">
</p>

The new limit table has euros and pounds. It has no dollars. So every dollar refund over $500 is approved and paid at once. In our experiment, 16 ordinary requests never noticed.

Here is the card for that change, as printed by `didntask demo`:

```text
Task: "Add a currency field to refunds"
      from the command line, not verified

! 2 changes for you to judge

  C1  3 requests                status: pending_approval -> approved
                                also: new call to PAYMENTS_URL: POST
                                also: no longer calls to PAYMENTS_URL: POST
                                +13 more effects: didntask show C1
                                cause: src/server.ts:8, src/server.ts:23  [proven]

  C2  7 requests                currency added (USD)
                                also: refunds[*].currency added (USD)
                                cause: src/server.ts:10, src/server.ts:29, src/server.ts:58, src/server.ts:60  [proven]

  6 of 14 identical             for the requests that ran
  5 areas not checked           src/server.ts:23: 'pending_approval' never ran
                                src/server.ts:37: 2 changed lines never ran
                                src/server.ts:60: 404, { error: 'refund_not_found' }] never ran
                                routes no request reached: unknown without an OpenAPI file
                                +1 more: didntask show

  Covers only the 14 requests that ran. 7f16ccd -> 11df00e, 20s.
  Evidence: didntask show C1
```

`didntask show C1` prints the old and new value of every difference.

## Numbers

**The problem, measured by someone else**

<p align="center">
  <img src="assets/evidence.png" width="880" alt="11% of an AI agent's code was not needed for the task. 89% of that unneeded code changed how the program behaves. 7,660 successful agent runs, 18 models, figures from SWE-bench Verified.">
</p>

Source: [arXiv 2611.34875](https://arxiv.org/abs/2611.34875). Developers' own patches were about as bad. The cat judges everyone.

**The idea, measured by us**

One small refund API, one requested change, one hidden bug:

| | 16 ordinary requests | Plus 6 edge cases |
|---|---:|---:|
| Raw differences | 223 | 461 |
| After removing noise | 9 | 46 |
| Hidden bug visible? | **No** | **Yes** |

That "No" is why every card lists what was **not** checked. With those same ordinary requests, branch coverage pointed at the exact line that never ran.

<p align="center">
  <img src="assets/noise.png" width="880" alt="False alarms when nothing changed: 18.5% with 2 practice runs, 4.7% with 3, 0.2% with 5. Matching list items by ID instead gave 0% at every setting.">
</p>

We planted the bug and wrote the request that catches it, so this shows the method can work, not how often it will. Full method, limits and competing tools: [docs/RESEARCH.md](docs/RESEARCH.md).

Rerun it (needs Docker and Node 24 or later):

```bash
cd experiments/phase1
npm install
./run.sh
cat out/report.json
```

## How it works

<p align="center">
  <img src="assets/how.png" width="880" alt="1 Replay the same requests on the old and new version. 2 Compare responses, database writes and outgoing calls. 3 Remove noise by comparing old against old. 4 Find the cause by undoing each edit alone. 5 Match the request, where a model may judge and the card says so. 6 Admit the gaps by listing what never ran.">
</p>

Step 5 is not built yet.

Three rules it doesn't bend:

- **Running code decides.** Nothing written in the code, a comment or a commit message can remove a finding.
- **A change can't loosen its own check.** Settings come from the old version. Deleting a request doesn't stop it from running.
- **It never says "safe".** Identical means identical for the requests that ran.

The whole design, including how an agent might try to cheat it: [docs/DESIGN.md](docs/DESIGN.md).

## Install

You need git, Node 22.18 or later, and Docker. It is not on npm yet, so run it from a copy of this repository:

```bash
git clone https://github.com/amragaey/didntask && cd didntask
npm ci && npm run build
node dist/cli.js demo
```

The demo downloads Postgres and Node images the first time. After that it takes about 20 seconds on a 16-core Mac.

**On your own API** (add `alias didntask="node /path/to/this/repo/dist/cli.js"` first):

```bash
cd your-api
didntask init                                   # writes two starter files
# edit them, then commit them to your main branch
git checkout your-agents-branch
didntask check --task "Add a currency to refunds"
```

`didntask.yml` says how to start the app:

```yaml
app:
  dockerfile: Dockerfile
  port: 3000
  health: /health
database:                       # leave out if there is none
  env: DATABASE_URL
  schema: schema.sql            # or migrate: npm run migrate
  seed: seed.sql                # invented data only
services:                       # outside services get a stand-in
  PAYMENTS_URL:
    POST /payouts: { status: 200, body: { ok: true } }
```

`didntask.requests.yml` lists what to replay:

```yaml
scenarios:
  small refund:
    - { request: POST /refunds, body: { orderId: 1, amountCents: 2500 }, expect: 201, save: { refund: id } }
    - GET /refunds/{refund}
```

Exit codes: `0` nothing to decide, `1` changes to judge, `2` something could not be checked.

**What it touches.** The app runs in a container with no internet access, a throwaway database and none of your environment variables. Building the image does use the internet, as any `docker build` does. Results go to `.didntask/`, which git ignores; text that isn't in your code is replaced by a stand-in first.

| Milestone | Status |
|---|---|
| Research and design | Done |
| Compare two git versions | Works |
| The card, with causes and gaps | Works |
| Match changes to the request, log the agent's guesses | Planned |
| MCP server and pull request comments | Planned |
| Record traffic, generate edge cases | Planned |
| Test on 40+ code changes and publish the results, good or bad | Planned |

## What it won't do

- **Catch what no request triggers.** It tells you what never ran. It can't tell you what would have happened.
- **Review style, speed or your UI.** HTTP JSON APIs only. PostgreSQL is the only database it watches. Listing code that never ran works for Node apps only.
- **Compare several requests at once.** They run one after another, so race conditions stay invisible.
- **Replace you.** It shows what changed. You decide whether that is what you wanted.

## FAQ

**My agent already wrote tests.**
The cat has seen them. The same agent wrote them.

**Does it need an AI model?**
No. Running code decides whether something changed. Today there is no model in it at all. Later one may help judge whether a change matches your request, and the card will say so.

**What does it cost?**
Nothing. It runs on your machine and calls no paid service.

**Doesn't something like this exist?**
Partly. BehaviorDiff, Tusk Drift and others compare behavior and sort it by intent. We tested or read them and wrote down [what they do well](docs/RESEARCH.md#1-existing-tools). We found none that judges only against your own words *and* shows the gaps on the same card.

**Why "didntask"?**
Because that is what you say when you find the extra change. The cat says it by pushing things off the table.

## Contributing

The most useful thing right now is a real story: an unrequested change that got past review. See [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License

[MIT](LICENSE). Do what you like. It'll be watching.
