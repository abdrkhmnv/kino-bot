-- Yangi media tasdiqlanguncha foydalanuvchilarga koʻrinmaydi va kanalga chiqmaydi. ok_at: tasdiqlangan vaqti
ALTER TABLE titles ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE titles ADD COLUMN ok_at INTEGER;
-- Shu paytgacha postlanmay qolganlari tasdiqdan oʻtmagan: avtomatik chiqmaydi (0), qoʻlda chiqarish mumkin
UPDATE titles SET posted_at = 0 WHERE posted_at IS NULL;
