import { api, db, cache, kv } from 'sdk';
import { OWNER_ID, SUB_CACHE_SEC } from './config.js';
import { esc, nowSec, cut } from './util.js';
import { em, send, isGone } from './tg.js';

const activeChannels = () => db.all('SELECT * FROM channels WHERE active = 1 ORDER BY id');

const isMember = (m) => ['creator', 'administrator', 'member'].includes(m?.status)
  || (m?.status === 'restricted' && m.is_member === true);

// Foydalanuvchi hali qoʻshilmagan kanallar roʻyxati. Boʻsh boʻlsa, yoʻl ochiq.
export async function missingChannels(userId, fresh = false) {
  const list = await activeChannels();
  if (!list.length) return [];

  const key = `sub:${userId}`;
  const sign = list.map((c) => c.chat_id).join(',');
  if (!fresh && (await cache.get(key)) === sign) return [];

  const res = await Promise.allSettled(
    list.map((c) => api.getChatMember({ chat_id: c.chat_id, user_id: userId })),
  );
  const missing = [];
  let unsure = false;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (res[i].status === 'rejected') {
      // Bot kanalda admin emas yoki Telegram xatosi: odamni ushlab qolmaymiz, adminni ogohlantiramiz.
      unsure = true;
      await warnOwner(c, res[i].reason);
    } else if (isMember(res[i].value) || await kv.get(`req:${c.chat_id}:${userId}`)) {
      await db.run(
        'UPDATE channel_joins SET joined_at = :now WHERE chat_id = :c AND user_id = :u AND joined_at IS NULL',
        { ':now': nowSec(), ':c': c.chat_id, ':u': userId },
      );
    } else {
      missing.push(c);
      await db.run(
        'INSERT INTO channel_joins (chat_id, user_id, seen_at) VALUES (:c, :u, :now) ON CONFLICT(chat_id, user_id) DO NOTHING',
        { ':now': nowSec(), ':c': c.chat_id, ':u': userId },
      );
    }
  }
  if (!missing.length && !unsure) await cache.set(key, sign, { ttl: SUB_CACHE_SEC });
  return missing;
}

async function warnOwner(channel, error) {
  if (error?.code === 429) return;
  if (!(await cache.add(`warn:${channel.chat_id}`, 1, { ttl: 21600 }))) return;
  try {
    await send(OWNER_ID, `⚠️ <b>${esc(channel.title)}</b> kanalida obunani tekshirib boʻlmadi.\n`
      + 'Bot oʻsha kanalda admin ekanini tekshiring. Hozircha bu kanal soʻralmayapti.');
  } catch (e) { if (!isGone(e)) console.error('warnOwner', e?.description || e); }
}

export function gateView(missing) {
  return {
    text: `${em('salom')} Assalomu alaykum!\n\nMedialarni ochish uchun shu ${missing.length > 1 ? 'kanallarga' : 'kanalga'} obuna boʻling, keyin <b>Tekshirish</b> tugmasini bosing.`,
    kb: [
      ...missing.map((c) => [{ s: 'kanal', t: cut(c.title, 40), url: c.url }]),
      [{ s: 'ok', t: 'Tekshirish', d: 'sub', style: 'success' }],
    ],
  };
}
