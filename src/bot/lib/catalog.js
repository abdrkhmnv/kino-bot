import { db } from 'sdk';
import { metaCard, yearOf } from './meta.js';
import { EMOJI_SLOTS, TYPES, PAGE_SIZE } from './config.js';
import { chunk, codeOf, cut, esc, fmt, idOf, norm, nowSec } from './util.js';
import { button, deepLink, edit, editCaption, editKb, em, isGone, send, sendMedia, sendPhoto } from './tg.js';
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
  await sendMedia(chatId, t, metaCard(t, codeOf(t.id)), { kb: await mediaKb(userId, t) }, await storageId(), t.cover || t.poster);
  return logView(userId, t.id);
}

// ---------- Serial: rasm va maʼlumot kartasi, tagida fasl va qism tugmalari. Har bir qism alohida xabar ----------
const EP_BLOCK = 40; // bir vaqtda koʻrinadigan qism tugmalari

const seasonsOf = (titleId) => db.all('SELECT season, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': titleId });

// Karta tugmalari: fasllar, tanlangan fasl qismlari (40 tadan), saqlash va ulashish
async function seriesKb(userId, t, seasons, season, start = 0) {
  const rows = [];
  if (seasons.length > 1) {
    rows.push(...chunk(seasons.map((s) => (s.season === season
      ? { t: `• ${s.season}-fasl •`, d: 'noop' } : { t: `${s.season}-fasl`, d: `ss:${t.id}:${s.season}` })), 4));
  }
  const list = await db.all('SELECT id, number FROM episodes WHERE title_id = :t AND season = :s ORDER BY number', { ':t': t.id, ':s': season });
  const from = start > 0 && start < list.length ? start : 0;
  rows.push(...chunk(list.slice(from, from + EP_BLOCK).map((e) => ({ t: String(e.number), d: `e:${e.id}` })), 5));
  const pages = [];
  const to = (i) => `ss:${t.id}:${season}:${i}`;
  if (from > 0) {
    const i = Math.max(0, from - EP_BLOCK);
    pages.push({ t: `⏪ ${list[i].number}–${list[from - 1].number}`, d: to(i) });
  }
  if (from + EP_BLOCK < list.length) {
    const i = from + EP_BLOCK;
    pages.push({ t: `${list[i].number}–${list[Math.min(list.length, i + EP_BLOCK) - 1].number} ⏩`, d: to(i) });
  }
  if (pages.length) rows.push(pages);
  return [...rows, ...await mediaKb(userId, t)];
}

async function openSeries(chatId, userId, t) {
  const seasons = await seasonsOf(t.id);
  const total = seasons.reduce((a, s) => a + s.n, 0);
  const info = seasons.length
    ? `\n${em('qism')} ${seasons.length > 1 ? `${seasons.length} fasl, ` : ''}${fmt(total)} qism\n\n<i>Koʻrmoqchi boʻlgan qism raqamini bosing.</i>`
    : '\n\nQismlari hali yuklanmagan.';
  const kb = seasons.length ? await seriesKb(userId, t, seasons, seasons[0].season) : await mediaKb(userId, t);
  return show(chatId, null, metaCard(t, codeOf(t.id)) + info, kb, t.poster);
}

// Fasl yoki ⏪ / ⏩ bosilganda kartaning faqat tugmalari almashadi
export async function openSeason(chatId, userId, msgId, titleId, season, start = 0) {
  const t = await getTitle(titleId);
  const seasons = t ? await seasonsOf(titleId) : [];
  if (!seasons.some((s) => s.season === season)) return send(chatId, 'Bu fasl topilmadi.');
  return editKb(chatId, msgId, { kb: await seriesKb(userId, t, seasons, season, start) });
}

async function neighbors(ep) {
  const args = { ':t': ep.title_id, ':s': ep.season, ':n': ep.number };
  const prev = await db.get(`SELECT id FROM episodes WHERE title_id = :t AND (season < :s OR (season = :s AND number < :n))
    ORDER BY season DESC, number DESC LIMIT 1`, args);
  const next = await db.get(`SELECT id FROM episodes WHERE title_id = :t AND (season > :s OR (season = :s AND number > :n))
    ORDER BY season, number LIMIT 1`, args);
  return { prev, next };
}

// Qism har doim yangi xabar boʻlib keladi, avvalgilari chatda qoladi
export async function openEpisode(chatId, userId, epId) {
  const ep = await db.get('SELECT * FROM episodes WHERE id = :id', { ':id': epId });
  const t = ep && await getTitle(ep.title_id);
  if (!t) return send(chatId, 'Bu qism topilmadi yoki oʻchirilgan.');
  const caption = `<blockquote>${em('nomi')} <b>${esc(t.name)}</b>\n${em('qism')} ${ep.season}-fasl, ${ep.number}-qism</blockquote>`;
  const { prev, next } = await neighbors(ep);
  const nav = [...(prev ? [{ t: '◀️ Oldingi', d: `e:${prev.id}` }] : []), ...(next ? [{ t: 'Keyingi ▶️', d: `e:${next.id}` }] : [])];
  await sendMedia(chatId, ep, caption, nav.length ? { kb: [nav] } : {}, await storageId(), ep.cover || t.poster);
  return logView(userId, t.id);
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
