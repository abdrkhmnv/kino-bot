-- Kanalga avtopost. posted_at: NULL - hali chiqmagan, 0 - chiqarilmaydi, aks holda chiqqan vaqti
ALTER TABLE titles ADD COLUMN posted_at INTEGER;
ALTER TABLE titles ADD COLUMN post_msg INTEGER;
ALTER TABLE titles ADD COLUMN imdb TEXT;   -- admin yozadi yoki kanal izohidan olinadi: "8.5"
ALTER TABLE titles ADD COLUMN rate TEXT;   -- TVmaze reytingi; '' - topilmadi
-- Hozircha faqat serial va animelar: avvaldan bor kinolar chiqarilmaydi
UPDATE titles SET posted_at = 0 WHERE multi = 0;
