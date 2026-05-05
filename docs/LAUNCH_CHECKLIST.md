# Launch checklist — Construction vertical

A short, opinionated list to run through before flipping the construction
vertical on for real users. Each item is either a one-line shell command
you run yourself or a manual decision that takes 30 seconds. If anything
in this list is unticked, do not launch.

---

## Schema and integrity

- [ ] `npm run build` succeeds with no TypeScript errors.
- [ ] Run `BIDCONNECT_MODE=demo npx ts-node seed/cleanup/audit.ts` against a
      populated demo DB. All hard checks must be ✅ (informational ℹ️ items
      can have any count).
- [ ] `category_liquidity` has one row per category in `categories.json`.

## Demo-mode hygiene

- [ ] Every demo profile has `is_demo = 1`, `@demo.bidconnect.local` email,
      `+91-DEMO-` phone, `DEMO-` GST prefix (if vendor). Verified by
      `audit.ts`.
- [ ] Production DB (`marketplace.db`) does **not** contain any rows with
      `is_demo = 1`. Verify with:
      `sqlite3 marketplace.db "SELECT COUNT(*) FROM construction_profiles WHERE is_demo = 1"`
      → must be `0`.
- [ ] Loading the homepage with `BIDCONNECT_MODE=production` does **not**
      render the yellow `DEMO ENVIRONMENT` banner.
- [ ] Loading the homepage with `BIDCONNECT_MODE=demo` **does** render the
      banner on every page (homepage, admin, etc.).

## Real-user pipeline

- [ ] POST `/api/profiles/signup` with a real email/phone creates a
      `is_demo=0` row and emits a `real_*_signup` alert.
- [ ] POST `/api/profiles/signup` with `@demo.bidconnect.local` is rejected
      (defense-in-depth: real signups cannot acquire demo signatures).
- [ ] POST `/api/broadcasts` with a real buyer creates a broadcast and
      emits `real_broadcast_posted`.
- [ ] POST `/api/quotes` from a real vendor on a real broadcast creates a
      `is_demo=0` quote and emits `real_quote_submitted`.
- [ ] POST `/api/broadcasts/:id/accept-quote` closes the broadcast and
      writes a deal row.

## Admin dashboard

- [ ] `ADMIN_TOKEN` is set in production env. `/api/admin/*` returns 401
      without it.
- [ ] `/admin/reality-check.html` loads and shows real vs demo summary
      cards.
- [ ] Activity feed updates after a real signup.
- [ ] `/api/admin/export-real-users` returns the expected CSV.

## Notifications

- [ ] `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID` are set if the
      admin wants live alerts (optional; the dashboard still works without).
- [ ] Test: simulate a real signup; the bot posts a message within ~5s.

## Cron / scheduling

- [ ] `seed/scheduler/broadcast_scheduler.ts --once` is scheduled
      (every 30 min recommended) **only on demo environments**.
- [ ] `seed/scheduler/quote_engine.ts --process-pending` runs every 15 min
      (demo only).
- [ ] `seed/scheduler/graduation_engine.ts` runs hourly (demo only).
- [ ] None of the above schedules exist on the production environment.

## Backups

- [ ] `marketplace.db` (production) is backed up nightly. WAL files
      excluded from backup or quiesced via `PRAGMA wal_checkpoint(TRUNCATE)`.
- [ ] Backup retention ≥ 30 days.

## Process

- [ ] CS team has read `docs/DEMO_PRINCIPLES.md`. They know:
      - Demo data exists in a clearly-labeled demo environment.
      - If a real vendor on production asks why they keep losing bids,
        the honest answer is the actual marketplace state — not deflection.
- [ ] First-real-vendor outreach plan is written separately. The first
      30 days of every real vendor's life on the platform have a named
      owner who calls them and personally sources at least one real lead.

## Sign-off

- [ ] Owner: ___________________  Date: ___________
- [ ] All boxes above are ticked.
