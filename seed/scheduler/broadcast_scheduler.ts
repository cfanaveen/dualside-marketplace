#!/usr/bin/env node
/**
 * Demo broadcast scheduler.
 *
 *   npx ts-node seed/scheduler/broadcast_scheduler.ts --simulate-day 50
 *   npx ts-node seed/scheduler/broadcast_scheduler.ts --once
 *
 * Refuses to run unless BIDCONNECT_MODE=demo. Always sets is_demo = 1 on
 * every broadcast it creates. Skips categories where graduation has flipped
 * demo_broadcasts_enabled to 0.
 */

import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';
import { SEED_CONFIG } from '../config';
import { isDemoBroadcastsAllowed } from '../../src/services/liquidity';
import { rand, randInt, pick, weightedPick, type CategoryDef, type SubcategoryDef } from '../generators/_lib';
import { generateQuotesForBroadcast } from './quote_engine';

requireDemoMode('broadcast_scheduler');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const taxonomy = require(path.join(__dirname, '..', 'taxonomy', 'categories.json'));
const categories: CategoryDef[] = taxonomy.categories;

const args = process.argv.slice(2);
const simIdx = args.indexOf('--simulate-day');
const COUNT = simIdx >= 0
  ? parseInt(args[simIdx + 1] ?? '0', 10)
  : args.includes('--once')
    ? randInt(2, 5)
    : randInt(SEED_CONFIG.DEMO_BROADCASTS_PER_DAY_MIN, SEED_CONFIG.DEMO_BROADCASTS_PER_DAY_MAX);

if (!SEED_CONFIG.SEED_ENABLED || process.env.SEED_ENABLED === 'false') {
  console.log('SEED_ENABLED is false. Exiting.');
  process.exit(0);
}

const db = getDb();
const buyers = db
  .prepare(
    `SELECT u.id as buyer_id, cp.city, cp.locality, cp.buyer_persona
     FROM users u JOIN construction_profiles cp ON cp.user_id = u.id
     WHERE cp.role = 'buyer' AND cp.is_demo = 1`
  )
  .all() as { buyer_id: string; city: string; locality: string | null; buyer_persona: string }[];

if (buyers.length === 0) {
  console.error('no demo buyers in DB. Run generate_demo_buyers.ts first.');
  process.exit(1);
}

const PERSONA_CATEGORIES: Record<string, string[]> = {
  homeowner_renovation: ['flooring', 'wall_finishing', 'carpentry_woodwork', 'electrical', 'plumbing_sanitary', 'lighting_decor'],
  homeowner_new: ['structural_materials', 'foundation_earthwork', 'equipment_rental', 'labour_contractors'],
  small_contractor: ['structural_materials', 'plumbing_sanitary', 'electrical', 'carpentry_woodwork', 'flooring'],
  architect_designer: ['flooring', 'lighting_decor', 'doors_windows_glass', 'wall_finishing'],
  builder_developer: ['structural_materials', 'equipment_rental', 'labour_contractors', 'logistics_disposal'],
  commercial_small: ['hvac_cooling', 'electrical', 'flooring', 'security_automation'],
  flipper: ['wall_finishing', 'flooring', 'plumbing_sanitary', 'electrical'],
};

const TIMELINES = ['urgent', 'this_week', 'within_15_days', 'next_month', 'flexible'] as const;

function pickCategory(persona: string): { cat: CategoryDef; sub: SubcategoryDef } | null {
  const allowedTopIds = PERSONA_CATEGORIES[persona] ?? [];
  const candidates = categories.filter((c) => allowedTopIds.includes(c.id) && isDemoBroadcastsAllowed(c.id));
  if (candidates.length === 0) return null;
  const cat = pick(candidates);
  const sub = pick(cat.subcategories);
  return { cat, sub };
}

function makeTitle(sub: SubcategoryDef, qty: number, city: string): string {
  const TEMPLATES = [
    `${sub.name} chahiye - ${qty} ${sub.unit.replace('per_', '')} - ${city}`,
    `Need ${sub.name} - ${qty} ${sub.unit.replace('per_', '')} - ${city}`,
    `${qty} ${sub.unit.replace('per_', '')} ${sub.name} - ${city} delivery`,
    `${sub.name} for ${city} site - ${qty} ${sub.unit.replace('per_', '')}`,
  ];
  return pick(TEMPLATES);
}

const insertBroadcast = db.prepare(
  `INSERT INTO broadcasts
   (id, buyer_id, title, description, category_id, subcategory_id,
    quantity, unit, city, locality, delivery_address, timeline,
    budget_cents, status, vertical, is_demo, expires_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'construction', 1, ?)`
);
const insertMeta = db.prepare(
  `INSERT INTO demo_metadata (id, entity_type, entity_id, persona, generator_version)
   VALUES (?, 'broadcast', ?, ?, ?)`
);

let created = 0;
let skipped = 0;
const tx = db.transaction(() => {
  for (let i = 0; i < COUNT; i++) {
    const buyer = pick(buyers);
    const choice = pickCategory(buyer.buyer_persona);
    if (!choice) { skipped++; continue; }
    const { cat, sub } = choice;
    const [lo, hi] = sub.typical_price_range_inr;
    const qty = sub.unit.startsWith('per_running_ft')
      ? randInt(20, 1500)
      : sub.unit === 'per_kg'
      ? randInt(50, 5000)
      : sub.unit === 'per_bag'
      ? randInt(20, 800)
      : randInt(1, 200);
    const includeBudget = rand() < 0.4;
    const unitMid = (lo + hi) / 2;
    const budgetInr = Math.round(qty * unitMid * (0.85 + rand() * 0.3));
    const id = uuidv4();
    const expiresAt = new Date(
      Date.now() + SEED_CONFIG.DEMO_BROADCAST_AUTOCLOSE_HOURS * 3600_000
    ).toISOString();
    const buyerCity = buyer.city;
    insertBroadcast.run(
      id, buyer.buyer_id,
      makeTitle(sub, qty, buyerCity),
      `Demo requirement (auto-generated): ${sub.name}, qty ${qty}, persona=${buyer.buyer_persona}.`,
      cat.id, sub.id,
      qty, sub.unit, buyerCity, buyer.locality, null,
      pick(TIMELINES),
      includeBudget ? budgetInr * 100 : null,
      expiresAt
    );
    insertMeta.run(uuidv4(), id, JSON.stringify({
      cat: cat.id, sub: sub.id, qty, persona: buyer.buyer_persona,
    }), SEED_CONFIG.GENERATOR_VERSION);

    // Schedule quotes immediately (the demo quote engine seeds them with
    // future-dated created_at to mimic latency).
    generateQuotesForBroadcast(id, cat.id, sub.id, buyerCity);
    created++;
  }
});
tx();

console.log(`✅ ${created} demo broadcasts created (${skipped} skipped — graduated category or no buyer match).`);
