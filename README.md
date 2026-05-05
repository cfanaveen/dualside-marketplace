# DualSide Marketplace · BidConnect (Construction Vertical)

An AI-powered two-sided marketplace built with Claude (claude-opus-4-6),
TypeScript, Express, and SQLite. The `feature/construction-mvp` branch
adds a North-India construction vertical (working name **BidConnect**)
on top of the original DualSide product/seller/buyer model.

## Quick orientation

- `src/` — Express API. Original buyer/seller routes are preserved; new
  construction routes live at `/api/profiles`, `/api/broadcasts`,
  `/api/quotes`, `/api/admin`, `/api/activity`.
- `seed/` — taxonomy, demo-data generators, schedulers, cleanup, and
  audit tooling for the construction vertical's demo environment.
- `public/` — original landing + buyer/seller portals plus the new
  `construction.html` landing and `admin/reality-check.html` dashboard.
- `docs/DEMO_PRINCIPLES.md` — what the demo environment is for and what
  it is deliberately not. Read this first if you're touching `seed/`.
- `docs/LAUNCH_CHECKLIST.md` — pre-launch sign-off list.

## Modes

The app runs in one of two modes via the `BIDCONNECT_MODE` env var:

| Mode | DB file | Demo banner | Generators allowed |
|---|---|---|---|
| `production` (default) | `marketplace.db` | hidden | refused |
| `demo` | `marketplace.demo.db` | rendered on every page | allowed |

The two databases are separate files. Demo data cannot leak into
production — even a hostile prompt can't make it happen, because the
production environment never opens the demo file.

## Run it

```bash
npm install
cp .env.example .env       # add ANTHROPIC_API_KEY

# Production-shaped run (small, real-only data)
npm run dev

# Demo-shaped run (synthetic data for sales walkthroughs / dev fixtures)
BIDCONNECT_MODE=demo npm run dev
```

Then open http://localhost:3000 — production shows the original
DualSide landing; demo shows the BidConnect construction landing with a
sticky `DEMO ENVIRONMENT` banner.

## Generating demo data (demo mode only)

```bash
export BIDCONNECT_MODE=demo

# Sample 10 vendors as JSON, no DB writes
npx ts-node seed/generators/generate_demo_vendors.ts --dry-run

# 100 vendors and buyers for local poke-testing
npx ts-node seed/generators/generate_demo_vendors.ts --count 100
npx ts-node seed/generators/generate_demo_buyers.ts  --count 100

# Generate a day's worth of broadcasts + quotes
npx ts-node seed/scheduler/broadcast_scheduler.ts --simulate-day 50

# Auto-close overdue broadcasts (cron this every 15 min in demo env)
npx ts-node seed/scheduler/quote_engine.ts --process-pending

# Refresh per-category liquidity (cron hourly in demo env)
npx ts-node seed/scheduler/graduation_engine.ts

# Audit integrity + safe cleanup
npx ts-node seed/cleanup/audit.ts
npx ts-node seed/cleanup/cleanup.ts --dry-run
npx ts-node seed/cleanup/cleanup.ts --execute --confirm
```

## Construction-vertical APIs (real-user pipeline)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/profiles/signup` | Vendor / buyer signup. Writes `is_demo=0`. |
| GET  | `/api/profiles/:userId` | Fetch profile. |
| POST | `/api/broadcasts` | Real buyer posts a requirement. |
| GET  | `/api/broadcasts?vendor_id=...` | Vendor's feed. Real vendors see real broadcasts; demo vendors see demo broadcasts. Cross-leakage is blocked. |
| GET  | `/api/broadcasts/:id` | Broadcast detail. |
| GET  | `/api/broadcasts/:id/quotes` | Quotes on a broadcast. |
| POST | `/api/broadcasts/:id/accept-quote` | Buyer picks a winner; closes the broadcast and writes a deal row. |
| POST | `/api/quotes` | Vendor submits a quote. Demo→real combinations are rejected. |
| GET  | `/api/activity/stats` | Public counts, mode-filtered. |
| GET  | `/api/activity/recent-activity` | Public ticker, mode-filtered. |
| GET  | `/api/admin/summary` | Real vs demo counts (auth required). |
| GET  | `/api/admin/alerts` | Real-user alert feed. |
| GET  | `/api/admin/liquidity` | Per-category liquidity ledger. |
| POST | `/api/admin/liquidity/recalculate` | Refresh counts; auto-graduate categories. |

Admin endpoints require `x-admin-token: <ADMIN_TOKEN>`. In dev with no
`ADMIN_TOKEN` set, only `127.0.0.1` is permitted.

## Original DualSide marketplace

## Features

### Buyer Portal
- Browse & search products with category filters and sorting
- **AI Recommendations** — describe what you want, Claude finds the best matches
- **AI Shopping Assistant** — streaming chat powered by Claude with full product knowledge
- **AI Product Q&A** — ask questions about any product, Claude answers from the description
- **AI Review Summarizer** — Claude analyzes all reviews and extracts pros/cons
- Place orders and track purchase history
- Submit reviews with star ratings

### Seller Portal
- Dashboard with revenue, order count, and rating stats
- Manage product listings (create, edit, delete)
- **AI Description Generator** — enter key features, Claude writes compelling copy
- **AI Pricing Optimizer** — Claude suggests price range based on product & market
- **AI Tag Generator** — Claude generates SEO keywords for better discoverability
- **AI Business Insights** — Claude analyzes shop performance and gives actionable advice
- Low stock alerts and recent order tracking

## Tech Stack

- **Backend**: TypeScript, Node.js, Express
- **AI**: Anthropic Claude claude-opus-4-6 (adaptive thinking, streaming)
- **Database**: SQLite via `better-sqlite3`
- **Frontend**: Vanilla HTML/CSS/JS (no build step)

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Set your API key
cp .env.example .env
# Edit .env and add your ANTHROPIC_API_KEY

# 3. Build and start
npm run build
npm start

# Or for development (requires ts-node)
npm run dev
```

Open http://localhost:3000

## Project Structure

```
src/
  server.ts          # Express server entry point
  db.ts              # SQLite schema, seed data, types
  services/
    claude.ts        # All Claude API integrations
  routes/
    buyer.ts         # Buyer API endpoints + AI routes
    seller.ts        # Seller API endpoints + AI routes
public/
  index.html         # Landing page
  buyer.html         # Buyer portal
  seller.html        # Seller portal
  styles.css         # Shared styles
```

## Claude AI Integration Points

| Feature | Claude Capability |
|---------|------------------|
| Product Description | Adaptive thinking + copywriting |
| Pricing Suggestion | Adaptive thinking + market reasoning |
| Tag Generation | Keyword extraction |
| Product Q&A | Factual reasoning from description |
| Review Summary | Sentiment analysis + summarization |
| Recommendations | Adaptive thinking + preference matching |
| Shopping Chat | Streaming SSE conversation |
| Business Insights | Adaptive thinking + business analysis |
