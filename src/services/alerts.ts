/**
 * Real-user alerting + Telegram notification stub.
 *
 * Whenever a non-demo user takes an action that matters (signup, broadcast,
 * quote, deal), call recordRealUserAlert. The admin reality-check dashboard
 * reads from real_user_alerts. If TELEGRAM_BOT_TOKEN + TELEGRAM_ADMIN_CHAT_ID
 * are configured, a fire-and-forget HTTP call posts to the bot.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db';

export type AlertType =
  | 'real_vendor_signup'
  | 'real_buyer_signup'
  | 'real_broadcast_posted'
  | 'real_quote_submitted'
  | 'real_deal_closed'
  | 'category_graduated';

export function recordRealUserAlert(
  type: AlertType,
  userId: string | null,
  data: Record<string, unknown>
): void {
  const db = getDb();
  const id = uuidv4();
  db.prepare(
    `INSERT INTO real_user_alerts (id, user_id, alert_type, alert_data)
     VALUES (?, ?, ?, ?)`
  ).run(id, userId, type, JSON.stringify(data));

  // Fire-and-forget Telegram. We don't await — we don't want HTTP latency in
  // the user's request path, and a failed Telegram call must not roll back
  // the alert insert.
  void sendTelegramAlert(type, data).catch(() => {
    /* logged in sendTelegramAlert */
  });
}

async function sendTelegramAlert(
  type: AlertType,
  data: Record<string, unknown>
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!token || !chatId) return; // not configured -> no-op (dashboard still works)

  const headline: Record<AlertType, string> = {
    real_vendor_signup: '👷 Real vendor signed up',
    real_buyer_signup: '🏗️ Real buyer signed up',
    real_broadcast_posted: '📢 Real broadcast posted',
    real_quote_submitted: '💬 Real quote submitted',
    real_deal_closed: '🤝 Real deal closed',
    category_graduated: '🎉 Category graduated to organic',
  };

  const text =
    `*${headline[type]}*\n\n` +
    Object.entries(data)
      .map(([k, v]) => `• ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      .join('\n');

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });
  } catch (err) {
    console.error('[telegram] send failed', err);
  }
}

export function listAlerts(opts: {
  unnotifiedOnly?: boolean;
  limit?: number;
} = {}): unknown[] {
  const db = getDb();
  const where = opts.unnotifiedOnly ? 'WHERE notified = 0' : '';
  return db
    .prepare(
      `SELECT * FROM real_user_alerts ${where} ORDER BY created_at DESC LIMIT ?`
    )
    .all(opts.limit ?? 100);
}

export function markAlertNotified(id: string): void {
  getDb()
    .prepare("UPDATE real_user_alerts SET notified = 1, notified_at = datetime('now') WHERE id = ?")
    .run(id);
}
