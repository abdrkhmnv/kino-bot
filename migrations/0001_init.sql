-- Kino-bot bazasi. Barcha vaqtlar unix soniyada. Media kodi = id + 100.
-- Yangi oʻzgarish kerak boʻlsa, yangi fayl qoʻshing (0002_...sql). Bu faylni oʻzgartirmang.

CREATE TABLE users (
  tg_id INTEGER PRIMARY KEY,
  first_name TEXT,
  username TEXT,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  bot_blocked INTEGER NOT NULL DEFAULT 0,
  blocked_at INTEGER
);
CREATE INDEX idx_users_created ON users (created_at);
CREATE INDEX idx_users_active ON users (last_active_at);

-- Kino, serial va multfilmlar. multi = 1 boʻlsa, fayllar episodes jadvalida.
CREATE TABLE titles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,              -- kino | serial | mult
  multi INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  search TEXT NOT NULL,            -- qidiruv uchun soddalashtirilgan nom
  info TEXT,                       -- "2024, drama"
  kind TEXT,                       -- video | document
  file_id TEXT,
  storage_msg_id INTEGER,
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_titles_type ON titles (type);

CREATE TABLE episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_id INTEGER NOT NULL,
  season INTEGER NOT NULL DEFAULT 1,
  number INTEGER NOT NULL,
  kind TEXT NOT NULL,
  file_id TEXT NOT NULL,
  storage_msg_id INTEGER,
  src_msg_id INTEGER NOT NULL DEFAULT 0,  -- admin chatidagi xabar tartibi
  auto INTEGER NOT NULL DEFAULT 0,        -- 1 = raqamni bot qoʻygan
  batch TEXT
);
CREATE UNIQUE INDEX uq_episode ON episodes (title_id, season, number);

CREATE TABLE favorites (
  user_id INTEGER NOT NULL,
  title_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, title_id)
);

CREATE TABLE views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_views_time ON views (created_at);

CREATE TABLE requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  norm TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_request ON requests (norm, user_id);

CREATE TABLE channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL UNIQUE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Bot orqali kanalga kelganlar: avval aʼzo emas edi, keyin qoʻshildi
CREATE TABLE channel_joins (
  chat_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  joined_at INTEGER,
  PRIMARY KEY (chat_id, user_id)
);

CREATE TABLE admins (
  tg_id INTEGER PRIMARY KEY,
  name TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE emojis (
  slot TEXT PRIMARY KEY,
  custom_id TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Koʻp bosqichli amallar holati (kino qoʻshish, broadcast va hokazo)
CREATE TABLE sessions (
  user_id INTEGER PRIMARY KEY,
  step TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  progress_msg_id INTEGER,
  status TEXT NOT NULL DEFAULT 'running',  -- running | done | stopped
  seq INTEGER NOT NULL DEFAULT 0,
  last_tg_id INTEGER NOT NULL DEFAULT 0,
  retry TEXT NOT NULL DEFAULT '[]',
  total INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Kichik kalit-qiymat ombori (obuna keshi, zayavkalar va hokazo)
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER
);
