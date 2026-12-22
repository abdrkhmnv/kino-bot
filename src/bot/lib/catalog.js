import { db, kv } from 'sdk';
import { metaCard, yearOf } from './meta.js';
import { EMOJI_SLOTS, TYPES, PAGE_SIZE } from './config.js';
import { chunk, codeOf, cut, esc, fmt, idOf, norm, nowSec } from './util.js';
import { button, deepLink, edit, editCaption, em, isGone, send, sendMedia, sendPhoto } from './tg.js';
import { getSetting, isAdmin, storageId } from './store.js';

// Pastki menyu. Tugma yonidagi son /start bosilganda yangilanadi.
const MENU_ROWS = [['qidiruv'], ['kino', 'serial'], ['mult', 'top'], ['saqla']];
const MENU_TEXT = { kino: 'Kinolar', serial: 'Seriallar', mult: 'Multfilmlar', qidiruv: 'Qidiruv', top: 'Top', saqla: 'Saqlanganlar' };

// "🎬 Kinolar (289)", "Kinolar (289)" yoki "Kinolar" -> 'kino' (@kinolar emas)
const MENU_KEYS = new Map(Object.entries(MENU_TEXT).flatMap(([s, t]) => [[t, s], [`${EMOJI_SLOTS[s][0]} ${t}`, s]]));
export const menuKey = (text) => MENU_KEYS.get(String(text).replace(/\s*\(\d[\d\s]*\)$/, '')) || null;

async function counts(userId) {
  const types = await db.all('SELECT type, count(*) AS n FROM titles GROUP BY type');
  const n = Object.fromEntries(types.map((r) => [r.type, r.n]));
  const eps = await db.get('SELECT count(*) AS n FROM episodes');
  const fav = await db.get('SELECT count(*) AS n FROM favorites f JOIN titles t ON t.id = f.title_id WHERE f.user_id = :u', { ':u': userId });
  return { kino: n.kino || 0, serial: n.serial || 0, mult: n.mult || 0, eps: eps.n, saqla: fav.n };
}

export async function menuKeyboard(userId, c = null) {
  const n = c || await counts(userId);
  return MENU_ROWS.map((row) => row.map((s) => ({ s, t: n[s] != null ? `${MENU_TEXT[s]} (${fmt(n[s])})` : MENU_TEXT[s] })));
}

export const DEFAULT_START = 'Bu bot orqali kino, serial va multfilmlarni bepul koʻrishingiz mumkin. Nomini yoki kodini yozing, yoki pastdagi boʻlimni tanlang.';

// /start ekrani: salom, katalog, yangi qoʻshilganlar. Rasmi va matnini admin Sozlamalardan oʻzgartiradi.
export async function home(chatId, from) {
  const userId = from?.id ?? chatId;
  const c = await counts(userId);
  const fresh = await db.all('SELECT id, name, info, year FROM titles ORDER BY id DESC LIMIT 3');
  const look = await getSetting('start') || {};
  const name = esc(cut(from?.first_name || 'doʻstim', 40));
  let text = `<blockquote>${em('salom')} Assalomu alaykum, <b>${name}</b>!</blockquote>\n`
    + `<blockquote>${esc(look.text || DEFAULT_START)}</blockquote>\n`
    + `<blockquote>${em('kino')} Kinolar: <b>${fmt(c.kino)}</b> ta\n`
    + `${em('serial')} Seriallar: <b>${fmt(c.serial)}</b> ta${c.eps ? `, ${em('qism')} ${fmt(c.eps)} qism` : ''}\n`
    + `${em('mult')} Multfilmlar: <b>${fmt(c.mult)}</b> ta\n`
    + `${em('saqla')} Saqlanganlarim: <b>${fmt(c.saqla)}</b> ta</blockquote>`;
  const base = text;
  if (fresh.length) {
    text += `\n\n${em('yangi')} <b>Yangi qoʻshilganlar</b>\n${fresh.map((t) => `<code>${codeOf(t.id)}</code> ${label(t)}`).join('\n')}\n<i>Kodini yozing, darhol ochiladi.</i>`;
  }
  const view = { rk: await menuKeyboard(userId, c) };
  if (look.photo) {
    const caption = text.length <= 1024 ? text : base;
    try { return await sendPhoto(chatId, look.photo, caption, view); } catch (e) { if (isGone(e)) throw e; }
  }
  return send(chatId, text, view);
}

// Xabar boʻlsa tahrirlaydi, boʻlmasa yangisini yuboradi. photo boʻlsa, rasmli xabar.
async function show(chatId, msgId, html, kb, photo = null) {
  if (photo && html.length <= 1024) {
    try {
      return msgId ? await editCaption(chatId, msgId, photo, html, { kb }) : await sendPhoto(chatId, photo, html, { kb });
    } catch (e) { if (isGone(e)) throw e; } // rasm yaroqsiz: matn bilan davom etadi
  }
  return msgId ? edit(chatId, msgId, html, { kb }) : send(chatId, html, { kb });
}

// Boʻlim rasmlari: admin → Sozlamalar → Boʻlim rasmlari
export const BANNER_SLOTS = { kino: 'Kinolar', serial: 'Seriallar', mult: 'Multfilmlar', top: 'Top', saqla: 'Saqlanganlar', qidiruv: 'Qidiruv' };
export const banners = async () => (await getSetting('banners')) || {};
const banner = async (slot) => (await banners())[slot] || null;

export async function showSearchPrompt(chatId) {
  return show(chatId, null, `${em('qidiruv')} Nomini yoki kodini yozing. Masalan: <code>101</code>`, undefined, await banner('qidiruv'));
}

export const getTitle = (id) => (Number.isSafeInteger(id) && id > 0
  ? db.get('SELECT * FROM titles WHERE id = :id', { ':id': id }) : null);

const label = (t) => `${esc(t.name)}${yearOf(t) ? ` (${esc(yearOf(t))})` : ''}`;
const numbers = (rows, from = 0) => chunk(rows.map((r, i) => ({ t: String(from + i + 1), d: `t:${r.id}` })), 5);
const lines = (rows, from = 0) => rows.map((r, i) => `${from + i + 1}. ${label(r)}`).join('\n');

function pager(prefix, page, pages) {
  if (pages < 2) return [];
  return [
    { t: '⬅️', d: `${prefix}:${page > 1 ? page - 1 : pages}` },
    { t: `${page} / ${pages}`, d: 'noop' },
    { t: '➡️', d: `${prefix}:${page < pages ? page + 1 : 1}` },
  ];
}

export async function showCatalog(chatId, type, page = 1, msgId = null) {
  const info = TYPES[type];
  if (!info) return null;
  const total = (await db.get('SELECT count(*) AS n FROM titles WHERE type = :t', { ':t': type })).n;
  const photo = await banner(type);
  if (!total) return show(chatId, msgId, `${em(info.slot)} <b>${info.many}</b>\n\nHozircha boʻsh, tez orada qoʻshiladi.`, undefined, photo);
  const pages = Math.ceil(total / PAGE_SIZE);
  const p = Math.min(Math.max(1, page), pages);
  const from = (p - 1) * PAGE_SIZE;
  const rows = await db.all('SELECT id, name, info, year FROM titles WHERE type = :t ORDER BY id DESC LIMIT :l OFFSET :o',
    { ':t': type, ':l': PAGE_SIZE, ':o': from });
  return show(chatId, msgId,
    `${em(info.slot)} <b>${info.many}</b>, jami ${fmt(total)} ta\n\n${lines(rows, from)}\n\nKerakli raqamni bosing.`,
    [...numbers(rows, from), pager(`c:${type}`, p, pages)], photo);
}

export async function showFavorites(chatId, userId, page = 1, msgId = null) {
  const total = (await db.get('SELECT count(*) AS n FROM favorites f JOIN titles t ON t.id = f.title_id WHERE f.user_id = :u', { ':u': userId })).n;
  const photo = await banner('saqla');
  if (!total) return show(chatId, msgId, `${em('saqla')} <b>Saqlanganlar</b>\n\nHali hech narsa saqlamagansiz. Media ostidagi <b>Saqlash</b> tugmasini bosing.`, undefined, photo);
  const pages = Math.ceil(total / PAGE_SIZE);
  const p = Math.min(Math.max(1, page), pages);
  const from = (p - 1) * PAGE_SIZE;
  const rows = await db.all(
    `SELECT t.id, t.name, t.info, t.year FROM favorites f JOIN titles t ON t.id = f.title_id
     WHERE f.user_id = :u ORDER BY f.created_at DESC, t.id DESC LIMIT :l OFFSET :o`, { ':u': userId, ':l': PAGE_SIZE, ':o': from });
  return show(chatId, msgId, `${em('saqla')} <b>Saqlanganlar</b>, ${fmt(total)} ta\n\n${lines(rows, from)}`,
    [...numbers(rows, from), pager('fav', p, pages)], photo);
}

export const weekTop = (limit) => db.all(
  `SELECT t.id, t.name, t.info, t.year, count(*) AS n FROM views v JOIN titles t ON t.id = v.title_id
   WHERE v.created_at >= :w GROUP BY t.id ORDER BY n DESC, t.id DESC LIMIT :l`,
  { ':w': nowSec() - 7 * 86400, ':l': limit });

export async function showTop(chatId) {
  const rows = await weekTop(10);
  const photo = await banner('top');
  if (!rows.length) return show(chatId, null, `${em('top')} <b>Top</b>\n\nBu hafta hali hech narsa koʻrilmadi.`, undefined, photo);
  return show(chatId, null, `${em('top')} <b>Hafta topi</b>\n\n${lines(rows)}`, numbers(rows), photo);
}

// ---------- Media ----------
async function favButton(userId, titleId) {
  const on = await db.get('SELECT 1 AS x FROM favorites WHERE user_id = :u AND title_id = :t', { ':u': userId, ':t': titleId });
  return on ? { t: '💔 Olib tashlash', d: `f:${titleId}` } : { s: 'saqla', t: 'Saqlash', d: `f:${titleId}` };
}

export const favView = async (userId, titleId) => button(await favButton(userId, titleId));

export async function mediaKb(userId, t) {
  const link = encodeURIComponent(await deepLink(codeOf(t.id)));
  const rows = [[await favButton(userId, t.id), { s: 'ulash', t: 'Ulashish', url: `https://t.me/share/url?url=${link}&text=${encodeURIComponent(t.name)}` }]];
  if (await isAdmin(userId)) rows.push([{ t: '⚙️ Boshqarish', d: `a:m:${t.id}` }]);
  return rows;
}

async function logView(userId, titleId) {
  await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :now)', { ':u': userId, ':t': titleId, ':now': nowSec() });
  await db.run('UPDATE titles SET views = views + 1 WHERE id = :t', { ':t': titleId });
}

export async function openTitle(chatId, userId, id) {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Bu media topilmadi yoki oʻchirilgan.');
  if (t.multi) return openSeries(chatId, userId, t);
  await sendMedia(chatId, t, metaCard(t, codeOf(t.id)), { kb: await mediaKb(userId, t) }, await storageId(), t.poster);
  return logView(userId, t.id);
}

// ---------- Serial: karta + birinchi qism + qismlar klaviaturasi ----------
const EP_BLOCK = 40; // klaviaturada bir vaqtda koʻrinadigan qismlar
const WATCH_TTL = 6 * 3600;
const watchKey = (userId) => `watch:${userId}`;

const seasonsOf = (titleId) => db.all('SELECT season, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': titleId });

async function openSeries(chatId, userId, t, season = null) {
  const seasons = await seasonsOf(t.id);
  const total = seasons.reduce((a, s) => a + s.n, 0);
  const info = seasons.length
    ? `\n${em('qism')} ${seasons.length > 1 ? `${seasons.length} fasl, ` : ''}${fmt(total)} qism`
    : '\n\nQismlari hali yuklanmagan.';
  const kb = [
    ...(seasons.length > 1 ? chunk(seasons.map((s) => ({ t: `📂 ${s.season}-fasl`, d: `ss:${t.id}:${s.season}` })), 3) : []),
    ...(await mediaKb(userId, t)),
  ];
  await show(chatId, null, metaCard(t, codeOf(t.id)) + info, kb, t.poster);
  if (!seasons.length) return null;
  const s = seasons.find((x) => x.season === season)?.season ?? seasons[0].season;
  const first = await db.get('SELECT * FROM episodes WHERE title_id = :t AND season = :s ORDER BY number LIMIT 1', { ':t': t.id, ':s': s });
  return playEpisode(chatId, userId, t, first);
}

export async function openSeason(chatId, userId, titleId, season) {
  const t = await getTitle(titleId);
  const ep = t && await db.get('SELECT * FROM episodes WHERE title_id = :t AND season = :s ORDER BY number LIMIT 1', { ':t': titleId, ':s': season });
  if (!ep) return send(chatId, 'Bu fasl topilmadi.');
  return playEpisode(chatId, userId, t, ep);
}

async function neighbors(ep) {
  const args = { ':t': ep.title_id, ':s': ep.season, ':n': ep.number };
  const prev = await db.get(`SELECT * FROM episodes WHERE title_id = :t AND (season < :s OR (season = :s AND number < :n))
    ORDER BY season DESC, number DESC LIMIT 1`, args);
  const next = await db.get(`SELECT * FROM episodes WHERE title_id = :t AND (season > :s OR (season = :s AND number > :n))
    ORDER BY season, number LIMIT 1`, args);
  return { prev, next };
}

// Pastki klaviatura: fasldagi qismlar (40 tadan), hozirgisi ◆ bilan
async function episodeKeyboard(ep, around = ep.number) {
  const nums = (await db.all('SELECT number FROM episodes WHERE title_id = :t AND season = :s ORDER BY number', { ':t': ep.title_id, ':s': ep.season })).map((r) => r.number);
  const at = Math.max(0, nums.findIndex((n) => n >= around));
  const start = Math.floor(at / EP_BLOCK) * EP_BLOCK;
  const block = nums.slice(start, start + EP_BLOCK);
  const rows = chunk(block.map((n) => ({ t: n === ep.number ? `◆ ${n}` : String(n) })), 5);
  const pages = [];
  if (start > 0) pages.push({ t: `⏪ ${nums[Math.max(0, start - EP_BLOCK)]}–${nums[start - 1]}` });
  if (start + EP_BLOCK < nums.length) pages.push({ t: `${nums[start + EP_BLOCK]}–${nums[Math.min(nums.length, start + 2 * EP_BLOCK) - 1]} ⏩` });
  if (pages.length) rows.push(pages);
  const { prev, next } = await neighbors(ep);
  rows.push([...(prev ? [{ t: '◀️ Oldingi' }] : []), ...(next ? [{ t: 'Keyingi ▶️' }] : [])]);
  const many = (await db.get('SELECT count(DISTINCT season) AS n FROM episodes WHERE title_id = :t', { ':t': ep.title_id })).n > 1;
  rows.push([...(many ? [{ t: '📂 Fasllar' }] : []), { t: '🏠 Bosh menyu' }]);
  return rows.filter((r) => r.length);
}

export async function playEpisode(chatId, userId, t, ep) {
  const caption = `<blockquote>${em('nomi')} <b>${esc(t.name)}</b>\n${em('qism')} ${ep.season}-fasl, ${ep.number}-qism</blockquote>`;
  await sendMedia(chatId, ep, caption, { rk: await episodeKeyboard(ep) }, await storageId(), t.poster);
  await kv.set(watchKey(userId), { t: t.id, s: ep.season, n: ep.number }, { ttl: WATCH_TTL });
  return logView(userId, t.id);
}

export async function openEpisode(chatId, userId, epId) {
  const ep = await db.get('SELECT * FROM episodes WHERE id = :id', { ':id': epId });
  const t = ep && await getTitle(ep.title_id);
  if (!t) return send(chatId, 'Bu qism topilmadi yoki oʻchirilgan.');
  return playEpisode(chatId, userId, t, ep);
}

export const stopWatching = (userId) => kv.delete(watchKey(userId));

// Serial koʻrayotgan odam pastki klaviaturani bossa. true: ishlov berildi.
export async function watchInput(chatId, userId, from, text) {
  const w = await kv.get(watchKey(userId));
  if (!w) return false;
  const t = await getTitle(w.t);
  if (!t) { await stopWatching(userId); return false; }
  const cur = await db.get('SELECT * FROM episodes WHERE title_id = :t AND season = :s AND number = :n', { ':t': w.t, ':s': w.s, ':n': w.n });
  if (text === '🏠 Bosh menyu') { await stopWatching(userId); await home(chatId, from); return true; }
  if (!cur) return false;
  if (text === 'Keyingi ▶️' || text === '◀️ Oldingi') {
    const { prev, next } = await neighbors(cur);
    const ep = text === 'Keyingi ▶️' ? next : prev;
    if (ep) await playEpisode(chatId, userId, t, ep);
    else await send(chatId, text === 'Keyingi ▶️' ? 'Bu oxirgi qism.' : 'Bu birinchi qism.');
    return true;
  }
  const block = text.match(/^(?:⏪ )?(\d+)–(\d+)(?: ⏩)?$/);
  if (block) {
    await send(chatId, `Qismni tanlang: ${block[1]}–${block[2]}`, { rk: await episodeKeyboard(cur, Number(block[1])) });
    return true;
  }
  if (text === '📂 Fasllar') {
    const seasons = await seasonsOf(t.id);
    await send(chatId, `<b>${esc(t.name)}</b>: qaysi fasl?`, { kb: chunk(seasons.map((s) => ({ t: `${s.season}-fasl (${s.n} qism)`, d: `ss:${t.id}:${s.season}` })), 2) });
    return true;
  }
  const num = text.match(/^(?:◆\s*)?(\d{1,4})$/);
  if (num) {
    const ep = await db.get('SELECT * FROM episodes WHERE title_id = :t AND season = :s AND number = :n', { ':t': w.t, ':s': w.s, ':n': Number(num[1]) });
    if (ep) { await playEpisode(chatId, userId, t, ep); return true; }
  }
  return false;
}

export async function toggleFavorite(userId, titleId) {
  const args = { ':u': userId, ':t': titleId };
  const del = await db.run('DELETE FROM favorites WHERE user_id = :u AND title_id = :t', args);
  if (del.rowsAffected) return false;
  await db.run('INSERT INTO favorites (user_id, title_id, created_at) VALUES (:u, :t, :now) ON CONFLICT(user_id, title_id) DO NOTHING', { ...args, ':now': nowSec() });
  return true;
}

// ---------- Qidiruv ----------
export async function findTitles(query, { multiOnly = false, limit = 10 } = {}) {
  const words = norm(query).split(' ').filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const args = { ':q': words.join(' '), ':l': limit };
  const cond = words.map((w, i) => { args[`:w${i}`] = w; return `instr(search, :w${i}) > 0`; });
  return db.all(`SELECT id, name, info, year, type FROM titles WHERE ${multiOnly ? 'multi = 1 AND ' : ''}${cond.join(' AND ')}
    ORDER BY (search = :q) DESC, (instr(search, :q) = 1) DESC, views DESC, id DESC LIMIT :l`, args);
}

// true: natija berildi, false: topilmadi
export async function search(chatId, userId, text) {
  if (/^\d{1,7}$/.test(text)) {
    const t = await getTitle(idOf(text));
    if (t) { await openTitle(chatId, userId, t.id); return true; }
  }
  const rows = await findTitles(text);
  if (!rows.length) return false;
  await send(chatId, `${em('qidiruv')} Topildi: ${rows.length === 10 ? 'eng mos 10 ta' : `${rows.length} ta`}`, {
    kb: rows.map((r) => [{ s: TYPES[r.type].slot, t: cut(`${r.name}${yearOf(r) ? ` (${yearOf(r)})` : ''}`, 50), d: `t:${r.id}` }]),
  });
  return true;
}
