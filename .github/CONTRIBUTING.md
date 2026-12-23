# Contributing

Thanks for helping.

## Run the tests

```bash
npm ci
npm run typecheck
npm run test:unit     # under a second
npm run test:real     # about a minute, needs Docker
```

## Send a story

Did a change nobody asked for get past review? Open an issue with:

- what was asked for,
- what also changed,
- what would have revealed it, such as a request or a value.

Use invented names and data. Never paste customer data, secrets or private code.

## Challenge the design

Read [docs/DESIGN.md](../docs/DESIGN.md) and look for a way to make Sidecommit call an unrequested change "as you asked", or hide one completely. That is the worst thing it could do, so those reports come first.

## Rules for code

- **Any claim needs a number you can rerun.** Include the command, the sample size and the limits.
- **Test against a real running app**, not only mocks.
- **Include a case where Sidecommit should stay quiet**, such as a pure refactor.
- **Never weaken a test to make it pass.**

## Graphics

Images are built by `python3 assets/src/build.py`, which needs Google Chrome and an internet connection for fonts. Edit that file, not the PNGs.
