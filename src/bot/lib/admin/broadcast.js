import { api, db, tasks } from 'sdk';
import { BROADCAST_BATCH } from '../config.js';
import { cut, fmt, nowSec } from '../util.js';
import { buttonUrl } from '../links.js';
import { edit, isGone, send } from '../tg.js';
import { setBlocked, setSession } from '../store.js';
import { CANCEL, HUB } from './panel.js';

const alive = async () => (await db.get('SELECT count(*) AS n FROM users WHERE bot_blocked = 0')).n;

export async function askBroadcast(chatId, userId, msgId) {
  const run = await db.get("SELECT id FROM broadcasts WHERE status = 'running' LIMIT 1");
  if (run) return edit(chatId, msgId, '📣 Bitta broadcast hali ketyapti. U tugagach yoki toʻxtatilgach yangisini boshlaysiz.', { kb: [[{ t: '⏹ Uni toʻxtatish', d: `a:bstop:${run.id}`, style: 'danger' }], HUB.k] });
  await setSession(userId, 'bc_msg');
  return edit(chatId, msgId, '📣 <b>Broadcast</b>\n\nHammaga yuboriladigan xabarni yuboring: matn, rasm, video yoki boshqasi (albom emas, bitta xabar). Keyin tagiga havolali tugma qoʻshishingiz mumkin. Tugmali reklama postini kanaldan uzatsangiz, tugmasi ham olinadi.\n\nAvval oʻzingiz koʻrib tasdiqlaysiz.', { kb: [CANCEL] });
}

// Reklama posti tugmasi bilan uzatilsa, havolali tugmalari oʻzi olinadi
const ownButtons = (message) => (message.reply_markup?.inline_keyboard || [])
  .map((r) => r.filter((x) => x.url).map((x) => ({ text: x.text, url: x.url }))).filter((r) => r.length);

export const confirmBroadcast = (chatId, userId, message) => preview(chatId, userId, { msg: message.message_id, kb: ownButtons(message) });

async function preview(chatId, userId, data) {
  const kb = data.kb || [];
  const copy = (rows) => api.copyMessage({ chat_id: chatId, from_chat_id: chatId, message_id: data.msg, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
  try { await copy(kb); } catch (e) {
    if (!kb.length || !/button|url|reply markup|keyboard/i.test(e?.description || '')) throw e;
    // Telegram tugma havolasini qabul qilmadi: xabar tugmasiz qoladi
    await send(chatId, '⚠️ Telegram tugmadagi havolani qabul qilmadi. Havolani tekshirib, tugmani qaytadan qoʻshing.');
    return preview(chatId, userId, { ...data, kb: [] });
  }
  await setSession(userId, 'bc_ready', { msg: data.msg, kb });
  return send(chatId, `👆 Odamlarga shu koʻrinishda boradi.\n\n<b>${fmt(await alive())}</b> kishiga yuborilsinmi?\n\n<i>Yuborish tugaguncha oʻzingiz yuborgan xabarni oʻchirmang.</i>`, {
    kb: [
      [{ t: kb.length ? '➕ Yana tugma qoʻshish' : '➕ Tugma qoʻshish', d: 'a:bbt' }],
      kb.length ? [{ t: '🗑 Tugmalarni olib tashlash', d: 'a:bbx' }] : [],
      [{ t: '✅ Yuborish', d: 'a:bsend', style: 'success' }, { t: '❌ Bekor', d: 'a:cancel', style: 'danger' }],
    ],
  });
}

const MAX_BUTTONS = 8;
const HOW = 'Tugma yozuvi va havolasini yuboring. Masalan:\n\n<code>Obuna boʻlish - https://instagram.com/cinego.uz</code>\n\nBir nechta boʻlsa, har birini yangi qatordan yozing.';
export async function askButton(chatId, userId, data, msgId) {
  await setSession(userId, 'bc_btn', data);
  return edit(chatId, msgId, `➕ <b>Tugma qoʻshish</b>\n\n${HOW}`, { kb: [[{ t: '⬅️ Orqaga', d: 'a:bbk' }]] });
}
// Har qatorda “yozuv - havola”. Yozuvi alohida qatorda, havolasi keyingisida boʻlsa ham tushunadi
export function parseButtons(text) {
  const rows = []; let label = '';
  for (const line of String(text || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
    const [, before, last] = /^(.*?)(\S+)$/.exec(line);
    const link = buttonUrl(last);
    if (!link) { if (label) return null; label = line; continue; }
    const t = before.replace(/[\s\-–—|:=]+$/, '').trim() || label || link.name;
    rows.push([{ text: cut(t, 60), url: link.url }]); label = '';
  }
  return rows.length && !label ? rows : null;
}
export async function gotButtons(chatId, userId, data, text) {
  const rows = parseButtons(text);
  const kb = [...(data.kb || []), ...(rows || [])];
  const back = { kb: [[{ t: '⬅️ Orqaga', d: 'a:bbk' }]] };
  if (!rows) return send(chatId, `Havolani tushunmadim.\n\n${HOW}`, back);
  if (kb.flat().length > MAX_BUTTONS) return send(chatId, `Koʻpi bilan ${MAX_BUTTONS} ta tugma qoʻyish mumkin.`, back);
  return preview(chatId, userId, { ...data, kb });
}
export const showPreview = (chatId, userId, data, keep = true) => preview(chatId, userId, keep ? data : { ...data, kb: [] });

export async function startBroadcast(chatId, userId, data, msgId) {
  const own = await db.run("DELETE FROM sessions WHERE user_id = :u AND step = 'bc_ready'", { ':u': userId });
  if (!own.rowsAffected) return null; // tugma ikki marta bosilgan
  const now = nowSec();
  const { rows } = await db.run(
    `INSERT INTO broadcasts (admin_id, message_id, kb, progress_msg_id, total, created_at, updated_at) VALUES (:a, :m, :k, :p, :t, :now, :now) RETURNING id`,
    { ':a': userId, ':m': data.msg, ':k': data.kb?.length ? JSON.stringify(data.kb) : null, ':p': msgId, ':t': await alive(), ':now': now });
  await progress(rows[0].id);
  return tasks.enqueue('broadcast', { id: rows[0].id, seq: 0 });
}

export async function stopBroadcast(id) {
  await db.run("UPDATE broadcasts SET status = 'stopped', updated_at = :now WHERE id = :id AND status = 'running'", { ':id': id, ':now': nowSec() });
  return progress(id);
}

export async function progress(id) {
  const b = await db.get('SELECT * FROM broadcasts WHERE id = :id', { ':id': id });
  if (!b?.progress_msg_id) return null;
  const done = b.sent + b.blocked + b.failed;
  const result = `Yetkazildi: <b>${fmt(b.sent)}</b>\nBotni bloklagan: ${fmt(b.blocked)}${b.failed ? `\nXato: ${fmt(b.failed)}` : ''}`;
  if (b.status !== 'running') {
    return edit(b.admin_id, b.progress_msg_id, `<b>Broadcast ${b.status === 'done' ? 'tugadi ✅' : 'toʻxtatildi ⏹'}</b>\n\n${result}`, { kb: [HUB.k], strict: true });
  }
  const part = b.total ? Math.min(1, done / b.total) : 0;
  const bar = '🟩'.repeat(Math.round(part * 10)) + '⬜'.repeat(10 - Math.round(part * 10));
  return edit(b.admin_id, b.progress_msg_id, `Yuborilmoqda: <b>${Math.floor(part * 100)}%</b>\n${bar}\n\n${fmt(done)} / ${fmt(b.total)}\n${result}`,
    { kb: [[{ t: '⏹ Toʻxtatish', d: `a:bstop:${id}`, style: 'danger' }]], strict: true });
}

// Bitta guruhni yuboradi va keyingisini navbatga qoʻyadi.
// seq har guruhda oshadi: eski yoki takroriy vazifa hech narsa yubormaydi.
// Joriy oʻrin yuborishdan OLDIN yoziladi, shuning uchun hech kimga ikki marta bormaydi.
export async function runBatch({ id, seq }) {
  const lock = await db.run(
    "UPDATE broadcasts SET seq = seq + 1, updated_at = :now WHERE id = :id AND seq = :seq AND status = 'running'",
    { ':id': id, ':seq': seq, ':now': nowSec() });
  if (!lock.rowsAffected) return;

  const b = await db.get('SELECT * FROM broadcasts WHERE id = :id', { ':id': id });
  const retry = JSON.parse(b.retry).slice(0, BROADCAST_BATCH);
  const fresh = await db.all('SELECT tg_id FROM users WHERE tg_id > :c AND bot_blocked = 0 AND (ban_until IS NULL OR ban_until BETWEEN 0 AND :now) ORDER BY tg_id LIMIT :l',
    { ':now': nowSec(), ':c': b.last_tg_id, ':l': BROADCAST_BATCH - retry.length });
  const ids = [...retry, ...fresh.map((r) => r.tg_id)];

  if (!ids.length) {
    await db.run("UPDATE broadcasts SET status = 'done', updated_at = :now WHERE id = :id AND status = 'running'", { ':id': id, ':now': nowSec() });
    await progress(id);
    return;
  }
  await db.run("UPDATE broadcasts SET last_tg_id = :c, retry = '[]' WHERE id = :id",
    { ':id': id, ':c': fresh.length ? fresh[fresh.length - 1].tg_id : b.last_tg_id });

  const extra = b.kb ? { reply_markup: { inline_keyboard: JSON.parse(b.kb) } } : {};
  const res = await Promise.allSettled(ids.map((chat) => api.copyMessage({ chat_id: chat, from_chat_id: b.admin_id, message_id: b.message_id, ...extra })));
  let sent = 0; let blocked = 0; let failed = 0; let delay = 1;
  const again = [];
  for (let i = 0; i < ids.length; i++) {
    const e = res[i].reason;
    if (res[i].status === 'fulfilled') sent++;
    else if (e?.code === 429) { again.push(ids[i]); delay = Math.max(delay, Number(e.parameters?.retry_after) || 5); }
    else if (isGone(e)) { blocked++; await setBlocked(ids[i], true); }
    else { failed++; console.warn('broadcast', ids[i], e?.description || String(e)); }
  }
  await db.run('UPDATE broadcasts SET sent = sent + :s, blocked = blocked + :b, failed = failed + :f, retry = :r, updated_at = :now WHERE id = :id',
    { ':s': sent, ':b': blocked, ':f': failed, ':r': JSON.stringify(again), ':now': nowSec() + delay, ':id': id });
  await tasks.enqueue('broadcast', { id, seq: seq + 1 }, { delay });
  if (seq % 4 === 0) { try { await progress(id); } catch (_) { /* keyingi safar yangilanadi */ } }
}

// Vazifa uzilib qolgan boʻlsa (platforma qayta urinmaydi), davom ettiradi.
export async function resumeStuck() {
  const rows = await db.all("SELECT id, seq FROM broadcasts WHERE status = 'running' AND updated_at < :t", { ':t': nowSec() - 180 });
  for (const r of rows.slice(0, 5)) await tasks.enqueue('broadcast', { id: r.id, seq: r.seq });
}
