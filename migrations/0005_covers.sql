-- Admin yuklagan videoning oʻz muqovasi (Telegram rasm file_id). Qayta yuborishda shu qoʻyiladi.
ALTER TABLE titles ADD COLUMN cover TEXT;
ALTER TABLE episodes ADD COLUMN cover TEXT;
ALTER TABLE inbox ADD COLUMN cover TEXT;
