-- Majburiy obunada kanaldan tashqari: guruh, boshqa Telegram bot, ijtimoiy tarmoq havolasi.
-- kind: channel, group (aʼzolik tekshiriladi), bot, link (havolasi bosilgani hisoblanadi). Bot va havolada chat_id sunʼiy musbat son.
-- req: zayavka bilan kiriladi (soʻrov yuborilgani hisoblanadi)
ALTER TABLE channels ADD COLUMN kind TEXT NOT NULL DEFAULT 'channel';
ALTER TABLE channels ADD COLUMN req INTEGER NOT NULL DEFAULT 0;
UPDATE channels SET req = 1 WHERE url LIKE 'https://t.me/+%' OR url LIKE 'https://t.me/joinchat/%';
