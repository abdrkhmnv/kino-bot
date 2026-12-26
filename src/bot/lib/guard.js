import { db, kv } from 'sdk';
import { OWNER_ID } from './config.js';
import { cut, esc, fmtDate, nowSec } from './util.js';
import { send } from './tg.js';
import { getSetting, isAdmin } from './store.js';

// Himoya. Telegram odam videoni saqlaganini yoki uzatganini botga AYTMAYDI (norasmiy ilovada ham), shuning uchun ikki belgi kuzatiladi:
//   tez      - qisqa vaqtda juda koʻp media ochdi (yigʻib olayotgan odam shunday qiladi)
//   tarqatdi - himoyalangan videomiz bot admin boʻlgan guruhda yoki botning oʻzida boshqa odamdan paydo boʻldi
export const WINDOW = 600;
export const LEVELS = [10, 15, 25, 40, 0]; // 10 daqiqada nechta media; 0 - oʻchiq
export const levelOf = async () => (await getSetting('guard'))?.n ?? 15;
export const KINDS = { tez: '⚡ Juda tez yuklayapti', tarqatdi: '📥 Himoyalangan videoni tarqatdi' };

// ---------- Cheklov ----------
export const banned = (u) => !!u?.ban_until && (u.ban_until === -1 || u.ban_until > nowSec());
export const banOf = (id) => db.get('SELECT ban_until FROM users WHERE tg_id = :u', { ':u': id });
export const banText = (u) => (u.ban_until === -1 ? '⛔ Botdan foydalanishingiz cheklangan.' : `⛔ Botdan foydalanishingiz vaqtincha cheklangan: ${fmtDate(u.ban_until)} gacha.`);
export const setBan = (id, days) => db.run('UPDATE users SET ban_until = :b WHERE tg_id = :u', { ':u': id, ':b': days == null ? null : days === 0 ? -1 : nowSec() + days * 86400 });
export const setTrust = (id, on) => db.run('UPDATE users SET trust = :t WHERE tg_id = :u', { ':u': id, ':t': on ? 1 : 0 });

export const who = (u) => `<a href="tg://user?id=${u.tg_id}">${esc(cut(u.first_name || 'Ismsiz', 40))}</a>${u.username ? ` @${esc(u.username)}` : ''}\nID: <code>${u.tg_id}</code>`;
export const banKb = (id) => [
  [{ t: '⏳ 1 kun', d: `a:rpb:${id}:1` }, { t: '⏳ 7 kun', d: `a:rpb:${id}:7` }, { t: '⏳ 30 kun', d: `a:rpb:${id}:30` }],
  [{ t: '⛔ Butunlay bloklash', d: `a:rpb:${id}:0`, style: 'danger' }],
];

async function alertOwner(userId, kind, detail) {
  await db.batch([
    ['INSERT INTO alerts (user_id, kind, detail, created_at) VALUES (:u, :k, :d, :now)', { ':u': userId, ':k': kind, ':d': detail, ':now': nowSec() }],
    ['UPDATE users SET alert_at = :now WHERE tg_id = :u', { ':u': userId, ':now': nowSec() }],
  ]);
  const u = await db.get('SELECT * FROM users WHERE tg_id = :u', { ':u': userId }) || { tg_id: userId };
  await send(OWNER_ID, `⚠️ <b>${KINDS[kind]}</b>\n\n👤 ${who(u)}\n\n${esc(detail)}`, {
    kb: [...banKb(userId), [{ t: '🙈 Eʼtiborsiz qoldirish', d: `a:rpi:${userId}` }, { t: '👤 Foydalanuvchi', d: `a:rpc:${userId}` }]],
  });
}

const uidOf = (m) => (m?.video || m?.document)?.file_unique_id || null;

// Odamga media yuborilgach (“Davom” tugmasi uchun oxirgi qismi ham shu yozuvda saqlanadi). Xatosi hech qachon tomoshaga xalaqit bermaydi
export async function watchOpen(userId, titleId, epId, sent) {
  try {
    const uid = uidOf(sent);
    if (uid) await db.run('INSERT INTO media_uids (uid, title_id, ep_id) SELECT :i, :t, :e WHERE NOT EXISTS (SELECT 1 FROM media_uids WHERE uid = :i)', { ':i': uid, ':t': titleId, ':e': epId });
    const now = nowSec();
    const u = (await db.run(`UPDATE users SET burst_n = CASE WHEN burst_at > :now - ${WINDOW} THEN burst_n + 1 ELSE 1 END, burst_at = CASE WHEN burst_at > :now - ${WINDOW} THEN burst_at ELSE :now END, last_ep = coalesce(:e, last_ep)
      WHERE tg_id = :u RETURNING burst_n, trust, alert_at`, { ':now': now, ':u': userId, ':e': epId })).rows[0];
    if (!u || u.trust || u.burst_n < 10 || (u.alert_at || 0) > now - 86400) return;
    const max = await levelOf();
    if (!max || u.burst_n < max || await isAdmin(userId)) return;
    await alertOwner(userId, 'tez', `10 daqiqa ichida ${u.burst_n} ta video ochdi. Videolarni yigʻib olayotgan boʻlishi mumkin, lekin bu isbot emas: serialni varaqlab koʻrayotgan ham boʻlishi mumkin.`);
  } catch (e) { console.error('himoya', String(e?.message || e)); }
}

// Boshqa odam yuborgan video biznikimi? Himoya yoqilgan boʻlsa, uni rasmiy ilovada uzatib boʻlmaydi
export async function checkLeak(message, where) {
  try {
    const uid = uidOf(message);
    if (!uid || !message.from || message.from.is_bot) return false;
    const m = await db.get('SELECT u.title_id, t.name, e.season, e.number FROM media_uids u JOIN titles t ON t.id = u.title_id LEFT JOIN episodes e ON e.id = u.ep_id WHERE u.uid = :i', { ':i': uid });
    if (!m || !(await getSetting('protect')) || await isAdmin(message.from.id)) return false;
    const { id } = message.from;
    if ((await db.get('SELECT trust FROM users WHERE tg_id = :u', { ':u': id }))?.trust || !(await kv.add(`leak:${id}:${m.title_id}`, 1, { ttl: 86400 }))) return false;
    await db.run('INSERT INTO users (tg_id, first_name, username, created_at, last_active_at) VALUES (:u, :n, :s, :now, 0) ON CONFLICT(tg_id) DO NOTHING', { ':u': id, ':n': message.from.first_name || '', ':s': message.from.username || null, ':now': nowSec() });
    await alertOwner(id, 'tarqatdi', `${m.name}${m.season ? `, ${m.season}-fasl ${m.number}-qism` : ''}. Joyi: ${where}.`);
    return true;
  } catch (e) { console.error('himoya', String(e?.message || e)); return false; }
}
