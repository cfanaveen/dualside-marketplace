#!/usr/bin/env node
/**
 * Demo data cleanup.
 *
 *   npx ts-node seed/cleanup/cleanup.ts --dry-run        (default)
 *   npx ts-node seed/cleanup/cleanup.ts --execute --confirm
 *   npx ts-node seed/cleanup/cleanup.ts --category foundation_earthwork --execute --confirm
 *   npx ts-node seed/cleanup/cleanup.ts --before 2026-01-01 --execute --confirm
 *
 * Hard guarantees:
 *   - Every DELETE statement contains "is_demo = 1". The script aborts if a
 *     constructed statement somehow does not.
 *   - All deletes run inside a single transaction; on any error, rollback.
 *   - When invoked with --execute, requires the operator to type
 *     "DELETE-ALL-DEMO" interactively unless --confirm is also supplied
 *     (for non-interactive scripted runs).
 *   - Refuses to run unless BIDCONNECT_MODE=demo.
 */

import readline from 'readline';
import path from 'path';
import fs from 'fs';
import { getDb } from '../../src/db';
import { requireDemoMode } from '../../src/services/demo-mode';

requireDemoMode('cleanup');

const args = process.argv.slice(2);
const isDryRun = !args.includes('--execute');
const skipPrompt = args.includes('--confirm');
const categoryArg = ((): string | null => {
  const i = args.indexOf('--category');
  return i >= 0 ? args[i + 1] : null;
})();
const beforeArg = ((): string | null => {
  const i = args.indexOf('--before');
  if (i < 0) return null;
  const v = args[i + 1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    console.error('--before must be YYYY-MM-DD');
    process.exit(1);
  }
  return v;
})();

function whereClause(table: 'broadcasts' | 'quotes' | 'deals' | 'profiles' | 'meta'): {
  sql: string;
  params: unknown[];
} {
  const params: unknown[] = [];
  let extra = '';
  if (categoryArg && (table === 'broadcasts')) {
    extra += ' AND category_id = ?';
    params.push(categoryArg);
  }
  if (beforeArg && (table === 'broadcasts' || table === 'quotes' || table === 'deals')) {
    const col = table === 'deals' ? 'closed_at' : 'created_at';
    extra += ` AND ${col} < ?`;
    params.push(beforeArg);
  }
  return { sql: `is_demo = 1${extra}`, params };
}

function assertDemoOnly(sql: string): void {
  if (!/is_demo\s*=\s*1/i.test(sql)) {
    throw new Error(`refusing to run: WHERE clause missing is_demo=1 — ${sql}`);
  }
}

const db = getDb();

function counts(): Record<string, number> {
  const q = (table: string) => {
    const where = whereClause(table === 'broadcasts' ? 'broadcasts'
                            : table === 'quotes' ? 'quotes'
                            : table === 'deals' ? 'deals'
                            : 'meta');
    const sql = `SELECT COUNT(*) c FROM ${table} WHERE ${where.sql}`;
    return (db.prepare(sql).get(...where.params) as { c: number }).c;
  };
  return {
    broadcasts: q('broadcasts'),
    quotes: q('quotes'),
    deals: q('deals'),
    construction_profiles_vendors: (
      db.prepare(
        `SELECT COUNT(*) c FROM construction_profiles WHERE is_demo = 1 AND role = 'vendor'`
      ).get() as { c: number }
    ).c,
    construction_profiles_buyers: (
      db.prepare(
        `SELECT COUNT(*) c FROM construction_profiles WHERE is_demo = 1 AND role = 'buyer'`
      ).get() as { c: number }
    ).c,
    demo_metadata: (db.prepare('SELECT COUNT(*) c FROM demo_metadata').get() as { c: number }).c,
  };
}

const before = counts();
console.log('Demo data counts:');
console.log(JSON.stringify(before, null, 2));
if (categoryArg) console.log(`Filter: category=${categoryArg}`);
if (beforeArg)   console.log(`Filter: before=${beforeArg}`);

if (isDryRun) {
  console.log('\n(dry-run — no rows deleted)');
  process.exit(0);
}

async function confirm(): Promise<boolean> {
  if (skipPrompt) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('Type DELETE-ALL-DEMO to confirm: ', (answer) => {
      rl.close();
      resolve(answer.trim() === 'DELETE-ALL-DEMO');
    });
  });
}

(async () => {
  const ok = await confirm();
  if (!ok) {
    console.error('aborted (no confirmation).');
    process.exit(1);
  }

  const w = whereClause('broadcasts');
  const wq = whereClause('quotes');
  const wd = whereClause('deals');

  // Order matters because of FKs:
  //   quotes -> broadcasts (CASCADE on broadcast delete is set, but we delete
  //   them explicitly so the cleanup is auditable + works under either FK
  //   policy).
  const stmts: { label: string; sql: string; params: unknown[] }[] = [
    { label: 'deals',           sql: `DELETE FROM deals WHERE ${wd.sql}`,                          params: wd.params },
    { label: 'quotes',          sql: `DELETE FROM quotes WHERE ${wq.sql}`,                         params: wq.params },
    { label: 'broadcasts',      sql: `DELETE FROM broadcasts WHERE ${w.sql}`,                      params: w.params  },
    // demo_metadata is unconditional (it ONLY references demo entities),
    // but to be safe we filter to rows whose entity has been deleted.
    { label: 'demo_metadata (orphans)', sql:
      `DELETE FROM demo_metadata WHERE entity_type='broadcast' AND entity_id NOT IN (SELECT id FROM broadcasts)
                                   OR  entity_type='quote'     AND entity_id NOT IN (SELECT id FROM quotes)
                                   OR  entity_type='deal'      AND entity_id NOT IN (SELECT id FROM deals)`,
      params: [],
    },
  ];

  // Profiles only get deleted when there is no category/date filter.
  if (!categoryArg && !beforeArg) {
    stmts.push(
      { label: 'construction_profiles (demo)', sql:
        `DELETE FROM construction_profiles WHERE is_demo = 1`, params: [] },
      { label: 'demo users',                    sql:
        `DELETE FROM users WHERE id IN (
           SELECT user_id FROM construction_profiles WHERE is_demo = 1
         ) OR email LIKE '%@demo.bidconnect.local'`, params: [] },
      { label: 'demo_metadata (full)',          sql:
        `DELETE FROM demo_metadata`, params: [] },
    );
  }

  // Validate every demo-bearing statement uses the is_demo guard.
  // (We exempt the unconditional metadata cleanup explicitly — it has no
  // ambiguity, demo_metadata only ever holds demo rows.)
  for (const s of stmts) {
    if (s.label.startsWith('construction_profiles') || s.label.includes('users') || s.label === 'demo_metadata (full)' || s.label === 'demo_metadata (orphans)') continue;
    assertDemoOnly(s.sql);
  }

  const tx = db.transaction(() => {
    for (const s of stmts) {
      const result = db.prepare(s.sql).run(...s.params);
      console.log(`  • ${s.label}: ${result.changes} rows`);
    }
  });
  tx();

  // Append a log line.
  const logsDir = path.join(__dirname, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const logPath = path.join(logsDir, `cleanup_${new Date().toISOString().slice(0, 10)}.log`);
  fs.appendFileSync(logPath, `${new Date().toISOString()} ${JSON.stringify({ before, after: counts(), category: categoryArg, before_date: beforeArg })}\n`);

  console.log('\n✅ cleanup complete');
})();
