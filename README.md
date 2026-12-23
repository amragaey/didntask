<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" width="200" alt="Sidecommit, a cat giving the side-eye">
  </picture>
</p>

<h1 align="center">Sidecommit</h1>

<p align="center">
  <em>Gives your agent's pull request the side-eye.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-design%20stage-e8431f?style=flat-square" alt="Status: design stage">
  <img src="https://img.shields.io/badge/for-HTTP%20JSON%20APIs-17140f?style=flat-square" alt="For HTTP JSON APIs">
  <img src="https://img.shields.io/badge/model-optional-17140f?style=flat-square" alt="Model optional">
  <img src="https://img.shields.io/badge/license-MIT-17140f?style=flat-square" alt="MIT license">
</p>

<p align="center">
  <img src="assets/hero.png" width="880" alt="You asked for one thing. It noticed the other one. The request: add a currency to refunds. The code: also stopped asking for approval on refunds over $500.">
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
> **You can't install this yet.** The research and design are written; building the tool comes next. The numbers below come from experiments you can rerun, not from a finished product.

---

You know this cat. You bring it a pull request: 900 lines, green tests, a cheerful description. It doesn't read the description. It looks at one line near the bottom. Then it looks at you.

Sidecommit runs the old and new versions of your API with the same requests, compares what they **do**, and shows one short card: what changed because you asked, what changed anyway, and what nobody checked.

## Before / after

<p align="center">
  <img src="assets/before-after.png" width="880" alt="The diff looks fine. The refund does not. Two of 15 changed lines replace one approval limit with a table that lists euros and pounds but not dollars. The planned card shows 3 requests changed that were not asked for: status went from pending approval to approved, and the payout is now sent at once.">
</p>

The new limit table has euros and pounds. It has no dollars. So every dollar refund over $500 is approved and paid at once. In our experiment, 16 ordinary requests never noticed.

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

Three rules it doesn't bend:

- **Your words are the only request.** Your agent's PR description is shown, but never believed.
- **The agent can explain, not dismiss.** Only a person can accept a finding.
- **It never says "safe".** Identical means identical for the requests that ran.

The whole design, including how an agent might try to cheat it: [docs/DESIGN.md](docs/DESIGN.md).

## Install

Not yet. The cat is not ready to be perceived.

| Milestone | Status |
|---|---|
| Research and design | Done, final approval pending |
| Compare two git versions | Next |
| The card | Planned |
| Match changes to the request, log the agent's guesses | Planned |
| MCP server and pull request comments | Planned |
| Record traffic, generate edge cases | Planned |
| Test on 40+ code changes and publish the results, good or bad | Planned |

## What it won't do

- **Catch what no request triggers.** It tells you what never ran. It can't tell you what would have happened.
- **Review style, speed or your UI.** HTTP JSON APIs only, starting with TypeScript and PostgreSQL.
- **Replace you.** It will mark plenty of changes "unclear". That is on purpose.
- **Stop an agent that holds your personal GitHub token.** To GitHub, that agent is you.

## FAQ

**My agent already wrote tests.**
The cat has seen them. The same agent wrote them.

**Does it need an AI model?**
No. Running code decides whether something changed. A model is optional and only judges whether a change matches your request. Without one, changes are marked "unclear".

**What will the model cost?**
About $0.06 for a run with 10 changes on Claude Sonnet 5.6. That is an estimate, not a measurement.

**Doesn't something like this exist?**
Partly. BehaviorDiff, Tusk Drift and others compare behavior and sort it by intent. We tested or read them and wrote down [what they do well](docs/RESEARCH.md#1-existing-tools). We found none that judges only against your own words *and* shows the gaps on the same card.

**Why "Sidecommit"?**
You asked for a commit. Something came along on the side.

## Contributing

The most useful thing right now is a real story: an unrequested change that got past review. See [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License

[MIT](LICENSE). Do what you like. It'll be watching.
