import { api, db } from 'sdk';
import { TYPES } from './config.js';
import { codeOf, esc } from './util.js';
import { deepLink, em, getMe, remove } from './tg.js';
import { qualityOf } from './names.js';

// Kanal posti: rasm, nomi, maʼlumotlar, yigʻiladigan tavsif, “Tomosha qilish” havolasi va kanal nomi
const ten = (v) => (/^\d+(?:[.,]\d+)?$/.test(String(v).trim()) ? `${String(v).trim().replace(',', '.')}/10` : String(v));

// Sifati yozilmagan boʻlsa, qismlarning haqiqiy oʻlchamidan (koʻpchiligi)
async function qualityFrom(titleId) {
  const rows = await db.all(`SELECT p.w, p.h FROM episodes e JOIN src_posts p ON p.chat_id = e.src_chat_id AND p.msg_id = e.src_msg_id
    WHERE e.title_id = :t AND p.w IS NOT NULL LIMIT 200`, { ':t': titleId });
  const n = {};
  for (const r of rows) { const q = qualityOf(r); if (q) n[q] = (n[q] || 0) + 1; }
  const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return top ? `${top[0]}p` : null;
}
// main: Avtopost oynasida belgilangan asosiy kanal (@nom). Boʻlmasa, post chiqadigan kanalning oʻzi
async function channelLink(ch, main) {
  if (main) return `@${main}`;
  const own = await db.get("SELECT url FROM channels WHERE chat_id = :c AND kind = 'channel'", { ':c': ch.id });
  let name = /^https:\/\/t\.me\/([a-z]\w{3,31})$/i.exec(own?.url || '')?.[1];
  if (!own) { try { name = (await api.getChat({ chat_id: ch.id })).username; } catch (_) { /* nomi yozuv boʻlib qoladi */ } }
  if (name) return `@${name}`;
  return own?.url ? `<a href="${esc(own.url)}">${esc(ch.title)}</a>` : `<b>${esc(ch.title)}</b>`;
}

// c: 'autopost' sozlamasi (lang, main)
export async function postText(t, ch, c = null) {
  const seasons = t.multi ? (await db.get(`SELECT ${t.parts ? 'count(*)' : 'count(DISTINCT season)'} AS n FROM episodes WHERE title_id = :t`, { ':t': t.id })).n : 0;
  const rows = [
    ['IMDb', t.imdb && ten(t.imdb)],
    ['Janr', t.genre && t.genre.charAt(0).toUpperCase() + t.genre.slice(1)],
    ['Ovoz', t.lang || c?.lang],
    [t.parts ? 'Qismlar soni' : 'Fasllar soni', seasons ? `${seasons} ta` : null],
    ['Sifat', t.quality || (t.multi ? await qualityFrom(t.id) : null)],
    ['Chiqarilgan yili', t.year],
  ].filter((r) => r?.[1]).map(([k, v]) => `<b>${k}:</b> ${esc(v)}`);
  return [
    `${em(TYPES[t.type].slot)} <b>${esc(t.name)}</b>`,
    rows.join('\n'),
    t.descr ? `<blockquote expandable><b>Qisqacha tavsif:</b>\n${esc(t.descr)}</blockquote>` : '',
    `${em('fasl')} <a href="${t.id ? await deepLink(codeOf(t.id)) : `https://t.me/${(await getMe()).username}`}"><b>Tomosha qilish</b></a>`,
    `${em('kanal')} ${await channelLink(ch, c?.main)} - <b>Asosiy kanalimiz</b>`,
  ].filter(Boolean).join('\n\n');
}

// Bot kanalga oʻzi yozsa yoki nusxalasa (copyMessage), Telegram premium emojilarni olib tashlaydi (Fragment dan username olgan botdan tashqari).
// Uzatilgan xabarda ular saqlanadi: post adminning chatida ovozsiz tayyorlanadi, kanalga uzatiladi va chatdan oʻchiriladi
export async function toChannel(channel, adminChat, make) {
  const src = await make({ disable_notification: true });
  try { return await api.forwardMessage({ chat_id: channel, from_chat_id: adminChat, message_id: src.message_id }); } finally { await remove(adminChat, src.message_id); }
}
