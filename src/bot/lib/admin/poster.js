import { api, db, kv, secret, tasks } from 'sdk';
import { cut, esc, fmt, norm, nowSec } from '../util.js';
import { edit, send, sendPhoto } from '../tg.js';
import { findImdb, imdbId, showInfo } from '../sources.js';
import { findOriginal, isQuota, tomorrow } from './ai.js';
import { photoOf } from './ready.js';
import { HUB } from './panel.js';

// Tik posterlar: keng (16:9) yoki kvadrat afisha oʻsha film yoki serialning rasmiy tik posteriga almashtiriladi.
// Asl nomi, yili va turi aniq mos kelsa, oʻzi almashadi. Shubha boʻlsa, admin tasdiqlaydi: boshqa filmning posteri qoʻyilmasin.
// Eski afisha poster_fix.old da qoladi va bitta tugma bilan qaytariladi.
const isTall = (d) => d.h >= d.w * 1.2;

// JPEG sarlavhasidan rasm oʻlchami (Telegram rasmlari doim JPEG)
export function jpegSize(b) {
  if (b?.[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b[i + 5] * 256 + b[i + 6], w: b[i + 7] * 256 + b[i + 8] };
    i += 2 + b[i + 2] * 256 + b[i + 3];
  }
  return null;
}

const ASKED = "(a.status = 'done' OR a.ok = 1 OR a.sure >= 80)";
const Q = `CASE WHEN a.original IS NOT NULL AND ${ASKED} THEN a.original || '|' || coalesce(a.year, t.year, '') ELSE '' END`;
const FROM = 'FROM titles t LEFT JOIN ai_items a ON a.title_id = t.id LEFT JOIN poster_fix f ON f.title_id = t.id';
const COLS = `t.id, t.name, t.type, t.multi, t.poster, t.year, CASE WHEN ${ASKED} THEN a.original END AS original, a.year AS y, ${Q} AS q, f.st, f.seen, f.tries`;
// Tekshirilmagan, afishasi almashgan, asl nomi keyin aniqlangan yoki xatodan keyin vaqti kelganlar
const TODO = `t.poster IS NOT NULL AND (f.title_id IS NULL OR f.seen IS NOT t.poster OR (f.st = 'none' AND f.q IS NOT ${Q}) OR (f.st = 'err' AND f.at <= :now))`;

const mark = (id, seen, st, x = {}) => [`INSERT INTO poster_fix (title_id, seen, st, q, old, new, found, tries, at) VALUES (:t, :s, :st, :q, :o, :n, :f, :tr, :at)
  ON CONFLICT(title_id) DO UPDATE SET seen = :s, st = :st, q = :q, old = :o, new = :n, found = :f, tries = :tr, at = :at`,
{ ':t': id, ':s': seen, ':st': st, ':q': x.q ?? null, ':o': x.old ?? null, ':n': x.new ?? null, ':f': x.found ?? null, ':tr': x.tries ?? 0, ':at': x.at ?? nowSec() }];
const save = (...a) => db.batch([mark(...a)]);
// Admin oʻzi qoʻygan afisha keng boʻlsa ham almashtirilmaydi
export const keepPoster = (id, photo) => (photo ? save(id, photo, 'keep') : null);

// Afisha almashadi. Keng rasm videoning muqovasi boʻlib qoladi: 16:9 video oldida tik rasm yarashmaydi
const swap = (id, old, file) => ['UPDATE titles SET poster = :n, cover = coalesce(cover, :o) WHERE id = :i AND poster = :o', { ':n': file, ':o': old, ':i': id }];

// Topilgan yozuv aynan shu mediami
function exact(r, t, year) {
  const kind = /Animation/.test(r.Genre || '') === (t.type === 'mult' || t.type === 'anime');
  if (imdbId(t.original)) return kind;
  const y = Number(String(r.Year || '').slice(0, 4));
  return kind && norm(r.Title) === norm(t.original) && !!year && !!y && Math.abs(y - year) <= 1;
}

async function check(t) {
  const size = jpegSize(await api.getFileContent(t.poster));
  if (size && isTall(size)) return save(t.id, t.poster, 'ok');
  const key = secret('OMDB_KEY');
  const original = t.original || await findOriginal(t.name); // asl nomi tasdiqlanmagan boʻlsa, AI topadi va admin tekshiradi
  const year = (t.original && t.y) || Number(t.year) || null;
  const r = original ? await findImdb({ original, year, film: !t.multi }, key) : null;
  const none = () => save(t.id, t.poster, 'none', { q: t.q });
  if (!r) return none();
  const urls = [/^https:/.test(r.Poster || '') && r.Poster];
  let file = null;
  for (let n = 0; n < 2 && !file; n++) {
    if (n && t.multi) urls.push((await showInfo({ original: r.imdbID }))?.image); // OMDb da boʻlmasa, TVmaze dan
    const p = urls[n] && await photoOf(urls[n]);
    if (p && isTall(p)) file = p.id;
  }
  if (!file) return none();
  const x = { q: t.q, old: t.poster, new: file, found: cut(`${r.Title} (${r.Year})`, 120) };
  if (!size || !t.original || !exact(r, t, year)) return save(t.id, t.poster, 'ask', x);
  return db.batch([swap(t.id, t.poster, file), mark(t.id, file, 'done', x)]);
}

// Yangi media tasdiqlashdan oldin (autopost.prepare) va fonda bittadan
async function one(t) {
  try { await check(t); } catch (e) {
    const quota = isQuota(e);
    const tries = (t.st === 'err' && t.seen === t.poster ? t.tries : 0) + (quota ? 0 : 1);
    console.error('tik poster', t.id, String(e?.description || e?.message || e));
    await save(t.id, t.poster, tries >= 5 ? 'none' : 'err', { q: t.q, tries, at: quota ? tomorrow() : nowSec() + 3600 });
  }
}
export async function fixPoster(id) {
  if (!secret('OMDB_KEY')) return;
  const t = await db.get(`SELECT ${COLS} ${FROM} WHERE t.id = :i AND ${TODO}`, { ':i': id, ':now': nowSec() });
  if (t) await one(t);
}
const next = () => db.get(`SELECT ${COLS} ${FROM} WHERE t.pending = 0 AND ${TODO} ORDER BY t.id LIMIT 1`, { ':now': nowSec() });
export async function runPosters() {
  const t = secret('OMDB_KEY') && await next();
  if (!t) { await kv.delete('poster:alive'); return; }
  await kv.set('poster:alive', 1, { ttl: 280 });
  await one(t);
  await tasks.enqueue('poster', {}, { delay: 3 });
}
// Watchdog: yangi yoki almashgan afishalar
export async function resumePosters() {
  if (!secret('OMDB_KEY') || !(await next()) || !(await kv.add('poster:alive', 1, { ttl: 280 }))) return;
  await tasks.enqueue('poster', {});
}

// ---------- Oyna ----------
const SIZE = 10;
const ICON = { ask: '❓', none: '⚠️', done: '✅' };
const LIVE = "f.st IN ('ask', 'none', 'done') AND f.seen = t.poster";
export async function showPosters(chatId, page = 1, msgId = null) {
  const rows = await db.all(`SELECT t.id, t.name, t.year, f.st ${FROM} WHERE ${LIVE} ORDER BY CASE f.st WHEN 'ask' THEN 0 WHEN 'none' THEN 1 ELSE 2 END, t.name COLLATE NOCASE, t.id`);
  const left = (await db.get(`SELECT count(*) AS n ${FROM} WHERE t.pending = 0 AND ${TODO}`, { ':now': nowSec() })).n;
  const n = (st) => rows.filter((r) => r.st === st).length;
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const p = Math.min(Math.max(1, page || 1), pages);
  const text = `🖼 <b>Tik posterlar</b>\n\nKeng (16:9) afishalar oʻsha film yoki serialning rasmiy tik posteriga almashtiriladi.\n\n✅ almashtirildi: <b>${fmt(n('done'))}</b>\n${n('ask') ? `❓ tasdiqingiz kerak: <b>${fmt(n('ask'))}</b>\n` : ''}${n('none') ? `⚠️ topilmadi: <b>${fmt(n('none'))}</b>\n` : ''}${left ? `⏳ tekshirilmoqda: <b>${fmt(left)}</b>\n` : ''}${rows.length ? '\nKoʻrish uchun ustiga bosing.' : ''}`;
  const kb = [
    ...rows.slice((p - 1) * SIZE, p * SIZE).map((r) => [{ t: `${ICON[r.st]} ${cut(r.name, 40)}${r.year ? ` (${r.year})` : ''}`, d: `a:tpc:${r.id}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:tp:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:tp:${p < pages ? p + 1 : 1}` }] : [], HUB.y,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
const row = (id, st) => db.get(`SELECT t.id, t.name, t.poster, f.* ${FROM} WHERE t.id = :i AND ${LIVE}${st ? ` AND f.st = '${st}'` : ''}`, { ':i': id });
export async function showPosterCard(chatId, id) {
  const r = await row(id);
  if (!r) return null;
  const own = { t: '🖼 Oʻzim rasm yuboraman', d: `a:mp:${id}` };
  const back = [{ t: '⬅️ Tik posterlar', d: 'a:tp:1' }];
  const found = r.found ? `\nTopilgani: ${esc(r.found)}` : '';
  if (r.st === 'ask') return sendPhoto(chatId, r.new, `❓ <b>${esc(r.name)}</b>${found}\n\nShu poster toʻgʻrimi?`, { kb: [[{ t: '✅ Ha, qoʻyish', d: `a:tpy:${id}`, style: 'success' }, { t: '❌ Yoʻq', d: `a:tpn:${id}` }], back] });
  if (r.st === 'done') return sendPhoto(chatId, r.poster, `✅ <b>${esc(r.name)}</b>${found}`, { kb: [[{ t: '↩️ Eskisini qaytarish', d: `a:tpu:${id}` }], [own], back] });
  return sendPhoto(chatId, r.poster, `⚠️ <b>${esc(r.name)}</b>\n\nTik posteri topilmadi. Rasmini oʻzingiz yuboring yoki asl nomini yozing.`, { kb: [[own], [{ t: '🔄 Asl nomi yoki IMDb havolasi', d: `a:ain:${id}` }], back] });
}
export async function acceptPoster(id) {
  const r = await row(id, 'ask');
  if (r) await db.batch([swap(id, r.poster, r.new), mark(id, r.new, 'done', r)]);
  return !!r;
}
export async function rejectPoster(id) {
  const r = await row(id, 'ask');
  if (r) await keepPoster(id, r.poster);
  return !!r;
}
export async function undoPoster(id) {
  const r = await row(id, 'done');
  if (r) await db.batch([['UPDATE titles SET poster = :o, cover = CASE WHEN multi = 1 AND cover = :o THEN NULL ELSE cover END WHERE id = :i AND poster = :n', { ':o': r.old, ':n': r.new, ':i': id }], mark(id, r.old, 'keep')]);
  return !!r;
}
