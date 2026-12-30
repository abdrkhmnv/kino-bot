-- Bepul limit sarfi: kun (UTC boʻyicha), turi (req, read, write) va taxminiy soni. platform.js yozadi, pulse.js oʻqiydi
CREATE TABLE IF NOT EXISTS usage (day INTEGER NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind)) WITHOUT ROWID;
