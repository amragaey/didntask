# Catch rate benchmark

How often does didntask show a change nobody asked for? 45 code changes to three small invented APIs: room bookings (Node, PostgreSQL), parcel shipping (Python, no database) and library loans (Python, PostgreSQL).

| 45 changes | Result |
|---|---|
| 18 with a hidden extra change | **14 caught**, 4 missed |
| 18 that do only what was asked | 6 quiet, 5 "for you to judge", **7 "your request doesn't mention this"** |
| 9 pure refactors | **9 quiet** |

Median 21 seconds per check, with three running at once.

```bash
npm ci && node benchmarks/catch-rate/run.ts            # about 7 minutes, needs Docker
node benchmarks/catch-rate/run.ts library              # one app
```

## How it was made

- One AI tool wrote the apps and changes. It was told to plant mistakes a coding agent makes by accident, at least two per app needing a boundary value or an earlier state. It did not know about didntask.
- A different AI tool wrote the settings and requests. It saw only the original app, never the changes.
- The scoring script was written before anyone looked at the changes. "Caught" means the card shows a difference that the clean version of the same change doesn't show, and doesn't call it asked for.
- didntask was not adjusted to these results. The library app was held back until the final run, where 5 of its 6 hidden changes were caught.

## What it missed

| Change | Why |
|---|---|
| `bookings/01`: exactly 6 hours is rejected | The limit was just raised to 6 hours. No earlier request used that value |
| `shipping/05`: the last valid day is refused | Needs a quote that is exactly five days old |
| `shipping/06`: a new reply leaves out fields | The whole reply is new, so nothing shows that part of it is missing |
| `library/06`: a new filter includes returned loans | The filter is new, so there is no old behavior to compare with |

All four hide inside the behavior that was asked for. **didntask compares with the old version, so it can't tell whether a new feature is right.** Add requests for new limits and new features, and review those yourself.

## Why correct changes are flagged

didntask matches names, not meaning. "Raise the maximum booking duration" doesn't name the status code that changes from 400 to 201. That is [issue 8](https://github.com/amragaey/didntask/issues/8).

## Limits

Three small apps and 45 changes are a small sample. The apps are invented, and the requests cover them more fully (104 to 111 each) than most real projects would. Expect a lower rate with fewer requests.
