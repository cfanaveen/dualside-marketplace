# Demo-Mode Principles

These principles govern how we use synthesized data in BidConnect. They
exist so engineers, founders, and customer-success people all make the
same calls when judgment is needed.

## Why this document exists

Two-sided marketplaces have a real cold-start problem. The standard
"fake activity" answer creates a different problem: real vendors paying
to compete against ghosts, real buyers making purchase decisions on
inflated competitive context, and an organization that has to lie to
keep the story consistent. We're solving cold-start a different way —
real founder-led sourcing on the production environment, plus a
clearly-labeled demo environment that we use for sales and product
demos. This doc draws the line.

## Hard rules

1. **Demo data is never presented to a real prospective buyer or vendor
   as if it were real activity.** A real vendor signing up sees real
   broadcasts only. A real buyer browsing the platform sees the platform
   as it actually is, with the actual count of registered vendors.

2. **Every demo entity carries `is_demo = 1` plus three independent
   signatures** (email domain, phone format, optional GST prefix). Any
   one of those should be enough for an admin to spot demo data at
   triage time.

3. **No format-valid synthetic GSTINs.** A 15-character string that
   happens to pass GST checksum could be mistaken for a real
   registration. Demo records use a literal `DEMO-` prefix and a
   non-format-valid suffix. This is non-negotiable — the regulatory and
   reputational tail risk dwarfs any cold-start benefit.

4. **Demo and production modes are separated by an env flag and a
   separate database file** (`marketplace.demo.db` vs
   `marketplace.db`). A bug, a misclick, or a hostile prompt cannot
   cause demo rows to leak into production.

5. **Customer-facing UI shows a banner whenever demo data is in play.**
   The banner says "Demo environment — these listings are for
   demonstration purposes." It is sticky, not dismissible, and visible
   on every page.

6. **Customer support is briefed to be honest.** If anyone asks about
   demo data: yes, the marketplace has a demo environment for sales
   walkthroughs; no, production listings are not synthetic; here is the
   exact count of vendors registered today.

## Soft rules (judgment calls)

7. **Founder-led sourcing is encouraged.** Calling 50 contractors,
   getting them to sign up, and personally driving early demand is the
   right cold-start strategy. That's not deception — that's sales.

8. **Aggregated public directory data is acceptable** if it lists real
   businesses with their real names, addresses, and verifiable details,
   and if those businesses are flagged as "unclaimed" until the owner
   verifies the listing. (Yelp, JustDial, IndiaMART all started this
   way.) This is a different motion than the demo environment and
   would need its own design doc.

9. **Activity widgets count real activity only on production.** The
   homepage stat strip in production reads the real `users`,
   `broadcasts`, `deals` tables filtered to `is_demo = 0`. If the count
   is small, the count is small. We earn the bigger numbers.

10. **Investors get real numbers.** Demo screenshots in pitch decks are
    fine if labeled "Demo environment." Headline KPIs reported to
    investors are real.

## Examples of asks we will and won't fulfill

| Ask | Verdict |
|---|---|
| Generate 10K labeled demo vendors for the sales sandbox | ✅ Yes |
| Mix demo vendors into the production homepage count | ❌ No |
| Generate format-valid synthetic GSTINs that look real | ❌ No |
| Brief support to deny that demo data exists | ❌ No |
| Build a "preview mode" that shows what the platform will feel like at scale | ✅ Yes (clearly labeled) |
| Email a real vendor a synthesized "lost bid" notification from a demo broadcast | ❌ No |
| Send a real vendor a notification about a real buyer's broadcast | ✅ Yes |
| Cron-run a graduation engine that disables demo broadcasts in a category once 50 real vendors register | ✅ Yes |

## How this maps to the code

- `src/services/demo-mode.ts` — single source of truth for "are we in
  demo mode?". Every other module asks this service before doing
  anything demo-flavored.
- `seed/generators/*` — refuse to run if not demo mode.
- `src/routes/activity.ts` — public stats API; returns counts filtered
  by `is_demo` based on the current mode.
- `public/*.html` — renders the DEMO banner conditionally on a flag
  injected by the server.
- `seed/cleanup/cleanup.ts` — guard clause: refuses to run if the
  WHERE clause does not include `is_demo = 1`.

If you find yourself fighting one of these rules in code, stop and
re-read this doc. The rules are the product, not an obstacle.
