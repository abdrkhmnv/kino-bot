-- Dramalar boʻlimi olib tashlandi: ichidagilar yoʻqolmaydi, Seriallar boʻlimiga oʻtadi
UPDATE titles SET type = 'serial' WHERE type = 'drama';
UPDATE ai_items SET kind = 'serial' WHERE kind = 'drama';
UPDATE settings SET value = json_remove(value, '$.drama') WHERE key IN ('soon', 'banners');
