-- Yukni kamaytirish: har 5 daqiqalik tozalash butun kv jadvalini oʻqimasin
CREATE INDEX idx_kv_exp ON kv (expires_at) WHERE expires_at IS NOT NULL;
-- Hafta topi faqat indeksdan hisoblansin (har koʻrishga 2 emas, 1 qator)
DROP INDEX idx_views_time;
CREATE INDEX idx_views_time ON views (created_at, title_id);
