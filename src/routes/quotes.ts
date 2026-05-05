/**
 * Quote routes (real-user pipeline).
 *
 * Visibility / write rules:
 *   - Real vendor → real broadcast: allowed (normal).
 *   - Real vendor → demo broadcast: allowed when in demo mode (so real vendors
 *     can interact with the sandbox), but rejected in production mode.
 *   - Demo vendor → real broadcast: ALWAYS rejected.
 *   - Demo vendor → demo broadcast: only the quote_engine creates these,
 *     never via this route.
 */

import { Router, type Request, type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb, type Broadcast, type ConstructionProfile } from '../db';
import { recordRealUserAlert } from '../services/alerts';
import { isDemoMode } from '../services/demo-mode';

const router = Router();

interface CreateBody {
  broadcast_id: string;
  vendor_id: string;
  price_cents: number;
  message?: string;
}

router.post('/', (req: Request, res: Response) => {
  const b = req.body as CreateBody;
  if (!b || !b.broadcast_id || !b.vendor_id || !b.price_cents) {
    return res.status(400).json({ error: 'missing_required_fields' });
  }
  if (b.price_cents <= 0 || !Number.isFinite(b.price_cents)) {
    return res.status(400).json({ error: 'invalid_price' });
  }

  const db = getDb();
  const broadcast = db
    .prepare('SELECT * FROM broadcasts WHERE id = ?')
    .get(b.broadcast_id) as Broadcast | undefined;
  if (!broadcast) return res.status(404).json({ error: 'broadcast_not_found' });
  if (broadcast.status !== 'active') {
    return res.status(409).json({ error: 'broadcast_not_active' });
  }

  const vendor = db
    .prepare(
      `SELECT * FROM construction_profiles WHERE user_id = ? AND role = 'vendor'`
    )
    .get(b.vendor_id) as ConstructionProfile | undefined;
  if (!vendor) return res.status(404).json({ error: 'vendor_not_found' });

  // Defence in depth — block the cross-mode combinations explicitly.
  if (vendor.is_demo === 1 && broadcast.is_demo === 0) {
    return res.status(403).json({ error: 'demo_vendor_cannot_quote_real_broadcast' });
  }
  if (vendor.is_demo === 1) {
    return res.status(403).json({ error: 'demo_vendors_quote_via_engine_only' });
  }
  if (broadcast.is_demo === 1 && !isDemoMode()) {
    return res.status(403).json({ error: 'demo_broadcast_unreachable_in_production' });
  }

  const id = uuidv4();
  db.prepare(
    `INSERT INTO quotes (id, broadcast_id, vendor_id, price_cents, message, status, is_demo)
     VALUES (?, ?, ?, ?, ?, 'active', 0)`
  ).run(id, b.broadcast_id, b.vendor_id, Math.round(b.price_cents), b.message ?? null);

  if (broadcast.is_demo === 0) {
    recordRealUserAlert('real_quote_submitted', b.vendor_id, {
      quote_id: id, broadcast_id: b.broadcast_id, price_cents: b.price_cents,
    });
  }
  return res.status(201).json({ ok: true, quote_id: id });
});

router.get('/by-vendor/:vendorId', (req: Request, res: Response) => {
  const rows = getDb()
    .prepare(
      `SELECT q.*, b.title, b.city as broadcast_city
       FROM quotes q JOIN broadcasts b ON b.id = q.broadcast_id
       WHERE q.vendor_id = ?
       ORDER BY q.created_at DESC LIMIT 100`
    )
    .all(req.params.vendorId);
  return res.json({ quotes: rows });
});

export default router;
