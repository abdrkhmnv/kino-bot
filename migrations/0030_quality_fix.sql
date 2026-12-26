-- Telegram 720p deb koʻrsatgan 17 ta media aslida 1080p (egasi tasdiqladi). Shu orada qoʻlda oʻzgartirilganiga tegilmaydi
UPDATE episodes SET px = 1080 WHERE coalesce(px, 0) < 1080
  AND title_id IN (SELECT id FROM titles WHERE id IN (14, 16, 17, 20, 21, 22, 25, 29, 32, 37, 38, 40, 41, 46, 49, 50) AND quality = '720p' AND qauto = 1)
  AND NOT EXISTS (SELECT 1 FROM extra_files x WHERE x.title_id = episodes.title_id AND x.ep_id = episodes.id AND x.q = 3);
UPDATE titles SET px = 1080 WHERE id = 53 AND multi = 0 AND quality = '720p' AND qauto = 1
  AND NOT EXISTS (SELECT 1 FROM extra_files x WHERE x.title_id = titles.id AND x.ep_id = 0 AND x.q = 3);
UPDATE titles SET quality = '1080p' WHERE id IN (14, 16, 17, 20, 21, 22, 25, 29, 32, 37, 38, 40, 41, 46, 49, 50, 53) AND quality = '720p' AND qauto = 1;
