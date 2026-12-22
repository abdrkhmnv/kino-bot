-- Maʼlumot kartasi: Davlati, Tarjima, Yili, Sifati, Janri. Eski "info" ustuni ham qoladi.
ALTER TABLE titles ADD COLUMN country TEXT;
ALTER TABLE titles ADD COLUMN lang TEXT;
ALTER TABLE titles ADD COLUMN year TEXT;
ALTER TABLE titles ADD COLUMN quality TEXT;
ALTER TABLE titles ADD COLUMN genre TEXT;
