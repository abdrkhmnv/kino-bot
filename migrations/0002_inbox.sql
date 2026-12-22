-- Admin yuborgan videolar avval shu yerga tushadi. Telegram bir nechta videoni bir vaqtda
-- yuboradi, shuning uchun ular serialga keyin, hammasi kelgach, tartib bilan qoʻshiladi.
CREATE TABLE inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  msg_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  file_id TEXT NOT NULL,
  cap TEXT,
  created_at INTEGER NOT NULL
);
-- Telegram bir xabarni qayta yuborsa, ikki marta tushmaydi
CREATE UNIQUE INDEX uq_inbox ON inbox (admin_id, msg_id);
