import { ai, db, kv, secret, tasks } from 'sdk';
import { OWNER_ID, TYPES } from '../config.js';
import { chunk, cut, esc, fmt, norm, nowSec } from '../util.js';
import { ask as askIn, edit, em, send } from '../tg.js';
import { clearSession, getSetting, setSession, setSetting } from '../store.js';
import { imdbId, imdbRating, lookup } from '../sources.js';
import { resetAlt } from './altNames.js';
import { CANCEL, HUB } from './panel.js';
import { showManage } from './media.js';

// AI yordamchi: serialning asl nomini aniqlaydi, Vikipediya matniga tayanib oʻzbekcha tavsif yozadi,
// boʻlimini taklif qiladi. Hammasi ai_items da turadi, admin tasdiqlagach titles ga oʻtadi.
const FINDER = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'; // nomlarni eng aniq tanigan model
const SECOND = '@cf/openai/gpt-oss-120b'; // birinchisi tanimaganlari uchun
const WRITER = '@cf/google/gemma-4-26b-a4b-it'; // oʻzbekchasi eng ravon
const BATCH = 10;
const PAGE = 8;
const KINDS = { anime: '🌸 Anime', serial: '📺 Serial', mult: '🧸 Multfilm' };
const COUNTRY = {
  'south korea': 'Janubiy Koreya', korea: 'Janubiy Koreya', japan: 'Yaponiya', china: 'Xitoy', taiwan: 'Tayvan', thailand: 'Tailand', turkey: 'Turkiya', 'türkiye': 'Turkiya',
  'united states': 'AQSH', usa: 'AQSH', us: 'AQSH', 'united kingdom': 'Buyuk Britaniya', uk: 'Buyuk Britaniya', russia: 'Rossiya', india: 'Hindiston', spain: 'Ispaniya',
  'hong kong': 'Gonkong', 'new zealand': 'Yangi Zelandiya', ireland: 'Irlandiya', belgium: 'Belgiya', latvia: 'Latviya', norway: 'Norvegiya', finland: 'Finlandiya', denmark: 'Daniya', sweden: 'Shvetsiya', indonesia: 'Indoneziya', malaysia: 'Malayziya', netherlands: 'Niderlandiya', austria: 'Avstriya',
  france: 'Fransiya', germany: 'Germaniya', italy: 'Italiya', canada: 'Kanada', mexico: 'Meksika', brazil: 'Braziliya', australia: 'Avstraliya', uzbekistan: 'Oʻzbekiston', kazakhstan: 'Qozogʻiston', ukraine: 'Ukraina', poland: 'Polsha',
};

const GENRE = {
  Action: 'jangari', Adventure: 'sarguzasht', Comedy: 'komediya', Crime: 'kriminal', Drama: 'drama', Family: 'oilaviy', Fantasy: 'fantastika', History: 'tarixiy', Horror: 'qoʻrqinchli',
  'Sci-Fi': 'ilmiy fantastika', Biography: 'biografik', Musical: 'musiqiy', Sport: 'sport', Medical: 'tibbiyot', Music: 'musiqiy', Mystery: 'detektiv', Romance: 'romantika', 'Science-Fiction': 'ilmiy fantastika', Sports: 'sport', Supernatural: 'gʻaroyib', Thriller: 'triller', War: 'urush', Western: 'vestern', Legal: 'huquqiy', Espionage: 'josuslik',
};
export const countryUz = (c) => COUNTRY[String(c || '').toLowerCase().replace(/,.*$/, '').trim()] ?? null;

const textOf = (r) => {
  const v = r?.response ?? r?.choices?.[0]?.message?.content ?? '';
  return typeof v === 'string' ? v.replace(/<think>[\s\S]*?<\/think>/g, '').trim() : JSON.stringify(v);
};
const ask = async (model, system, user, max) => textOf(await ai.run(model, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: 0.2 }));
export const isQuota = (e) => /4006|neuron|daily free allocation|quota/i.test(String(e?.message || e));
// Ertaga 05:10 (Toshkent): Cloudflare bepul limiti UTC yarim tunda yangilanadi
export const tomorrow = () => (Math.floor(nowSec() / 86400) + 1) * 86400 + 600;

const TODO = 't.multi = 1 AND t.descr IS NULL AND NOT EXISTS (SELECT 1 FROM ai_items a WHERE a.title_id = t.id)';

// ---------- Oyna ----------
export async function showAi(chatId, msgId = null) {
  const { n } = await db.get(`SELECT count(*) AS n FROM titles t WHERE ${TODO}`);
  const c = Object.fromEntries((await db.all('SELECT status, count(*) AS n FROM ai_items GROUP BY status')).map((r) => [r.status, r.n]));
  const work = (c.new || 0) + (c.known || 0);
  const pause = await getSetting('ai_pause');
  const text = '🤖 <b>AI yordamchi</b>\n\nHar bir serial uchun qisqa tavsif yozadi va anime yoki serial ekanini aniqlaydi. Bitta kino yoki serialni Boshqarish orqali ham toʻldirsa boʻladi. Siz tekshirib tasdiqlamaguningizcha hech narsa oʻzgarmaydi.\n\n'
    + `Tavsifsiz seriallar: <b>${fmt(n)}</b>\n${work ? `Ishlanmoqda: <b>${fmt(work)}</b>${pause > nowSec() ? ' (kunlik bepul limit tugadi, ertalab 05:10 da davom etadi)' : ''}\n` : ''}${c.ready ? `Tasdiq kutmoqda: <b>${fmt(c.ready)}</b>` : ''}`;
  const kb = [
    n ? [{ t: `▶️ Boshlash: ${fmt(n)} ta serial`, d: 'a:aig', style: 'success' }] : [],
    c.ready ? [{ t: `📋 Takliflarni koʻrish (${fmt(c.ready)})`, d: 'a:ail:1' }] : [], HUB.y,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}

export async function startAi(chatId, msgId) {
  const r = await db.run(`INSERT INTO ai_items (title_id, updated_at) SELECT t.id, :now FROM titles t WHERE ${TODO}`, { ':now': nowSec() });
  if (!r.rowsAffected) return showAi(chatId, msgId);
  await tasks.enqueue('aiRun', { chat: chatId });
  return edit(chatId, msgId, `🤖 ${fmt(r.rowsAffected)} ta serial ishlanmoqda, har biriga yarim daqiqacha ketadi (taxminan ${Math.ceil(r.rowsAffected / 2)} daqiqa).\n\nTugagach takliflar shu yerga keladi. Telefonni yopib qoʻysangiz ham boʻladi.`, { kb: [HUB.y] });
}

// ---------- 1: asl nomini aniqlash ----------
const FIND = `You identify TV titles from their Uzbek names (Latin or Cyrillic, often a literal translation of the original title). A hint from the post caption may follow the name.
Answer ONLY a JSON array, one object per line of input: {"n":number,"original":"official English title","year":number|null,"country":"main country in English","kind":"anime|cartoon|serial","sure":0-100}
kind: anime = Japanese animation; cartoon = any other animation; serial = everything else, all live action.
If you do not know the title, use "original":"" and "sure":0. Never guess.`;

function parseList(s) {
  const a = s.indexOf('['); const b = s.lastIndexOf(']');
  if (a < 0 || b < a) return [];
  try { const l = JSON.parse(s.slice(a, b + 1)); return Array.isArray(l) ? l.filter((x) => x && typeof x === 'object') : []; } catch (_) { return []; }
}
const kindOf = (k) => ({ anime: 'anime', cartoon: 'mult', serial: 'serial' }[String(k || '').toLowerCase()] || null);

// Bitta nomning asl nomi (ishonchi yuqori boʻlsa) va roʻyxat koʻrinishidagi javob: altNames.js uchun
export async function findOriginal(name) {
  const [x] = parseList(await ask(FINDER, FIND, `1. ${name}`, 200));
  return x && Number(x.sure) >= 80 && x.original ? cut(String(x.original).trim(), 100) : null;
}
export async function askJson(system, user) {
  const s = await ask(FINDER, system, user, 250);
  try { const l = JSON.parse(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1)); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch (_) { return []; }
}

export const genreUz = (list) => (list || []).map((g) => GENRE[g]).filter(Boolean).slice(0, 3).join(', ');
// Janri topilmaganlar uchun: tavsifi boʻyicha tayyor roʻyxatdan tanlaydi
export async function genresOf(t, original) {
  const all = [...new Set(Object.values(GENRE))];
  const got = await askJson(`Pick the genres of a TV series or film. Choose 1 to 3, most fitting first, ONLY from this list: ${all.join(', ')}. Answer only a JSON array of strings copied exactly from the list.`, `${original || t.name}\n${t.descr}`);
  return got.map((g) => all.find((x) => norm(x) === norm(g))).filter(Boolean).slice(0, 3).join(', ') || null;
}
// Bitta mediani tasdiqsiz toʻldirish (avtopost): faqat ishonchli topilgani va faqat boʻsh maydonlar. Qolgani AI boʻlimida tasdiq kutadi
export async function autoDescribe(t) {
  const one = () => db.get('SELECT a.*, t.name, t.multi * (1 - t.parts) AS multi FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.title_id = :t', { ':t': t.id });
  await db.run('INSERT INTO ai_items (title_id, updated_at) VALUES (:t, :now) ON CONFLICT(title_id) DO NOTHING', { ':t': t.id, ':now': nowSec() });
  let a = await one();
  if (a.status === 'new') { await findBatch([{ title_id: t.id, name: t.name, cap: null }]); a = await one(); }
  if (a.status === 'known') { await describe(a); a = await one(); }
  if (a.status !== 'ready' || !a.ok || !a.descr) return;
  await db.batch([
    ['UPDATE titles SET descr = coalesce(descr, :d), country = coalesce(country, :c), year = coalesce(year, :y), genre = coalesce(genre, :g) WHERE id = :t', { ':d': a.descr, ':c': a.country, ':y': a.year ? String(a.year) : null, ':g': a.genre, ':t': t.id }],
    ["UPDATE ai_items SET status = 'done' WHERE title_id = :t", { ':t': t.id }],
  ]);
}

async function findBatch(rows) {
  const line = (r, i) => `${i + 1}. ${r.name}${r.cap ? ` | hint: ${cut(r.cap.replace(/\s+/g, ' '), 160)}` : ''}`;
  const got = new Map();
  const take = async (model, list, min, max) => {
    for (const x of parseList(await ask(model, FIND, list.map(line).join('\n'), max))) {
      const r = list[Number(x.n) - 1];
      const sure = Math.min(100, Math.max(0, Number(x.sure) || 0));
      const original = String(x.original || '').trim();
      if (r && original && kindOf(x.kind) && sure >= min) got.set(r.title_id, { ...x, original: cut(original, 100), kind: kindOf(x.kind), sure });
    }
  };
  await take(FINDER, rows, 50, 1500);
  const left = rows.filter((r) => !got.has(r.title_id));
  // Ikkinchi modelning javobi doim tekshiruvga chiqadi (sure 70 dan oshmaydi)
  if (left.length) { const before = new Set(got.keys()); await take(SECOND, left, 85, 4000); for (const [k, v] of got) if (!before.has(k)) v.sure = 70; }
  await db.batch(rows.map((r) => {
    const x = got.get(r.title_id);
    const year = Number(x?.year);
    return ['UPDATE ai_items SET status = :st, original = :o, year = :y, country = :c, kind = :k, sure = :s, tries = 0, updated_at = :now WHERE title_id = :t AND status = \'new\'',
      { ':t': r.title_id, ':st': x ? 'known' : 'ready', ':o': x?.original ?? null, ':y': year > 1900 && year < 2100 ? year : null, ':c': x ? countryUz(x.country) : null, ':k': x?.kind ?? null, ':s': x?.sure ?? 0, ':now': nowSec() }];
  }));
}

// ---------- 2: manba va tavsif ----------
const WRITE = `Sen oʻzbek tilida toʻgʻri va ravon yozadigan kino muharririsan. Berilgan manbaga tayanib, serial uchun qisqa tavsif yoz.
Qoidalar: lotin alifbosi; 2-3 ta sodda jumla, 280 belgigacha; faqat voqea nima haqida ekani va boshlanishi, spoylersiz; manbada yoʻq narsani qoʻshma; aktyor, rejissyor, kanal, sana va reytinglarni yozma; serial nomini takrorlama.
Faqat tavsifning oʻzini yoz.`;

export function cleanDescr(s) {
  let t = String(s || '').replace(/\*+/g, '').replace(/([OoGg])['`‘’ʼ]/g, '$1ʻ').replace(/['`‘’]/g, 'ʼ').replace(/\s+/g, ' ').trim().replace(/^["“«]+|["”»]+$/g, '').trim();
  if ([...t].length > 350) { // oxirgi toʻliq jumlagacha
    const head = [...t].slice(0, 350).join('');
    const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    t = end > 100 ? head.slice(0, end + 1) : cut(head, 349);
  }
  return t;
}

const good = (s) => s.length >= 40 && !/[а-яё]{4}/i.test(s);
export async function writeDescr({ film, name, original, text }) {
  const user = `${film ? 'Kino' : 'Serial'}: ${name} (${original})\nManba:\n${cut(text, 2400)}`;
  for (const model of [WRITER, SECOND]) { // birinchisi baʼzan boʻsh javob qaytaradi
    const out = cleanDescr(await ask(model, WRITE, user, 4000));
    if (good(out)) return out;
  }
  return null;
}
async function describe(item) {
  const key = secret('OMDB_KEY');
  const src = await lookup({ original: item.original, year: item.year, kind: item.kind, film: !item.multi }, key);
  const descr = src?.text ? await writeDescr({ film: !item.multi, name: item.name, original: src.name, text: src.text }) : null;
  const byId = !!imdbId(item.original);
  // IMDb bahosi taklifda koʻrinadi, saqlanganda yoziladi
  let imdb = null;
  try { imdb = key && await imdbRating({ original: item.original, year: item.year || src?.year || null, film: !item.multi, kind: item.kind, source: src?.url }, key); } catch (e) { console.error('imdb', String(e?.message || e)); }
  await kv.set(`imdb:new:${item.title_id}`, imdb || '', { ttl: 7 * 86400 });
  await db.run(`UPDATE ai_items SET status = 'ready', descr = :d, source = :u, ok = :ok, original = :o, year = coalesce(:y, year), country = coalesce(country, :c), genre = :g, kind = coalesce(kind, :k), updated_at = :now
    WHERE title_id = :t AND status = 'known'`, {
    ':t': item.title_id, ':d': descr, ':u': src?.url || null, ':ok': descr && item.sure >= 80 ? 1 : 0, ':o': byId && src ? src.name : item.original, ':y': item.year ? null : src?.year ?? null,
    ':c': countryUz(src?.country), ':g': (src?.genres || []).map((g) => GENRE[g]).filter(Boolean).slice(0, 3).join(', ') || null, ':k': item.multi ? src?.kind || 'serial' : null, ':now': nowSec() });
}

const LIMIT = '⏳ AI’ning bugungi bepul limiti tugadi. Ertaga soat 05:10 dan keyin shu tugmani qaytadan bosing.';
// Fon vazifasi: bir chaqiruvda 10 ta nom yoki bitta tavsif. one: qayta yozilayotgan bitta serial
export async function runAi({ chat, one = null }) {
  const now = nowSec();
  if (((await getSetting('ai_pause')) || 0) > now) return;
  // Uch marta uddalanmagan serial takliflarga boʻsh holda chiqadi
  await db.run("UPDATE ai_items SET status = 'ready', ok = 0 WHERE status IN ('new', 'known') AND tries >= 3");
  const fresh = await db.all(`SELECT a.title_id, t.name, (SELECT p.cap FROM episodes e JOIN src_posts p ON p.chat_id = e.src_chat_id AND p.msg_id = e.src_msg_id WHERE e.title_id = t.id LIMIT 1) AS cap
    FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'new' ORDER BY a.title_id LIMIT ${BATCH}`);
  const next = fresh.length ? null : await db.get("SELECT a.*, t.name, t.multi * (1 - t.parts) AS multi FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'known' ORDER BY a.title_id = :o DESC, a.title_id LIMIT 1", { ':o': one ?? 0 });
  const ids = fresh.length ? fresh.map((r) => r.title_id) : next ? [next.title_id] : [];
  if (!ids.length) { await (one ? showItem(chat, one) : showList(chat, 1)); return; }
  const j = JSON.stringify(ids);
  await db.run('UPDATE ai_items SET tries = tries + 1, updated_at = :now WHERE title_id IN (SELECT value FROM json_each(:j))', { ':now': now, ':j': j });
  try {
    if (fresh.length) await findBatch(fresh); else await describe(next);
  } catch (e) {
    if (isQuota(e)) {
      await db.run('UPDATE ai_items SET tries = 0 WHERE title_id IN (SELECT value FROM json_each(:j))', { ':j': j });
      await setSetting('ai_pause', tomorrow());
      if (one) { await send(chat, LIMIT); return; }
      await send(chat, '⏳ AI’ning bugungi bepul limiti tugadi. Qolgan seriallar ertaga soat 05:10 dan keyin oʻzi davom etadi, hech narsa bosish shart emas.', { kb: [[{ t: '📋 Tayyorlarini koʻrish', d: 'a:ail:1' }]] });
      return;
    }
    console.error('ai', String(e?.message || e));
    await tasks.enqueue('aiRun', { chat, one }, { delay: 60 }); // manba yoki model band: bir daqiqadan keyin qayta
    return;
  }
  // Bitta serial qayta yozilganda boshqalarini kutmaydi
  if (one && next?.title_id === one && (await db.get('SELECT status FROM ai_items WHERE title_id = :t', { ':t': one }))?.status === 'ready') { await showItem(chat, one); if (!(await waiting())) return; await tasks.enqueue('aiRun', { chat: OWNER_ID }); return; }
  await tasks.enqueue('aiRun', { chat, one });
}
const waiting = async () => (await db.get("SELECT count(*) AS n FROM ai_items WHERE status IN ('new', 'known')")).n;

// Watchdog: uzilgan yoki limit sabab toʻxtagan ish davom ettiriladi
export async function resumeAi(owner) {
  const r = await db.get("SELECT max(updated_at) AS t FROM ai_items WHERE status IN ('new', 'known')");
  if (r?.t && r.t < nowSec() - 600 && ((await getSetting('ai_pause')) || 0) <= nowSec()) {
    await db.run("UPDATE ai_items SET updated_at = :now WHERE status IN ('new', 'known')", { ':now': nowSec() });
    await tasks.enqueue('aiRun', { chat: owner });
  }
}

// ---------- Takliflar ----------
// Multfilm alohida soʻralganda ajratiladi, aks holda Seriallarda qoladi
const target = (kind, more) => (kind === 'anime' ? 'anime' : more && kind === 'mult' ? 'mult' : 'serial');
const READY = "FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'ready'";

export async function showList(chatId, page = 1, msgId = null) {
  const c = await db.get(`SELECT count(*) AS n, coalesce(sum(a.ok), 0) AS ok, coalesce(sum(a.kind = 'anime'), 0) AS anime, coalesce(sum(a.kind = 'mult'), 0) AS other ${READY}`);
  if (!c.n) return showAi(chatId, msgId);
  const more = !!(await getSetting('ai_more'));
  const pages = Math.ceil(c.n / PAGE);
  const p = Math.min(Math.max(1, page || 1), pages);
  const off = (p - 1) * PAGE;
  // Tekshirish kerak boʻlganlari oldinda
  const rows = await db.all(`SELECT a.*, t.name, t.type ${READY} ORDER BY a.ok, t.name COLLATE NOCASE, t.id LIMIT ${PAGE} OFFSET :o`, { ':o': off });
  const text = `📋 <b>AI takliflari: ${fmt(c.n)} ta</b>, animelar: ${fmt(c.anime)}\n✅ saqlanadi, ⚠️ tekshirish kerak (saqlanmaydi)\n\n` + rows.map((r, i) => {
    const who = r.original ? `${esc(cut(r.original, 50))}${r.year ? `, ${r.year}` : ''}` : 'asl nomi topilmadi';
    const sec = TYPES[r.type === 'serial' ? target(r.kind, more) : r.type];
    return `${r.ok ? '✅' : '⚠️'} <b>${off + i + 1}. ${esc(cut(r.name, 50))}</b> → ${em(sec.slot)} ${sec.one}\n<i>${who}</i>\n${r.descr ? esc(r.descr) : 'Tavsif yozilmadi: raqamini bosib, asl nomini ayting.'}`;
  }).join('\n\n');
  const kb = [
    ...chunk(rows.map((r, i) => ({ t: `${r.ok ? '' : '⚠️'}${off + i + 1}`, d: `a:aii:${r.title_id}:${p}` })), 4),
    pages > 1 ? [{ t: '⬅️', d: `a:ail:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:ail:${p < pages ? p + 1 : 1}` }] : [],
    c.other ? [{ t: more ? '✅ Multfilmlar ham ajratiladi' : `🧸 Multfilmlarni ham ajratish (${fmt(c.other)})`, d: `a:aim:${p}` }] : [],
    c.n > c.ok ? [{ t: `📝 ⚠️ larning asl nomini roʻyxat qilib yozish (${fmt(c.n - c.ok)})`, d: 'a:aiw' }] : [],
    c.ok ? [{ t: `✅ Hammasini saqlash (${fmt(c.ok)} ta)`, d: 'a:ais', style: 'success' }] : [], HUB.y,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export const toggleMore = async () => setSetting('ai_more', (await getSetting('ai_more')) ? null : true);

const getItem = (id) => db.get(`SELECT a.*, t.name, t.type, t.multi * (1 - t.parts) AS multi ${READY} AND a.title_id = :t`, { ':t': id });

export async function showItem(chatId, id, page = 0, msgId = null) {
  const r = await getItem(id);
  const own = page > 0; // Boshqarishdan toʻldirilganda: faqat shu bitta media saqlanadi
  if (!r) return own ? showList(chatId, page, msgId) : showManage(chatId, id);
  const imdb = await kv.get(`imdb:new:${id}`); // null: soʻralmagan
  const text = `<b>${esc(r.name)}</b>\n${r.multi ? '' : 'Kino\n'}Asl nomi: ${r.original ? `<b>${esc(r.original)}</b>${r.year ? ` (${r.year})` : ''}` : 'topilmadi'}${r.country || r.genre ? `\n${esc([r.country, r.genre].filter(Boolean).join(' | '))}` : ''}${imdb === null ? '' : `\nIMDb: ${imdb ? `<b>${esc(imdb)}</b>` : 'bahosi topilmadi'}`}${r.source ? `\nManba: <a href="${esc(r.source)}">ochish</a>` : ''}\n\n${r.descr ? esc(r.descr) : 'Tavsif yoʻq.'}\n\n${!own ? (r.descr || r.source ? 'Toʻgʻri boʻlsa, saqlang.' : 'Topilmadi. Nomini yili bilan yoki IMDb havolasini yuborib koʻring.') : r.ok ? '✅ Saqlanadi' : '⚠️ Saqlanmaydi'}`;
  const kb = [
    !own ? (r.descr || r.source ? [{ t: '✅ Saqlash', d: `a:aiv:${id}`, style: 'success' }] : []) : r.descr || r.kind ? [{ t: r.ok ? '⚠️ Saqlanmasin' : '✅ Toʻgʻri, saqlansin', d: `a:aio:${id}:${page}`, ...(r.ok ? {} : { style: 'success' }) }] : [],
    ...chunk(!r.multi ? [] : Object.entries(KINDS).map(([k, t]) => ({ t: r.kind === k ? `• ${t} •` : t, d: `a:aik:${id}:${k}:${page}` })), 2),
    [{ t: '🔄 Asl nomi yoki IMDb havolasi', d: `a:ain:${id}` }], [{ t: '✏️ Tavsifni oʻzim yozaman', d: `a:aid:${id}:${page}` }],
    [own ? { t: '⬅️ Roʻyxat', d: `a:ail:${page}` } : { t: '⬅️ Orqaga', d: `a:m:${id}` }],
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export const toggleOk = (id) => db.run("UPDATE ai_items SET ok = 1 - ok WHERE title_id = :t AND status = 'ready'", { ':t': id });
export async function setKind(id, kind) {
  if (Object.hasOwn(KINDS, kind)) await db.run("UPDATE ai_items SET kind = :k WHERE title_id = :t AND status = 'ready'", { ':k': kind, ':t': id });
}

// "Squid Game 2021" -> nom va yil; IMDb havolasi -> faqat raqami
function parseOriginal(text) {
  const id = imdbId(text);
  if (id) return { original: id, year: null };
  const s = text.trim();
  const y = s.match(/^(.+?)[\s,(]+((?:19|20)\d\d)\)?$/);
  return { original: cut(y ? y[1].trim() : s, 100), year: y ? Number(y[2]) : null };
}
const HELP = 'Asl (inglizcha) nomini yozing, yilini ham qoʻshsangiz aniqroq topadi: <code>Squid Game 2021</code>\n\nIMDb havolasini yuborsangiz ham boʻladi: <code>https://www.imdb.com/title/tt10919420/</code>';

export async function askOriginal(chatId, userId, id, msgId = null) {
  const t = await db.get('SELECT name FROM titles WHERE id = :t', { ':t': id });
  if (!t) return null;
  await setSession(userId, 'ai_name', { id });
  await askIn(chatId, msgId, `🔄 <b>${esc(t.name)}</b>\n\n${HELP}`, { kb: [CANCEL] });
  return true;
}
// Taklifdagi yoki Boshqarishdan tanlangan media (kino ham) shu nom boʻyicha qayta toʻldiriladi
const restart = (id, o) => [`INSERT INTO ai_items (title_id, status, original, year, sure, updated_at) VALUES (:t, 'known', :o, :y, 100, :now)
  ON CONFLICT(title_id) DO UPDATE SET status = 'known', original = :o, year = :y, country = NULL, genre = NULL, kind = NULL, sure = 100, descr = NULL, source = NULL, ok = 0, tries = 0, updated_at = :now`,
{ ':t': id, ':o': o.original, ':y': o.year, ':now': nowSec() }];

export async function gotOriginal(chatId, userId, id, text) {
  await clearSession(userId);
  if (((await getSetting('ai_pause')) || 0) > nowSec()) return send(chatId, LIMIT); // aks holda javobsiz qolardi
  await db.batch([restart(id, parseOriginal(text))]);
  await resetAlt([id]);
  await tasks.enqueue('aiRun', { chat: chatId, one: id });
  return send(chatId, '🤖 Maʼlumot qidirilib, oʻzbekchaga oʻgirilmoqda. Yarim daqiqacha kuting.');
}

// Koʻpini birdaniga: bot nomlarni tayyorlab beradi, admin "=" dan keyin asl nomini yozib qaytaradi
export async function askOriginals(chatId, userId) {
  const rows = await db.all(`SELECT t.name ${READY} AND a.ok = 0 ORDER BY t.name COLLATE NOCASE LIMIT 40`);
  if (!rows.length) return null;
  await setSession(userId, 'ai_names');
  await send(chatId, `📝 Quyidagi roʻyxatni nusxalang, <b>=</b> dan keyin asl nomini yoki IMDb havolasini yozib, bitta xabarda yuboring. Bilmaganlaringizni boʻsh qoldiring.\n\nMasalan: <code>Kalmar oʻyini = Squid Game 2021</code>`);
  await send(chatId, `<pre>${rows.map((r) => `${esc(r.name)} = `).join('\n')}</pre>`, { kb: [CANCEL] });
  return true;
}
export async function gotOriginals(chatId, userId, text) {
  const pairs = text.split('\n').map((l) => { const i = l.indexOf('='); return i < 0 ? null : [norm(l.slice(0, i)), l.slice(i + 1).trim(), l.slice(0, i).trim()]; }).filter((x) => x && x[0] && x[1]);
  if (!pairs.length) return send(chatId, 'Har qator <code>Nomi = Asl nomi</code> koʻrinishida boʻlsin.', { kb: [CANCEL] });
  await clearSession(userId);
  const rows = await db.all(`SELECT a.title_id AS id, t.search ${READY} AND t.search IN (SELECT value FROM json_each(:j))`, { ':j': JSON.stringify(pairs.map((p) => p[0])) });
  const jobs = []; const miss = []; const ids = [];
  for (const [key, original, name] of pairs) {
    const r = rows.find((x) => x.search === key);
    if (r) { jobs.push(restart(r.id, parseOriginal(original))); ids.push(r.id); } else miss.push(name);
  }
  if (jobs.length) { await db.batch(jobs); await resetAlt(ids); await tasks.enqueue('aiRun', { chat: chatId }); }
  return send(chatId, `${jobs.length ? `🤖 ${jobs.length} tasi toʻldirilmoqda (taxminan ${Math.ceil(jobs.length / 2)} daqiqa). Tugagach roʻyxat keladi.` : 'Hech biri topilmadi.'}${miss.length ? `\n\n❌ Roʻyxatda yoʻq: ${esc(cut(miss.join(', '), 500))}` : ''}`);
}

async function saveRows(rows, more) {
  const j = JSON.stringify(rows.map((r) => [r.title_id, r.descr, r.type === 'serial' ? target(r.kind, more) : r.type, r.country, r.year ? String(r.year) : null, r.genre]));
  // Admin oʻzi yozgan maʼlumotlar ustidan yozilmaydi
  await db.batch([
    [`UPDATE titles SET descr = coalesce(j.d, titles.descr), type = j.t, country = coalesce(titles.country, j.c), year = coalesce(titles.year, j.y), genre = coalesce(titles.genre, j.g)
      FROM (SELECT json_extract(value, '$[0]') AS i, json_extract(value, '$[1]') AS d, json_extract(value, '$[2]') AS t, json_extract(value, '$[3]') AS c, json_extract(value, '$[4]') AS y, json_extract(value, '$[5]') AS g FROM json_each(:j)) AS j
      WHERE titles.id = j.i`, { ':j': j }],
    ["UPDATE ai_items SET status = 'done' WHERE title_id IN (SELECT json_extract(value, '$[0]') FROM json_each(:j))", { ':j': j }],
  ]);
  // Oldin asl nomi topilmagani uchun boshqa nomlari boʻsh qolganlari qayta toʻldiriladi
  await db.run("UPDATE titles SET alt = NULL WHERE alt = '' AND alt_by = 0 AND id IN (SELECT json_extract(value, '$[0]') FROM json_each(:j))", { ':j': j });
}
// Bitta mediani uning oʻz kartasidan saqlash (hamma adminlar uchun)
export async function saveOne(chatId, id, msgId) {
  const r = await getItem(id);
  if (!r) return null;
  await saveRows([r], !!(await getSetting('ai_more')));
  const imdb = await kv.get(`imdb:new:${id}`); // kartada koʻrsatilgan baho; roʻyxatdan saqlanganlarini watchdog toʻldiradi
  if (imdb) await db.run('UPDATE titles SET imdb = :r WHERE id = :t', { ':r': imdb, ':t': id });
  return showManage(chatId, id, msgId, 'Saqlandi ✅\n\n');
}
export async function saveAi(chatId, msgId) {
  const more = !!(await getSetting('ai_more'));
  const rows = await db.all(`SELECT a.*, t.type ${READY} AND a.ok = 1`);
  if (!rows.length) return null;
  await saveRows(rows, more);
  const moved = rows.filter((r) => r.type === 'serial' && target(r.kind, more) !== 'serial').length;
  const { n } = await db.get(`SELECT count(*) AS n ${READY}`);
  return edit(chatId, msgId, `✅ <b>Saqlandi:</b> ${fmt(rows.filter((r) => r.descr).length)} ta tavsif, ${fmt(moved)} ta serial oʻz boʻlimiga oʻtdi.${n ? `\n\n⚠️ Tekshirilmagan ${fmt(n)} tasi qoldi.` : ''}`,
    { kb: [n ? [{ t: `📋 Qolganlarini koʻrish (${fmt(n)})`, d: 'a:ail:1' }] : [], HUB.y] });
}

// ---------- Tavsifni qoʻlda yozish (taklifda yoki Boshqarishda) ----------
export async function askDescr(chatId, userId, id, from, page = 0, msgId = null) {
  const t = await db.get('SELECT name, descr FROM titles WHERE id = :t', { ':t': id });
  if (!t) return null;
  await setSession(userId, 'descr', { id, from, page });
  await askIn(chatId, msgId, `📖 <b>${esc(t.name)}</b>\n\nTavsifni yozing (350 belgigacha).${t.descr ? ` Oʻchirish uchun <code>-</code> yuboring.\n\nHozirgisi (nusxalab tahrirlang):\n<pre>${esc(t.descr)}</pre>` : ''}`, { kb: [CANCEL] });
  return true;
}
export async function gotDescr(chatId, userId, data, text) {
  await clearSession(userId);
  const d = text.trim() === '-' ? null : cut(text.trim(), 350);
  if (data.from === 'ai') {
    await db.run("UPDATE ai_items SET descr = :d, ok = :ok WHERE title_id = :t AND status = 'ready'", { ':d': d, ':ok': d ? 1 : 0, ':t': data.id });
    return showItem(chatId, data.id, data.page || 0);
  }
  await db.run('UPDATE titles SET descr = :d WHERE id = :t', { ':d': d, ':t': data.id });
  return null;
}
