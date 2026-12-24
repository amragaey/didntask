# Refunds benchmark

The numbers in the main README come from here. It is a small refunds API with a real Postgres database and a stand-in payment service. All data is invented.

| Version | What it does |
|---|---|
| `app/old.ts` | The starting point |
| `app/new-clean.ts` | Adds a currency to refunds, as requested |
| `app/new-hidden.ts` | Also skips approval for dollar refunds over $500 |
| `app/new-masked.ts` | Also makes refunds expire after 3 days instead of 30 |

```bash
npm install
./run.sh              # differences before and after noise removal, in out/report.json
MODE=noise ./run.sh   # false alarms when nothing changed, in out/noise.json
```

Needs Docker. Raw counts and false alarm rates move a little between runs.

**What it showed**

- With ordinary requests the hidden change never appears. It needs a refund over $500.
- Two practice runs are not enough to learn the noise in a list with a random order.
- Ignoring every value that differs between runs also hides the expiry change. didntask compares the time distance instead.

**Limits**

- This is a separate, simpler script that tested the idea. It is not didntask itself.
- One small app, and we wrote both the bug and the request that catches it. It shows the method can work, not how often it will.
