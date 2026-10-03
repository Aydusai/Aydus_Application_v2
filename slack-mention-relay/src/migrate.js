'use strict';

/**
 * Schema migrations for a database file created by an earlier version.
 *
 * CREATE TABLE IF NOT EXISTS does nothing to a table that already exists, so
 * every query referencing a newer column would fail at runtime. This adds what
 * is missing, in place, without disturbing reminders already on the volume.
 */

const COLUMNS = [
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
  ['channels', 'stage1_minutes', 'stage1_minutes INTEGER'],
  ['channels', 'stage2_minutes', 'stage2_minutes INTEGER'],
  ['channels', 'stage3_minutes', 'stage3_minutes INTEGER'],
  ['channels', 'stage4_minutes', 'stage4_minutes INTEGER'],
  ['channels', 'is_member', 'is_member INTEGER NOT NULL DEFAULT 1'],
  ['channels', 'updated_at', 'updated_at INTEGER'],
];

// The pending table exactly as the current code expects it.
const PENDING_DDL = `
  CREATE TABLE pending (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    channel_name TEXT,
    message_ts TEXT NOT NULL,
    thread_root TEXT NOT NULL,
    author_id TEXT,
    author_name TEXT,
    text TEXT,
    permalink TEXT,
    tagged_json TEXT NOT NULL DEFAULT '[]',
    notified_json TEXT NOT NULL DEFAULT '[]',
    stage INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    due_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    resolved_by TEXT,
    stop_token TEXT
  )`;
const PENDING_COLUMNS = [
  'id', 'channel_id', 'channel_name', 'message_ts', 'thread_root', 'author_id', 'author_name',
  'text', 'permalink', 'tagged_json', 'notified_json', 'stage', 'created_at', 'due_at',
  'status', 'resolved_by', 'stop_token',
];

/**
 * A pending table made by the first, per-recipient version still carries that
 * version's required columns (user_id and friends). The current insert does not
 * fill them, so every new row failed its NOT NULL check, and because the insert
 * was INSERT OR IGNORE the failure was silent. No message was ever scheduled.
 * Adding columns cannot fix that, so rebuild the table with the right shape.
 */
function rebuildPendingIfLegacy(db) {
  const info = db.prepare(`PRAGMA table_info(pending)`).all();
  if (!info.length) return;
  const legacy = info.filter((c) => !PENDING_COLUMNS.includes(c.name));
  if (!legacy.length) return;

  const have = new Set(info.map((c) => c.name));
  const pick = (col, fallback) => (have.has(col) ? `COALESCE(${col}, ${fallback})` : fallback);
  const select = {
    id: 'id',
    channel_id: pick('channel_id', "''"),
    channel_name: have.has('channel_name') ? 'channel_name' : 'NULL',
    message_ts: pick('message_ts', "''"),
    thread_root: pick('thread_root', have.has('message_ts') ? "COALESCE(message_ts, '')" : "''"),
    author_id: have.has('author_id') ? 'author_id' : 'NULL',
    author_name: have.has('author_name') ? 'author_name' : 'NULL',
    text: have.has('text') ? 'text' : 'NULL',
    permalink: have.has('permalink') ? 'permalink' : 'NULL',
    tagged_json: pick('tagged_json', "'[]'"),
    notified_json: pick('notified_json', "'[]'"),
    stage: pick('stage', '0'),
    created_at: pick('created_at', '0'),
    due_at: pick('due_at', '0'),
    // Old rows can't be mapped onto the ladder; keep them for history, closed.
    status: "CASE WHEN status='pending' THEN 'resolved' ELSE status END",
    resolved_by: have.has('resolved_by')
      ? "CASE WHEN status='pending' THEN 'superseded by escalation model' ELSE resolved_by END"
      : "CASE WHEN status='pending' THEN 'superseded by escalation model' ELSE NULL END",
    stop_token: have.has('stop_token') ? 'stop_token' : 'NULL',
  };
  if (!have.has('status')) {
    select.status = "'resolved'";
    select.resolved_by = "'superseded by escalation model'";
  }

  db.transaction(() => {
    db.exec(`ALTER TABLE pending RENAME TO pending_legacy`);
    db.exec(PENDING_DDL);
    db.exec(`
      INSERT OR IGNORE INTO pending (${PENDING_COLUMNS.join(', ')})
      SELECT ${PENDING_COLUMNS.map((c) => select[c]).join(', ')} FROM pending_legacy`);
    db.exec(`DROP TABLE pending_legacy`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_pending_due ON pending(status, due_at)`);
  })();

  const kept = db.prepare(`SELECT COUNT(*) AS n FROM pending`).get().n;
  console.log(
    `[db] migrated: rebuilt pending table, dropped legacy column(s) ${legacy.map((c) => c.name).join(', ')}; ` +
    `kept ${kept} old row(s), all closed`
  );
}

module.exports = function migrate(db) {
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map((r) => r.name);
  for (const [table, column, ddl] of COLUMNS) {
    if (!tables.includes(table)) continue;
    const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (existing.includes(column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`[db] migrated: added ${table}.${column}`);
  }

  if (tables.includes('pending')) rebuildPendingIfLegacy(db);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pending_token ON pending(stop_token)`);
};
