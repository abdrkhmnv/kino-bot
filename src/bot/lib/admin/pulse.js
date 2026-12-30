import { db, kv } from 'sdk';
import { OWNER_ID, TZ_OFFSET_SEC } from '../config.js';
import { esc, fmt, nowSec } from '../util.js';
import { send } from '../tg.js';
import { getSetting } from '../store.js';
import { weekTop } from '../catalog.js';
import { lackCopies } from './copy.js';

// Egasiga oʻzi keladigan xabarlar: bepul limit ogohlantirishi va haftalik hisobot
// Cloudflare bepul rejasining kunlik chegaralari. Qaysi biri birinchi tugasa, bot oʻsha kuni toʻxtaydi
const LIMITS = { req: ['Soʻrovlar', 100000], read: ['Bazadan oʻqish', 5000000], write: ['Bazaga yozish', 100000] };
const WARN = 75; // foiz
export async function usageToday() {
  const rows = await db.all('SELECT kind, n FROM usage WHERE day = :d', { ':d': Math.floor(nowSec() / 86400) }); // limit 05:00 da (UTC 00:00) yangilanadi
  return Object.entries(LIMITS).map(([kind, [name, max]]) => { const n = rows.find((r) => r.kind === kind)?.n || 0; return { name, max, n, pct: Math.round((n / max) * 100) }; });
}
export async function checkLimit() {
  const list = await usageToday();
  const top = Math.max(...list.map((x) => x.pct));
  if (top < WARN || !(await kv.add(`limit:warn:${Math.floor(nowSec() / 86400)}`, 1, { ttl: 90000 }))) return;
  await send(OWNER_ID, `⚠️ <b>Bepul limitning ${top} foizi ishlatildi</b>\n\n${list.map((x) => `${x.pct >= WARN ? '⚠️' : '▫️'} ${x.name}: <b>${x.pct}%</b> (${fmt(x.n)} / ${fmt(x.max)})`).join('\n')}\n\nBot va mini app birga hisoblangan, sonlar taxminiy. Bittasi 100% ga yetsa, ikkalasi ham ertalab 05:00 gacha ishlamay turadi.\n\nBu tez-tez takrorlansa, Cloudflare’ning pullik rejasiga oʻtish kerak boʻladi.`);
}

export async function weekly() {
  const local = nowSec() + TZ_OFFSET_SEC; const day = Math.floor(local / 86400);
  if ((day + 3) % 7 !== 0 || Math.floor((local % 86400) / 3600) < 9) return; // dushanba, 09:00 dan keyin
  if (!(await kv.add(`weekly:${day}`, 1, { ttl: 604800 }))) return;
  const w = { ':w': nowSec() - 7 * 86400 };
  const u = await db.get(`SELECT count(*) AS n, sum(created_at >= :w) AS new, sum(last_active_at >= :w) AS act, sum(bot_blocked = 1 AND blocked_at >= :w) AS gone FROM users`, w);
  const back = (await db.get('SELECT count(*) AS n FROM (SELECT user_id FROM views WHERE created_at >= :w GROUP BY user_id HAVING count(DISTINCT (created_at + 18000) / 86400) > 1)', w)).n;
  const rq = await db.all('SELECT max(text) AS t, count(*) AS n FROM requests GROUP BY norm ORDER BY n DESC, max(created_at) DESC LIMIT 5');
  const wait = (await db.get('SELECT count(*) AS n FROM titles WHERE pending = 1')).n;
  const top = await weekTop(5);
  const st = await getSetting('storage'); const lack = st ? await lackCopies() : 0;
  const todo = [wait && `⏳ Tasdiq kutayotgan media: ${fmt(wait)} ta`, !st && '🗄 Zaxira kanal ulanmagan', lack && `📦 Zaxirada nusxasi yoʻq video: ${fmt(lack)} ta`].filter(Boolean);
  await send(OWNER_ID, `📊 <b>Haftalik hisobot</b>\n\n👥 Yangi odamlar: <b>${fmt(u.new)}</b> (jami ${fmt(u.n)})\nBotdan foydalanganlar: <b>${fmt(u.act)}</b>\nKamida 2 kun tomosha qilganlar: <b>${fmt(back)}</b>\nBotni bloklaganlar: ${fmt(u.gone)}`
    + `${top.length ? `\n\n🔥 <b>Eng koʻp koʻrilgan</b>\n${top.map((t, i) => `${i + 1}. ${esc(t.name)}: ${fmt(t.n)}`).join('\n')}` : ''}${rq.length ? `\n\n🙋 <b>Ochiq soʻrovlar</b>\n${rq.map((r) => `• ${esc(r.t)}: ${fmt(r.n)} kishi`).join('\n')}` : ''}${todo.length ? `\n\n<b>Eʼtibor bering</b>\n${todo.join('\n')}` : ''}`,
  { kb: [[{ t: '🛡 Hisobot paneli', d: 'a:rp' }]] });
}
