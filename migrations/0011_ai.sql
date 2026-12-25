-- Qisqa tavsif (kartada chiqadi)
ALTER TABLE titles ADD COLUMN descr TEXT;
-- AI takliflari: admin tasdiqlamaguncha titles ga yozilmaydi
CREATE TABLE ai_items (
  title_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'new',  -- new | known | ready | done
  original TEXT,
  year INTEGER,
  country TEXT,
  kind TEXT,                           -- anime | drama | serial | mult
  sure INTEGER NOT NULL DEFAULT 0,
  descr TEXT,
  source TEXT,                         -- Vikipediya sahifasi
  ok INTEGER NOT NULL DEFAULT 0,       -- saqlansinmi
  tries INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
