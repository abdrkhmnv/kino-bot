ALTER TABLE ai_items ADD COLUMN genre TEXT;
-- Asl nomi topilib, tavsifi boʻsh qolganlar qayta yoziladi (watchdog davom ettiradi)
UPDATE ai_items SET status = 'known', tries = 0, updated_at = 1 WHERE status = 'ready' AND descr IS NULL AND original IS NOT NULL;
