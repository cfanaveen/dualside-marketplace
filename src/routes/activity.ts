/**
 * Public activity stats — used by homepage / category / city widgets.
 *
 * The numbers returned are filtered by the current mode:
 *   - production mode: counts only is_demo = 0 rows. If the platform is
 *     small, the numbers will be small. We do not pad with synthetic
 *     volume to look bigger than we are.
 *   - demo mode: counts only is_demo = 1 rows AND every endpoint emits
 *     `mode: "demo"` so the UI can render the DEMO banner alongside.
 */

import { Router, type Request, type Response } from 'express';
import { getDb } from '../db';
import { isDemoMode } from '../services/demo-mode';

const router = Router();

function modeFilter(): number {
  return isDemoMode() ? 1 : 0;
}

router.get('/stats', (_req: Request, res: Response) => {
  const db = getDb();
  const f = modeFilter();
  const q = (sql: string, ...args: unknown[]) =>
    (db.prepare(sql).get(...args) as { c: number }).c;

  const stats = {
    mode: isDemoMode() ? 'demo' : 'production',
    vendors_total: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='vendor' AND is_demo=?`, f),
    buyers_total: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='buyer' AND is_demo=?`, f),
    broadcasts_30d: q(
      `SELECT COUNT(*) c FROM broadcasts WHERE is_demo=? AND created_at >= datetime('now','-30 days')`,
      f
    ),
    deals_30d: q(
      `SELECT COUNT(*) c FROM deals WHERE is_demo=? AND closed_at >= datetime('now','-30 days')`,
      f
    ),
    deal_value_30d_inr_paise: ((): number => {
      const row = db
        .prepare(
          `SELECT COALESCE(SUM(deal_value_cents),0) s FROM deals
           WHERE is_demo=? AND closed_at >= datetime('now','-30 days')`
        )
        .get(f) as { s: number };
      return row.s;
    })(),
  };
  return res.json(stats);
});

router.get('/recent-activity', (_req: Request, res: Response) => {
  const f = modeFilter();
  const rows = getDb()
    .prepare(
      `SELECT 'broadcast' as type, b.id, b.title, b.city, b.created_at as at
       FROM broadcasts b WHERE b.is_demo=? AND b.status='active'
       UNION ALL
       SELECT 'deal' as type, d.id, b.title, b.city, d.closed_at as at
       FROM deals d JOIN broadcasts b ON b.id = d.broadcast_id
       WHERE d.is_demo=?
       ORDER BY at DESC LIMIT 20`
    )
    .all(f, f);
  return res.json({ mode: isDemoMode() ? 'demo' : 'production', items: rows });
});

router.get('/category/:categoryId', (req: Request, res: Response) => {
  const f = modeFilter();
  const db = getDb();
  const broadcasts24h = (db
    .prepare(
      `SELECT COUNT(*) c FROM broadcasts WHERE is_demo=? AND category_id=? AND created_at >= datetime('now','-1 day')`
    )
    .get(f, req.params.categoryId) as { c: number }).c;
  return res.json({
    mode: isDemoMode() ? 'demo' : 'production',
    category_id: req.params.categoryId,
    broadcasts_last_24h: broadcasts24h,
  });
});

router.get('/city/:cityId', (req: Request, res: Response) => {
  const f = modeFilter();
  const db = getDb();
  const vendors = (db
    .prepare(
      `SELECT COUNT(*) c FROM construction_profiles WHERE role='vendor' AND is_demo=? AND city = ?`
    )
    .get(f, req.params.cityId) as { c: number }).c;
  const broadcasts7d = (db
    .prepare(
      `SELECT COUNT(*) c FROM broadcasts WHERE is_demo=? AND city = ? AND created_at >= datetime('now','-7 days')`
    )
    .get(f, req.params.cityId) as { c: number }).c;
  return res.json({
    mode: isDemoMode() ? 'demo' : 'production',
    city_id: req.params.cityId,
    vendors,
    broadcasts_7d: broadcasts7d,
  });
});

export default router;
