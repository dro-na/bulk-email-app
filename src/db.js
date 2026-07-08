const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_campaigns (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  subject          TEXT NOT NULL,
  sender_name      TEXT NOT NULL,
  sender_email     TEXT NOT NULL,
  message          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending', -- pending | sending | completed | failed
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count       INTEGER NOT NULL DEFAULT 0,
  failed_count     INTEGER NOT NULL DEFAULT 0,
  skipped_count    INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at     TEXT
);

CREATE TABLE IF NOT EXISTS email_recipients (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id  INTEGER NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed | skipped
  error_message TEXT,
  unsubscribe_token TEXT,
  sent_at      TEXT
);

CREATE TABLE IF NOT EXISTS send_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id  INTEGER NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  recipient_id INTEGER REFERENCES email_recipients(id) ON DELETE CASCADE,
  event        TEXT NOT NULL, -- e.g. campaign_started, sent, failed, skipped, campaign_completed
  detail       TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS unsubscribes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  email        TEXT NOT NULL UNIQUE,
  campaign_id  INTEGER REFERENCES email_campaigns(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_recipients_campaign ON email_recipients(campaign_id);
CREATE INDEX IF NOT EXISTS idx_logs_campaign ON send_logs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_user ON email_campaigns(user_id);
`);

module.exports = db;
