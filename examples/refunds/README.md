# Refunds example

`app/` is a small refunds API. Each file in `changes/` replaces `app/src/server.ts`:

| File | What it does |
|---|---|
| `only-asked.ts` | Adds a currency to refunds, as requested |
| `hidden-approval.ts` | Also stops asking for approval on dollar refunds over $500 |
| `hidden-expiry.ts` | Also makes refunds expire after 3 days instead of 30 |
| `refactor.ts` | Tidies the code; behavior stays the same |

`sidecommit demo` runs the second one.
