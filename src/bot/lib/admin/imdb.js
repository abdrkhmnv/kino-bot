import { db, kv, secret } from 'sdk';
import { cut, esc, fmt, nowSec } from '../util.js';
import { send } from '../tg.js';
import { clearSession, setSession } from '../store.js';
import { imdbRating } from '../sources.js';
import { altList } from '../search.js';
import { BACK, CANCEL } from './panel.js';

// IMDb bahosi titles.imdb da: admin yozadi yoki OMDb kaliti (OMDB_KEY) boʻlsa oʻzi toʻladi. Admin yozgani almashtirilmaydi.
export const hasKey = () => !!secret('OMDB_KEY');
const NAMED = "original IS NOT NULL AND (status = 'done' OR ok = 1 OR sure >= 80)";

export async function fillOne(id) {
  if (!hasKey() || !(await kv.add(`imdb:try:${id}`, nowSec(), { ttl: 7 * 86400 }))) return;
  const t = await db.get(`SELECT t.multi * (1 - t.parts) AS multi, t.year, t.imdb, t.type, a.original, a.year AS y, a.source FROM titles t JOIN ai_items a ON a.title_id = t.id AND ${NAMED.replace(/(original|status|ok|sure)(?= )/g, 'a.$1')} WHERE t.id = :t`, { ':t': id });
  if (!t || t.imdb) return;
  try {
    const r = await imdbRating({ original: t.original, year: t.y || Number(t.year) || null, film: !t.multi, kind: t.type, source: t.source }, secret('OMDB_KEY'));
    if (r) await db.run('UPDATE titles SET imdb = :r WHERE id = :t AND imdb IS NULL', { ':r': r, ':t': id });
  } catch (e) {
    await kv.set(`imdb:try:${id}`, nowSec(), { ttl: 3600 }); // vaqtinchalik xato: bir soatdan keyin qayta
    console.error('imdb', String(e?.message || e));
  }
}
// Watchdog: har 5 daqiqada 5 tadan
export async function fillImdb() {
  if (!hasKey()) return;
  const rows = await db.all(`SELECT t.id FROM titles t WHERE t.imdb IS NULL AND EXISTS (SELECT 1 FROM ai_items WHERE title_id = t.id AND ${NAMED})
    AND NOT EXISTS (SELECT 1 FROM kv WHERE key = 'k:imdb:try:' || t.id AND (expires_at IS NULL OR expires_at > :now)) ORDER BY t.id LIMIT 5`, { ':now': nowSec() });
  for (const r of rows) await fillOne(r.id);
}

// ---------- Hammasini bitta xabarda yozish ----------
export async function askImdb(chatId, userId) {
  const rows = await db.all('SELECT id, name, alt FROM titles WHERE imdb IS NULL ORDER BY name COLLATE NOCASE LIMIT 45');
  if (!rows.length) return send(chatId, 'Hamma mediada IMDb bahosi bor ✅', { kb: [BACK] });
  await setSession(userId, 'imdb');
  await send(chatId, '⭐ <b>IMDb baholari</b>\n\nRoʻyxatni nusxalang, <b>=</b> dan keyin bahosini yozib, bitta xabarda yuboring. Bilmaganlaringizni boʻsh qoldiring.\n\nMasalan: <code>12. Pingvin / The Penguin = 8.5</code>');
  return send(chatId, `<pre>${rows.map((r) => `${r.id}. ${esc(cut(r.name, 35))}${altList(r.alt)[0] ? ` / ${esc(cut(altList(r.alt)[0], 35))}` : ''} = `).join('\n')}</pre>`, { kb: [CANCEL] });
}
export async function gotImdb(chatId, userId, text) {
  const got = []; const bad = [];
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\.\s.*=\s*(\S.*?)\s*$/.exec(line);
    if (!m) continue;
    const v = Number(m[2].replace(',', '.').replace(/\s*\/\s*10$/, ''));
    if (v >= 1 && v <= 10) got.push([Number(m[1]), String(Math.round(v * 10) / 10)]); else bad.push(line.trim());
  }
  if (!got.length) return send(chatId, `Har qator <code>12. Nomi = 8.5</code> koʻrinishida boʻlsin.${bad.length ? `\n\n❌ ${esc(cut(bad.join('; '), 300))}` : ''}`, { kb: [CANCEL] });
  await clearSession(userId);
  await db.batch(got.map(([i, v]) => ['UPDATE titles SET imdb = :v WHERE id = :i', { ':v': v, ':i': i }]));
  return send(chatId, `${fmt(got.length)} ta IMDb bahosi saqlandi ✅${bad.length ? `\n\n❌ Tushunmadim: ${esc(cut(bad.join('; '), 500))}` : ''}`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
}
