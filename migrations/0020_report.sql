-- Egasi uchun hisobot paneli: admin amallari jurnali, cheklovlar, ogohlantirishlar
CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,               -- tez: qisqa vaqtda koʻp media, tarqatdi: himoyalangan video botdan tashqarida
  detail TEXT,
  created_at INTEGER NOT NULL
);
-- Telegram faylining oʻzgarmas raqami: video boshqa joyda paydo boʻlsa tanib olish uchun
CREATE TABLE media_uids (uid TEXT PRIMARY KEY, title_id INTEGER NOT NULL, ep_id INTEGER);
ALTER TABLE users ADD COLUMN ban_until INTEGER;                 -- NULL: cheklanmagan, -1: butunlay, aks holda shu vaqtgacha
ALTER TABLE users ADD COLUMN trust INTEGER NOT NULL DEFAULT 0;  -- 1: ogohlantirish kelmaydi
ALTER TABLE users ADD COLUMN burst_at INTEGER;
ALTER TABLE users ADD COLUMN burst_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN alert_at INTEGER;
CREATE INDEX idx_users_ban ON users (ban_until) WHERE ban_until IS NOT NULL;
