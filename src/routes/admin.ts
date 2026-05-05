/**
 * Admin reality-check API.
 *
 * The dashboard at public/admin/reality-check.html consumes these endpoints.
 * Authentication: a header `x-admin-token` must equal process.env.ADMIN_TOKEN.
 * In dev (no ADMIN_TOKEN set) we permit access from localhost only.
 */

import { Router, type Request, type Response, type NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db';
import { listAlerts, markAlertNotified } from '../services/alerts';
import { recalculateCategoryLiquidity, setCategoryDemoEnabled } from '../services/liquidity';
import { isDemoMode } from '../services/demo-mode';

const router = Router();

function adminAuth(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.ADMIN_TOKEN;
  if (expected) {
    const provided = req.header('x-admin-token');
    if (provided !== expected) {
      return res.status(401).json({ error: 'unauthorized' });
    }
  } else {
    const ip = req.socket.remoteAddress ?? '';
    if (!ip.startsWith('127.') && ip !== '::1' && ip !== '::ffff:127.0.0.1') {
      return res.status(401).json({ error: 'admin_token_not_configured_remote_blocked' });
    }
  }
  next();
}

router.use(adminAuth);

router.get('/summary', (_req, res: Response) => {
  const db = getDb();
  const q = (sql: string, ...args: unknown[]) =>
    (db.prepare(sql).get(...args) as { c: number }).c;

  const since7d = `datetime('now', '-7 days')`;
  const summary = {
    mode: isDemoMode() ? 'demo' : 'production',
    vendors: {
      real: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='vendor' AND is_demo=0`),
      demo: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='vendor' AND is_demo=1`),
    },
    buyers: {
      real: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='buyer' AND is_demo=0`),
      demo: q(`SELECT COUNT(*) c FROM construction_profiles WHERE role='buyer' AND is_demo=1`),
    },
    broadcasts_7d: {
      real: q(`SELECT COUNT(*) c FROM broadcasts WHERE is_demo=0 AND created_at >= ${since7d}`),
      demo: q(`SELECT COUNT(*) c FROM broadcasts WHERE is_demo=1 AND created_at >= ${since7d}`),
    },
    quotes_7d: {
      real: q(`SELECT COUNT(*) c FROM quotes WHERE is_demo=0 AND created_at >= ${since7d}`),
      demo: q(`SELECT COUNT(*) c FROM quotes WHERE is_demo=1 AND created_at >= ${since7d}`),
    },
    deals_7d: {
      real: q(`SELECT COUNT(*) c FROM deals WHERE is_demo=0 AND closed_at >= ${since7d}`),
      demo: q(`SELECT COUNT(*) c FROM deals WHERE is_demo=1 AND closed_at >= ${since7d}`),
    },
  };
  return res.json(summary);
});

router.get('/alerts', (req: Request, res: Response) => {
  const unnotifiedOnly = req.query.unnotified === '1';
  return res.json({ alerts: listAlerts({ unnotifiedOnly, limit: 200 }) });
});

router.post('/alerts/:id/mark-notified', (req: Request, res: Response) => {
  markAlertNotified(req.params.id);
  return res.json({ ok: true });
});

router.get('/liquidity', (_req, res: Response) => {
  const rows = getDb()
    .prepare(
      `SELECT * FROM category_liquidity ORDER BY real_vendor_count DESC, category_id`
    )
    .all();
  return res.json({ categories: rows });
});

router.post('/liquidity/recalculate', (_req, res: Response) => {
  recalculateCategoryLiquidity();
  return res.json({ ok: true });
});

router.post('/liquidity/:categoryId/toggle', (req: Request, res: Response) => {
  const enabled = req.body?.enabled === true;
  setCategoryDemoEnabled(req.params.categoryId, enabled);
  audit('toggle_category_demo', { category_id: req.params.categoryId, enabled });
  return res.json({ ok: true });
});

router.post('/seed/pause', (_req, res: Response) => {
  process.env.SEED_ENABLED = 'false';
  audit('pause_seed', {});
  return res.json({ ok: true, note: 'in-memory; persist by editing seed/config.ts' });
});

router.post('/seed/resume', (_req, res: Response) => {
  process.env.SEED_ENABLED = 'true';
  audit('resume_seed', {});
  return res.json({ ok: true });
});

router.get('/search', (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) return res.json({ results: [] });
  const like = `%${q}%`;
  const results = getDb()
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, cp.is_demo, cp.business_name, cp.phone, cp.gst, cp.city
       FROM users u JOIN construction_profiles cp ON cp.user_id = u.id
       WHERE u.name LIKE ? OR u.email LIKE ? OR cp.phone LIKE ? OR cp.gst LIKE ? OR cp.business_name LIKE ?
       LIMIT 50`
    )
    .all(like, like, like, like, like);
  return res.json({ results });
});

router.get('/export-real-users', (_req, res: Response) => {
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, cp.business_name, cp.phone, cp.city, cp.gst, u.created_at
       FROM users u JOIN construction_profiles cp ON cp.user_id = u.id
       WHERE cp.is_demo = 0 ORDER BY u.created_at DESC`
    )
    .all() as Record<string, unknown>[];
  if (rows.length === 0) {
    res.setHeader('content-type', 'text/csv');
    return res.send('id,name,email,role,business_name,phone,city,gst,created_at\n');
  }
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map((r) =>
      headers.map((h) => csvEscape(String(r[h] ?? ''))).join(',')
    ),
  ].join('\n');
  res.setHeader('content-type', 'text/csv');
  res.setHeader('content-disposition', 'attachment; filename="real_users.csv"');
  return res.send(csv);
});

function csvEscape(s: string): string {
  return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function audit(action: string, details: Record<string, unknown>): void {
  getDb()
    .prepare(
      `INSERT INTO admin_audit_log (id, admin_user_id, action, details) VALUES (?, ?, ?, ?)`
    )
    .run(uuidv4(), null, action, JSON.stringify(details));
}

export default router;
