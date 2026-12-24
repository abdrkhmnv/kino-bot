// Asosiy admin. Qoʻshimcha adminlar botning oʻzidan qoʻshiladi (/admin → Adminlar).
export const OWNER_ID = 5375243478;

export const TZ_OFFSET_SEC = 5 * 60 * 60; // Toshkent, UTC+5

export const PAGE_SIZE = 10; // katalogning bir sahifasidagi nomlar
export const EPISODES_PER_PAGE = 40;
export const CODE_BASE = 100; // birinchi media kodi: 101 (havolalarda ishlatiladi)

export const SUB_CACHE_SEC = 300; // obuna tasdiqlangach, qayta tekshirishgacha
export const BROADCAST_BATCH = 20; // Cloudflare bepul rejasi: bitta chaqiruvga 50 ta tashqi soʻrov

export const TYPES = {
  kino: { slot: 'kino', one: 'Kino', many: 'Kinolar' },
  serial: { slot: 'serial', one: 'Serial', many: 'Seriallar' },
  mult: { slot: 'mult', one: 'Multfilm', many: 'Multfilmlar' },
  anime: { slot: 'anime', one: 'Anime', many: 'Animelar' },
  drama: { slot: 'drama', one: 'Drama', many: 'Dramalar' },
};

// Almashtirish mumkin boʻlgan emojilar: admin panel → Emojilar
export const EMOJI_SLOTS = {
  kino: ['🎬', 'Kinolar'],
  serial: ['📺', 'Seriallar'],
  mult: ['🧸', 'Multfilmlar'],
  anime: ['🌸', 'Animelar'],
  drama: ['💞', 'Dramalar'],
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
};
