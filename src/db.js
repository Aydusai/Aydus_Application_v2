'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { config } = require('./config');

fs.mkdirSync(path.dirname(path.resolve(config.dbPath)), { recursive: true });
const db = new Database(path.resolve(config.dbPath));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS pending (
  id            TEXT PRIMARY KEY,
  channel_id    TEXT NOT NULL,
  channel_name  TEXT,
  message_ts    TEXT NOT NULL,
  thread_root   TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  user_email    TEXT NOT NULL,
  user_name     TEXT,
  author_id     TEXT,
  author_name   TEXT,
  text          TEXT,
  permalink     TEXT,
  created_at    INTEGER NOT NULL,
  due_at        INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  resolved_by   TEXT,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  stop_token    TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_token ON pending(stop_token);
CREATE INDEX IF NOT EXISTS idx_pending_due ON pending(status, due_at);

CREATE TABLE IF NOT EXISTS activity (
  user_id    TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  ts         REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity ON activity(user_id, channel_id, ts);

CREATE TABLE IF NOT EXISTS acks (
  user_id    TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_ts TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, channel_id, message_ts)
);

CREATE TABLE IF NOT EXISTS user_cache (
  user_id    TEXT PRIMARY KEY,
  email      TEXT,
  name       TEXT,
  is_bot     INTEGER,
  fetched_at INTEGER
);

CREATE TABLE IF NOT EXISTS channel_cache (
  channel_id TEXT PRIMARY KEY,
  name       TEXT,
  fetched_at INTEGER
);
`);

require('./migrate')(db);

const statements = {
  insertPending: db.prepare(`
    INSERT OR IGNORE INTO pending
      (id, channel_id, channel_name, message_ts, thread_root, user_id, user_email, user_name,
       author_id, author_name, text, permalink, created_at, due_at, status, reminder_count, stop_token)
    VALUES
      (@id, @channel_id, @channel_name, @message_ts, @thread_root, @user_id, @user_email, @user_name,
       @author_id, @author_name, @text, @permalink, @created_at, @due_at, 'pending', 0, @stop_token)
  `),
  duePendings: db.prepare(`
    SELECT * FROM pending WHERE status = 'pending' AND due_at <= ? ORDER BY due_at ASC LIMIT 100
  `),
  setStatus: db.prepare(`UPDATE pending SET status = ?, resolved_by = ? WHERE id = ?`),
  postpone: db.prepare(`UPDATE pending SET due_at = ? WHERE id = ?`),
  recordReminder: db.prepare(
    `UPDATE pending SET reminder_count = reminder_count + 1, due_at = ? WHERE id = ?`
  ),
  byToken: db.prepare(`SELECT * FROM pending WHERE stop_token = ?`),
  extendBurst: db.prepare(
    `UPDATE pending SET text = ?, message_ts = ?, due_at = ? WHERE id = ? AND status = 'pending'`
  ),
  stopByToken: db.prepare(
    `UPDATE pending SET status = 'stopped', resolved_by = 'stopped by recipient' WHERE stop_token = ? AND status = 'pending'`
  ),

  insertActivity: db.prepare(`INSERT INTO activity (user_id, channel_id, ts) VALUES (?, ?, ?)`),
  hasActivityAfter: db.prepare(`
    SELECT 1 FROM activity WHERE user_id = ? AND channel_id = ? AND ts > ? LIMIT 1
  `),
  pruneActivity: db.prepare(`DELETE FROM activity WHERE ts < ?`),

  insertAck: db.prepare(`
    INSERT OR IGNORE INTO acks (user_id, channel_id, message_ts, created_at) VALUES (?, ?, ?, ?)
  `),
  hasAck: db.prepare(`
    SELECT 1 FROM acks WHERE user_id = ? AND channel_id = ? AND message_ts = ? LIMIT 1
  `),
  pruneAcks: db.prepare(`DELETE FROM acks WHERE created_at < ?`),
  prunePending: db.prepare(`DELETE FROM pending WHERE status != 'pending' AND created_at < ?`),

  getUser: db.prepare(`SELECT * FROM user_cache WHERE user_id = ?`),
  putUser: db.prepare(`
    INSERT INTO user_cache (user_id, email, name, is_bot, fetched_at)
    VALUES (@user_id, @email, @name, @is_bot, @fetched_at)
    ON CONFLICT(user_id) DO UPDATE SET
      email = excluded.email, name = excluded.name,
      is_bot = excluded.is_bot, fetched_at = excluded.fetched_at
  `),

  getChannel: db.prepare(`SELECT * FROM channel_cache WHERE channel_id = ?`),
  putChannel: db.prepare(`
    INSERT INTO channel_cache (channel_id, name, fetched_at)
    VALUES (@channel_id, @name, @fetched_at)
    ON CONFLICT(channel_id) DO UPDATE SET name = excluded.name, fetched_at = excluded.fetched_at
  `),

  counts: db.prepare(`SELECT status, COUNT(*) AS n FROM pending GROUP BY status`),
};

module.exports = {
  db,

  addPending(row) {
    const info = statements.insertPending.run(row);
    return info.changes > 0;
  },
  duePendings(nowMs) {
    return statements.duePendings.all(nowMs);
  },
  setStatus(id, status, resolvedBy = null) {
    statements.setStatus.run(status, resolvedBy, id);
  },
  postpone(id, dueAt) {
    statements.postpone.run(dueAt, id);
  },
  /** Counts a reminder as sent and schedules the next one. */
  recordReminder(id, nextDueAt) {
    statements.recordReminder.run(nextDueAt, id);
  },
  /** Folds a follow-up message into the reminder already waiting, and restarts its clock. */
  extendBurst(id, text, messageTs, dueAt) {
    return statements.extendBurst.run(text, messageTs, dueAt, id).changes > 0;
  },
  findByToken(token) {
    return token ? statements.byToken.get(token) : undefined;
  },
  /** Returns true when this click actually stopped a live reminder. */
  stopByToken(token) {
    return statements.stopByToken.run(token).changes > 0;
  },

  recordActivity(userId, channelId, ts) {
    statements.insertActivity.run(userId, channelId, ts);
  },
  hasActivityAfter(userId, channelId, ts) {
    return !!statements.hasActivityAfter.get(userId, channelId, ts);
  },

  recordAck(userId, channelId, messageTs) {
    statements.insertAck.run(userId, channelId, messageTs, Date.now());
  },
  hasAck(userId, channelId, messageTs) {
    return !!statements.hasAck.get(userId, channelId, messageTs);
  },

  getCachedUser(userId, maxAgeMs = 12 * 60 * 60 * 1000) {
    const row = statements.getUser.get(userId);
    if (!row) return null;
    if (Date.now() - row.fetched_at > maxAgeMs) return null;
    return row;
  },
  cacheUser(user) {
    statements.putUser.run({ ...user, fetched_at: Date.now() });
  },

  getCachedChannel(channelId, maxAgeMs = 12 * 60 * 60 * 1000) {
    const row = statements.getChannel.get(channelId);
    if (!row) return null;
    if (Date.now() - row.fetched_at > maxAgeMs) return null;
    return row;
  },
  cacheChannel(channelId, name) {
    statements.putChannel.run({ channel_id: channelId, name, fetched_at: Date.now() });
  },

  prune() {
    const activityCutoffTs = (Date.now() - 48 * 60 * 60 * 1000) / 1000;
    const msCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    statements.pruneActivity.run(activityCutoffTs);
    statements.pruneAcks.run(msCutoff);
    statements.prunePending.run(msCutoff);
  },

  stats() {
    return statements.counts.all();
  },
};
