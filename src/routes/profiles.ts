/**
 * Construction-vertical profile routes (vendor + buyer signup, lookup).
 *
 * These endpoints are the entry point for *real* users into the construction
 * vertical. Demo profiles are created exclusively by seed/generators/* and
 * never via this API.
 */

import { Router, type Request, type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db';
import { recordRealUserAlert } from '../services/alerts';

const router = Router();

interface SignupBody {
  role: 'vendor' | 'buyer';
  name: string;
  email: string;
  phone: string;
  city: string;
  state?: string;
  locality?: string;
  address?: string;
  business_name?: string;
  gst?: string;
  service_radius_km?: number;
  categories?: string[];
  buyer_persona?: string;
  years_in_business?: number;
}

router.post('/signup', (req: Request, res: Response) => {
  const b = req.body as SignupBody;
  if (!b || !b.role || !b.name || !b.email || !b.phone || !b.city) {
    return res.status(400).json({ error: 'missing_required_fields' });
  }
  if (b.role !== 'vendor' && b.role !== 'buyer') {
    return res.status(400).json({ error: 'invalid_role' });
  }

  // Reject the demo signatures defensively. Real users posting through this
  // endpoint must not accidentally (or maliciously) acquire demo-looking
  // identities.
  if (b.email.endsWith('@demo.bidconnect.local')) {
    return res.status(400).json({ error: 'reserved_demo_email_domain' });
  }
  if (b.phone.startsWith('+91-DEMO-')) {
    return res.status(400).json({ error: 'reserved_demo_phone_prefix' });
  }
  if (b.gst && b.gst.startsWith('DEMO-')) {
    return res.status(400).json({ error: 'reserved_demo_gst_prefix' });
  }

  const db = getDb();
  // Map construction roles onto the original users.role CHECK constraint
  // ('buyer'/'seller') so we stay backward-compatible with pre-existing DBs.
  // The vertical-specific role lives in construction_profiles.role.
  const userRole = b.role === 'vendor' ? 'seller' : 'buyer';

  try {
    const userId = uuidv4();
    const profileId = uuidv4();
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO users (id, name, email, role, avatar) VALUES (?, ?, ?, ?, ?)`
      ).run(userId, b.name, b.email.toLowerCase(), userRole, '🏗️');
      db.prepare(
        `INSERT INTO construction_profiles
         (id, user_id, role, business_name, phone, city, state, locality,
          address, gst, service_radius_km, categories, buyer_persona,
          years_in_business, vertical, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'construction', 0)`
      ).run(
        profileId, userId, b.role,
        b.business_name ?? null,
        b.phone,
        b.city,
        b.state ?? null,
        b.locality ?? null,
        b.address ?? null,
        b.gst ?? null,
        b.service_radius_km ?? 25,
        JSON.stringify(b.categories ?? []),
        b.buyer_persona ?? null,
        b.years_in_business ?? null
      );
    });
    tx();

    recordRealUserAlert(
      b.role === 'vendor' ? 'real_vendor_signup' : 'real_buyer_signup',
      userId,
      {
        name: b.name,
        city: b.city,
        business_name: b.business_name,
        categories: b.categories,
      }
    );

    return res.json({ ok: true, user_id: userId, profile_id: profileId });
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'email_already_registered' });
    }
    return res.status(500).json({ error: 'internal_error', detail: e.message });
  }
});

router.get('/:userId', (req: Request, res: Response) => {
  const row = getDb()
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.created_at,
              cp.business_name, cp.phone, cp.city, cp.state, cp.locality,
              cp.address, cp.gst, cp.service_radius_km, cp.categories,
              cp.buyer_persona, cp.years_in_business, cp.is_demo
       FROM users u
       JOIN construction_profiles cp ON cp.user_id = u.id
       WHERE u.id = ?`
    )
    .get(req.params.userId);
  if (!row) return res.status(404).json({ error: 'not_found' });
  return res.json(row);
});

export default router;
