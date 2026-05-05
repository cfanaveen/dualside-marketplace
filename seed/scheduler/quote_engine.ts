#!/usr/bin/env node
/**
 * Demo quote engine.
 *
 * Two responsibilities:
 *   1. generateQuotesForBroadcast — called by the broadcast scheduler the
 *      moment a demo broadcast is created. Picks 4-12 candidate vendors and
 *      writes their quotes with realistic latency.
 *   2. processOverdueBroadcasts — looks for demo broadcasts older than
 *      DEMO_BROADCAST_AUTOCLOSE_HOURS, picks a winning quote (always a demo
 *      quote — real-vendor quotes lose silently, like any normal lost bid),
 *      and writes a deal row.
 *
 * CLI:
 *   --process-pending        run the auto-close pass
 */

import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';
import { SEED_CONFIG } from '../config';
import { rand, randInt, pick, type SubcategoryDef, type CategoryDef } from '../generators/_lib';

requireDemoMode('quote_engine');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const taxonomy = require(path.join(__dirname, '..', 'taxonomy', 'categories.json'));
const subcatById = new Map<string, SubcategoryDef>();
for (const c of taxonomy.categories as CategoryDef[]) {
  for (const s of c.subcategories) subcatById.set(s.id, s);
}

function quoteLatencyMinutes(): number {
  const r = rand();
  if (r < 0.6) return randInt(SEED_CONFIG.DEMO_QUOTE_DELAY_MIN_MIN, 120);
  if (r < 0.9) return randInt(120, 720);
  return randInt(720, SEED_CONFIG.DEMO_QUOTE_DELAY_MAX_MIN);
}

const QUOTE_MESSAGES = [
  'Sir best quality available, immediate delivery possible',
  'Madam, hum {city} se hi hain, free delivery for orders above 100 units',
  'Sir 5 saal warranty, original branded only',
  'Fastest delivery guaranteed, payment terms flexible',
  'Bulk discount available, GST inclusive rate',
  'In stock — same day dispatch from our godown',
  'Best wholesale rate for repeat orders',
];

export function generateQuotesForBroadcast(
  broadcastId: string,
  categoryId: string,
  subcategoryId: string,
  city: string
): number {
  const db = getDb();
  const sub = subcatById.get(subcategoryId);
  if (!sub) return 0;

  // Find demo vendors who serve this subcategory in this city.
  const eligible = db
    .prepare(
      `SELECT cp.user_id as vendor_id, cp.business_name, cp.city
       FROM construction_profiles cp
       WHERE cp.role = 'vendor'
         AND cp.is_demo = 1
         AND cp.city = ?
         AND EXISTS (
           SELECT 1 FROM json_each(cp.categories) j WHERE j.value = ?
         )`
    )
    .all(city, subcategoryId) as { vendor_id: string; business_name: string; city: string }[];

  if (eligible.length === 0) return 0;

  const targetCount = Math.min(
    eligible.length,
    randInt(SEED_CONFIG.DEMO_QUOTES_PER_BROADCAST_MIN, SEED_CONFIG.DEMO_QUOTES_PER_BROADCAST_MAX)
  );
  const chosen = [...eligible].sort(() => rand() - 0.5).slice(0, targetCount);

  const insert = db.prepare(
    `INSERT INTO quotes
     (id, broadcast_id, vendor_id, price_cents, message, status, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, 'active', 1, ?)`
  );
  const insertMeta = db.prepare(
    `INSERT INTO demo_metadata (id, entity_type, entity_id, persona, generator_version)
     VALUES (?, 'quote', ?, ?, ?)`
  );

  const [lo, hi] = sub.typical_price_range_inr;
  const baseInr = (lo + hi) / 2;
  const broadcast = db
    .prepare('SELECT quantity FROM broadcasts WHERE id = ?')
    .get(broadcastId) as { quantity: number | null };

  const tx = db.transaction(() => {
    for (const v of chosen) {
      const factor = 0.85 + rand() * 0.35; // 0.85x - 1.20x
      const unitInr = Math.round(baseInr * factor);
      const totalInr = Math.round(unitInr * (broadcast.quantity ?? 1));
      const latencyMin = quoteLatencyMinutes();
      const createdAt = new Date(Date.now() + latencyMin * 60_000).toISOString();
      const id = uuidv4();
      insert.run(
        id, broadcastId, v.vendor_id,
        totalInr * 100,
        pick(QUOTE_MESSAGES).replace('{city}', v.city),
        createdAt
      );
      insertMeta.run(uuidv4(), id, JSON.stringify({ unitInr, totalInr, latencyMin }), SEED_CONFIG.GENERATOR_VERSION);
    }
  });
  tx();
  return chosen.length;
}

/**
 * Auto-close demo broadcasts older than DEMO_BROADCAST_AUTOCLOSE_HOURS.
 * Real-vendor quotes lose silently (status='lost') just like any normal
 * lost bid; only demo quotes are eligible to win.
 */
export function processOverdueBroadcasts(): { closed: number } {
  const db = getDb();
  const cutoff = new Date(Date.now() - SEED_CONFIG.DEMO_BROADCAST_AUTOCLOSE_HOURS * 3600_000).toISOString();
  const overdue = db
    .prepare(
      `SELECT id, buyer_id FROM broadcasts
       WHERE is_demo = 1 AND status = 'active' AND created_at < ?`
    )
    .all(cutoff) as { id: string; buyer_id: string }[];

  let closed = 0;
  for (const b of overdue) {
    const demoQuotes = db
      .prepare(
        `SELECT id, vendor_id, price_cents FROM quotes
         WHERE broadcast_id = ? AND is_demo = 1 AND status = 'active'
         ORDER BY price_cents`
      )
      .all(b.id) as { id: string; vendor_id: string; price_cents: number }[];
    if (demoQuotes.length === 0) {
      db.prepare(
        `UPDATE broadcasts SET status = 'closed_no_winner', closed_at = datetime('now') WHERE id = ?`
      ).run(b.id);
      continue;
    }

    // Realistic decision model.
    const r = rand();
    let winner;
    if (r < 0.5) winner = demoQuotes[0];
    else if (r < 0.75) winner = demoQuotes[Math.min(1, demoQuotes.length - 1)];
    else if (r < 0.9) winner = demoQuotes[Math.floor(demoQuotes.length / 2)];
    else winner = demoQuotes[demoQuotes.length - 1];

    const dealId = uuidv4();
    const tx = db.transaction(() => {
      db.prepare(`UPDATE quotes SET status='accepted' WHERE id=?`).run(winner.id);
      db.prepare(`UPDATE quotes SET status='lost' WHERE broadcast_id=? AND id != ?`).run(b.id, winner.id);
      db.prepare(
        `UPDATE broadcasts SET status='closed_won', closed_at=datetime('now'), winning_quote_id=? WHERE id=?`
      ).run(winner.id, b.id);
      db.prepare(
        `INSERT INTO deals (id, broadcast_id, winning_quote_id, buyer_id, vendor_id, deal_value_cents, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      ).run(dealId, b.id, winner.id, b.buyer_id, winner.vendor_id, winner.price_cents);
    });
    tx();
    closed++;
  }
  return { closed };
}

if (require.main === module) {
  if (process.argv.includes('--process-pending')) {
    const r = processOverdueBroadcasts();
    console.log(`✅ Auto-closed ${r.closed} demo broadcasts.`);
  } else {
    console.log('Usage: --process-pending');
  }
}
