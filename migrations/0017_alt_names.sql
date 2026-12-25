-- Boshqa nomlar (asl, inglizcha, ruscha, boshqa oʻzbekcha tarjimalari), " | " bilan ajratilgan. Qidiruv shular boʻyicha ham topadi.
-- NULL: hali toʻldirilmagan (fon vazifasi toʻldiradi), '': topilmadi. alt_by = 1: admin oʻzi yozgan, avtomatik almashtirilmaydi.
ALTER TABLE titles ADD COLUMN alt TEXT;
ALTER TABLE titles ADD COLUMN alt_by INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_titles_alt ON titles (id) WHERE alt IS NULL;
