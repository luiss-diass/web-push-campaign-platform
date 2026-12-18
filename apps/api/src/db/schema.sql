PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS contacts (
  id           INTEGER PRIMARY KEY,
  external_id  TEXT NOT NULL UNIQUE,
  name         TEXT,
  email        TEXT,
  city         TEXT,
  plan         TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','plus','premium')),
  is_simulated INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id           INTEGER PRIMARY KEY,
  contact_id   INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  user_agent   TEXT,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','unsubscribed')),
  is_simulated INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_contact ON subscriptions(contact_id);

CREATE TABLE IF NOT EXISTS tags (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'slate',
  is_public INTEGER NOT NULL DEFAULT 0 -- 1 = aparece como interesse na página pública
);

CREATE TABLE IF NOT EXISTS contact_tags (
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  tag_id     INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (contact_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_contact_tags_tag ON contact_tags(tag_id);

CREATE TABLE IF NOT EXISTS segments (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  rules       TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  url          TEXT,
  segment_id   INTEGER REFERENCES segments(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','sending','sent','failed','canceled')),
  scheduled_at TEXT,
  sent_at      TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automations (
  id              INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  url             TEXT,
  delay_minutes   INTEGER NOT NULL DEFAULT 0,
  cancel_on_event TEXT,
  cooldown_hours  INTEGER NOT NULL DEFAULT 0,
  enabled         INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY,
  type         TEXT NOT NULL,
  contact_id   INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  payload      TEXT NOT NULL DEFAULT '{}',
  source       TEXT NOT NULL DEFAULT 'api',
  is_simulated INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);

CREATE TABLE IF NOT EXISTS automation_runs (
  id            INTEGER PRIMARY KEY,
  automation_id INTEGER NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  event_id      INTEGER REFERENCES events(id) ON DELETE SET NULL,
  contact_id    INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','canceled','skipped','failed')),
  reason        TEXT,
  run_at        TEXT NOT NULL,
  executed_at   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_runs_pending ON automation_runs(status, run_at);

CREATE TABLE IF NOT EXISTS deliveries (
  id                INTEGER PRIMARY KEY,
  campaign_id       INTEGER REFERENCES campaigns(id) ON DELETE CASCADE,
  automation_run_id INTEGER REFERENCES automation_runs(id) ON DELETE CASCADE,
  subscription_id   INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  token             TEXT NOT NULL UNIQUE,
  status            TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','expired')),
  error             TEXT,
  is_simulated      INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  sent_at           TEXT,
  shown_at          TEXT,
  clicked_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_deliveries_campaign ON deliveries(campaign_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_run ON deliveries(automation_run_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_created ON deliveries(created_at);
