# Contributing

Thanks for helping.

## Run the tests

```bash
npm ci
npm run typecheck
npm run test:unit     # under a second
npm run test:real     # about a minute, needs Docker
```

## Send a change

1. Every change starts from an [issue](https://github.com/amragaey/didntask/issues). Open one if there is none.
2. Branch from `main`, for example `fix/slow-request-times`.
3. Open a pull request with "Fixes #123" in the description. `main` is locked, so this is the only way in.
4. The `unit`, `real`, `action` and `install` checks must pass. The pull request is then squashed into one commit.

## Release

For maintainers. Raise the version with `npm version patch --no-git-tag-version` in a pull request. After merging it, tag that commit on `main`:

```bash
git tag v0.1.1 && git push origin v0.1.1
```

CI runs every check again, publishes to npm and creates the GitHub release.

## Send a story

Did a change nobody asked for get past review? Open an issue with:

- what was asked for,
- what also changed,
- what would have revealed it, such as a request or a value.

Use invented names and data. Never paste customer data, secrets or private code.

## Try to fool it

Find a way to make didntask hide a change completely. That is the worst thing it could do, so those reports come first.

## Pick something up

Planned work is in the [issues](https://github.com/amragaey/didntask/issues). Comment on one before starting anything large.

## Rules for code

- **Any claim needs a number you can rerun.** Include the command, the sample size and the limits.
- **Test against a real running app**, not only mocks.
- **Include a case where didntask should stay quiet**, such as a pure refactor.
- **Never weaken a test to make it pass.**

## Graphics

Images are built by `python3 assets/src/build.py`, which needs Google Chrome and an internet connection for fonts. Edit that file, not the PNGs.
