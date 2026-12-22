# Kino-bot

Kino, serial va multfilmlar katalogi boʻlgan Telegram bot. **Telegram Serverless** da ishlaydi, alohida server kerak emas.

## Ishga tushirish (bir marta)

1. [@BotFather](https://t.me/BotFather) da bot oching. Botni Telegram Premium bor akkauntdan oching: premium emojilar shunga bogʻliq.
2. BotFather → botingiz → **Serverless** ni yoqing → **CLI Access** → **Access token** ni nusxalang.
3. Shu repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Nomi `TGCLOUD_TOKEN`, qiymati oʻsha token.
4. **Actions** → **Botni yuklash** → **Run workflow**. Yashil boʻlsa, bot tayyor.
5. Botga `/start`, keyin `/admin` yozing.

Keyin `main` ga har push boʻlganda bot oʻzi yangilanadi. Tokenni hech qayerga, chatga ham yozmang.

## Birinchi sozlash (`/admin`)

1. **Sozlamalar → Zaxira kanal:** yangi yopiq kanal oching, botni admin qiling, kanaldan bitta post forward qiling. Buni media yuklashdan **oldin** qiling, aks holda oldingi fayllar nusxasi tushmaydi.
2. **Sozlamalar → Post kanali:** kino kanalingiz.
3. **Majburiy obuna → Kanal qoʻshish:** bot har bir kanalda admin boʻlishi shart. Yopiq kanal uchun bot zayavkali havola yaratadi: odam soʻrov yuborishi bilan oʻtadi, soʻrovni qabul qilish shart emas.

## Foydalanuvchi

- Kinolar, Seriallar, Multfilmlar: sahifalangan roʻyxat, raqam bosilsa media keladi
- Serial: fasl, qism, oldingi/keyingi qism tugmalari
- Nomi (lotin yoki kirill) yoki kodi bilan qidirish
- Hafta topi, saqlanganlar, ulashish havolasi
- Topilmagan nomga soʻrov qoldirish

## Admin panel

| Boʻlim | Vazifasi |
|---|---|
| Media qoʻshish | Video → nomi → turi. Videoni panelsiz yuborsangiz ham boʻladi |
| Statistika | odamlar, faollik, bloklaganlar, yuborilgan media, hafta topi |
| Broadcast | avval koʻrish, tasdiqlash, jarayon, toʻxtatish, hisobot |
| Majburiy obuna | kanal qoʻshish, yoqish/oʻchirish, bot orqali kelganlar soni |
| Emojilar | 10 ta emojini premium emojiga almashtirish |
| Soʻrovlar | odamlar izlab topolmagan nomlar |
| Adminlar, Sozlamalar | faqat asosiy admin (`tgcloud/lib/config.js` → `OWNER_ID`) |

Mediani tahrirlash, oʻchirish yoki kanalga post qilish: uni botda toping → **Boshqarish**.

**Seriallar.** Qismlarni birdaniga tashlash mumkin. Izohda yoki fayl nomida `5-qism` yoki `S01E05` boʻlsa, raqami oʻshandan olinadi. Boʻlmasa, “Tugatish” bosilganda yuborilgan tartibi boʻyicha raqamlanadi.

## Zaxira va tiklash

Har kecha 03:00 da (Toshkent) katalog roʻyxati `.json` fayl boʻlib zaxira kanalga tushadi. Bot yopilib qolsa:

1. Yangi bot oching va shu kodni unga yuklang.
2. Yangi botni zaxira kanalga admin qiling.
3. `/admin` → Sozlamalar → **Tiklash** → oxirgi `.json` faylni yuboring.

Zaxiraga katalog, kanallar, emojilar va sozlamalar kiradi. Foydalanuvchilar roʻyxati **kirmaydi**.

## Mualliflik huquqi

Faqat tarqatishga huquqingiz bor mediani yuklang. Ruxsatsiz filmga shikoyat tushsa, Telegram botni va unga bogʻliq kanallarni yopishi mumkin.

## Tuzilma

```
tgcloud/
  schema.js                 baza jadvallari
  lib/config.js             asosiy admin va sozlamalar
  lib/catalog.js            foydalanuvchi ekranlari va qidiruv
  lib/gate.js               majburiy obuna
  lib/tg.js                 xabar yuborish, premium emoji
  lib/backup.js             zaxira va tiklash
  lib/admin/                admin panel boʻlimlari
  handlers/                 xabarlar, tugmalar, bloklash, kanal zayavkalari
  tasks/                    broadcast, uning nazorati, tungi zaxira
test/                       npm test (Telegramsiz ishlaydi)
```
