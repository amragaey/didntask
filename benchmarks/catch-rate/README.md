# Catch rate benchmark

How often does didntask show a change nobody asked for? 90 code changes to six small invented APIs, three in Node and three in Python, four of them with PostgreSQL.

| 90 changes | Result |
|---|---|
| 36 with a hidden extra change | **28 caught**, 8 missed |
| 36 that do only what was asked | 13 quiet, 15 "for you to judge", **8 "your request doesn't mention this"** |
| 18 pure refactors | **18 quiet** |

Median 23 seconds per check, with three running at once.

```bash
npm ci && node benchmarks/catch-rate/run.ts            # about 15 minutes, needs Docker
node benchmarks/catch-rate/run.ts library              # one app
```

## Two halves

After 0.2.0, didntask learned to recognise requests that describe a case, such as "cap **swift** parcels". That was developed on the first three apps. The other three were made for this test and stayed unopened until the code was finished, so **trust the second column more**.

| | bookings, shipping, library | tickets, meals, gym (unseen) |
|---|---:|---:|
| Correct changes marked "doesn't mention this", 0.2.0 | 7 of 18 | 8 of 18 |
| The same, now | 3 of 18 | **5 of 18** |
| Hidden changes caught, before and now | 14 of 18 | 14 of 18 |
| Caught, but now "for you to judge" instead of "doesn't mention this" | 0 | 1 |

A review after the unseen run fixed two mistakes in the new rule. Only one request contained a word they affect; its app was run again and no label changed.

## How it was made

- One AI tool wrote the apps and changes. It was told to plant mistakes a coding agent makes by accident, at least two per app needing a boundary value or an earlier state. It did not know about didntask.
- A different AI tool wrote the settings and requests. It saw only the original app, never the changes.
- The scoring rule was written before anyone looked at the changes. "Caught" means the card shows a difference that the clean version of the same change doesn't show, and doesn't call it asked for.

## What it missed

| Change | Why |
|---|---|
| `bookings/01`: exactly 6 hours is rejected | The limit was just raised to 6 hours. No earlier request used that value |
| `shipping/05`: the last valid day is refused | Needs a quote that is exactly five days old |
| `shipping/06`: a new reply leaves out fields | The whole reply is new, so nothing shows that part of it is missing |
| `library/06`: a new filter includes returned loans | The filter is new, so there is no old behavior to compare with |
| `tickets/05`: a repeated refund fails once the event has started | Needs an event that has started in the meantime |
| `meals/04`: a manager can cancel an order that is ready, not only one that is cooking | No request tried it |
| `meals/06`: a new filter switches off another filter | The filter is new, so there is no old behavior to compare with |
| `gym/02`: a coach can also start a membership | No request tried it |

Most hide inside the behavior that was asked for. **didntask compares with the old version, so it can't tell whether a new feature is right.** Add requests for new limits and new features, and review those yourself.

## Why correct changes are still flagged

didntask matches words, not meaning. "Let customers schedule deliveries up to ten days ahead" doesn't name the status code that changes. It errs towards showing you too much.

## Limits

Six small apps and 90 changes are a small sample. The apps are invented, and the requests cover them more fully (92 to 114 each) than most real projects would. Expect a lower rate with fewer requests.
