# Kino-bot

Kino, serial va multfilmlar katalogi boʻlgan Telegram bot. **Cloudflare Workers** da bepul ishlaydi.

## Qanday ishlaydi

Bot **Cloudflare Workers** da ishlaydi, bepul reja yetadi, server kerak emas.

- Telegram har bir xabarni botning manziliga (`…workers.dev/tg`) yuboradi. Cloudflare shu zahoti kodni ishga tushiradi, javob beradi va kod yana “uxlaydi”. Kutish yoʻq.
- Kinolar roʻyxati, foydalanuvchilar va statistika **D1** bazasida saqlanadi.
- Broadcast **Queues** navbati orqali 20 kishidan boʻlib yuboriladi.
- Jadval: har 5 daqiqada broadcast nazorati, har kecha 03:00 da (Toshkent) zaxira.
- Kod GitHub’dan avtomatik yuklanadi: `main` ga har push boʻlganda testlar oʻtadi, keyin bot yangilanadi.

## Ishga tushirish (bir marta)

1. **Bot.** [@BotFather](https://t.me/BotFather) da bot oching va tokenni oling. Premium bor akkauntdan oching: premium emojilar shunga bogʻliq.
2. **Cloudflare subdomeni.** [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** sahifasini bir marta oching. Subdomen soʻralsa, istalgan nomni tanlang.
3. **API token.** Oʻng yuqorida profil → **My Profile** → **API Tokens** → **Create Token** → **Edit Cloudflare Workers** shablonini tanlang. **Permissions** ga yana ikki qator qoʻshing: *Account → D1 → Edit* va *Account → Queues → Edit*. Keyin **Continue** → **Create Token**, tokenni nusxalang.
4. **GitHub secretlar.** Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Ikkitasini qoʻshing:
   - `CLOUDFLARE_API_TOKEN`: 3-qadamdagi token
   - `BOT_TOKEN`: BotFather bergan token

   Actions’da “account” haqida xato chiqsa, uchinchisini ham qoʻshing: `CLOUDFLARE_ACCOUNT_ID` (Workers & Pages sahifasining oʻng tomonida turadi).
5. **Yuklash.** **Actions** → **Botni yuklash** → **Run workflow**. Hammasi yashil boʻlsa, bot tayyor.
6. Botga `/start`, keyin `/admin` yozing.

Hammasini telefonda brauzerdan qilsa boʻladi. GitHub’da Settings koʻrinmasa, Chrome menyusida **Kompyuter versiyasi** (Desktop site) ni yoqing.

Tokenlarni hech qayerga, chatga ham yozmang. Ular faqat GitHub secretlarida turadi.

## Birinchi sozlash (`/admin`)

1. **Sozlamalar → Zaxira:** yangi yopiq kanal oching, botni admin qiling, kanaldan bitta post forward qiling. Ungacha yuklangan videolarni **Eski videolarni koʻchirish** tugmasi koʻchiradi.
2. **Kanal va reklama → Avtopost → Kanalni belgilash:** kino kanalingiz.
3. **Majburiy obuna → Qoʻshish:**
   - kanal yoki guruh (ochiq, yopiq, zayavkali): bot u yerda admin boʻlishi shart, aʼzolik tekshiriladi. Zayavkalida soʻrov yuborilgani kifoya, qabul qilish shart emas;
   - boshqa Telegram bot (referal havola ham) va ijtimoiy tarmoq havolasi: havola bosilgani hisoblanadi, u yerdagi obuna tekshirilmaydi.

## Foydalanuvchi

- **Hisobot paneli (faqat asosiy admin):** media holati va kamchiliklari, admin amallari jurnali, toʻliq statistika, foydalanuvchilar (ID, username, CSV), shubhali yuklab olish haqida ogohlantirish, bloklash yoki vaqtincha cheklash
- **Tasdiqlash:** yangi kino yoki serial avval yashirin turadi, tavsif va maʼlumotlari fonda toʻldiriladi. Tavsif va afishasi boʻlgach **Tasdiqlash** tugmasi chiqadi, shundan keyin foydalanuvchilarga koʻrinadi. Kutayotganlar: /admin → Tasdiq kutmoqda
- **Sifat:** har bir media Yuqori (1080p), Standart (720p) va Past (480p) nusxada boʻlishi mumkin. Yuklash oxirida bot sifatini soʻraydi (oʻlchamidan oʻzi belgilab turadi) va yana boshqasini yuklashni taklif qiladi. Bir nechta boʻlsa, video tagida sifat tugmalari chiqadi, tanlov eslab qolinadi. Keyin qoʻshish: Medialar → media → Fasl va qismlar → Sifatlari
- **Tayyor postlar:** 175 ta kino va multfilmning (2024–2026) oʻzbekcha nomi, afishasi, tavsifi va IMDb bahosi oldindan yigʻiladi. Video yuklanib nomi yozilsa, tayyor posti taklif qilinadi. Roʻyxatda yoʻqlarining afishasi ham yuklashda OMDb dan qidiriladi
- **Tik posterlar:** keng (16:9) afisha oʻsha film yoki serialning rasmiy tik posteriga oʻzi almashadi (OMDb, TVmaze). Nomi, yili va turi aniq mos kelmasa, admin tasdiqlaydi; eskisini qaytarsa boʻladi. /admin → Yuklash vositalari → Tik posterlar. Keng rasm video muqovasi boʻlib qoladi. Qoʻlda: media → **Afisha**, vertikal va gorizontal (16:9) rasm alohida almashtiriladi
- **Qismli kino:** kinoga davomi (2-qism, 3-qism) qoʻshiladi, faslsiz koʻrinadi
- **Avtopost:** tasdiqlangan media 1 daqiqada kanalga post boʻlib chiqadi (08:00–24:00). /admin → Kanal va reklama → Avtopost: yoqish/oʻchirish, oraliq, namuna, hozir chiqarish
- Qidiruv: imlo xatosi bilan ham, asl (inglizcha, ruscha) nomi bilan ham topadi. Boshqa nomlar Vikidata va AI’dan fonda yigʻiladi, Maʼlumotlari → **Boshqa nomlari** dan qoʻlda ham yoziladi. Topilmasa, AI taxmin qiladi (kuniga 200 tagacha)
- Kinolar, Seriallar, Multfilmlar: sahifalangan roʻyxat, raqam bosilsa media keladi
- **Kanaldan yuklash**: bot admin boʻlgan kanaldagi aralash videolarni serial nomlari roʻyxati boʻyicha fasl va qismlarga yigʻadi (takrorlarsiz, eng yaxshi sifatlisi), yangi qismlarni oʻzi qoʻshadi
- **Xabarlar:** saqlangan serialga yangi qism (10 daqiqada yigʻiladi, Kabinetda oʻchiriladi) va soʻralgan media qoʻshilgani
- **Egasiga:** dushanba kuni haftalik hisobot, bepul limitning (soʻrovlar, bazadan oʻqish, bazaga yozish) 75 foizida ogohlantirish
- **Emojilar**: botdagi istalgan emojini oddiy yoki premium emojiga almashtirish yoki olib tashlash
- **AI yordamchi** (Cloudflare Workers AI, bepul): Vikipediya asosida oʻzbekcha tavsif va anime/serial taklifi, admin tasdiqlaydi
- Koʻp medianing boʻlimini birdaniga almashtirish
- Serial: karta va fasl tugmalari; fasl bosilsa 1-qism, video tagida qismlar (20 tadan), har bir qism alohida xabar
- Baholash, Koʻrmoqchiman, Qoʻshimcha boʻlimi: tasodifiy media, yordam, kabinet, referal, donat
- Nomi bilan qidirish (lotin yoki kirill)
- Hafta topi, saqlanganlar, ulashish havolasi
- Topilmagan nomga soʻrov qoldirish

## Mini app

Telegram ichida ochiladigan sahifa: afishali katalog, janrlar, qidiruv, media kartasi, saqlanganlar. **Koʻrish** yoki qism raqami bosilsa, video botga keladi.

- **Asosiy sahifa:** tepada 16:9 ekran, pastida posterlar lentasi. Lentada oʻrtaga kelgan media ekranda chiqadi: “Yangi” (soʻnggi 8 ta) yoki “Hafta topi”. Gorizontal afisha boʻlmasa, tik poster xira fonda koʻrinadi.
- **Rang:** ilova foni va tugmalari tanlangan posterning asosiy rangiga kiradi (`src/webapp/page.js` → `tint`, `paint`).
- **🔥 Trendda** belgisi: hafta topidagi 10 tasining hammasi va undan tashqari oxirgi 7 kunda eng koʻp odam ochgan yana 10 tagacha media (kamida 2 kishi, katalogning 10 foizidan oshmaydi). Oʻzi yangilanadi: 5 daqiqadan 3 soatgacha. Hafta topida oʻrin raqami yoziladi.
- **Sizga mos:** odam koʻrgan, saqlagan va baholagan medialarining janr va turiga qarab, hali koʻrmaganlaridan 10 tasi (`src/webapp/api.js` → `forYou`). Kamida 2 ta media koʻrilgach chiqadi, har kuni biroz almashadi.
- **Oxirgi koʻrilganlar:** asosiy sahifada 10 ta, Qoʻshimcha boʻlimida 60 tagacha.
- **Baholash va ulashish:** kino sahifasida, botdagi bilan bitta baza va bitta havola (ulashgan odamga taklif hisoblanadi).
- **Tasodifiy media:** asosiy sahifada, qidiruvda va har bir boʻlim pastida. Televizorda posterlar aylanib, bittasida toʻxtaydi.
- Qidiruvda topilmasa, **soʻrov qoldirish** tugmasi chiqadi: soʻrov botdagi roʻyxatga tushadi (/admin → Soʻrovlar), media qoʻshilsa odamga xabar boradi. Bitta odamdan kuniga 20 tagacha.
- **Qoʻshimcha** boʻlimi: kabinet, donat, doʻstlarni taklif qilish, yangi qism xabari va yordam. Donat va yordam matni botdagi bilan bitta (/admin → Sozlamalar → Koʻrinish). Donat matni yozilmagan boʻlsa, tugmasi chiqmaydi.
- **Hammaga ochiq**, “Mini ilova” tugmasi /start da va xabar maydoni yonida (har yuklashda oʻrnatiladi). Botdagi cheklov, yopiq bot va majburiy obuna bu yerda ham serverda tekshiriladi (`src/webapp/api.js` → `refuse`), adminlarga tegishli emas.
- Alohida sozlash shart emas: manzili `…workers.dev/app`, kod yuklanganda oʻzi ishlaydi.
- Har bir afisha alohida soʻrov (brauzerda 7 kun saqlanadi) va bepul rejadagi kunlik 100 000 soʻrovga kiradi.

## Admin panel

| Boʻlim | Vazifasi |
|---|---|
| Media qoʻshish | Video → nomi → turi. Videoni panelsiz yuborsangiz ham boʻladi |
| Statistika | odamlar, faollik, bloklaganlar, yuborilgan media, hafta topi |
| Broadcast | avval koʻrish, tasdiqlash, jarayon, toʻxtatish, hisobot |
| Majburiy obuna | kanal, guruh, bot, ijtimoiy tarmoq qoʻshish, yoqish/oʻchirish, bot orqali kelganlar soni |
| Emojilar | 10 ta emojini premium emojiga almashtirish |
| Soʻrovlar | odamlar izlab topolmagan nomlar |
| Hisobot paneli | faqat asosiy admin (`src/bot/lib/config.js` → `OWNER_ID`) |

Mediani tahrirlash, oʻchirish yoki kanalga post qilish: /admin → **Medialar**, nomini yozing.

**Seriallar.** Qismlarni birdaniga tashlash mumkin. Izohda yoki fayl nomida `5-qism` yoki `S01E05` boʻlsa, raqami oʻshandan olinadi. Boʻlmasa, “Tugatish” bosilganda yuborilgan tartibi boʻyicha raqamlanadi.

## Zaxira va tiklash

Har kecha 03:00 da (Toshkent) katalog roʻyxati `.json` fayl boʻlib zaxira kanalga tushadi. Bot yopilib qolsa:

1. Yangi bot oching va shu kodni unga yuklang.
2. Yangi botni zaxira kanalga admin qiling.
3. `/admin` → Sozlamalar → Zaxira → **Zaxiradan tiklash** → oxirgi uchta `.json` faylni (katalog, qismlar, odamlar) yuboring.

Zaxiraga katalog, kanallar, emojilar va sozlamalar kiradi. Foydalanuvchilar roʻyxati **kirmaydi**.

## Mualliflik huquqi

Faqat tarqatishga huquqingiz bor mediani yuklang. Ruxsatsiz filmga shikoyat tushsa, Telegram botni va unga bogʻliq kanallarni yopishi mumkin.

## Tuzilma

```
src/index.js                Cloudflare kirish nuqtasi: webhook, jadval, navbat
src/platform.js             Telegram API, D1 baza, navbat bilan ishlash
src/bot/lib/config.js       asosiy admin va sozlamalar
src/bot/lib/catalog.js      foydalanuvchi ekranlari va qidiruv
src/bot/lib/gate.js         majburiy obuna
src/bot/lib/tg.js           xabar yuborish, premium emoji
src/bot/lib/backup.js       zaxira va tiklash
src/bot/lib/admin/          admin panel boʻlimlari
src/bot/handlers/           xabarlar, tugmalar, bloklash, kanal zayavkalari
src/webapp/                 mini app: ruxsat, maʼlumotlar, sahifa
src/bot/tasks/              broadcast, uning nazorati, tungi zaxira
migrations/                 baza jadvallari (yangi oʻzgarish = yangi fayl)
wrangler.jsonc              Cloudflare sozlamalari
test/                       npm test (tezkor), npm run e2e (Cloudflare dvigatelida)
```

## Bepul reja chegaralari

Kuniga 100 000 ta Telegram xabari va tugma bosish, bazadan 5 mln qator oʻqish. Kino-bot uchun bu bir necha ming faol odamga yetadi. Chegaraga yetilsa, bot ertasi kuni 05:00 da (Toshkent) yana ishlaydi.
