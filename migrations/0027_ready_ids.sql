-- OMDb da boshqacha nomlanganlari: IMDb raqami bilan qayta qidiriladi
UPDATE ready SET imdb_id = 'tt16311594' WHERE okey = 'f1' AND poster IS NULL;
UPDATE ready SET imdb_id = 'tt30825738' WHERE okey = 'the mandalorian and grogu' AND poster IS NULL;
UPDATE ready SET imdb_id = 'tt27988879' WHERE okey = 'ramayana part 1' AND poster IS NULL;
UPDATE ready SET imdb_id = 'tt39698143' WHERE okey = 'talking tom heroes suddenly super' AND poster IS NULL;
UPDATE ready SET orig = 'Diary of a Wimpy Kid Christmas: The Getaway' WHERE okey = 'diary of a wimpy kid the getaway' AND poster IS NULL;
UPDATE ready SET st = 0, tries = 0, at = 0 WHERE poster IS NULL AND title_id IS NULL;
