-- Kanaldan yuklash: bot admin boʻlgan kanaldagi videolar roʻyxati va nomlar boʻyicha seriallarga yigʻish
CREATE TABLE src_channels (
  chat_id INTEGER PRIMARY KEY,
  title TEXT,
  username TEXT,
  next_id INTEGER NOT NULL,          -- navbatdagi koʻriladigan post
  last_id INTEGER NOT NULL,
  status TEXT NOT NULL,              -- scan | idle
  auto INTEGER NOT NULL DEFAULT 1,   -- yangi postlar oʻzi qoʻshilsinmi
  locked INTEGER NOT NULL DEFAULT 0, -- uzatib boʻlmagan postlar soni
  admin_id INTEGER NOT NULL,
  progress_msg_id INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE TABLE src_posts (
  chat_id INTEGER NOT NULL,
  msg_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  file_id TEXT NOT NULL,
  w INTEGER NOT NULL DEFAULT 0,
  h INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  cover TEXT,
  cap TEXT NOT NULL DEFAULT '',
  search TEXT NOT NULL DEFAULT '',
  season INTEGER,
  num INTEGER,
  PRIMARY KEY (chat_id, msg_id)
);
CREATE TABLE imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  status TEXT NOT NULL,              -- match | preview | save | done | cancel | undone
  seq INTEGER NOT NULL DEFAULT 0,
  pos INTEGER NOT NULL DEFAULT 0,
  tries INTEGER NOT NULL DEFAULT 0,
  loose INTEGER NOT NULL DEFAULT 0,  -- nomi sal boshqacha postlar ham olinsin
  over INTEGER NOT NULL DEFAULT 0,   -- botda bor qismlar ham almashtirilsin
  updated_at INTEGER NOT NULL
);
CREATE TABLE import_names (
  import_id INTEGER NOT NULL,
  pos INTEGER NOT NULL,
  names TEXT NOT NULL,               -- JSON: ["Asosiy nom", "Boshqa yozilishi"]
  stats TEXT,
  PRIMARY KEY (import_id, pos)
);
CREATE TABLE import_eps (
  import_id INTEGER NOT NULL,
  pos INTEGER NOT NULL,
  season INTEGER NOT NULL,
  number INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  msg_id INTEGER NOT NULL,
  q INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (import_id, pos, season, number)
);
-- Kanaldan olingan qism: file_id ishlamasa, asl postdan nusxa olinadi. src_msg_id shu kanaldagi post.
ALTER TABLE episodes ADD COLUMN src_chat_id INTEGER;
ALTER TABLE episodes ADD COLUMN import_id INTEGER;
ALTER TABLE titles ADD COLUMN import_id INTEGER;
CREATE INDEX idx_episodes_import ON episodes (import_id) WHERE import_id IS NOT NULL;
