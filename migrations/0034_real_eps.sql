-- Serialning asl qismlar soni (TVmaze): {"1":10,"2":8}. Qaysi qism yuklanmagani shundan bilinadi
ALTER TABLE titles ADD COLUMN real_eps TEXT;
ALTER TABLE titles ADD COLUMN real_at INTEGER;
