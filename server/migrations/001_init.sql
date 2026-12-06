-- 001_init.sql
-- 初始 schema：玩家、存档、任务记录。
-- 约定：所有时间戳为 ISO-8601 文本（字典序即时间序）；存档 payload 用 JSON 文本存储，
-- 结构由领域层 normalizeSave 负责，schema 演进不需要改表。

CREATE TABLE IF NOT EXISTS players (
  id            TEXT PRIMARY KEY,
  handle        TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'player',
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saves (
  player_id  TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  revision   INTEGER NOT NULL DEFAULT 1,
  payload    TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS missions (
  id           TEXT PRIMARY KEY,
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  biome        TEXT NOT NULL,
  hazard       INTEGER NOT NULL,
  "length"     INTEGER NOT NULL,
  success      INTEGER NOT NULL DEFAULT 1,
  class_id     TEXT,
  credits      INTEGER NOT NULL DEFAULT 0,
  xp           INTEGER NOT NULL DEFAULT 0,
  kills        INTEGER NOT NULL DEFAULT 0,
  mined        INTEGER NOT NULL DEFAULT 0,
  fossils      INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  played_at    TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_missions_player ON missions (player_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_missions_played ON missions (played_at DESC);
CREATE INDEX IF NOT EXISTS idx_players_handle ON players (handle);
