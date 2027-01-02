import { api, db, cache, kv } from 'sdk';
import { OWNER_ID, SUB_CACHE_SEC } from './config.js';
import { esc, nowSec, cut } from './util.js';
import { em, send, isGone } from './tg.js';
import { goUrl } from './links.js';

const activeChannels = () => db.all('SELECT * FROM channels WHERE active = 1 ORDER BY id');

const isLink = (c) => c.kind === 'bot' || c.kind === 'link';
// Botga hech qachon yozmagan odam (mini appni havoladan ochgan): Telegram uni topa olmaydi. Bu kanal yoki bot xatosi emas
const isStranger = (e) => /PARTICIPANT_ID_INVALID|USER_ID_INVALID|member not found|user not found|invalid user_id/i.test(e?.description || '');
const isMember = (m) => ['creator', 'administrator', 'member'].includes(m?.status)
  || (m?.status === 'restricted' && m.is_member === true);

// Foydalanuvchi hali bajarmagan shartlar roʻyxati. Boʻsh boʻlsa, yoʻl ochiq.
export async function missingChannels(userId, fresh = false) {
  const list = await activeChannels();
  if (!list.length) return [];

  const key = `sub:${userId}`;
  const sign = list.map((c) => c.chat_id).join(',');
  if (!fresh && (await cache.get(key)) === sign) return [];

  const missing = [];
  let unsure = false;
  const note = (c) => db.run(
    'INSERT INTO channel_joins (chat_id, user_id, seen_at) VALUES (:c, :u, :now) ON CONFLICT(chat_id, user_id) DO NOTHING',
    { ':now': nowSec(), ':c': c.chat_id, ':u': userId },
  );

  // Bot va ijtimoiy tarmoq: havolasi bosilgan boʻlsa kifoya
  const links = list.filter(isLink);
  const opened = new Set(links.length ? (await db.all('SELECT chat_id FROM channel_joins WHERE user_id = :u AND chat_id > 0 AND joined_at IS NOT NULL', { ':u': userId })).map((r) => r.chat_id) : []);
  for (const c of links.filter((x) => !opened.has(x.chat_id))) {
    const url = await goUrl(c.id, userId);
    if (!url) { unsure = true; continue; } // manzil nomaʼlum: bosilganini bilib boʻlmaydi, odam ushlanmaydi
    missing.push({ ...c, url });
    await note(c);
  }

  // Kanal va guruh: aʼzolik yoki yuborilgan zayavka
  const chats = list.filter((c) => !isLink(c));
  const res = await Promise.allSettled(
    chats.map((c) => api.getChatMember({ chat_id: c.chat_id, user_id: userId })),
  );
  for (let i = 0; i < chats.length; i++) {
    const c = chats[i];
    const req = `req:${c.chat_id}:${userId}`;
    if (res[i].status === 'rejected') {
      // Bot u yerda admin emas yoki Telegram xatosi: odamni ushlab qolmaymiz, adminni ogohlantiramiz.
      unsure = true;
      if (isStranger(res[i].reason)) continue;
      const moved = res[i].reason?.parameters?.migrate_to_chat_id; // oddiy guruh superguruhga aylangan
      if (moved) await db.run('UPDATE OR IGNORE channels SET chat_id = :n WHERE id = :id', { ':n': moved, ':id': c.id });
      else await warnOwner(c, res[i].reason);
      continue;
    }
    const member = isMember(res[i].value);
    if (member && c.req) await kv.delete(req); // zayavka qabul qilingan: keyin chiqib ketsa, yana soʻraladi
    if (member || await kv.get(req)) {
      await db.run(
        'UPDATE channel_joins SET joined_at = :now WHERE chat_id = :c AND user_id = :u AND joined_at IS NULL',
        { ':now': nowSec(), ':c': c.chat_id, ':u': userId },
      );
    } else {
      missing.push(c);
      await note(c);
    }
  }
  missing.sort((x, y) => x.id - y.id);
  if (!missing.length && !unsure) await cache.set(key, sign, { ttl: SUB_CACHE_SEC });
  return missing;
}

// Yoqilgan hamma shartlar, bajarilganidan qatʼi nazar (admin koʻrib chiqishi uchun)
export const gateItems = async (userId) => Promise.all((await activeChannels()).map(async (c) => (isLink(c) ? { ...c, url: await goUrl(c.id, userId) || c.url } : c)));

async function warnOwner(channel, error) {
  if (error?.code === 429) return;
  if (!(await cache.add(`warn:${channel.chat_id}`, 1, { ttl: 21600 }))) return;
  try {
    await send(OWNER_ID, `⚠️ <b>${esc(channel.title)}</b>: obunani tekshirib boʻlmadi.\n`
      + 'Bot oʻsha yerda admin ekanini tekshiring. Hozircha u soʻralmayapti.');
  } catch (e) { if (!isGone(e)) console.error('warnOwner', e?.description || e); }
}

// Tugma belgisi va odamga aytiladigan ish
const TODO = {
  channel: ['', (n) => `${em('kanal')} ${n > 1 ? 'kanallarga' : 'kanalga'} obuna boʻling`],
  group: ['👥 ', (n) => `👥 ${n > 1 ? 'guruhlarga' : 'guruhga'} qoʻshiling`],
  bot: ['🤖 ', (n) => `🤖 ${n > 1 ? 'botlarga' : 'botga'} kirib, <b>Start</b> bosing`],
  link: ['🔗 ', (n) => `🔗 ${n > 1 ? 'havolalarni' : 'havolani'} oching`],
};
export function gateView(missing) {
  const count = (k) => missing.filter((c) => c.kind === k).length;
  const kinds = Object.keys(TODO).filter(count);
  const plain = kinds.length === 1 && kinds[0] === 'channel';
  return {
    text: `${em('salom')} Assalomu alaykum!\n\n${plain
      ? `Medialarni ochish uchun shu ${missing.length > 1 ? 'kanallarga' : 'kanalga'} obuna boʻling, keyin <b>Tekshirish</b> tugmasini bosing.`
      : `Medialarni ochish uchun:\n\n${kinds.map((k) => TODO[k][1](count(k))).join('\n')}\n\nKeyin <b>Tekshirish</b> tugmasini bosing.`}`,
    kb: [
      ...missing.map((c) => [{ ...(c.kind === 'channel' ? { s: 'kanal' } : {}), t: `${TODO[c.kind][0]}${cut(c.title, 40)}`, url: c.url }]),
      [{ s: 'ok', t: 'Tekshirish', d: 'sub', style: 'success' }],
    ],
  };
}
