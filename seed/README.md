# Construction Vertical — Demo Mode

This folder houses the **construction-vertical pivot** for DualSide Marketplace
(working name: *BidConnect*) plus a transparently-labeled **demo data
generator** used for sales walkthroughs, dev fixtures, and screenshots.

## What this is — and what it deliberately is not

This is **not** a "fake activity to deceive real users" system. We chose
not to build that. Instead:

- All synthesized rows are stored with `is_demo = 1` and surrounded with
  metadata identifying them as demo entities.
- Synthetic profiles use the `@demo.bidconnect.local` email domain and the
  obviously-synthetic phone format `+91-DEMO-NNNN-NNNN`. No format-valid
  fake GSTINs are generated; demo "GST" fields use the literal prefix
  `DEMO-` so they cannot be mistaken for real registrations.
- Every page that displays demo content shows a persistent **DEMO MODE**
  banner. Customers cannot accidentally encounter demo content thinking it
  is real.
- The public homepage and category/city pages **never mix demo and real
  rows in totals shown to visitors**. Demo data lives in its own database
  file (`marketplace.demo.db`) when `BIDCONNECT_MODE=demo`. In production
  mode the demo file is not loaded.

For why we made these choices, see `docs/DEMO_PRINCIPLES.md`.

## Layout

```
seed/
  README.md                this file
  config.ts                tunables (counts, ranges, kill switches)
  taxonomy/
    categories.json        full construction taxonomy (top + sub)
    cities.json            North-India cities with vendor/buyer weights
  generators/
    generate_demo_vendors.ts
    generate_demo_buyers.ts
    generate_demo_broadcasts.ts
  scheduler/
    broadcast_scheduler.ts demo broadcast pacing (demo mode only)
    quote_engine.ts        demo quote generation + auto-close
    graduation_engine.ts   per-category liquidity tracker
  cleanup/
    cleanup.ts             wipe demo rows transactionally
    audit.ts               integrity checks
  admin/
    (handled in src/routes/admin.ts and public/admin/*.html)
```

## Running the demo generators

The generators only run when `BIDCONNECT_MODE=demo` (see
`src/services/demo-mode.ts`). In production they refuse to start.

```bash
# 1. Set demo mode
export BIDCONNECT_MODE=demo

# 2. Dry-run vendor generation (10 sample vendors, no DB writes)
npx ts-node seed/generators/generate_demo_vendors.ts --dry-run

# 3. Generate 100 vendors for local testing
npx ts-node seed/generators/generate_demo_vendors.ts --count 100

# 4. Generate buyers
npx ts-node seed/generators/generate_demo_buyers.ts --count 100

# 5. Generate broadcasts (one day's worth, ~50)
npx ts-node seed/scheduler/broadcast_scheduler.ts --simulate-day 50

# 6. Audit integrity
npx ts-node seed/cleanup/audit.ts

# 7. Dry-run cleanup (shows what would be deleted)
npx ts-node seed/cleanup/cleanup.ts --dry-run

# 8. Execute cleanup (requires interactive confirmation)
npx ts-node seed/cleanup/cleanup.ts --execute
```

## Demo signature (for admin debugging)

Every demo entity is identifiable in three independent ways:

| Field | Demo signature |
|---|---|
| `is_demo` | `1` (always) |
| `email` | ends with `@demo.bidconnect.local` |
| `phone` | starts with `+91-DEMO-` |
| `gst` | starts with `DEMO-` (vendors only) |
| `seed_metadata` | row exists referencing the entity |

If even one of these is missing on an `is_demo=1` row, `audit.ts` will flag
it. If a row is missing `is_demo` but matches any signature above, that's
also flagged.

## Kill switches

- **`BIDCONNECT_MODE`** env var — must equal `demo` for any demo activity.
  In `production` mode, generators refuse to run and the demo banner does
  not render.
- **`config.SEED_ENABLED`** — boolean kill switch *within* demo mode. Set
  to `false` to pause the scheduler while preserving existing demo rows.
- **`category_liquidity.demo_broadcasts_enabled`** — per-category gate.
  When real vendor count ≥ `REAL_VENDOR_THRESHOLD_PER_CATEGORY`, demo
  broadcasts in that category stop automatically.

## Cleanup guarantees

`cleanup.ts --execute` runs inside a single transaction. If any step
fails, the transaction rolls back. The script aborts with a guard error if
its WHERE clause does not include `is_demo = 1`, so it cannot delete real
data. Every cleanup run is logged to `seed/cleanup/logs/`.
