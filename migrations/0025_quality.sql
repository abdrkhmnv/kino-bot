-- Media sifati. px: videoning haqiqiy sifati (1080, 720, 480, 360), NULL: hali nomaʼlum (birinchi ochilganda yoziladi)
ALTER TABLE titles ADD COLUMN px INTEGER;
ALTER TABLE titles ADD COLUMN qauto INTEGER NOT NULL DEFAULT 0; -- 1: “Sifati” yozuvini bot qoʻygan, admin yozganiga tegilmaydi
ALTER TABLE episodes ADD COLUMN px INTEGER;
ALTER TABLE inbox ADD COLUMN px INTEGER;
ALTER TABLE users ADD COLUMN quality INTEGER; -- oxirgi tanlagan sifati: 3 yuqori, 2 standart, 1 past
-- Asosiy fayldan tashqari sifatlar. ep_id = 0: kinoning oʻzi
CREATE TABLE extra_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_id INTEGER NOT NULL,
  ep_id INTEGER NOT NULL DEFAULT 0,
  q INTEGER NOT NULL,
  px INTEGER,
  kind TEXT NOT NULL,
  file_id TEXT NOT NULL,
  storage_msg_id INTEGER,
  src_msg_id INTEGER
);
CREATE UNIQUE INDEX uq_extra ON extra_files (title_id, ep_id, q);
-- Kanaldan yuklangan qismlar: oʻlchami maʼlum
UPDATE episodes SET px = (SELECT CASE WHEN max(p.w, p.h) >= 1800 THEN 1080 WHEN max(p.w, p.h) >= 1200 THEN 720 WHEN max(p.w, p.h) >= 800 THEN 480 WHEN max(p.w, p.h) > 0 THEN 360 END
  FROM src_posts p WHERE p.chat_id = episodes.src_chat_id AND p.msg_id = episodes.src_msg_id) WHERE src_chat_id IS NOT NULL;
-- Sifati yozilmagan seriallar: koʻpchilik qismlariniki
UPDATE titles SET qauto = 1, quality = (SELECT e.px || 'p' FROM episodes e WHERE e.title_id = titles.id AND e.px IS NOT NULL GROUP BY e.px ORDER BY count(*) DESC, e.px DESC LIMIT 1)
  WHERE coalesce(quality, '') = '' AND EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = titles.id AND e.px IS NOT NULL);
