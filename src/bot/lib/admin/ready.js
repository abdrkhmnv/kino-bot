import { api, db, kv, secret, tasks } from 'sdk';
import { OWNER_ID, TYPES } from '../config.js';
import { cut, esc, fmt, norm, nowSec } from '../util.js';
import { edit, editPhoto, em, remove, send, sendPhoto } from '../tg.js';
import { clearSession, getSetting, setSession, storageId } from '../store.js';
import { postText } from '../post.js';
import { fuzzy } from '../search.js';
import { findImdb, lookup, omdbFind } from '../sources.js';
import { countryUz, genreUz, isQuota, tomorrow, writeDescr } from './ai.js';
import { CANCEL, HUB } from './panel.js';

// Tayyor postlar: media yuklanishidan oldin nomi, afishasi, tavsifi va bahosi yigʻib qoʻyiladi.
// Fonda bittadan toʻldiriladi (runReady), yuklashda nomi mos kelsa taklif qilinadi (matchReady).
const NAMES = { kino: 'Kinolar', mult: 'Multfilmlar' };

// ---------- Afisha ----------
// Havoladagi rasm bir marta (zaxira kanal yoki egasining chati orqali) yuborilib, Telegram faylga aylantiriladi
export async function photoOf(url) {
  const chat = (await storageId()) || OWNER_ID;
  for (const u of [...new Set([url.replace(/_V1_.*(?=\.jpg$)/, '_V1_SX1000'), url])]) {
    try {
      const m = await api.sendPhoto({ chat_id: chat, photo: u, disable_notification: true });
      await remove(chat, m.message_id);
      const p = m.photo?.at(-1);
      return p ? { id: p.file_id, w: p.width, h: p.height } : null;
    } catch (e) { if (e?.code !== 400) throw e; } // katta oʻlchami boʻlmasa, borini olamiz
  }
  return null;
}
export const photoId = async (url) => (await photoOf(url))?.id || null;
// Yangi media uchun: asl nomi aniqlangan boʻlsa, afishasi oʻzi topiladi
export async function autoPoster(t) {
  const key = secret('OMDB_KEY');
  if (t.poster || !key || !(await kv.add(`poster:try:${t.id}`, 1, { ttl: 86400 }))) return;
  const a = await db.get("SELECT original, year FROM ai_items WHERE title_id = :t AND original IS NOT NULL AND (status = 'done' OR ok = 1 OR sure >= 80)", { ':t': t.id });
  const r = a && await findImdb({ original: a.original, year: a.year || Number(t.year) || null, film: !t.multi }, key);
  const file = /^https:/.test(r?.Poster || '') && await photoId(r.Poster);
  if (file) await db.run('UPDATE titles SET poster = :p WHERE id = :i AND poster IS NULL', { ':p': file, ':i': t.id });
}

// ---------- Fonda toʻldirish ----------
async function step(r) {
  if (r.st === 0) {
    const key = secret('OMDB_KEY');
    const x = key ? await omdbFind(r.imdb_id ? { id: r.imdb_id } : { original: r.orig, year: r.year, film: true, animation: r.type === 'mult' }, key) : null;
    const file = !r.poster && x?.poster ? await photoId(x.poster) : null;
    if (!x && r.tries < 2) throw new Error('topilmadi');
    await db.run('UPDATE ready SET imdb = coalesce(:r, imdb), imdb_id = coalesce(:i, imdb_id), genre = coalesce(genre, :g), country = coalesce(country, :c), poster = coalesce(poster, :p), st = CASE WHEN descr IS NULL THEN 1 ELSE 2 END, tries = 0, at = 0 WHERE id = :id', {
      ':r': x?.rating || null, ':i': x?.id || null, ':g': genreUz(x?.genres) || null, ':c': countryUz(x?.country), ':p': file, ':id': r.id });
    return;
  }
  const film = { year: r.year, film: true, kind: null };
  const src = (r.imdb_id && await lookup({ ...film, original: r.imdb_id }, secret('OMDB_KEY'))) || await lookup({ ...film, original: r.orig }, secret('OMDB_KEY'));
  const plot = r.imdb_id && secret('OMDB_KEY') ? (await omdbFind({ id: r.imdb_id }, secret('OMDB_KEY')))?.plot : null;
  const text = [plot, src?.text].filter(Boolean).join('\n\n');
  const d = text ? await writeDescr({ film: true, name: r.name, original: r.orig, text }) : null;
  if (!d && r.tries < 2) throw new Error('tavsif yozilmadi');
  await db.run('UPDATE ready SET descr = coalesce(descr, :d), st = 2, at = 0 WHERE id = :id', { ':d': d, ':id': r.id });
}
const PAUSED = async () => (await kv.get('ready:pause') || 0) > nowSec() || ((await getSetting('ai_pause')) || 0) > nowSec();
export async function runReady() {
  const now = nowSec();
  // Avval hammasining afishasi, keyin tavsiflar. AI limiti tugagan boʻlsa, faqat afishalar davom etadi
  const r = await db.get(`SELECT * FROM ready WHERE st < ${await PAUSED() ? 1 : 2} AND at <= :now ORDER BY st, tries, id LIMIT 1`, { ':now': now });
  if (!r) return;
  await kv.set('ready:alive', 1, { ttl: 280 });
  const own = await db.run('UPDATE ready SET at = :u, tries = tries + 1 WHERE id = :i AND at <= :now', { ':u': now + 300, ':i': r.id, ':now': now });
  if (own.rowsAffected) {
    try { await step(r); } catch (e) {
      if (isQuota(e)) { await kv.set('ready:pause', tomorrow()); await db.run('UPDATE ready SET tries = :n, at = 0 WHERE id = :i', { ':n': r.tries, ':i': r.id }); }
      else { console.error('tayyor post', r.id, String(e?.description || e?.message || e)); if (/HTTP 401|429/.test(String(e?.message))) { await db.run('UPDATE ready SET tries = :n, at = :u WHERE st = 0', { ':n': r.tries, ':u': now + 3600 }); return; } }
    }
  }
  await tasks.enqueue('autopost', { ready: true }, { delay: 2 });
}
export async function resumeReady() {
  if (await kv.get('ready:alive')) return;
  if (await db.get(`SELECT 1 AS x FROM ready WHERE st < ${await PAUSED() ? 1 : 2} AND at <= :now LIMIT 1`, { ':now': nowSec() })) await tasks.enqueue('autopost', { ready: true });
}

// ---------- Yuklashda ----------
export async function matchReady(text) {
  const rows = (await db.all('SELECT id, type, orig, okey, year, name, search, poster FROM ready WHERE title_id IS NULL')).map((r) => ({ ...r, alt: r.orig, views: 0 }));
  const bare = norm(text.replace(/\(?\b(?:19|20)\d\d\b\)?\s*$/, '')) || norm(text);
  const hit = rows.filter((r) => [r.search, r.okey].some((k) => k === norm(text) || k === bare));
  return (hit.length ? hit : fuzzy(rows, text)).slice(0, 3);
}
export async function offerReady(chatId, list) {
  const no = [{ t: '❌ Yoʻq, boshqa media', d: 'a:rdno' }];
  if (list.length > 1) return send(chatId, '🗃 <b>Tayyor posti bor.</b> Qaysi biri?', { kb: [...list.map((r) => [{ t: cut(`${r.name} (${r.year})`, 55), d: `a:rdy:${r.id}` }]), no] });
  const [r] = list;
  const text = `🗃 <b>Tayyor posti bor:</b>\n${em(TYPES[r.type].slot)} <b>${esc(r.name)}</b>\n${esc(r.orig)}, ${r.year}\n\nShumi?`;
  const view = { kb: [[{ t: '✅ Ha, shu', d: `a:rdy:${r.id}`, style: 'success' }], no] };
  return r.poster ? sendPhoto(chatId, r.poster, text, view) : send(chatId, text, view);
}
export const getReady = (id) => db.get('SELECT * FROM ready WHERE id = :i', { ':i': id });
const COPY = `UPDATE titles SET descr = coalesce(titles.descr, r.descr), genre = coalesce(titles.genre, r.genre), country = coalesce(titles.country, r.country), year = coalesce(titles.year, r.year), imdb = coalesce(titles.imdb, r.imdb)`;
export async function useReady(r, titleId) {
  await db.batch([
    [`${COPY}, poster = coalesce(r.poster, titles.poster) FROM (SELECT descr, genre, country, CAST(year AS TEXT) AS year, imdb, poster FROM ready WHERE id = :r) AS r WHERE titles.id = :t`, { ':r': r.id, ':t': titleId }],
    ['UPDATE ready SET title_id = :t WHERE id = :r', { ':r': r.id, ':t': titleId }],
    // Asl nomi aniq: IMDb bahosi va boshqa nomlari shundan topiladi
    ["INSERT INTO ai_items (title_id, status, original, year, sure, updated_at) VALUES (:t, 'done', :o, :y, 100, :now) ON CONFLICT(title_id) DO UPDATE SET status = 'done', original = :o, year = :y, sure = 100", { ':t': titleId, ':o': r.orig, ':y': r.year, ':now': nowSec() }],
  ]);
}
// Yuklanganda hali toʻlmagan boʻlsa, navbatsiz toʻldiriladi
export async function finishReady(titleId) {
  for (let n = 0; n < 2; n++) {
    const r = await db.get('SELECT * FROM ready WHERE title_id = :t AND st < 2', { ':t': titleId });
    if (!r) break;
    try { await step({ ...r, tries: 9 }); } catch (e) { console.error('tayyor post', String(e?.message || e)); break; }
  }
  await db.run(`${COPY}, poster = coalesce(titles.poster, r.poster) FROM (SELECT descr, genre, country, CAST(year AS TEXT) AS year, imdb, poster FROM ready WHERE title_id = :t) AS r WHERE titles.id = :t`, { ':t': titleId });
}

// ---------- Boʻlim ----------
const lacks = (r) => [...(r.poster ? [] : ['afisha']), ...(r.descr ? [] : ['tavsif'])];
const mark = (r) => (r.title_id ? '✅' : !lacks(r).length ? '🟢' : r.st < 2 ? '⏳' : '⚠️');
const SIZE = 10;
export async function showReady(chatId, type = 'kino', page = 1, msgId = null) {
  if (!Object.hasOwn(NAMES, type)) type = 'kino';
  const all = await db.all('SELECT id, type, name, year, st, title_id, poster IS NOT NULL AS poster, descr IS NOT NULL AS descr FROM ready ORDER BY title_id IS NOT NULL, year DESC, id');
  const rows = all.filter((r) => r.type === type);
  const n = (m) => rows.filter((r) => mark(r) === m).length;
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const p = Math.min(Math.max(1, page || 1), pages);
  const text = `🗃 <b>Tayyor postlar: ${NAMES[type]}, ${fmt(rows.length)} ta</b>\n\n🟢 post tayyor, video kutilmoqda: <b>${fmt(n('🟢'))}</b>\n✅ botga yuklangan: <b>${fmt(n('✅'))}</b>\n${n('⏳') ? `⏳ tayyorlanmoqda: <b>${fmt(n('⏳'))}</b>\n` : ''}${n('⚠️') ? `⚠️ afishasi yoki tavsifi yoʻq: <b>${fmt(n('⚠️'))}</b>\n` : ''}\nVideoni botga tashlab, nomini yozsangiz, tayyor posti oʻzi topiladi. Postni koʻrish uchun ustiga bosing.`;
  const kb = [
    Object.entries(NAMES).map(([k, t]) => ({ s: TYPES[k].slot, t: `${k === type ? '• ' : ''}${t} (${all.filter((r) => r.type === k).length})`, d: `a:rd:${k}:1` })),
    ...rows.slice((p - 1) * SIZE, p * SIZE).map((r) => [{ t: `${mark(r)} ${cut(r.name, 40)} (${r.year})`, d: `a:rdc:${r.id}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:rd:${type}:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:rd:${type}:${p < pages ? p + 1 : 1}` }] : [], HUB.y,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
// Aynan kanalga chiqadigan koʻrinishi
// msg: varaqlashda shu rasmli xabarning oʻzi almashadi
export async function showReadyCard(chatId, id, msg = null) {
  const r = await getReady(id);
  if (!r) return null;
  const text = await postText({ ...r, id: r.title_id, multi: 0, year: String(r.year) }, await getSetting('post') || { id: 0, title: 'CineGo' }, await getSetting('autopost'));
  const miss = lacks(r);
  const ids = (await db.all('SELECT id FROM ready WHERE type = :t ORDER BY title_id IS NOT NULL, year DESC, id', { ':t': r.type })).map((x) => x.id);
  const at = ids.indexOf(r.id); const go = (n) => `a:rdc:${ids[(n + ids.length) % ids.length]}`;
  const kb = [
    miss.length ? [{ t: `${r.st < 2 ? '⏳ Tayyorlanmoqda' : '⚠️ Yetishmaydi'}: ${miss.join(', ')}`, d: 'noop' }] : [],
    r.title_id ? [{ t: '⚙️ Boshqarish', d: `a:m:${r.title_id}` }]
      : [{ t: '✏️ Nomi', d: `a:rde:${id}:name` }, { t: '📖 Tavsif', d: `a:rde:${id}:descr` }, { t: '🖼 Afisha', d: `a:rde:${id}:poster` }],
    miss.length && r.st === 2 && !r.title_id ? [{ t: '🔄 Qayta qidirish', d: `a:rdr:${id}` }] : [],
    ids.length > 1 ? [{ t: '⬅️', d: go(at - 1) }, { t: `${at + 1} / ${ids.length}`, d: 'noop' }, { t: '➡️', d: go(at + 1) }] : [],
    [{ t: '⬅️ Tayyor postlar', d: `a:rd:${r.type}:${Math.floor(at / SIZE) + 1}` }],
  ];
  if (msg?.photo && r.poster) return editPhoto(chatId, msg.message_id, r.poster, text, { kb });
  if (msg?.photo) await remove(chatId, msg.message_id);
  return r.poster ? sendPhoto(chatId, r.poster, text, { kb }) : send(chatId, text, { kb });
}
const ASK = { name: 'Yangi nomini yozing.', descr: 'Tavsifni yozing (350 belgigacha).', poster: '🖼 Afisha rasmini yuboring. Tik (vertikal) rasm chiroyli chiqadi.' };
export async function askReady(chatId, userId, id, what) {
  if (!Object.hasOwn(ASK, what) || !(await getReady(id))) return null;
  await setSession(userId, 'rd', { card: id, what });
  return send(chatId, ASK[what], { kb: [CANCEL] });
}
export async function gotReady(chatId, userId, message, text, { card, what }) {
  const photo = message.photo?.at(-1)?.file_id;
  const v = what === 'poster' ? photo : cut(text.replace(/\s+/g, ' ').trim(), what === 'name' ? 120 : 350);
  if (!v || (what === 'name' && !norm(v))) return send(chatId, ASK[what], { kb: [CANCEL] });
  await clearSession(userId);
  await db.run(`UPDATE ready SET ${what} = :v${what === 'name' ? ', search = :s' : ''} WHERE id = :i`, { ':v': v, ':i': card, ...(what === 'name' ? { ':s': norm(v) } : {}) });
  return showReadyCard(chatId, card);
}
export async function retryReady(id) {
  const r = await db.run('UPDATE ready SET st = CASE WHEN poster IS NULL THEN 0 ELSE 1 END, tries = 0, at = 0 WHERE id = :i AND st = 2', { ':i': id });
  if (r.rowsAffected) await tasks.enqueue('autopost', { ready: true });
  return r.rowsAffected > 0;
}
