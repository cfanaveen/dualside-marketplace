/**
 * Broadcast routes (real-user pipeline).
 *
 * Visibility rules — see docs/DEMO_PRINCIPLES.md.
 *   - GET /broadcasts (vendor view):
 *       Real vendor   → real broadcasts only.
 *       Demo vendor   → demo broadcasts only (and only in demo mode).
 *   - POST /broadcasts (buyer creates):
 *       Real buyer    → broadcast saved with is_demo = 0.
 *       Demo buyer    → forbidden via API (must go through generators).
 */

import { Router, type Request, type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb, type Broadcast, type ConstructionProfile } from '../db';
import { recordRealUserAlert } from '../services/alerts';
import { isDemoMode } from '../services/demo-mode';

const router = Router();

interface CreateBody {
  buyer_id: string;
  title: string;
  description: string;
  category_id: string;
  subcategory_id: string;
  quantity?: number;
  unit?: string;
  city: string;
  locality?: string;
  delivery_address?: string;
  timeline?: 'urgent' | 'this_week' | 'within_15_days' | 'next_month' | 'flexible';
  budget_cents?: number;
  brand_preferences?: string;
}

router.post('/', (req: Request, res: Response) => {
  const b = req.body as CreateBody;
  if (!b || !b.buyer_id || !b.title || !b.description || !b.category_id || !b.subcategory_id || !b.city) {
    return res.status(400).json({ error: 'missing_required_fields' });
  }

  const db = getDb();
  const profile = db
    .prepare(
      `SELECT * FROM construction_profiles WHERE user_id = ? AND role = 'buyer'`
    )
    .get(b.buyer_id) as ConstructionProfile | undefined;
  if (!profile) {
    return res.status(404).json({ error: 'buyer_not_found' });
  }
  if (profile.is_demo === 1) {
    // The API never creates demo broadcasts. Demo broadcasts come from the
    // scheduler so admins always know who minted them.
    return res.status(403).json({ error: 'demo_buyer_cannot_create_via_api' });
  }

  const id = uuidv4();
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
  db.prepare(
    `INSERT INTO broadcasts
     (id, buyer_id, title, description, category_id, subcategory_id,
      quantity, unit, city, locality, delivery_address, timeline,
      budget_cents, brand_preferences, status, vertical, is_demo, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'construction', 0, ?)`
  ).run(
    id, b.buyer_id, b.title, b.description, b.category_id, b.subcategory_id,
    b.quantity ?? null, b.unit ?? null, b.city, b.locality ?? null,
    b.delivery_address ?? null, b.timeline ?? null,
    b.budget_cents ?? null, b.brand_preferences ?? null, expiresAt
  );

  recordRealUserAlert('real_broadcast_posted', b.buyer_id, {
    broadcast_id: id, title: b.title, city: b.city, category_id: b.category_id,
  });

  return res.status(201).json({ ok: true, broadcast_id: id, expires_at: expiresAt });
});

/**
 * GET /broadcasts?vendor_id=...
 *
 * Returns broadcasts visible to the requesting vendor. Real vendors see
 * real broadcasts; demo vendors see demo broadcasts.
 */
router.get('/', (req: Request, res: Response) => {
  const vendorId = String(req.query.vendor_id ?? '');
  if (!vendorId) return res.status(400).json({ error: 'vendor_id_required' });

  const db = getDb();
  const profile = db
    .prepare(
      `SELECT * FROM construction_profiles WHERE user_id = ? AND role = 'vendor'`
    )
    .get(vendorId) as ConstructionProfile | undefined;
  if (!profile) return res.status(404).json({ error: 'vendor_not_found' });

  const subcats: string[] = profile.categories ? JSON.parse(profile.categories) : [];
  if (subcats.length === 0) return res.json({ broadcasts: [] });

  // Strict isolation: a vendor sees broadcasts whose is_demo flag matches
  // their own. This is the core defence against demo bleed-through.
  const placeholders = subcats.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT * FROM broadcasts
       WHERE is_demo = ?
         AND status = 'active'
         AND city = ?
         AND subcategory_id IN (${placeholders})
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(profile.is_demo, profile.city, ...subcats) as Broadcast[];

  return res.json({ broadcasts: rows });
});

router.get('/:id', (req: Request, res: Response) => {
  const row = getDb()
    .prepare('SELECT * FROM broadcasts WHERE id = ?')
    .get(req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  return res.json(row);
});

router.get('/:id/quotes', (req: Request, res: Response) => {
  const rows = getDb()
    .prepare(
      `SELECT q.*, cp.business_name, cp.city as vendor_city
       FROM quotes q
       LEFT JOIN construction_profiles cp ON cp.user_id = q.vendor_id
       WHERE q.broadcast_id = ?
       ORDER BY q.created_at`
    )
    .all(req.params.id);
  return res.json({ quotes: rows });
});

/** Buyer accepts a quote. Closes the broadcast and creates a deal row. */
router.post('/:id/accept-quote', (req: Request, res: Response) => {
  const broadcastId = req.params.id;
  const { quote_id, buyer_id } = req.body as { quote_id: string; buyer_id: string };
  if (!quote_id || !buyer_id) {
    return res.status(400).json({ error: 'quote_id_and_buyer_id_required' });
  }

  const db = getDb();
  const broadcast = db
    .prepare('SELECT * FROM broadcasts WHERE id = ?')
    .get(broadcastId) as Broadcast | undefined;
  if (!broadcast) return res.status(404).json({ error: 'broadcast_not_found' });
  if (broadcast.buyer_id !== buyer_id) {
    return res.status(403).json({ error: 'not_owner' });
  }
  if (broadcast.status !== 'active') {
    return res.status(409).json({ error: 'broadcast_not_active' });
  }

  const quote = db
    .prepare('SELECT * FROM quotes WHERE id = ? AND broadcast_id = ?')
    .get(quote_id, broadcastId) as { id: string; vendor_id: string; price_cents: number; is_demo: number } | undefined;
  if (!quote) return res.status(404).json({ error: 'quote_not_found' });

  const dealId = uuidv4();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE quotes SET status = 'accepted' WHERE id = ?`).run(quote.id);
    db.prepare(
      `UPDATE quotes SET status = 'lost' WHERE broadcast_id = ? AND id != ?`
    ).run(broadcastId, quote.id);
    db.prepare(
      `UPDATE broadcasts SET status = 'closed_won', closed_at = datetime('now'), winning_quote_id = ? WHERE id = ?`
    ).run(quote.id, broadcastId);
    db.prepare(
      `INSERT INTO deals
       (id, broadcast_id, winning_quote_id, buyer_id, vendor_id, deal_value_cents, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(dealId, broadcastId, quote.id, buyer_id, quote.vendor_id, quote.price_cents, broadcast.is_demo);
  });
  tx();

  if (broadcast.is_demo === 0) {
    recordRealUserAlert('real_deal_closed', buyer_id, {
      deal_id: dealId, broadcast_id: broadcastId,
      vendor_id: quote.vendor_id, deal_value_cents: quote.price_cents,
    });
  }
  return res.json({ ok: true, deal_id: dealId });
});

export default router;

// helper used by activity routes — exported separately to avoid circular imports
export function isDemoEnv(): boolean {
  return isDemoMode();
}
