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
  author_id     TEXT,
  author_name   TEXT,
  text          TEXT,
  permalink     TEXT,
  tagged_json   TEXT NOT NULL DEFAULT '[]',
  notified_json TEXT NOT NULL DEFAULT '[]',
  stage         INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  due_at        INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  resolved_by   TEXT,
  stop_token    TEXT
);
CREATE INDEX IF NOT EXISTS idx_pending_due ON pending(status, due_at);

CREATE TABLE IF NOT EXISTS channels (
  channel_id    TEXT PRIMARY KEY,
  channel_name  TEXT,
  stage1_email  TEXT,
  stage2_email  TEXT,
  stage3_email  TEXT,
  stage4_email  TEXT,
  stage1_minutes INTEGER,
  stage2_minutes INTEGER,
  stage3_minutes INTEGER,
  stage4_minutes INTEGER,
  is_member     INTEGER NOT NULL DEFAULT 1,
  seen_at       INTEGER NOT NULL,
  updated_at    INTEGER
);

CREATE TABLE IF NOT EXISTS activity (
  user_id     TEXT NOT NULL,
  channel_id  TEXT NOT NULL,
  ts          REAL NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_activity ON activity(channel_id, ts);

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

const S = {
  // ON CONFLICT(id) rather than OR IGNORE: a duplicate Slack delivery is still
  // skipped quietly, but any other constraint failure now throws and is logged
  // instead of vanishing.
  insertPending: db.prepare(`
    INSERT INTO pending
      (id, channel_id, channel_name, message_ts, thread_root, author_id, author_name, text,
       permalink, tagged_json, notified_json, stage, created_at, due_at, status, stop_token)
    VALUES
      (@id, @channel_id, @channel_name, @message_ts, @thread_root, @author_id, @author_name, @text,
       @permalink, @tagged_json, '[]', 0, @created_at, @due_at, 'pending', @stop_token)
    ON CONFLICT(id) DO NOTHING`),
  duePendings: db.prepare(`SELECT * FROM pending WHERE status='pending' AND due_at<=? ORDER BY due_at ASC LIMIT 100`),
  setStatus: db.prepare(`UPDATE pending SET status=?, resolved_by=? WHERE id=?`),
  advanceStage: db.prepare(`UPDATE pending SET stage=?, notified_json=?, due_at=? WHERE id=?`),
  postpone: db.prepare(`UPDATE pending SET due_at=? WHERE id=?`),
  extendBurst: db.prepare(`UPDATE pending SET text=?, message_ts=?, tagged_json=?, due_at=? WHERE id=? AND status='pending'`),
  byToken: db.prepare(`SELECT * FROM pending WHERE stop_token=?`),
  stopByToken: db.prepare(`UPDATE pending SET status='stopped', resolved_by='stopped by recipient' WHERE stop_token=? AND status='pending'`),
  openForChannel: db.prepare(`SELECT * FROM pending WHERE channel_id=? AND status='pending'`),

  upsertChannel: db.prepare(`
    INSERT INTO channels (channel_id, channel_name, is_member, seen_at)
    VALUES (@channel_id, @channel_name, 1, @seen_at)
    ON CONFLICT(channel_id) DO UPDATE SET channel_name=excluded.channel_name, is_member=1, seen_at=excluded.seen_at`),
  setChannelMembership: db.prepare(`UPDATE channels SET is_member=? WHERE channel_id=?`),
  getChannel: db.prepare(`SELECT * FROM channels WHERE channel_id=?`),
  allChannels: db.prepare(`SELECT * FROM channels ORDER BY is_member DESC, channel_name ASC`),
  saveChannelStages: db.prepare(`
    UPDATE channels SET stage1_email=?, stage2_email=?, stage3_email=?, stage4_email=?, updated_at=? WHERE channel_id=?`),
  saveChannelTimings: db.prepare(`
    UPDATE channels SET stage1_minutes=?, stage2_minutes=?, stage3_minutes=?, stage4_minutes=?, updated_at=? WHERE channel_id=?`),

  insertActivity: db.prepare(`INSERT INTO activity (user_id, channel_id, ts, is_internal) VALUES (?,?,?,?)`),
  internalActivityAfter: db.prepare(`
    SELECT user_id FROM activity WHERE channel_id=? AND ts>? AND is_internal=1 AND user_id<>? LIMIT 1`),
  pruneActivity: db.prepare(`DELETE FROM activity WHERE ts < ?`),
  prunePending: db.prepare(`DELETE FROM pending WHERE status<>'pending' AND created_at < ?`),

  getUser: db.prepare(`SELECT * FROM user_cache WHERE user_id=?`),
  putUser: db.prepare(`
    INSERT INTO user_cache (user_id,email,name,is_bot,fetched_at) VALUES (@user_id,@email,@name,@is_bot,@fetched_at)
    ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, name=excluded.name, is_bot=excluded.is_bot, fetched_at=excluded.fetched_at`),
  getChannelCache: db.prepare(`SELECT * FROM channel_cache WHERE channel_id=?`),
  putChannelCache: db.prepare(`
    INSERT INTO channel_cache (channel_id,name,fetched_at) VALUES (@channel_id,@name,@fetched_at)
    ON CONFLICT(channel_id) DO UPDATE SET name=excluded.name, fetched_at=excluded.fetched_at`),
  counts: db.prepare(`SELECT status, COUNT(*) AS n FROM pending GROUP BY status`),
};

module.exports = {
  db,
  addPending: (row) => S.insertPending.run(row).changes > 0,
  duePendings: (now) => S.duePendings.all(now),
  setStatus: (id, status, by = null) => S.setStatus.run(status, by, id),
  postponeTo: (id, dueAt) => S.postpone.run(dueAt, id),
  advanceStage: (id, stage, notified, dueAt) => S.advanceStage.run(stage, JSON.stringify(notified), dueAt, id),
  extendBurst: (id, text, ts, tagged, dueAt) =>
    S.extendBurst.run(text, ts, JSON.stringify(tagged), dueAt, id).changes > 0,
  findByToken: (t) => (t ? S.byToken.get(t) : undefined),
  stopByToken: (t) => S.stopByToken.run(t).changes > 0,
  openForChannel: (c) => S.openForChannel.all(c),

  seeChannel: (channelId, name) =>
    S.upsertChannel.run({ channel_id: channelId, channel_name: name, seen_at: Date.now() }),
  setChannelMembership: (channelId, isMember) => S.setChannelMembership.run(isMember ? 1 : 0, channelId),
  getChannelConfig: (c) => S.getChannel.get(c),
  allChannels: () => S.allChannels.all(),
  saveChannelStages: (c, s1, s2, s3, s4) =>
    S.saveChannelStages.run(s1 || null, s2 || null, s3 || null, s4 || null, Date.now(), c),
  // null in any slot means "use the default for that stage".
  saveChannelTimings: (c, [m1, m2, m3, m4]) =>
    S.saveChannelTimings.run(m1 ?? null, m2 ?? null, m3 ?? null, m4 ?? null, Date.now(), c),

  recordActivity: (u, c, ts, internal) => S.insertActivity.run(u, c, ts, internal ? 1 : 0),
  internalReplyAfter: (channelId, ts, excludeUserId) =>
    S.internalActivityAfter.get(channelId, ts, excludeUserId || '') || null,

  getCachedUser(userId, maxAge = 12 * 3600 * 1000) {
    const r = S.getUser.get(userId);
    return r && Date.now() - r.fetched_at <= maxAge ? r : null;
  },
  cacheUser: (u) => S.putUser.run({ ...u, fetched_at: Date.now() }),
  getCachedChannel(channelId, maxAge = 12 * 3600 * 1000) {
    const r = S.getChannelCache.get(channelId);
    return r && Date.now() - r.fetched_at <= maxAge ? r : null;
  },
  cacheChannel: (channelId, name) => S.putChannelCache.run({ channel_id: channelId, name, fetched_at: Date.now() }),

  prune() {
    S.pruneActivity.run((Date.now() - 7 * 24 * 3600 * 1000) / 1000);
    S.prunePending.run(Date.now() - 14 * 24 * 3600 * 1000);
  },
  stats: () => S.counts.all(),
};
