/**
 * Per-category liquidity tracker + graduation logic.
 *
 * Two responsibilities:
 *   1. Recalculate real_vendor_count / real_buyer_count for each category.
 *   2. When real_vendor_count crosses REAL_VENDOR_THRESHOLD_PER_CATEGORY,
 *      flip demo_broadcasts_enabled to 0 and stamp graduated_to_organic_at.
 *
 * The demo broadcast scheduler always consults isDemoBroadcastsAllowed
 * before creating a broadcast in a category, so graduation propagates in
 * O(1) on the next scheduler tick.
 */

import { getDb } from '../db';
import { SEED_CONFIG } from '../../seed/config';
import { recordRealUserAlert } from './alerts';

export function recalculateCategoryLiquidity(): void {
  const db = getDb();
  const cats = db
    .prepare('SELECT category_id FROM category_liquidity')
    .all() as { category_id: string }[];

  const tx = db.transaction(() => {
    for (const { category_id } of cats) {
      // A profile "covers" a category if its categories JSON includes any
      // subcategory belonging to this top-level category. Use a LIKE match
      // on the top-level prefix — taxonomy subcategory ids do not start
      // with the top-level id but we store the full subcategory string in
      // construction_profiles.categories. For simplicity we count distinct
      // users joined via the broadcast/quote tables instead.
      const realVendors = db
        .prepare(
          `SELECT COUNT(DISTINCT cp.user_id) as c FROM construction_profiles cp
           WHERE cp.role = 'vendor' AND cp.is_demo = 0
             AND EXISTS (
               SELECT 1 FROM json_each(cp.categories) j
               WHERE j.value LIKE ? OR j.value = ?
             )`
        )
        .get(`${category_id}%`, category_id) as { c: number };

      const realBuyers = db
        .prepare(
          `SELECT COUNT(DISTINCT b.buyer_id) as c FROM broadcasts b
           WHERE b.is_demo = 0 AND b.category_id = ?`
        )
        .get(category_id) as { c: number };

      const current = db
        .prepare('SELECT * FROM category_liquidity WHERE category_id = ?')
        .get(category_id) as {
          demo_broadcasts_enabled: number;
          graduated_to_organic_at: string | null;
        };

      const shouldGraduate =
        realVendors.c >= SEED_CONFIG.REAL_VENDOR_THRESHOLD_PER_CATEGORY &&
        current.demo_broadcasts_enabled === 1 &&
        !current.graduated_to_organic_at;

      db.prepare(
        `UPDATE category_liquidity
         SET real_vendor_count = ?, real_buyer_count = ?,
             last_recalculated_at = datetime('now'),
             demo_broadcasts_enabled = CASE WHEN ? THEN 0 ELSE demo_broadcasts_enabled END,
             graduated_to_organic_at = CASE WHEN ? THEN datetime('now') ELSE graduated_to_organic_at END
         WHERE category_id = ?`
      ).run(realVendors.c, realBuyers.c, shouldGraduate ? 1 : 0, shouldGraduate ? 1 : 0, category_id);

      if (shouldGraduate) {
        recordRealUserAlert('category_graduated', null, {
          category_id,
          real_vendor_count: realVendors.c,
        });
      }
    }
  });
  tx();
}

export function isDemoBroadcastsAllowed(categoryId: string): boolean {
  const row = getDb()
    .prepare('SELECT demo_broadcasts_enabled FROM category_liquidity WHERE category_id = ?')
    .get(categoryId) as { demo_broadcasts_enabled: number } | undefined;
  return !!row && row.demo_broadcasts_enabled === 1;
}

export function setCategoryDemoEnabled(categoryId: string, enabled: boolean): void {
  getDb()
    .prepare(
      'UPDATE category_liquidity SET demo_broadcasts_enabled = ? WHERE category_id = ?'
    )
    .run(enabled ? 1 : 0, categoryId);
}
