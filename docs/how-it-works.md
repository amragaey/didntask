# How didntask works

The technical guide. For the short version, see the [README](../README.md).

- [What it is](#what-it-is)
- [One check from start to finish](#one-check-from-start-to-finish)
- [What gets recorded](#what-gets-recorded)
- [The sealed box](#the-sealed-box)
- [Telling noise from change](#telling-noise-from-change)
- [Finding the lines that did it](#finding-the-lines-that-did-it)
- [Asked or not asked](#asked-or-not-asked)
- [What it admits it didn't check](#what-it-admits-it-didnt-check)
- [Exit codes](#exit-codes)
- [What it can't see](#what-it-cant-see)
- [Where to find it in the code](#where-to-find-it-in-the-code)

## What it is

didntask is a **command-line program**. It runs your API in Docker and compares behavior. There is no AI model inside, and it needs no API key.

The **skill** is a text file that teaches a coding agent when to run the program and how to show you the result. The program works without it.

```mermaid
flowchart LR
  You(["You"]) -->|terminal| CLI
  Agent["Your coding agent<br>reads the skill"] -->|runs the command| CLI
  CI["GitHub Action"] -->|on a pull request| CLI
  CLI["<b>didntask</b><br>ordinary code, no AI"] -->|starts| Docker["Old and new version<br>of your API in Docker"]
  Docker -->|what they did| CLI
  CLI --> Card["The card"]
```

Whoever starts it, the same program decides what goes on the card. An agent can explain a finding, but it can't talk the program out of it.

## One check from start to finish

```mermaid
flowchart TD
  A["Copy the old and new version out of git"] --> B["Build a Docker image of each"]
  B --> C["Replay the same requests:<br>old version 3 times, new version 2 times"]
  C --> D{"Do the old runs<br>explain each other?"}
  D -->|not yet| E["Run the old version 2 more times"] --> F
  D -->|yes| F["Compare old with new, skipping the noise"]
  F --> G["Put edits back to see which one caused each difference"]
  G --> H["Compare each difference with your words"]
  H --> I["Print the card, delete the containers"]
```

- The old version is the point where your branch started, unless you pass `--base`.
- If a version doesn't build or start, the result is **could not check**. It is never a pass.
- One old run starts two seconds later than the others. Otherwise a time saved in whole seconds could look like a fixed value.
- If one version creates more rows than the other, every later ID shifts. didntask then replays with the ID counters lined up.

## What gets recorded

| For each request | How |
|---|---|
| Status, headers and JSON body | from the response |
| Rows added, changed or deleted | from PostgreSQL's own change log (logical decoding), so the app needs no changes |
| Calls to other services | from the stand-in that answers them |
| Crashes and timeouts | by watching the container |

This is how it can catch a refund that answers normally but also sends money: the extra `POST /payouts` is part of the recording.

## The sealed box

Each run gets its own app container, its own network and its own copy of the database.

```mermaid
flowchart LR
  CLI["didntask"] -->|requests| Gate
  subgraph sealed["Docker network without internet"]
    Gate["Gate<br>passes requests in,<br>plays your outside services"] <--> App["Your API"]
    App --> DB[("Throwaway<br>PostgreSQL")]
  end
  App -.->|blocked| Net(("Internet"))
```

- **The gate** passes requests to your app. It also plays the outside services from `didntask.yml`, and answers with the sample replies you wrote there.
- **Your environment variables stay out.** The app gets only what `didntask.yml` sets, plus a few didntask adds itself.
- **Building does use the internet**, like any `docker build`. Running doesn't.
- **On Docker older than 28**, an app could still reach services on your own computer. The card says so.
- **Private text stays off the card.** Text is shown only if it is short and also written in your project's code, such as `approved`. The rest appears as `<text 1, 12 chars>`.

## Telling noise from change

Run the same program twice and IDs, times and list order can differ. So didntask first compares the **old version with itself**. Whatever differs there is noise, but most noise can still be checked in a looser way:

| Varies between old runs | What is still checked |
|---|---|
| Random IDs | They must pair up one to one. If `a81f` stands for `77c2`, it must do so everywhere |
| Times | Their distance from the request. "Expires in 30 days" becoming "3 days" is found |
| Random codes | Each must stand for the same thing everywhere |
| List order | The items are matched. Their order is not checked |
| Anything else | Nothing, except the number of items in a list. The gap list says "varies between runs, not compared", and the card counts the request as "only partly compared" |

A difference counts only if **both** runs of the new version show it. If just one does, the card says that the new version gives different results for the same request.

## Finding the lines that did it

didntask doesn't guess the cause from the diff. It puts edits back and replays:

```mermaid
flowchart TD
  S["The new version behaves differently"] --> T["Put one edit back, replay"]
  T --> Q{"Is the difference gone?"}
  Q -->|yes| P["That edit caused it: <b>proven</b>"]
  Q -->|no| N["Try the next edit"] --> T
  N -->|none left| W["Try edits together,<br>then a whole file"]
  W --> Q2{"Gone now?"}
  Q2 -->|yes| P
  Q2 -->|no| U["cause: unknown"]
```

**Proven** means that the difference disappeared when exactly those edits were undone. There is a time limit. If it runs out, the card says so.

## Asked or not asked

With `--task "your words"`, didntask compares the names in each difference with the words of your request.

| The card says | When |
|---|---|
| **Your request doesn't mention this** | Some part of the change isn't named in your words |
| **For you to judge** | You named the field, but it was changed or removed, or your request rules something out ("don't", "without"), or the change only happens in a case you named |
| **Your request names this** | Only new fields, all named by you. The value is not judged |

These are word rules, not a model. They match names, not meaning: "add an expiry" doesn't match `expiresAt`. They err towards showing you too much.

The words should be yours. An agent that writes its own `--task` could describe its extra change and make it look requested, so the skill tells it not to.

## What it admits it didn't check

- **Changed lines that never ran.** Node and Python 3.12+ can report which lines ran. For other languages the card says "unknown".
- **Routes no request reached**, if you have an OpenAPI file.
- **Values that vary** too much to compare.
- **Setup files that aren't committed** or that the change itself brought along. Settings normally come from the old version, so a change can't loosen its own check.

`didntask show` prints the full list. Known mistakes in this part: [#51](https://github.com/amragaey/didntask/issues/51).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Nothing to decide, for the requests that ran |
| 1 | There are changes for you to judge |
| 2 | Something could not be checked. Never treat it as a pass |

## What it can't see

- Anything your requests don't trigger.
- Whether a new feature is right. It only shows what changed around it.
- Problems that need several requests at the same time, and changes in speed or memory use.
- Saved data outside PostgreSQL. With other databases it compares only responses and calls.
- Work that starts more than a few seconds after a response.

Our numbers, misses included, are in the [catch rate benchmark](../benchmarks/catch-rate).

## Where to find it in the code

| File in [`src/`](../src) | Job |
|---|---|
| `cli.ts` | the commands |
| `check.ts` | runs a check from start to finish |
| `sandbox.ts`, `gate.ts` | containers, networks, database copies, the gate |
| `replay.ts`, `decoding.ts` | sends requests, reads what was saved |
| `compare.ts`, `values.ts` | noise and differences |
| `cause.ts` | puts edits back |
| `request.ts` | compares differences with your words |
| `coverage.ts`, `python.ts` | which lines ran |
| `clean.ts`, `card.ts` | hides private text, prints the card |
