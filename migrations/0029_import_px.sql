-- Kanaldan yuklashda admin aytgan sifat (1080, 720, 480). NULL: Telegram koʻrsatgan oʻlcham boʻyicha
ALTER TABLE import_names ADD COLUMN px INTEGER;
