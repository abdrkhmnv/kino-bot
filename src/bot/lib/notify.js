import { db, kv, tasks } from 'sdk';
import { TZ_OFFSET_SEC } from './config.js';
import { cut, esc, norm, nowSec } from './util.js';
import { em, isGone, send } from './tg.js';
import { setBlocked } from './store.js';
import { isClosed } from './closed.js';
import { matches } from './search.js';
import { ranges } from './admin/media.js';

// Foydalanuvchini qaytaradigan ikki xabar: saqlagan serialiga yangi qism va soʻragan mediasi qoʻshilgani
const BATCH = 20; // Cloudflare bepul rejasi: bitta chaqiruvga 50 ta tashqi soʻrov
const WAIT = 600; // qismlar birin-ketin yuklanadi: 10 daqiqada yigʻilib, bitta xabar boʻlib boradi
const quiet = () => { const h = Math.floor(((nowSec() + TZ_OFFSET_SEC) % 86400) / 3600); return h < 8 || h >= 23 ? { disable_notification: true } : {}; };

async function deliver(user, html, kb) {
  try { await send(user, html, { kb, extra: quiet() }); return true; } catch (e) {
    if (isGone(e)) await setBlocked(user, true); else console.warn('xabar', user, e?.description || String(e));
    return false;
  }
}

// ---------- Saqlangan serialga yangi qism ----------
export async function noteNew(titleId, season, nums) {
  if (!nums.length) return;
  const key = `epnews:${titleId}`;
  const old = await kv.get(key);
  const all = old || {};
  all[season] = [...new Set([...(all[season] || []), ...nums])];
  await kv.set(key, all, { ttl: 86400 });
  if (!old) await tasks.enqueue('notify', { news: titleId }, { delay: WAIT });
}
export async function runNews({ news, after = 0, text = null, ep = null }) {
  if (!text) {
    const got = await kv.get(`epnews:${news}`);
    await kv.delete(`epnews:${news}`);
    const t = await db.get('SELECT name, parts FROM titles WHERE id = :i AND pending = 0', { ':i': news });
    if (!got || !t || await isClosed()) return;
    // Notoʻgʻri yuklanib, oʻchirib tashlangan boʻlishi mumkin
    const rows = (await db.all('SELECT id, season, number FROM episodes WHERE title_id = :t ORDER BY season, number', { ':t': news })).filter((e) => got[e.season]?.includes(e.number));
    if (!rows.length) return;
    const by = new Map();
    for (const r of rows) by.set(r.season, [...(by.get(r.season) || []), r.number]);
    ep = rows[0].id;
    text = `${em('yangi')} <b>${esc(t.name)}</b>\n\n${[...by].slice(0, 10).map(([s, n]) => `${t.parts ? '' : `${s}-fasl: `}${ranges(n)}-qism${n.length > 1 ? 'lar' : ''} qoʻshildi.`).join('\n')}`;
  }
  const users = await db.all(`SELECT f.user_id AS id FROM favorites f JOIN users u ON u.tg_id = f.user_id WHERE f.title_id = :t AND f.user_id > :a AND u.mute = 0 AND u.bot_blocked = 0
    AND (u.ban_until IS NULL OR u.ban_until BETWEEN 0 AND :now) ORDER BY f.user_id LIMIT ${BATCH}`, { ':t': news, ':a': after, ':now': nowSec() });
  await Promise.all(users.map((u) => deliver(u.id, text, [[{ s: 'fasl', t: 'Koʻrish', d: `e:${ep}` }], [{ t: '🔕 Bunday xabar kelmasin', d: 'q:mute:n' }]])));
  if (users.length === BATCH) await tasks.enqueue('notify', { news, after: users.at(-1).id, text, ep }, { delay: 2 });
}

// ---------- Soʻrov bajarildi ----------
// Soʻrov qoldirilganda bu nom botda yoʻq edi: endi nomi yoki boshqa nomi mos kelsa, media qoʻshilgan
export async function answerRequests() {
  const rq = await db.all('SELECT id, user_id, text, norm FROM requests ORDER BY id LIMIT 300');
  if (!rq.length || await isClosed()) return;
  const titles = await db.all('SELECT id, name, search, alt, year, type, views FROM titles t WHERE pending = 0 AND (multi = 0 OR EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id))');
  let n = 0;
  for (const r of rq) {
    const q = norm(r.text);
    const hit = q.length < 2 ? null : matches(titles, q).find((x) => x.rank === 3 || (x.rank === 2 && q.length >= 5));
    if (!hit) continue;
    await db.run('DELETE FROM requests WHERE id = :i', { ':i': r.id }); // avval oʻchadi: ikki marta bormaydi
    await deliver(r.user_id, `${em('yangi')} Soʻraganingiz qoʻshildi: <b>${esc(cut(hit.name, 100))}</b>`, [[{ s: 'fasl', t: 'Koʻrish', d: `t:${hit.id}:k` }]]);
    if (++n >= BATCH) { await tasks.enqueue('notify', { ok: true }, { delay: 3 }); return; }
  }
}
