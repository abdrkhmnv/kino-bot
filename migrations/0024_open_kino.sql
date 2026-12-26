-- Bir marta: egasi soʻrovi bilan Kinolar boʻlimi ochiladi ("tez orada" belgisi olinadi). Boshqa boʻlimlarga tegilmaydi
UPDATE settings SET value = json_remove(value, '$.kino') WHERE key = 'soon';
