import { db, kv } from 'sdk';
import { OWNER_ID, TZ_OFFSET_SEC } from '../config.js';
import { esc, fmt, nowSec, todayStart } from '../util.js';
import { send } from '../tg.js';
import { getSetting } from '../store.js';
import { weekTop } from '../catalog.js';
import { lackCopies } from './copy.js';

// Egasiga oʻzi keladigan xabarlar: bepul limit ogohlantirishi va haftalik hisobot
const DAY_LIMIT = 3600; // bepul reja kuniga taxminan shuncha odamga yetadi (npm run load)
export async function checkLimit() {
  if (!(await kv.add('limit:check', 1, { ttl: 1800 }))) return;
  const start = todayStart(); // Cloudflare limiti ham 05:00 da, UTC boʻyicha yangilanadi
  const from = nowSec() - start < 5 * 3600 ? start - 19 * 3600 : start + 5 * 3600;
  const { n } = await db.get('SELECT count(*) AS n FROM users WHERE last_active_at >= :f', { ':f': from });
  if (n < DAY_LIMIT * 0.7 || !(await kv.add(`limit:warn:${from}`, 1, { ttl: 90000 }))) return;
  await send(OWNER_ID, `⚠️ <b>Bepul limitga yaqinlashdik</b>\n\nBugun botdan <b>${fmt(n)}</b> kishi foydalandi. Bepul reja kuniga taxminan ${fmt(DAY_LIMIT)} kishiga yetadi. Limit tugasa, bot ertalab 05:00 gacha javob bermay turadi.\n\nBu tez-tez takrorlansa, Cloudflare’ning pullik rejasiga oʻtish kerak boʻladi.`);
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
