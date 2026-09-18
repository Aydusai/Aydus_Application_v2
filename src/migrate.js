'use strict';

/**
 * Schema migrations for an existing database file.
 *
 * CREATE TABLE IF NOT EXISTS does nothing to a table that already exists, so a
 * database created by an earlier version keeps its old columns and every query
 * referencing a new one fails at runtime. This adds anything missing, in place,
 * without touching the reminders already stored on the volume.
 */

const COLUMNS = [
  ['pending', 'reminder_count', 'reminder_count INTEGER NOT NULL DEFAULT 0'],
  ['pending', 'stop_token', 'stop_token TEXT'],
  ['pending', 'resolved_by', 'resolved_by TEXT'],
];

const INDEXES = [
  ['idx_pending_token', 'CREATE INDEX IF NOT EXISTS idx_pending_token ON pending(stop_token)'],
];

module.exports = function migrate(db) {
  const tables = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
    .all()
    .map((r) => r.name);

  for (const [table, column, ddl] of COLUMNS) {
    if (!tables.includes(table)) continue;
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (existing.includes(column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`[db] migrated: added ${table}.${column}`);
  }

  for (const [, sql] of INDEXES) {
    try {
      db.exec(sql);
    } catch (err) {
      console.warn(`[db] index migration skipped: ${err.message}`);
    }
  }
};
