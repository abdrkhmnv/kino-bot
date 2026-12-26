-- Bir marta: egasi soʻragani uchun avtopost oʻchiriladi. Usul, oraliq va qolgan sozlamalar oʻzgarmaydi
UPDATE settings SET value = json_set(value, '$.on', json('false')) WHERE key = 'autopost';
