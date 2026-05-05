#!/usr/bin/env node
/**
 * Graduation engine — recalculates per-category liquidity and flips the
 * demo_broadcasts_enabled gate when threshold is reached. Run hourly via
 * cron.
 *
 *   npx ts-node seed/scheduler/graduation_engine.ts
 */

import { recalculateCategoryLiquidity } from '../../src/services/liquidity';
import { getDb } from '../../src/db';

recalculateCategoryLiquidity();
const rows = getDb()
  .prepare(
    `SELECT category_id, real_vendor_count, demo_broadcasts_enabled, graduated_to_organic_at
     FROM category_liquidity ORDER BY real_vendor_count DESC`
  )
  .all() as { category_id: string; real_vendor_count: number; demo_broadcasts_enabled: number; graduated_to_organic_at: string | null }[];

const graduated = rows.filter((r) => r.graduated_to_organic_at);
console.log(`Recalculated. Graduated categories: ${graduated.length}/${rows.length}`);
for (const r of rows) {
  const flag = r.demo_broadcasts_enabled ? '✅ demo' : '🛑 organic';
  console.log(`  ${flag}  ${r.category_id.padEnd(28)} real_vendors=${r.real_vendor_count}`);
}
