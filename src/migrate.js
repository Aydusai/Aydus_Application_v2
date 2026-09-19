'use strict';

/**
 * Schema migrations for a database file created by an earlier version.
 *
 * CREATE TABLE IF NOT EXISTS does nothing to a table that already exists, so
 * every query referencing a newer column would fail at runtime. This adds what
 * is missing, in place, without disturbing reminders already on the volume.
 */

const COLUMNS = [
  ['pending', 'reminder_count', 'reminder_count INTEGER NOT NULL DEFAULT 0'],
  ['pending', 'stop_token', 'stop_token TEXT'],
  ['pending', 'resolved_by', 'resolved_by TEXT'],
  ['pending', 'tagged_json', "tagged_json TEXT NOT NULL DEFAULT '[]'"],
  ['pending', 'notified_json', "notified_json TEXT NOT NULL DEFAULT '[]'"],
  ['pending', 'stage', 'stage INTEGER NOT NULL DEFAULT 0'],
  ['activity', 'is_internal', 'is_internal INTEGER NOT NULL DEFAULT 0'],
  ['channels', 'stage1_email', 'stage1_email TEXT'],
  ['channels', 'stage2_email', 'stage2_email TEXT'],
  ['channels', 'stage3_email', 'stage3_email TEXT'],
  ['channels', 'stage4_email', 'stage4_email TEXT'],
  ['channels', 'is_member', 'is_member INTEGER NOT NULL DEFAULT 1'],
  ['channels', 'updated_at', 'updated_at INTEGER'],
];

module.exports = function migrate(db) {
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((r) => r.name);
  for (const [table, column, ddl] of COLUMNS) {
    if (!tables.includes(table)) continue;
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (existing.includes(column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`[db] migrated: added ${table}.${column}`);
  }

  // Rows from the per-recipient model cannot be mapped onto the per-message
  // ladder, so retire them rather than leave them half-populated.
  const cols = db.prepare(`PRAGMA table_info(pending)`).all().map((c) => c.name);
  if (cols.includes('user_id')) {
    const n = db.prepare(`UPDATE pending SET status='resolved', resolved_by='superseded by escalation model' WHERE status='pending'`).run().changes;
    if (n) console.log(`[db] migrated: retired ${n} reminder(s) from the previous model`);
  }
};
