-- Tik posterlar: qaysi afisha tekshirilgani va eskisi (qaytarish uchun)
CREATE TABLE poster_fix (
  title_id INTEGER PRIMARY KEY,
  seen TEXT,                      -- tekshirilgan afisha (titles.poster). Afisha almashsa, qayta tekshiriladi
  st TEXT NOT NULL,               -- ok: oʻzi tik | done: almashtirildi | ask: admin tasdiqlaydi | none: topilmadi | keep: admin tanlagani | err: keyinroq qayta
  q TEXT,                         -- qidirilgan asl nomi va yili
  old TEXT,
  new TEXT,
  found TEXT,                     -- topilgan film nomi va yili
  tries INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL DEFAULT 0
);
