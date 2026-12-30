// Asosiy admin. Qoʻshimcha adminlar botning oʻzidan qoʻshiladi (/admin → Adminlar).
export const OWNER_ID = 5375243478;

export const TZ_OFFSET_SEC = 5 * 60 * 60; // Toshkent, UTC+5

export const PAGE_SIZE = 10; // katalogning bir sahifasidagi nomlar
export const EPISODES_PER_PAGE = 20; // video tagidagi qism tugmalari
export const CODE_BASE = 100; // birinchi media kodi: 101 (havolalarda ishlatiladi)

export const SUB_CACHE_SEC = 300; // obuna tasdiqlangach, qayta tekshirishgacha
export const BROADCAST_BATCH = 20; // Cloudflare bepul rejasi: bitta chaqiruvga 50 ta tashqi soʻrov

export const TYPES = {
  kino: { slot: 'kino', one: 'Kino', many: 'Kinolar' },
  serial: { slot: 'serial', one: 'Serial', many: 'Seriallar' },
  mult: { slot: 'mult', one: 'Multfilm', many: 'Multfilmlar' },
  anime: { slot: 'anime', one: 'Anime', many: 'Animelar' },
};

// Almashtirish mumkin boʻlgan emojilar: admin panel → Emojilar
export const EMOJI_SLOTS = {
  kino: ['🎬', 'Kinolar'],
  serial: ['📺', 'Seriallar'],
  mult: ['🧸', 'Multfilmlar'],
  anime: ['🌸', 'Animelar'],
  qidiruv: ['🔍', 'Qidiruv'],
  top: ['🔥', 'Top'],
  saqla: ['❤️', 'Saqlanganlar'],
  salom: ['👋', 'Salomlashish'],
  yangi: ['🆕', 'Yangi qoʻshilganlar'],
  nomi: ['📝', 'Kartada: Nomi'],
  davlat: ['🌍', 'Kartada: Davlati'],
  til: ['🗣', 'Kartada: Tarjima'],
  yil: ['📅', 'Kartada: Yili'],
  janr: ['🎭', 'Kartada: Janri'],
  qism: ['🎞', 'Qismlar soni'],
  kanal: ['📢', 'Kanal tugmasi'],
  ok: ['✅', 'Tasdiq'],
  ulash: ['↗️', 'Ulashish'],
  kormoq: ['🔖', 'Saqlash'],
  baho: ['⭐', 'Baholash'],
  menyu: ['🏠', 'Asosiy menyu'],
  fasl: ['🎥', 'Fasl tugmasi'],
  fasllar: ['🔄', 'Fasllar'],
  yopish: ['✖️', 'Yopish'],
  oldin: ['◀️', 'Oldingi'],
  keyin: ['▶️', 'Keyingi'],
  royxat: ['📁', 'Roʻyxat sarlavhasi'],
  sahifa: ['📄', 'Sahifa'],
  jami: ['🗃', 'Jami'],
  qosh: ['🧩', 'Qoʻshimcha'],
  random: ['🎲', 'Tasodifiy'],
  yordam: ['🛟', 'Yordam'],
  kabinet: ['👤', 'Kabinet'],
  referal: ['👥', 'Referal'],
  donat: ['💳', 'Donat'],
};

// Tugma va matnlardagi qolgan emojilar (/admin → Emojilar). Koʻrinishi: [emoji, qayerda uchraydi]
export const EMOJI_USER = [
  ['✅', 'Tasdiq, saqlandi'], ['⏳', 'Tez orada'], ['⬅️', 'Oldingi sahifa, orqaga'], ['➡️', 'Keyingi sahifa'],
  ['⏪', 'Oldingi qismlar'], ['⏩', 'Keyingi qismlar'], ['🙋', 'Soʻrov yuborish'], ['🤍', '“Tez orada” xabari'], ['⚙️', 'Boshqarish, sozlamalar'],
];
export const EMOJI_ADMIN = [
  ['➕', 'Qoʻshish'], ['➖', 'Qismni oʻchirish'], ['▶️', 'Boshlash'], ['🗑', 'Oʻchirish'], ['✏️', 'Tahrirlash'], ['📝', 'Yozish'], ['📖', 'Tavsif'], ['🖼', 'Rasm, afisha'], ['🗂', 'Boʻlim, fasl'],
  ['⭐', 'IMDb baholari'], ['📦', 'Tayyor postlar'], ['🛡', 'Hisobot paneli'], ['🧾', 'Oʻzgarishlar'], ['⛔', 'Cheklov'], ['🙈', 'Eʼtiborsiz qoldirish'], ['📥', 'Kanaldan yuklash'], ['📨', 'Zayavka bilan'], ['📃', 'Seriallar roʻyxati'], ['📋', 'Hisobot, takliflar'], ['🤖', 'AI yordamchi'], ['🔎', 'Qidirilmoqda'], ['📊', 'Statistika'], ['📣', 'Broadcast'], ['📢', 'Kanalga post'],
  ['🔗', 'Majburiy obuna'], ['👥', 'Adminlar'], ['🗄', 'Zaxira kanal'], ['💾', 'Zaxiralash'], ['♻️', 'Tiklash, takror'], ['🔒', 'Yopish, himoya'], ['🔓', 'Ochish'], ['🟢', 'Yoqilgan'], ['⚪️', 'Oʻchirilgan'],
  ['🔔', 'Avtomatik: yoqilgan'], ['🔕', 'Avtomatik: oʻchirilgan'], ['▫️', 'Belgilanmagan'], ['☑️', 'Hammasini belgilash'], ['🔄', 'Yangilash'], ['↩️', 'Qaytarish'], ['✖️', 'Bekor qilish'], ['❌', 'Topilmadi, xato'],
  ['⚠️', 'Ogohlantirish'], ['❓', 'Shubhali'], ['⏹', 'Toʻxtatish'], ['⏱', 'Vaqt'], ['👁', 'Koʻrish'], ['👆', 'Tepadagi xabar'], ['🟩', 'Jarayon: bajarilgan'], ['⬜', 'Jarayon: qolgan'],
  ['🛠', 'Admin panel'], ['📱', 'Mini app'], ['✨', 'Emojilar'], ['🚫', 'Emojisiz'], ['⚡', 'Birdaniga almashtirish'], ['🔥', 'Koʻp koʻrilgan'], ['📺', 'AI: serial'], ['🌸', 'AI: anime'], ['🧸', 'AI: multfilm'], ['👤', 'Foydalanuvchi'],
];
