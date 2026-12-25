import { ai, db, http, tasks } from 'sdk';
import { TYPES } from '../config.js';
import { chunk, cut, esc, fmt, norm, nowSec } from '../util.js';
import { edit, em, send } from '../tg.js';
import { clearSession, getSetting, setSession, setSetting } from '../store.js';
import { BACK, CANCEL } from './panel.js';

// AI yordamchi: serialning asl nomini aniqlaydi, Vikipediya matniga tayanib oʻzbekcha tavsif yozadi,
// boʻlimini taklif qiladi. Hammasi ai_items da turadi, admin tasdiqlagach titles ga oʻtadi.
const FINDER = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'; // nomlarni eng aniq tanigan model
const SECOND = '@cf/openai/gpt-oss-120b'; // birinchisi tanimaganlari uchun
const WRITER = '@cf/google/gemma-4-26b-a4b-it'; // oʻzbekchasi eng ravon
const BATCH = 10;
const PAGE = 8;
const KINDS = { anime: '🌸 Anime', serial: '📺 Serial', drama: '💞 Drama', mult: '🧸 Multfilm' };
const COUNTRY = {
  'south korea': 'Janubiy Koreya', korea: 'Janubiy Koreya', japan: 'Yaponiya', china: 'Xitoy', taiwan: 'Tayvan', thailand: 'Tailand', turkey: 'Turkiya', 'türkiye': 'Turkiya',
  'united states': 'AQSH', usa: 'AQSH', us: 'AQSH', 'united kingdom': 'Buyuk Britaniya', uk: 'Buyuk Britaniya', russia: 'Rossiya', india: 'Hindiston', spain: 'Ispaniya',
  france: 'Fransiya', germany: 'Germaniya', italy: 'Italiya', canada: 'Kanada', mexico: 'Meksika', brazil: 'Braziliya', australia: 'Avstraliya', uzbekistan: 'Oʻzbekiston', kazakhstan: 'Qozogʻiston', ukraine: 'Ukraina', poland: 'Polsha',
};

const textOf = (r) => {
  const v = r?.response ?? r?.choices?.[0]?.message?.content ?? '';
  return typeof v === 'string' ? v.replace(/<think>[\s\S]*?<\/think>/g, '').trim() : JSON.stringify(v);
};
const ask = async (model, system, user, max) => textOf(await ai.run(model, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: 0.2 }));
const isQuota = (e) => /4006|neuron|daily free allocation|quota/i.test(String(e?.message || e));
// Ertaga 05:10 (Toshkent): Cloudflare bepul limiti UTC yarim tunda yangilanadi
const tomorrow = () => (Math.floor(nowSec() / 86400) + 1) * 86400 + 600;

const TODO = 't.multi = 1 AND t.descr IS NULL AND NOT EXISTS (SELECT 1 FROM ai_items a WHERE a.title_id = t.id)';

// ---------- Oyna ----------
export async function showAi(chatId, msgId = null) {
  const { n } = await db.get(`SELECT count(*) AS n FROM titles t WHERE ${TODO}`);
  const c = Object.fromEntries((await db.all('SELECT status, count(*) AS n FROM ai_items GROUP BY status')).map((r) => [r.status, r.n]));
  const work = (c.new || 0) + (c.known || 0);
  const pause = await getSetting('ai_pause');
  const text = '🤖 <b>AI yordamchi</b>\n\nHar bir serial uchun qisqa tavsif yozadi va anime yoki serial ekanini aniqlaydi. Siz tekshirib tasdiqlamaguningizcha hech narsa oʻzgarmaydi.\n\n'
    + `Tavsifsiz seriallar: <b>${fmt(n)}</b>\n${work ? `Ishlanmoqda: <b>${fmt(work)}</b>${pause > nowSec() ? ' (kunlik bepul limit tugadi, ertalab 05:10 da davom etadi)' : ''}\n` : ''}${c.ready ? `Tasdiq kutmoqda: <b>${fmt(c.ready)}</b>` : ''}`;
  const kb = [
    n ? [{ t: `▶️ Boshlash: ${fmt(n)} ta serial`, d: 'a:aig', style: 'success' }] : [],
    c.ready ? [{ t: `📋 Takliflarni koʻrish (${fmt(c.ready)})`, d: 'a:ail:1' }] : [], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}

export async function startAi(chatId, msgId) {
  const r = await db.run(`INSERT INTO ai_items (title_id, updated_at) SELECT t.id, :now FROM titles t WHERE ${TODO}`, { ':now': nowSec() });
  if (!r.rowsAffected) return showAi(chatId, msgId);
  await tasks.enqueue('aiRun', { chat: chatId });
  return edit(chatId, msgId, `🤖 ${fmt(r.rowsAffected)} ta serial ishlanmoqda, har biriga yarim daqiqacha ketadi (taxminan ${Math.ceil(r.rowsAffected / 2)} daqiqa).\n\nTugagach takliflar shu yerga keladi. Telefonni yopib qoʻysangiz ham boʻladi.`, { kb: [BACK] });
}

// ---------- 1: asl nomini aniqlash ----------
const FIND = `You identify TV titles from their Uzbek names (Latin or Cyrillic, often a literal translation of the original title). A hint from the post caption may follow the name.
Answer ONLY a JSON array, one object per line of input: {"n":number,"original":"official English title","year":number|null,"country":"main country in English","kind":"anime|drama|cartoon|serial","sure":0-100}
kind: anime = Japanese animation; cartoon = any other animation; drama = Korean, Chinese, Japanese, Taiwanese or Thai live action; serial = everything else, including Turkish, Russian, Uzbek and Western series.
If you do not know the title, use "original":"" and "sure":0. Never guess.`;

function parseList(s) {
  const a = s.indexOf('['); const b = s.lastIndexOf(']');
  if (a < 0 || b < a) return [];
  try { const l = JSON.parse(s.slice(a, b + 1)); return Array.isArray(l) ? l.filter((x) => x && typeof x === 'object') : []; } catch (_) { return []; }
}
const kindOf = (k) => ({ anime: 'anime', drama: 'drama', cartoon: 'mult', serial: 'serial' }[String(k || '').toLowerCase()] || null);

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
      { ':t': r.title_id, ':st': x ? 'known' : 'ready', ':o': x?.original ?? null, ':y': year > 1900 && year < 2100 ? year : null, ':c': x ? COUNTRY[String(x.country || '').toLowerCase().trim()] ?? null : null, ':k': x?.kind ?? null, ':s': x?.sure ?? 0, ':now': nowSec() }];
  }));
}

// ---------- 2: Vikipediya va tavsif ----------
const key = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !['the', 'and', 'series', 'season'].includes(w));
async function wiki(item) {
  const q = `${item.original} ${item.kind === 'anime' ? 'anime' : 'television series'} ${item.year || ''}`.trim();
  const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent(q)}&prop=extracts%7Cinfo&inprop=url&exintro=1&explaintext=1&exlimit=4`;
  const res = await http(url, { headers: { 'user-agent': 'kino-bot/1.0 (https://github.com/abdrkhmnv/kino-bot)' } });
  if (!res.ok) throw new Error(`Vikipediya: HTTP ${res.status}`);
  const pages = Object.values((await res.json()).query?.pages || {}).sort((a, b) => a.index - b.index);
  const want = key(item.original);
  // Sahifa haqiqatan shu serial haqida boʻlsin: nomi mos va matni serial/anime haqida
  return pages.find((p) => {
    const have = new Set(key(p.title));
    const hit = want.length ? want.filter((w) => have.has(w)).length / want.length : Number(norm(p.title).startsWith(norm(item.original)));
    return hit >= 0.6 && !/^(?:list of|.*\b(?:season|episode)\b)/i.test(p.title) && /\b(?:series|anime|drama|manga|sitcom|show|cartoon)\b/i.test(p.extract || '');
  }) || null;
}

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

async function describe(item) {
  const page = await wiki(item);
  let descr = null;
  if (page) {
    const out = cleanDescr(await ask(WRITER, WRITE, `Serial: ${item.name} (${item.original})\nManba:\n${cut(page.extract, 1800)}`, 3000));
    if (out.length >= 40 && !/[а-яё]{4}/i.test(out)) descr = out;
  }
  await db.run(`UPDATE ai_items SET status = 'ready', descr = :d, source = :u, ok = :ok, updated_at = :now WHERE title_id = :t AND status = 'known'`,
    { ':t': item.title_id, ':d': descr, ':u': page?.fullurl || null, ':ok': descr && item.sure >= 80 ? 1 : 0, ':now': nowSec() });
}

// Fon vazifasi: bir chaqiruvda 10 ta nom yoki bitta tavsif. one: qayta yozilayotgan bitta serial
export async function runAi({ chat, one = null }) {
  const now = nowSec();
  if (((await getSetting('ai_pause')) || 0) > now) return;
  // Uch marta uddalanmagan serial takliflarga boʻsh holda chiqadi
  await db.run("UPDATE ai_items SET status = 'ready', ok = 0 WHERE status IN ('new', 'known') AND tries >= 3");
  const fresh = await db.all(`SELECT a.title_id, t.name, (SELECT p.cap FROM episodes e JOIN src_posts p ON p.chat_id = e.src_chat_id AND p.msg_id = e.src_msg_id WHERE e.title_id = t.id LIMIT 1) AS cap
    FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'new' ORDER BY a.title_id LIMIT ${BATCH}`);
  const next = fresh.length ? null : await db.get("SELECT a.*, t.name FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'known' ORDER BY a.title_id = :o DESC, a.title_id LIMIT 1", { ':o': one ?? 0 });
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
      await send(chat, '⏳ AI’ning bugungi bepul limiti tugadi. Qolgan seriallar ertaga soat 05:10 dan keyin oʻzi davom etadi, hech narsa bosish shart emas.', { kb: [[{ t: '📋 Tayyorlarini koʻrish', d: 'a:ail:1' }]] });
      return;
    }
    console.error('ai', String(e?.message || e));
  }
  // Bitta serial qayta yozilganda boshqalarini kutmaydi
  if (one && next?.title_id === one && (await db.get('SELECT status FROM ai_items WHERE title_id = :t', { ':t': one }))?.status === 'ready') { await showItem(chat, one); if (!(await waiting())) return; await tasks.enqueue('aiRun', { chat }); return; }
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
// Drama va multfilm alohida soʻralganda ajratiladi, aks holda Seriallarda qoladi
const target = (kind, more) => (kind === 'anime' ? 'anime' : more && (kind === 'drama' || kind === 'mult') ? kind : 'serial');
const READY = "FROM ai_items a JOIN titles t ON t.id = a.title_id WHERE a.status = 'ready'";

export async function showList(chatId, page = 1, msgId = null) {
  const c = await db.get(`SELECT count(*) AS n, coalesce(sum(a.ok), 0) AS ok, coalesce(sum(a.kind = 'anime'), 0) AS anime, coalesce(sum(a.kind IN ('drama', 'mult')), 0) AS other ${READY}`);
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
    c.other ? [{ t: more ? '✅ Drama va multfilmlar ham ajratiladi' : `💞 Drama va multfilmni ham ajratish (${fmt(c.other)})`, d: `a:aim:${p}` }] : [],
    c.ok ? [{ t: `✅ Hammasini saqlash (${fmt(c.ok)} ta)`, d: 'a:ais', style: 'success' }] : [], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export const toggleMore = async () => setSetting('ai_more', (await getSetting('ai_more')) ? null : true);

const getItem = (id) => db.get(`SELECT a.*, t.name, t.type ${READY} AND a.title_id = :t`, { ':t': id });

export async function showItem(chatId, id, page = 1, msgId = null) {
  const r = await getItem(id);
  if (!r) return showList(chatId, page, msgId);
  const text = `<b>${esc(r.name)}</b>\nAsl nomi: ${r.original ? `<b>${esc(r.original)}</b>${r.year ? ` (${r.year})` : ''}` : 'topilmadi'}${r.source ? `\nManba: <a href="${esc(r.source)}">Vikipediya</a>` : ''}\n\n${r.descr ? esc(r.descr) : 'Tavsif yoʻq.'}\n\n${r.ok ? '✅ Saqlanadi' : '⚠️ Saqlanmaydi'}`;
  const kb = [
    r.descr || r.kind ? [{ t: r.ok ? '⚠️ Saqlanmasin' : '✅ Toʻgʻri, saqlansin', d: `a:aio:${id}:${page}`, ...(r.ok ? {} : { style: 'success' }) }] : [],
    ...chunk(Object.entries(KINDS).map(([k, t]) => ({ t: r.kind === k ? `• ${t} •` : t, d: `a:aik:${id}:${k}:${page}` })), 2),
    [{ t: '🔄 Asl nomini aytaman', d: `a:ain:${id}` }], [{ t: '✏️ Tavsifni oʻzim yozaman', d: `a:aid:${id}` }],
    [{ t: '⬅️ Roʻyxat', d: `a:ail:${page}` }],
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export const toggleOk = (id) => db.run("UPDATE ai_items SET ok = 1 - ok WHERE title_id = :t AND status = 'ready'", { ':t': id });
export async function setKind(id, kind) {
  if (Object.hasOwn(KINDS, kind)) await db.run("UPDATE ai_items SET kind = :k WHERE title_id = :t AND status = 'ready'", { ':k': kind, ':t': id });
}

export async function askOriginal(chatId, userId, id) {
  const r = await getItem(id);
  if (!r) return null;
  await setSession(userId, 'ai_name', { id });
  await send(chatId, `🔄 <b>${esc(r.name)}</b>\n\nAsl (inglizcha) nomini yozing, yilini ham qoʻshsangiz aniqroq topadi. Masalan: <code>Squid Game 2021</code>`, { kb: [CANCEL] });
  return true;
}
export async function gotOriginal(chatId, userId, id, text) {
  await clearSession(userId);
  const y = text.match(/\b((?:19|20)\d\d)\s*$/);
  const original = cut((y ? text.slice(0, y.index) : text).trim() || text.trim(), 100);
  await db.run("UPDATE ai_items SET status = 'known', original = :o, year = :y, country = NULL, kind = coalesce(kind, 'serial'), sure = 100, descr = NULL, source = NULL, ok = 0, tries = 0, updated_at = :now WHERE title_id = :t AND status = 'ready'",
    { ':o': original, ':y': y ? Number(y[1]) : null, ':t': id, ':now': nowSec() });
  await tasks.enqueue('aiRun', { chat: chatId, one: id });
  return send(chatId, '🤖 Qayta yozilmoqda, yarim daqiqacha kuting.');
}

export async function saveAi(chatId, msgId) {
  const more = !!(await getSetting('ai_more'));
  const rows = await db.all(`SELECT a.*, t.type ${READY} AND a.ok = 1`);
  if (!rows.length) return null;
  const j = JSON.stringify(rows.map((r) => [r.title_id, r.descr, r.type === 'serial' ? target(r.kind, more) : r.type, r.country, r.year ? String(r.year) : null]));
  // Admin oʻzi yozgan maʼlumotlar ustidan yozilmaydi
  await db.batch([
    [`UPDATE titles SET descr = coalesce(j.d, titles.descr), type = j.t, country = coalesce(titles.country, j.c), year = coalesce(titles.year, j.y)
      FROM (SELECT json_extract(value, '$[0]') AS i, json_extract(value, '$[1]') AS d, json_extract(value, '$[2]') AS t, json_extract(value, '$[3]') AS c, json_extract(value, '$[4]') AS y FROM json_each(:j)) AS j
      WHERE titles.id = j.i`, { ':j': j }],
    ["UPDATE ai_items SET status = 'done' WHERE title_id IN (SELECT json_extract(value, '$[0]') FROM json_each(:j))", { ':j': j }],
  ]);
  const moved = rows.filter((r) => r.type === 'serial' && target(r.kind, more) !== 'serial').length;
  const { n } = await db.get(`SELECT count(*) AS n ${READY}`);
  return edit(chatId, msgId, `✅ <b>Saqlandi:</b> ${fmt(rows.filter((r) => r.descr).length)} ta tavsif, ${fmt(moved)} ta serial oʻz boʻlimiga oʻtdi.${n ? `\n\n⚠️ Tekshirilmagan ${fmt(n)} tasi qoldi.` : ''}`,
    { kb: [n ? [{ t: `📋 Qolganlarini koʻrish (${fmt(n)})`, d: 'a:ail:1' }] : [], BACK] });
}

// ---------- Tavsifni qoʻlda yozish (taklifda yoki Boshqarishda) ----------
export async function askDescr(chatId, userId, id, from) {
  const t = await db.get('SELECT name, descr FROM titles WHERE id = :t', { ':t': id });
  if (!t) return null;
  await setSession(userId, 'descr', { id, from });
  await send(chatId, `✏️ <b>${esc(t.name)}</b>\n\nTavsifni yozing (350 belgigacha).${t.descr ? ' Oʻchirish uchun <code>-</code> yuboring.' : ''}`, { kb: [CANCEL] });
  return true;
}
export async function gotDescr(chatId, userId, data, text) {
  await clearSession(userId);
  const d = text.trim() === '-' ? null : cut(text.trim(), 350);
  if (data.from === 'ai') {
    await db.run("UPDATE ai_items SET descr = :d, ok = :ok WHERE title_id = :t AND status = 'ready'", { ':d': d, ':ok': d ? 1 : 0, ':t': data.id });
    return showItem(chatId, data.id);
  }
  await db.run('UPDATE titles SET descr = :d WHERE id = :t', { ':d': d, ':t': data.id });
  return null;
}
