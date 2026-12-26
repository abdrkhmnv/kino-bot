import { db, kv, tasks } from 'sdk';
import { cut, esc, norm, nowSec } from '../util.js';
import { ask as askIn, send } from '../tg.js';
import { clearSession, setSession } from '../store.js';
import { otherNames } from '../sources.js';
import { altList } from '../search.js';
import { CANCEL } from './panel.js';
import { askJson, findOriginal, isQuota, tomorrow } from './ai.js';

// Boshqa nomlar: Vikidata (inglizcha, ruscha, asl) va AI (oʻzbekcha tarjima variantlari). Fonda, bir chaqiruvda bitta media.
const VARIANTS = `You help Uzbek viewers find a TV series or film by any name. Given its known names, list how Uzbek viewers may type it in Latin script: literal Uzbek translations of the original, English and Russian titles, and the phonetic Uzbek spelling of the original title.
Answer ONLY a JSON array of at most 6 short strings. Only names of this very title, no explanations, no years, no season numbers.
Example: known names "Kalmar oʻyini; Squid Game; Игра в кальмара" -> ["Skvid geym", "Kalmar oʻyinlari", "Igra v kalmara"]`;

const MAX = 14;
// Takror, boʻsh, juda uzun va lotin/kirillda boʻlmagan nomlar tashlanadi. taken: boshqa medialarning asosiy nomlari
export function tidy(names, main, taken = new Set()) {
  const seen = new Set([norm(main)]); const out = [];
  for (const raw of names) {
    const n = cut(String(raw ?? '').replace(/[|<>]/g, ' ').replace(/\s*\((?:[^)]*\b(?:series|film|anime|serial|сериал|фильм|аниме|manga|season)\b[^)]*|\d{4})\)\s*$/i, '').replace(/\s+/g, ' ').trim(), 80);
    const k = norm(n);
    if (k.length < 2 || !/^[\p{Script=Latin}\p{Script=Cyrillic}\p{N}\p{P}\p{S}\s\p{M}ʻʼ]+$/u.test(n) || !/\p{L}/u.test(n) || seen.has(k) || taken.has(k)) continue;
    seen.add(k); out.push(n);
    if (out.length === MAX) break;
  }
  return out;
}

export async function runAlt() {
  const now = nowSec();
  if ((await kv.get('alt:pause') || 0) > now) return;
  const t = await db.get(`SELECT t.id, t.name, t.type, t.multi * (1 - t.parts) AS multi, t.year, a.original, a.source, a.kind, a.year AS y, a.ok, a.status AS st, a.sure
    FROM titles t LEFT JOIN ai_items a ON a.title_id = t.id WHERE t.alt IS NULL ORDER BY t.id LIMIT 1`);
  if (!t) { await kv.delete('alt:live'); return; }
  await kv.set('alt:live', now + 600);
  const key = `alt:try:${t.id}`;
  const tries = (await kv.get(key) || 0) + 1;
  await kv.set(key, tries, { ttl: 86400 });
  let names = [];
  try {
    if (tries <= 3) {
      const trusted = t.original && (t.st === 'done' || t.ok || t.sure >= 80);
      const original = trusted ? t.original : await findOriginal(t.name);
      if (original) {
        const known = await otherNames({ original, year: t.y || Number(t.year) || null, kind: t.kind || t.type, film: !t.multi, source: trusted ? t.source : null });
        const base = [...(/^tt\d+$/.test(original) || /imdb\.com/.test(original) ? [] : [original]), ...known];
        names = [...base, ...(base.length ? await askJson(VARIANTS, `known names: "${[t.name, ...base.slice(0, 5)].join('; ')}"`) : [])];
      }
    }
  } catch (e) {
    if (isQuota(e)) { await kv.set(key, tries - 1, { ttl: 86400 }); await kv.set('alt:pause', tomorrow()); return; }
    console.error('boshqa nomlar', String(e?.message || e));
    await tasks.enqueue('altRun', {}, { delay: 60 });
    return;
  }
  const taken = new Set((await db.all('SELECT search FROM titles WHERE id <> :i', { ':i': t.id })).map((r) => r.search));
  await db.run('UPDATE titles SET alt = :a WHERE id = :i AND alt IS NULL', { ':a': tidy(names, t.name, taken).join(' | '), ':i': t.id });
  await tasks.enqueue('altRun', {}, { delay: 2 });
}

// Watchdog: yangi qoʻshilgan yoki uzilib qolganlari
export async function resumeAlt() {
  const now = nowSec();
  if (!(await db.get('SELECT id FROM titles WHERE alt IS NULL LIMIT 1')) || (await kv.get('alt:pause') || 0) > now || (await kv.get('alt:live') || 0) > now) return;
  await kv.set('alt:live', now + 600);
  await tasks.enqueue('altRun', {});
}
// Asl nomi almashdi: avtomatik topilganlari yangilanadi, admin yozgani qoladi
export const resetAlt = (ids) => db.run('UPDATE titles SET alt = NULL WHERE alt_by = 0 AND id IN (SELECT value FROM json_each(:j))', { ':j': JSON.stringify(ids) });

// ---------- Boshqarish: qoʻlda ----------
export async function askAlt(chatId, userId, id, msgId = null) {
  const t = await db.get('SELECT name, alt FROM titles WHERE id = :i', { ':i': id });
  if (!t) return null;
  await setSession(userId, 'alt', { id });
  await askIn(chatId, msgId, `🔎 <b>${esc(t.name)}</b>: boshqa nomlari\n\nShu nomlar bilan qidirilsa ham topiladi. Hammasini har qatorda bittadan yozib yuboring. Tozalash uchun <code>-</code> yuboring.${t.alt ? `\n\nHozirgilari (nusxalab tahrirlang):\n<pre>${esc(altList(t.alt).join('\n'))}</pre>` : ''}`, { kb: [CANCEL] });
  return true;
}
export async function gotAlt(userId, id, text) {
  await clearSession(userId);
  const t = await db.get('SELECT name FROM titles WHERE id = :i', { ':i': id });
  if (!t) return;
  const alt = text.trim() === '-' ? [] : tidy(text.split(/\n|\|/), t.name);
  await db.run('UPDATE titles SET alt = :a, alt_by = 1 WHERE id = :i', { ':a': alt.join(' | '), ':i': id });
}
