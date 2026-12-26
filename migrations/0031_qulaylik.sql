-- Davom ettirish (oxirgi ochilgan qism) va xabarlardan voz kechish
ALTER TABLE users ADD COLUMN last_ep INTEGER;
ALTER TABLE users ADD COLUMN mute INTEGER NOT NULL DEFAULT 0;
-- Oʻchirilgan medialardan qolgan yozuvlar
DELETE FROM ai_items WHERE title_id NOT IN (SELECT id FROM titles);
DELETE FROM media_uids WHERE title_id NOT IN (SELECT id FROM titles);
DELETE FROM ratings WHERE title_id NOT IN (SELECT id FROM titles);
