#!/usr/bin/env node
/**
 * Demo data integrity audit.
 *
 *   npx ts-node seed/cleanup/audit.ts
 *
 * Exit code 0 if all checks pass, 1 if any issues are found. Designed to
 * run in CI before deploys and on a daily cron.
 */

import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';
import { SEED_CONFIG } from '../config';

requireDemoMode('audit');
const db = getDb();

interface Check { name: string; ok: boolean; detail?: string; count?: number; }
const checks: Check[] = [];

const q = (sql: string, ...args: unknown[]) =>
  (db.prepare(sql).get(...args) as { c: number }).c;

// ---- 1. Orphaned demo entities (is_demo=1 but no demo_metadata) ----
{
  const orphan = q(
    `SELECT COUNT(*) c FROM construction_profiles cp
     WHERE cp.is_demo = 1
       AND NOT EXISTS (
         SELECT 1 FROM demo_metadata m
         WHERE m.entity_id = cp.user_id AND m.entity_type IN ('vendor','buyer')
       )`
  );
  checks.push({
    name: 'orphaned demo profiles (no metadata)',
    ok: orphan === 0,
    count: orphan,
  });
}

// ---- 2. Stale active demo broadcasts (older than 7d) ----
{
  const stale = q(
    `SELECT COUNT(*) c FROM broadcasts
     WHERE is_demo = 1 AND status = 'active'
       AND created_at < datetime('now','-7 days')`
  );
  checks.push({
    name: 'stale active demo broadcasts (>7d old)',
    ok: stale === 0,
    count: stale,
  });
}

// ---- 3. Demo quotes on real broadcasts (must NEVER happen) ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM quotes q JOIN broadcasts b ON b.id = q.broadcast_id
     WHERE q.is_demo = 1 AND b.is_demo = 0`
  );
  checks.push({
    name: 'demo quotes on real broadcasts (CRITICAL if > 0)',
    ok: bad === 0,
    count: bad,
  });
}

// ---- 4. Real users with demo_persona_id set (data-integrity) ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM construction_profiles
     WHERE is_demo = 0 AND demo_persona_id IS NOT NULL`
  );
  checks.push({
    name: 'real users with demo_persona_id set',
    ok: bad === 0,
    count: bad,
  });
}

// ---- 5. Real-looking emails on demo profiles ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM users u JOIN construction_profiles cp ON cp.user_id = u.id
     WHERE cp.is_demo = 1 AND u.email NOT LIKE ?`,
    `%@${SEED_CONFIG.DEMO_EMAIL_DOMAIN}`
  );
  checks.push({
    name: `demo profiles missing @${SEED_CONFIG.DEMO_EMAIL_DOMAIN} email`,
    ok: bad === 0,
    count: bad,
  });
}

// ---- 6. Real-looking phones on demo profiles ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM construction_profiles
     WHERE is_demo = 1 AND (phone IS NULL OR phone NOT LIKE ?)`,
    `${SEED_CONFIG.DEMO_PHONE_PREFIX}%`
  );
  checks.push({
    name: `demo profiles missing ${SEED_CONFIG.DEMO_PHONE_PREFIX} phone`,
    ok: bad === 0,
    count: bad,
  });
}

// ---- 7. Demo vendors missing the DEMO- GST prefix ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM construction_profiles
     WHERE is_demo = 1 AND role = 'vendor'
       AND gst IS NOT NULL AND gst NOT LIKE ?`,
    `${SEED_CONFIG.DEMO_GST_PREFIX}%`
  );
  checks.push({
    name: `demo vendors with non-${SEED_CONFIG.DEMO_GST_PREFIX} GST`,
    ok: bad === 0,
    count: bad,
  });
}

// ---- 8. is_demo=0 rows that pattern-match a demo signature (suspicious) ----
{
  const bad = q(
    `SELECT COUNT(*) c FROM users u JOIN construction_profiles cp ON cp.user_id = u.id
     WHERE cp.is_demo = 0 AND (
       u.email LIKE ? OR cp.phone LIKE ? OR cp.gst LIKE ?
     )`,
    `%@${SEED_CONFIG.DEMO_EMAIL_DOMAIN}`,
    `${SEED_CONFIG.DEMO_PHONE_PREFIX}%`,
    `${SEED_CONFIG.DEMO_GST_PREFIX}%`
  );
  checks.push({
    name: 'real profiles using demo signatures (CRITICAL if > 0)',
    ok: bad === 0,
    count: bad,
  });
}

// ---- 9. Real quotes on dummy broadcasts — informational only ----
{
  const informational = q(
    `SELECT COUNT(*) c FROM quotes q JOIN broadcasts b ON b.id = q.broadcast_id
     WHERE q.is_demo = 0 AND b.is_demo = 1`
  );
  checks.push({
    name: '(info) real quotes on demo broadcasts — real vendor engagement',
    ok: true,
    count: informational,
  });
}

// ---- Print + exit ----
let failed = 0;
for (const c of checks) {
  const status = c.ok ? '✅' : '❌';
  const cnt = c.count !== undefined ? `count=${c.count}` : '';
  console.log(`${status} ${c.name} ${cnt}`);
  if (!c.ok) failed++;
}
console.log('');
console.log(failed === 0 ? `audit OK (${checks.length} checks).` : `audit FAILED — ${failed} issue(s).`);
process.exit(failed === 0 ? 0 : 1);
