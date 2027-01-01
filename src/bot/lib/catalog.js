import { watchOpen } from './guard.js';
import { cache, db, kv } from 'sdk';
import { metaCard, yearOf } from './meta.js';
import { EPISODES_PER_PAGE, TYPES, PAGE_SIZE } from './config.js';
import { chunk, codeOf, cut, esc, fmt, norm, nowSec } from './util.js';
import { button, deepLink, edit, editCaption, editKb, editMedia, editPhoto, em, isGone, remove, send, sendMedia, sendPhoto } from './tg.js';
import { getSetting, isAdmin, storageId } from './store.js';
import { choose, levelRow, remember, variants, writeQuality } from './quality.js';
import { qualityOf } from './names.js';
import { appRow } from './links.js';

// Asosiy menyu: /start xabari tagidagi tugmalar
const MENU_ROWS = [['qidiruv'], ['kino', 'serial'], ['anime', 'mult'], ['top', 'saqla'], ['qosh']];
const SECTIONS = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.many]));
const MENU_TEXT = { ...SECTIONS, qidiruv: 'Qidiruv', top: 'Top', saqla: 'Saqlanganlar', qosh: 'Qoʻshimcha' };
export const MENU_BTN = { s: 'menyu', t: 'Asosiy menyu', d: 'home' };

// "🎬 Kinolar (289)", "Kinolar (289)" yoki "Kinolar" -> 'kino' (@kinolar emas)
const MENU_KEYS = new Map(Object.entries(MENU_TEXT).map(([s, t]) => [t, s]));
// Emojini admin almashtirgan boʻlishi mumkin, shuning uchun boshidagi har qanday emoji tashlanadi
const LEAD = /^(?:[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}]|[#*0-9]?\uFE0F?\u20E3|\uFE0F|\u200D)+\s*/u;
export const menuKey = (text) => MENU_KEYS.get(String(text).replace(LEAD, '').replace(/\s*\(\d[\d\s]*\)$/, '')) || null;

// Umumiy sonlar va yangi qoʻshilganlar: har /start da butun katalog sanalmasin. Admin koʻrganda darhol yangilanadi.
async function totals(userId, soon) {
  const open = Object.keys(TYPES).filter((k) => !soon[k]);
  const key = `totals:${open.join()}`;
  const old = await isAdmin(userId) ? null : await cache.get(key);
  if (old) return old;
  const types = await db.all('SELECT type, count(*) AS n FROM titles WHERE pending = 0 GROUP BY type');
  const eps = await db.get('SELECT count(*) AS n FROM episodes WHERE title_id NOT IN (SELECT id FROM titles WHERE pending = 1)');
  const fresh = await db.all(`SELECT name FROM titles WHERE pending = 0 AND type IN (${open.map((k) => `'${k}'`).join(', ') || "''"}) ORDER BY id DESC LIMIT 3`);
  const now = { types: Object.fromEntries(types.map((r) => [r.type, r.n])), eps: eps.n, fresh: fresh.map((r) => r.name) };
  await cache.set(key, now, { ttl: 180 });
  return now;
}
async function counts(userId) {
  const soon = await soonSections();
  const all = await totals(userId, soon);
  const fav = await db.get('SELECT count(*) AS n FROM favorites f JOIN titles t ON t.id = f.title_id WHERE f.user_id = :u', { ':u': userId });
  // “Tez orada” boʻlimlarda son oʻrniga null
  return { ...Object.fromEntries(Object.keys(TYPES).map((k) => [k, soon[k] ? null : all.types[k] || 0])), eps: all.eps, saqla: fav.n, fresh: all.fresh };
}

// Hali ochilmagan boʻlimlar: admin → Sozlamalar → “Tez orada” boʻlimlari
export const soonSections = async () => (await getSetting('soon')) || {};

export async function menuKeyboard(userId, c = null) {
  const n = c || await counts(userId);
  return MENU_ROWS.map((row) => row.map((s) => ({ s, t: n[s] ? `${MENU_TEXT[s]} (${fmt(n[s])})` : MENU_TEXT[s], d: `m:${s}` })));
}
// Oxirgi ochgan qismi: start ekranida bitta tugma bilan davom ettiradi
async function lastWatched(userId) {
  const e = await db.get(`SELECT e.id, e.season, e.number, t.name FROM users u JOIN episodes e ON e.id = u.last_ep JOIN titles t ON t.id = e.title_id AND t.pending = 0 WHERE u.tg_id = :u`, { ':u': userId });
  return e ? [{ s: 'qism', t: `Davom: ${cut(e.name, 20)}, ${e.season}-fasl ${e.number}-qism`, d: `e:${e.id}` }] : [];
}

export const DEFAULT_START = 'Bu bot orqali kino, serial, anime va multfilmlarni bepul koʻrishingiz mumkin. Nomini yozing yoki boʻlimni tanlang.';

// Avvalgi versiyadan qolgan pastki tugmalarni bir marta olib tashlaydi. Xabar oʻchirilmaydi:
// darhol oʻchirilsa, ayrim telefonlarda tugmalar joyida qolib ketadi.
export async function dropOldMenu(chatId) {
  if (!(await kv.add(`nomenu2:${chatId}`, 1))) return;
  try { await send(chatId, 'Pastdagi menyu olib tashlandi ✅', { dropMenu: true }); } catch (e) { if (isGone(e)) throw e; }
}

// /start ekrani: salom, katalog, yangi qoʻshilganlar. Rasmi va matnini admin Sozlamalardan oʻzgartiradi.
// msg berilsa, yangi xabar yuborilmaydi: oʻsha xabarning oʻzi start ekraniga aylanadi.
export async function home(chatId, from, msg = null) {
  const userId = from?.id ?? chatId;
  const c = await counts(userId);
  const look = await getSetting('start') || {};
  const name = esc(cut(from?.first_name || 'doʻstim', 40));
  let text = `<blockquote>${em('salom')} Assalomu alaykum, <b>${name}</b>!</blockquote>\n`
    + `<blockquote>${esc(look.text || DEFAULT_START)}</blockquote>\n`
    + `<blockquote>${Object.entries(TYPES).map(([k, v]) => `${em(v.slot)} ${v.many}: ${!c[k] ? '<i>tez orada</i>' : `<b>${fmt(c[k])}</b> ta`}`).join('\n')}\n`
    + (c.eps ? `${em('qism')} Jami qismlar: <b>${fmt(c.eps)}</b> ta\n` : '')
    + `${em('saqla')} Saqlanganlarim: <b>${fmt(c.saqla)}</b> ta</blockquote>`;
  const base = text;
  if (c.fresh.length) {
    text += `\n\n${em('yangi')} <b>Yangi qoʻshilganlar</b>\n${c.fresh.map((t) => `• <code>${esc(t)}</code>`).join('\n')}\n<i>Nomini bosib nusxalang va botga yuboring, darhol ochiladi.</i>`;
  }
  const view = { kb: [await appRow(), await lastWatched(userId), ...await menuKeyboard(userId, c)] };
  if (msg) return swap(chatId, msg, msg.photo && text.length > 1024 ? base : text, view.kb, look.photo);
  if (look.photo) {
    const caption = text.length <= 1024 ? text : base;
    try { return await sendPhoto(chatId, look.photo, caption, view); } catch (e) { if (isGone(e)) throw e; }
  }
  return send(chatId, text, view);
}

// Xabar boʻlsa tahrirlaydi, boʻlmasa yangisini yuboradi. photo boʻlsa, rasmli xabar.
export async function show(chatId, msgId, html, kb, photo = null) {
  if (photo && html.length <= 1024) {
    try {
      return msgId ? await editCaption(chatId, msgId, photo, html, { kb }) : await sendPhoto(chatId, photo, html, { kb });
    } catch (e) { if (isGone(e)) throw e; } // rasm yaroqsiz: matn bilan davom etadi
  }
  return msgId ? edit(chatId, msgId, html, { kb }) : send(chatId, html, { kb });
}

// Xabarning oʻzini boshqa ekranga aylantiradi (start ekrani va Qoʻshimcha). Telegram matnli xabarni matnli,
// rasmlini rasmli holda tahrirlaydi, shuning uchun koʻrinish turi saqlanadi, rasm esa ekranga mosiga almashadi.
export async function swap(chatId, msg, html, kb, photo = null) {
  const id = msg.message_id;
  if (!msg.photo) return edit(chatId, id, html, { kb });
  if (html.length > 1024) return send(chatId, html, { kb });
  const now = msg.photo.at(-1).file_id;
  return photo ? editPhoto(chatId, id, photo, html, { kb }) : editCaption(chatId, id, now, html, { kb });
}

// Boʻlim rasmlari: admin → Sozlamalar → Boʻlim rasmlari
export const BANNER_SLOTS = { ...SECTIONS, top: 'Top', saqla: 'Saqlanganlar', qidiruv: 'Qidiruv', qosh: 'Qoʻshimcha', umumiy: 'Umumiy' };
export const banners = async () => (await getSetting('banners')) || {};
// Rasmi yoʻq boʻlimga umumiy rasm chiqadi
export const banner = async (slot) => { const b = await banners(); return b[slot] || b.umumiy || null; };

export async function showSearchPrompt(chatId) {
  return show(chatId, null, `${em('qidiruv')} Kino, serial, anime yoki multfilm nomini yozing.`, [[MENU_BTN]], await banner('qidiruv'));
}

export const getTitle = (id) => (Number.isSafeInteger(id) && id > 0
  ? db.get('SELECT * FROM titles WHERE id = :id', { ':id': id }) : null);

const label = (t) => `${esc(t.name)}${yearOf(t) ? ` (${esc(yearOf(t))})` : ''}`;
const numbers = (rows, from = 0) => chunk(rows.map((r, i) => ({ t: String(from + i + 1), d: `t:${r.id}` })), 5);
const lines = (rows, from = 0) => rows.map((r, i) => `<b>${from + i + 1}.</b> ${label(r)}`).join('\n');

// Roʻyxat koʻrinishi: sarlavha, nomlar, raqamlar, Oldingi / Keyingi, Asosiy menyu
const listHead = (slot, title, page, pages, total) => `<blockquote>${em('royxat')} ${em(slot)} <b>${title}</b>\n\n${em('sahifa')} Sahifa ${page}/${pages}\n${em('jami')} Jami: ${fmt(total)} ta</blockquote>`;
const pager = (prefix, page, pages) => [
  ...(page > 1 ? [{ s: 'oldin', t: 'Oldingi', d: `${prefix}:${page - 1}` }] : []),
  ...(page < pages ? [{ s: 'keyin', t: 'Keyingi', d: `${prefix}:${page + 1}` }] : []),
];

export async function showCatalog(chatId, type, page = 1, msgId = null) {
  const info = TYPES[type];
  if (!info) return null;
  const total = (await db.get('SELECT count(*) AS n FROM titles WHERE type = :t AND pending = 0', { ':t': type })).n;
  const photo = await banner(type);
  if ((await soonSections())[type]) {
    return show(chatId, msgId, `${em(info.slot)} <b>${info.many}</b>\n\n<blockquote>⏳ <b>Tez orada qoʻshiladi!</b>\nBu boʻlim ustida ishlayapmiz. Hozircha boshqa boʻlimlarni tomosha qilib turing.</blockquote>`, [[MENU_BTN]], photo);
  }
  if (!total) return show(chatId, msgId, `${em(info.slot)} <b>${info.many}</b>\n\nHozircha boʻsh, tez orada qoʻshiladi.`, [[MENU_BTN]], photo);
  const pages = Math.ceil(total / PAGE_SIZE);
  const p = Math.min(Math.max(1, page), pages);
  const from = (p - 1) * PAGE_SIZE;
  const rows = await db.all('SELECT id, name, info, year FROM titles WHERE type = :t AND pending = 0 ORDER BY id DESC LIMIT :l OFFSET :o',
    { ':t': type, ':l': PAGE_SIZE, ':o': from });
  return show(chatId, msgId, `${listHead(info.slot, `${info.many} roʻyxati`, p, pages, total)}\n\n${lines(rows, from)}`,
    [...numbers(rows, from), pager(`c:${type}`, p, pages), total > PAGE_SIZE ? [{ s: 'janr', t: 'Janr boʻyicha', d: `g:${type}` }] : [], [MENU_BTN]], photo);
}

// ---------- Janrlar ----------
export const genresOf = (t) => String(t.genre || '').split(/[,/|]/).map((g) => g.trim()).filter(Boolean);
export const gkey = (g) => norm(g).slice(0, 30);
const typed = (type) => db.all('SELECT id, name, info, year, genre FROM titles WHERE type = :t AND pending = 0 ORDER BY id DESC', { ':t': type });
export async function showGenres(chatId, type, msgId) {
  if (!Object.hasOwn(TYPES, type) || (await soonSections())[type]) return showCatalog(chatId, type, 1, msgId);
  const all = new Map();
  for (const t of await typed(type)) for (const g of genresOf(t)) { const k = gkey(g); const x = all.get(k) || { name: g, n: 0 }; x.n++; all.set(k, x); }
  const list = [...all].sort((a, b) => b[1].n - a[1].n).slice(0, 24);
  const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return show(chatId, msgId, `<blockquote>${em('janr')} <b>${TYPES[type].many}: janrlar</b></blockquote>\n\n${list.length ? 'Janrni tanlang.' : 'Janrlar hali yozilmagan.'}`,
    [...chunk(list.map(([k, x]) => ({ t: `${up(x.name)} (${fmt(x.n)})`, d: `gl:${type}:${k}:1` })), 2), [{ s: 'oldin', t: 'Orqaga', d: `c:${type}:1` }, MENU_BTN]], await banner(type));
}
export async function showGenre(chatId, type, key, page, msgId) {
  if (!Object.hasOwn(TYPES, type) || (await soonSections())[type]) return showCatalog(chatId, type, 1, msgId);
  const all = (await typed(type)).filter((t) => genresOf(t).some((g) => gkey(g) === key));
  if (!all.length) return showGenres(chatId, type, msgId);
  const name = genresOf(all[0]).find((g) => gkey(g) === key);
  const pages = Math.ceil(all.length / PAGE_SIZE);
  const p = Math.min(Math.max(1, page || 1), pages);
  const from = (p - 1) * PAGE_SIZE;
  const rows = all.slice(from, from + PAGE_SIZE);
  return show(chatId, msgId, `${listHead(TYPES[type].slot, `${TYPES[type].many}: ${esc(name)}`, p, pages, all.length)}\n\n${lines(rows, from)}`,
    [...numbers(rows, from), pager(`gl:${type}:${key}`, p, pages), [{ s: 'janr', t: 'Janrlar', d: `g:${type}` }, MENU_BTN]], await banner(type));
}
// Shu janrdagi boshqa medialar: umumiy janri koʻpi va koʻp koʻrilgani tepada
export async function showSimilar(chatId, id) {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Bu media topilmadi yoki oʻchirilgan.');
  const mine = new Set(genresOf(t).map(gkey));
  const soon = await soonSections();
  const rows = (await db.all('SELECT id, name, info, year, genre, type, views FROM titles WHERE pending = 0 AND id <> :i AND genre IS NOT NULL', { ':i': id }))
    .filter((x) => !soon[x.type]).map((x) => ({ ...x, k: genresOf(x).filter((g) => mine.has(gkey(g))).length + (x.type === t.type ? 0.5 : 0) }))
    .filter((x) => x.k >= 1).sort((a, b) => b.k - a.k || b.views - a.views).slice(0, 8);
  if (!rows.length) return send(chatId, 'Hozircha oʻxshash media yoʻq.', { kb: [[MENU_BTN]] });
  return send(chatId, `<blockquote>${em('janr')} <b>${esc(t.name)}</b> ga oʻxshashlari</blockquote>\n\n${lines(rows)}`, { kb: [...numbers(rows), [{ s: 'yopish', t: 'Yopish', d: 'x' }]] });
}

// msg: tugma bosilgan xabar, oʻsha oʻzgaradi
export async function showFavorites(chatId, userId, page = 1, msg = null) {
  const draw = (html, kb, pic) => (msg ? swap(chatId, msg, html, kb, pic) : show(chatId, null, html, kb, pic));
  const total = (await db.get('SELECT count(*) AS n FROM favorites f JOIN titles t ON t.id = f.title_id WHERE f.user_id = :u', { ':u': userId })).n;
  const photo = await banner('saqla');
  if (!total) return draw(`${em('saqla')} <b>Saqlanganlar</b>\n\nHali hech narsa saqlamagansiz. Media ostidagi <b>Saqlash</b> tugmasini bosing, shu yerda turadi. Serialga yangi qism qoʻshilsa, xabar beramiz.`, [[MENU_BTN]], photo);
  const pages = Math.ceil(total / PAGE_SIZE);
  const p = Math.min(Math.max(1, page), pages);
  const from = (p - 1) * PAGE_SIZE;
  const rows = await db.all(
    `SELECT t.id, t.name, t.info, t.year FROM favorites f JOIN titles t ON t.id = f.title_id
     WHERE f.user_id = :u ORDER BY f.created_at DESC, t.id DESC LIMIT :l OFFSET :o`, { ':u': userId, ':l': PAGE_SIZE, ':o': from });
  return draw(`${listHead('saqla', 'Saqlanganlar', p, pages, total)}\n\n${lines(rows, from)}`,
    [...numbers(rows, from), pager('fav', p, pages), [MENU_BTN]], photo);
}

// Hafta topi butun haftalik koʻrishlarni sanaydi: koʻrish kam boʻlsa 5 daqiqada, koʻpaygan sari kamroq (3 soatgacha) yangilanadi,
// shunda kuniga 500 000 qatordan ortiq oʻqilmaydi
export async function weekTop(limit) {
  let rows = await cache.get('top2');
  if (!rows) {
    rows = await db.all(
      `SELECT t.id, t.name, t.info, t.year, v.n, sum(v.n) OVER () AS total FROM (SELECT title_id, count(*) AS n FROM views WHERE created_at >= :w GROUP BY title_id) v
       JOIN titles t ON t.id = v.title_id AND t.pending = 0 ORDER BY v.n DESC, t.id DESC LIMIT 10`, { ':w': nowSec() - 7 * 86400 });
    if (rows.length) await cache.set('top2', rows, { ttl: Math.min(10800, Math.max(300, Math.ceil(rows[0].total * 0.17))) });
  }
  return rows.slice(0, limit);
}

// Trendda: hafta topining hammasi va undan tashqari oxirgi 7 kunda eng koʻp odam ochgan medialar.
// Qoʻshimchasi katalogning 10 foizigacha, koʻpi bilan 10 ta: belgi hamma joyda chiqsa, maʼnosi qolmaydi.
// Topdan tashqarida bitta odamning oʻzi trend qila olmaydi. Keshi hafta topinikidek oʻzi yangilanadi
const TREND_MORE = 10;
export async function trending() {
  const top = (await weekTop(10)).map((r) => r.id);
  let rows = await cache.get('trend20');
  if (!rows) {
    rows = await db.all(`SELECT v.id, v.total, (SELECT count(*) FROM titles WHERE pending = 0) AS size FROM (SELECT title_id AS id, count(DISTINCT user_id) AS n, sum(count(*)) OVER () AS total FROM views WHERE created_at >= :w GROUP BY title_id) v
      JOIN titles t ON t.id = v.id AND t.pending = 0 WHERE v.n >= 2 ORDER BY v.n DESC, v.id DESC LIMIT ${10 + TREND_MORE}`, { ':w': nowSec() - 7 * 86400 });
    await cache.set('trend20', rows, { ttl: Math.min(10800, Math.max(300, Math.ceil((rows[0]?.total || 0) * 0.17))) });
  }
  const more = rows.map((r) => r.id).filter((id) => !top.includes(id)).slice(0, Math.min(TREND_MORE, Math.ceil((rows[0]?.size || 0) / 10)));
  return new Set([...top, ...more]);
}

// Necha marta koʻrilgani faqat adminlarga yoziladi
export async function showTop(chatId, userId) {
  const admin = await isAdmin(userId);
  const rows = await weekTop(10);
  const photo = await banner('top');
  if (!rows.length) return show(chatId, null, `${em('top')} <b>Top</b>\n\nBu hafta hali hech narsa koʻrilmadi.`, [[MENU_BTN]], photo);
  return show(chatId, null, `<blockquote>${em('royxat')} ${em('top')} <b>Hafta topi</b></blockquote>\n\n${rows.map((r, i) => `<b>${i + 1}.</b> ${label(r)}${admin ? `: ${fmt(r.n)} marta koʻrildi` : ''}`).join('\n')}`, [...numbers(rows), [MENU_BTN]], photo);
}

// ---------- Media ----------
async function favButton(userId, titleId) {
  const on = await db.get('SELECT 1 AS x FROM favorites WHERE user_id = :u AND title_id = :t', { ':u': userId, ':t': titleId });
  return { s: on ? 'ok' : 'kormoq', t: on ? 'Saqlangan' : 'Saqlash', d: `f:${titleId}` };
}

export const favView = async (userId, titleId) => button(await favButton(userId, titleId));

// Havola orqali botga birinchi marta kelgan odam ulashganning takliflariga qoʻshiladi
export async function shareUrl(t, userId) {
  const link = encodeURIComponent(await deepLink(`${codeOf(t.id)}r${Number(userId).toString(36)}`));
  return `https://t.me/share/url?url=${link}&text=${encodeURIComponent(t.name)}`;
}
const shareButton = async (t, userId) => ({ s: 'ulash', t: 'Ulashish', url: await shareUrl(t, userId) });
// Oʻrtacha baho (a) va baholaganlar soni (n)
export async function ratingOf(titleId) {
  let r = await cache.get(`rate:${titleId}`);
  if (!r) {
    r = await db.get('SELECT avg(stars) AS a, count(*) AS n FROM ratings WHERE title_id = :t', { ':t': titleId });
    await cache.set(`rate:${titleId}`, r, { ttl: 21600 });
  }
  return r;
}
async function rateButton(titleId) {
  const r = await ratingOf(titleId);
  return { s: 'baho', t: r.n ? `Baho: ${r.a.toFixed(1)} (${fmt(r.n)})` : 'Baholash', d: `r:${titleId}` };
}

// Karta tugmalari: fasllar (serialda), ulashish, koʻrmoqchiman, baholash, asosiy menyu
async function cardKb(userId, t, list = [], now = null) {
  const seasons = t.multi ? await seasonsOf(t.id) : [];
  const rows = [levelRow(list, now, `t:${t.id}`), ...seasonRows(t.id, seasons), [await shareButton(t, userId), ...(t.genre ? [{ s: 'janr', t: 'Oʻxshashlari', d: `sm:${t.id}` }] : [])], [await favButton(userId, t.id), await rateButton(t.id)], [MENU_BTN]];
  if (await isAdmin(userId)) rows.push([{ t: '⚙️ Boshqarish', d: `a:m:${t.id}` }]);
  return rows;
}

// Baholash: tugmalar shu xabarning oʻzida yulduzlarga almashadi
export async function showStars(chatId, msgId, userId, titleId) {
  const mine = await db.get('SELECT stars FROM ratings WHERE title_id = :t AND user_id = :u', { ':t': titleId, ':u': userId });
  return editKb(chatId, msgId, { kb: [
    [1, 2, 3, 4, 5].map((n) => ({ s: 'baho', t: mine?.stars === n ? `◆ ${n}` : String(n), d: `rs:${titleId}:${n}` })),
    [{ s: 'oldin', t: 'Orqaga', d: `k:${titleId}` }],
  ] });
}
export async function rate(userId, titleId, stars) {
  if (![1, 2, 3, 4, 5].includes(stars) || !(await getTitle(titleId))) return false;
  await db.run('INSERT INTO ratings (user_id, title_id, stars, created_at) VALUES (:u, :t, :s, :now) ON CONFLICT(title_id, user_id) DO UPDATE SET stars = :s, created_at = :now',
    { ':u': userId, ':t': titleId, ':s': stars, ':now': nowSec() });
  await cache.delete(`rate:${titleId}`);
  return true;
}
export async function restoreCard(chatId, msgId, userId, titleId) {
  const t = await getTitle(titleId);
  if (!t) return null;
  const list = t.multi ? [] : await variants(t.id, 0, t);
  return editKb(chatId, msgId, { kb: await cardKb(userId, t, list, list.length ? await choose(userId, list) : null) });
}

// Bitta odam bir serialni ketma-ket koʻrsa, 6 soat ichida bitta koʻrish (Top va statistika uchun)
async function logView(userId, titleId) {
  await db.run(`INSERT INTO views (user_id, title_id, created_at) SELECT :u, :t, :now
    WHERE NOT EXISTS (SELECT 1 FROM views WHERE user_id = :u AND title_id = :t AND created_at > :now - 21600)`, { ':u': userId, ':t': titleId, ':now': nowSec() });
  await db.run('UPDATE titles SET views = views + 1 WHERE id = :t', { ':t': titleId });
}

// Bosh menyudagi boʻlim: yangi xabar boʻlib ochiladi
export async function openSection(chatId, userId, key) {
  if (key === 'qidiruv') return showSearchPrompt(chatId);
  if (key === 'top') return showTop(chatId, userId);
  if (key === 'saqla') return showFavorites(chatId, userId);
  return showCatalog(chatId, key);
}

// Tasdiqlanmagan mediani faqat adminlar ocha oladi
const closedFor = async (userId, t) => !!t.pending && !(await isAdmin(userId));

// Oʻlchami nomaʼlum eski video: birinchi yuborilganda Telegram javobidan bilib olinadi, sifat yozuvi yoʻq boʻlsa qoʻyiladi
async function learn(t, ep, v, sent) {
  if (!v.main || v.px || !sent?.video?.width) return;
  try {
    const px = qualityOf({ w: sent.video.width, h: sent.video.height });
    if (!px) return;
    await db.run(`UPDATE ${ep ? 'episodes' : 'titles'} SET px = :p WHERE id = :i AND px IS NULL`, { ':p': px, ':i': ep ? ep.id : t.id });
    if (!t.quality) await writeQuality(t.id);
  } catch (e) { console.error('sifat', String(e?.message || e)); }
}

export async function openTitle(chatId, userId, id) {
  const t = await getTitle(id);
  if (!t || await closedFor(userId, t)) return send(chatId, 'Bu media topilmadi yoki oʻchirilgan.');
  if (t.multi) return openSeries(chatId, userId, t);
  const list = await variants(t.id, 0, t);
  const v = await choose(userId, list);
  const sent = await sendMedia(chatId, v, metaCard(t), { kb: await cardKb(userId, t, list, v) }, await storageId(), t.cover || t.poster);
  await logView(userId, t.id);
  await learn(t, null, v, sent);
  return watchOpen(userId, t.id, null, sent);
}

// ---------- Serial: karta (fasllar) → fasl bosilsa 1-qism, video tagida qismlar. Har bir qism alohida xabar ----------
const seasonsOf = (titleId) => db.all('SELECT season, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': titleId });
const seasonRows = (titleId, seasons, current = null) => chunk(seasons.map((s) => ({ s: 'fasl', t: s.season === current ? `◆ ${s.season}-fasl` : `${s.season}-fasl`, d: `so:${titleId}:${s.season}` })), 2);

async function openSeries(chatId, userId, t) {
  const seasons = await seasonsOf(t.id);
  const total = seasons.reduce((a, s) => a + s.n, 0);
  const info = seasons.length ? `\n${em('qism')} ${seasons.length} fasl, ${fmt(total)} qism` : '\n\nQismlari hali yuklanmagan.';
  return show(chatId, null, metaCard(t) + info, await cardKb(userId, t), t.poster);
}

// Fasl tanlandi: uning birinchi qismi
export async function openSeason(chatId, userId, titleId, season) {
  const ep = await db.get('SELECT id FROM episodes WHERE title_id = :t AND season = :s ORDER BY number LIMIT 1', { ':t': titleId, ':s': season });
  return ep ? openEpisode(chatId, userId, ep.id) : send(chatId, 'Bu fasl topilmadi.');
}

// Video tagidagi tugmalar: shu fasl qismlari (20 tadan), Fasllar, Yopish, Ulashish
async function episodeKb(ep, t, userId, start = null, own = null) {
  const vs = own?.list || await variants(t.id, ep.id, ep);
  const now = own?.v || await choose(userId, vs);
  const list = await db.all('SELECT id, number FROM episodes WHERE title_id = :t AND season = :s ORDER BY number', { ':t': t.id, ':s': ep.season });
  const size = EPISODES_PER_PAGE;
  const at = Math.max(0, list.findIndex((e) => e.id === ep.id));
  const from = start != null && start >= 0 && start < list.length ? start : Math.floor(at / size) * size;
  const range = (i) => { const a = list[i].number; const b = list[Math.min(list.length, i + size) - 1].number; return a === b ? `${a}` : `${a}–${b}`; };
  const pages = [];
  if (from > 0) { const i = Math.max(0, from - size); pages.push({ t: `⏪ ${range(i)}`, d: `eg:${ep.id}:${i}` }); }
  if (from + size < list.length) pages.push({ t: `${range(from + size)} ⏩`, d: `eg:${ep.id}:${from + size}` });
  // Keyingi qism, fasl tugagan boʻlsa keyingi fasl
  const after = list[at + 1] || await db.get('SELECT id, season FROM episodes WHERE title_id = :t AND season > :s ORDER BY season, number LIMIT 1', { ':t': t.id, ':s': ep.season });
  return [
    after ? [{ s: 'keyin', t: after.season ? `${after.season}-faslga oʻtish` : 'Keyingi qism', d: `e:${after.id}` }] : [],
    ...chunk(list.slice(from, from + size).map((e) => ({ t: e.id === ep.id ? `◆ ${e.number}` : String(e.number), d: e.id === ep.id ? 'noop' : `e:${e.id}` })), 5),
    pages, levelRow(vs, now, `e:${ep.id}`), [{ s: 'fasllar', t: 'Fasllar', d: `ef:${ep.id}` }, { s: 'yopish', t: 'Yopish', d: 'x' }], [await shareButton(t, userId)],
  ];
}
async function episode(epId) {
  const ep = await db.get('SELECT * FROM episodes WHERE id = :id', { ':id': epId });
  const t = ep && await getTitle(ep.title_id);
  return t ? { ep, t } : null;
}

// ⏪ / ⏩ va Fasllar: video oʻzgarmaydi, faqat tagidagi tugmalar almashadi
export async function pageEpisodes(chatId, msgId, userId, epId, start = null) {
  const x = await episode(epId);
  return x ? editKb(chatId, msgId, { kb: await episodeKb(x.ep, x.t, userId, start) }) : null;
}
export async function showSeasons(chatId, msgId, epId) {
  const x = await episode(epId);
  if (!x) return null;
  return editKb(chatId, msgId, { kb: [...seasonRows(x.t.id, await seasonsOf(x.t.id), x.ep.season), [{ s: 'oldin', t: 'Qismlar', d: `eg:${epId}` }, { s: 'yopish', t: 'Yopish', d: 'x' }]] });
}

const epCaption = (t, ep, v) => `<blockquote>${em('nomi')} <b>${esc(t.name)}</b>\n${em('qism')} ${ep.season}-fasl, ${ep.number}-qism${v.px ? `\nSifat: <b>${v.px}p</b>` : ''}</blockquote>`;

// Sifat tugmasi: shu xabardagi video almashadi, tanlov keyingi medialar uchun eslab qolinadi
export async function switchQuality(chatId, msgId, userId, kind, id, q) {
  if (![0, 1, 2, 3].includes(q)) return null;
  const x = kind === 'e' ? await episode(id) : { t: await getTitle(id), ep: null };
  if (!x?.t || await closedFor(userId, x.t)) return send(chatId, 'Bu media topilmadi yoki oʻchirilgan.');
  const { t, ep } = x;
  const list = await variants(t.id, ep?.id, ep || t);
  if (q) await remember(userId, q);
  const v = list.find((y) => y.q === q) || await choose(userId, list);
  const view = { kb: ep ? await episodeKb(ep, t, userId, null, { list, v }) : await cardKb(userId, t, list, v) };
  try {
    const sent = await editMedia(chatId, msgId, v, ep ? epCaption(t, ep, v) : metaCard(t), view, ep?.cover || t.cover || t.poster);
    if (sent) await watchOpen(userId, t.id, ep?.id ?? null, sent);
    return true;
  } catch (e) {
    if (isGone(e)) throw e;
    return ep ? openEpisode(chatId, userId, ep.id) : openTitle(chatId, userId, t.id); // juda eski xabar: yangisi keladi
  }
}

// Qism har doim yangi xabar boʻlib keladi, avvalgilari chatda qoladi
export async function openEpisode(chatId, userId, epId) {
  const x = await episode(epId);
  if (!x || await closedFor(userId, x.t)) return send(chatId, 'Bu qism topilmadi yoki oʻchirilgan.');
  const { ep, t } = x;
  const list = await variants(t.id, ep.id, ep);
  const v = await choose(userId, list);
  const sent = await sendMedia(chatId, v, epCaption(t, ep, v), { kb: await episodeKb(ep, t, userId, null, { list, v }) }, await storageId(), ep.cover || t.cover || t.poster);
  await logView(userId, t.id);
  await learn(t, ep, v, sent);
  return watchOpen(userId, t.id, ep.id, sent);
}

export async function toggleFavorite(userId, titleId) {
  const args = { ':u': userId, ':t': titleId };
  const del = await db.run('DELETE FROM favorites WHERE user_id = :u AND title_id = :t', args);
  if (del.rowsAffected) return false;
  await db.run('INSERT INTO favorites (user_id, title_id, created_at) VALUES (:u, :t, :now) ON CONFLICT(user_id, title_id) DO NOTHING', { ...args, ':now': nowSec() });
  return true;
}
