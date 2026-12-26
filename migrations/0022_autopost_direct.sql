-- Bir marta: nusxalab yuborish usullari olib tashlandi, bot oʻzi chiqaradi. Avtopost qayta yoqiladi
UPDATE settings SET value = json_remove(json_set(value, '$.on', json('true')), '$.way') WHERE key = 'autopost';
