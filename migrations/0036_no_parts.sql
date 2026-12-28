-- Qismli kinolar olib tashlandi: har bir qismi alohida kino boʻladi. Videolar, sifatlari va nusxalari saqlanadi.
-- titles.parts va episodes.descr ustunlari qoladi, lekin ishlatilmaydi.
DELETE FROM sessions WHERE step = 'epdescr'
  OR (step IN ('epdel', 'add_ep', 'ql', 'qf', 'pick_season') AND coalesce(json_extract(data, '$.titleId'), json_extract(data, '$.id')) IN (SELECT id FROM titles WHERE parts = 1));
-- 2-qismdan boshlab yangi media (tasdiqlanmagan). real_at vaqtincha qism belgisi: -episodes.id
INSERT INTO titles (type, multi, name, search, kind, file_id, storage_msg_id, cover, poster, px, quality, qauto, country, lang, genre, descr, created_at, pending, real_at)
  SELECT t.type, 0, t.name || ' ' || e.number, t.search || ' ' || e.number, e.kind, e.file_id, e.storage_msg_id, e.cover, e.cover, e.px, t.quality, t.qauto, t.country, t.lang, t.genre, e.descr, t.created_at, 1, -e.id
  FROM titles t JOIN episodes e ON e.title_id = t.id
  WHERE t.parts = 1 AND e.id <> (SELECT x.id FROM episodes x WHERE x.title_id = t.id ORDER BY x.season, x.number LIMIT 1) ORDER BY t.id, e.season, e.number;
UPDATE extra_files SET title_id = coalesce((SELECT n.id FROM titles n WHERE n.real_at = -extra_files.ep_id), title_id), ep_id = 0
  WHERE ep_id > 0 AND title_id IN (SELECT id FROM titles WHERE parts = 1);
UPDATE media_uids SET title_id = coalesce((SELECT n.id FROM titles n WHERE n.real_at = -media_uids.ep_id), title_id), ep_id = NULL
  WHERE ep_id > 0 AND title_id IN (SELECT id FROM titles WHERE parts = 1);
UPDATE titles SET real_at = NULL WHERE real_at < 0;
-- Birinchi qismi medianing oʻzida qoladi
UPDATE titles SET multi = 0, kind = e.kind, file_id = e.file_id, storage_msg_id = e.storage_msg_id, cover = e.cover, px = e.px, descr = coalesce(titles.descr, e.descr)
  FROM (SELECT title_id, kind, file_id, storage_msg_id, cover, px, descr, row_number() OVER (PARTITION BY title_id ORDER BY season, number) AS k FROM episodes) AS e
  WHERE e.title_id = titles.id AND e.k = 1 AND titles.parts = 1;
DELETE FROM episodes WHERE title_id IN (SELECT id FROM titles WHERE parts = 1 AND multi = 0);
UPDATE titles SET parts = 0 WHERE parts = 1;
