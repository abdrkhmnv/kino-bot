-- Kanaldagi serial nomlari roʻyxati: post matnidan taxmin qilingan nom (NULL: hali koʻrilmagan, '': topilmadi)
ALTER TABLE src_posts ADD COLUMN guess TEXT;
ALTER TABLE src_posts ADD COLUMN gkey TEXT;
CREATE TABLE src_names (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,      -- videolar
  eps INTEGER NOT NULL DEFAULT 0,    -- takrorsiz qismlar
  picked INTEGER NOT NULL DEFAULT 0
);
