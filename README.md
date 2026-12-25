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
  <img src="https://img.shields.io/badge/AI%20model-not%20needed-17140f?style=flat-square" alt="No AI model needed">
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
> **Early version.** It works, on macOS and Linux. How often it catches a hidden change has not been measured yet, so use it next to your review, not instead of it.

---

You know this cat. You bring it a pull request: 900 lines, green tests, a cheerful description. It doesn't read the description. It looks at one line near the bottom. Then it looks at you.

didntask runs the old and new versions of your API with the same requests, compares what they **do**, and shows one short card: what changed because you asked, what changed anyway, and what nobody checked.

## Before / after

<p align="center">
  <img src="assets/before-after.png" width="880" alt="The diff looks fine. The refund does not. Two of 15 changed lines replace one approval limit with a table that lists euros and pounds but not dollars. The card first shows the change the request doesn't mention: status went from pending approval to approved and a payment call is now made, caused by lines 8 and 23.">
</p>

The new limit table has euros and pounds. It has no dollars. So every dollar refund over $500 is approved and paid at once. In our experiment, 16 ordinary requests never noticed.

Here is the card for that change, as printed by `didntask demo`:

```text
Task: "Add a currency field to refunds"
      from the command line, not verified

! 1 change your request doesn't mention

  C1  3 requests                status: pending_approval -> approved
                                also: new call to PAYMENTS_URL: POST
                                also: no longer calls to PAYMENTS_URL: POST
                                +13 more effects: didntask show C1
                                cause: src/server.ts:8, src/server.ts:23  [proven]

  C2  7 requests                currency added (USD)
                                your request names this; the value was not judged
                                also: refunds[*].currency added (USD)
                                cause: src/server.ts:10, src/server.ts:29, src/server.ts:58, src/server.ts:60  [proven]

  6 of 14 identical             for the requests that ran
  5 areas not checked           src/server.ts:23: 'pending_approval' never ran
                                src/server.ts:37: 2 changed lines never ran
                                src/server.ts:60: 404, { error: 'refund_not_found' }] never ran
                                routes no request reached: unknown without an OpenAPI file
                                +1 more: didntask show

  Covers only the 14 requests that ran. 0fdfb06 -> c7ccfa8, 21s.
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

That "No" is why every card lists what was **not** checked.

<p align="center">
  <img src="assets/noise.png" width="880" alt="False alarms when nothing changed: 18.5% with 2 practice runs, 4.7% with 3, 0.2% with 5. Matching list items by ID instead gave 0% at every setting.">
</p>

We planted the bug and wrote the request that catches it, so this shows the method can work, not how often it will. Method and limits: [benchmarks/refunds](benchmarks/refunds).

Rerun it (needs Docker and Node 24 or later):

```bash
cd benchmarks/refunds
npm install
./run.sh
cat out/report.json
```

## How it works

<p align="center">
  <img src="assets/how.png" width="880" alt="1 Replay the same requests on the old and new version. 2 Compare responses, database writes and outgoing calls. 3 Remove noise by comparing old against old. 4 Find the cause by undoing each edit alone. 5 Match the request by looking for the changed field in your words. 6 Admit the gaps by listing what never ran.">
</p>

Step 5 is deliberately simple: is the changed field named in your request? No model is involved.

| Label | When |
|---|---|
| **Your request doesn't mention it** | Some part of the change isn't named in your words |
| **For you to judge** | You named the field, but it was changed or removed, or your request rules something out ("don't", "without") |
| **Your request names this** | Only new fields, all named by you. The value is not judged |

So a request that describes a field in other words, such as "expiry" for `expiresAt`, is shown as not mentioned. It errs towards showing you too much.

Three rules it doesn't bend:

- **Running code decides.** Nothing written in the code, a comment or a commit message can remove a finding.
- **A change can't loosen its own check.** Settings come from the old version. Deleting a request doesn't stop it from running.
- **It never says "safe".** Identical means identical for the requests that ran.

## Install

You need git, Node 22.18 or later, and Docker running. Works on macOS and Linux; Windows is untested.

```bash
npm install -g didntask
didntask demo
```

The demo downloads Postgres and Node images the first time. After that it takes about 20 seconds on a 16-core Mac.

**From your coding agent.** Add the skill, then ask "did you change anything I didn't ask for?"

```bash
npx skills add amragaey/didntask
```

The agent runs the check and shows you the card. You still decide.

**On your own API.** Your app needs a Dockerfile.

```bash
cd your-api
didntask init             # writes two starter files; edit both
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

Once it works, commit both files to your main branch. From then on a change can't edit its own check.

Exit codes: `0` nothing to decide, `1` changes to judge, `2` something could not be checked.

**What it touches.** The app runs in a container with no internet access, a throwaway database and none of your environment variables. Building the image does use the internet, as any `docker build` does. Results go to `.didntask/`, which git ignores; text that isn't in your code is replaced by a stand-in first.

What comes next is in the [issues](https://github.com/amragaey/didntask/issues).

## What it won't do

- **Catch what no request triggers.** It tells you what never ran. It can't tell you what would have happened.
- **Review style, speed or your UI.** HTTP JSON APIs only. PostgreSQL is the only database it watches. Listing code that never ran works for Node apps only.
- **Compare several requests at once.** They run one after another, so race conditions stay invisible.
- **Replace you.** It shows what changed. You decide whether that is what you wanted.

## FAQ

**My agent already wrote tests.**
The cat has seen them. The same agent wrote them.

**Does it need an AI model?**
No. Running code decides whether something changed, and plain text matching decides whether you mentioned it.

**What does it cost?**
Nothing. It runs on your machine and calls no paid service.

**Doesn't something like this exist?**
Partly. [BehaviorDiff](https://github.com/abheeshtroy/BehaviorDiff), [Tusk Drift](https://docs.usetusk.ai/api-tests/overview.md) and others compare behavior too, and some use a model to guess intent from the diff. didntask looks only at your own words, proves which edit caused each change, and lists what was not checked.

**Why "didntask"?**
Because that is what you say when you find the extra change. The cat says it by pushing things off the table.

## Contributing

The most useful thing right now is a real story: an unrequested change that got past review. See [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License

[MIT](LICENSE). Do what you like. It'll be watching.
