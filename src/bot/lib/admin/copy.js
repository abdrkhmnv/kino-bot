import { api, db, kv, tasks } from 'sdk';
import { codeOf, fmt } from '../util.js';
import { edit, send } from '../tg.js';
import { getSetting, setSetting } from '../store.js';
import { levelName } from '../quality.js';
import { HUB } from './panel.js';

// Zaxira kanal ulanishidan oldin yuklangan videolarni oʻsha kanalga koʻchirish.
// Bitta kanalga daqiqasiga 20 tagacha xabar mumkin, shuning uchun 10 tadan, 32 soniya oraliq bilan boradi.
const SIZE = 10; const GAP = 32;
const FILM = "FROM titles t WHERE t.multi = 0 AND t.file_id IS NOT NULL AND t.storage_msg_id IS NULL";
const EPS = 'FROM episodes e JOIN titles t ON t.id = e.title_id WHERE e.storage_msg_id IS NULL';
const EXTRA = 'FROM extra_files x JOIN titles t ON t.id = x.title_id LEFT JOIN episodes e ON e.id = x.ep_id WHERE x.storage_msg_id IS NULL';
export const lackCopies = async () => (await db.get(`SELECT (SELECT count(*) ${FILM}) + (SELECT count(*) ${EPS}) + (SELECT count(*) ${EXTRA}) AS n`)).n;
const state = () => getSetting('copy');

async function next() {
  const out = await db.all(`SELECT 'titles' AS tbl, t.id, t.id AS tid, t.kind, t.file_id, t.name ${FILM} ORDER BY t.id LIMIT ${SIZE}`);
  if (out.length < SIZE) out.push(...await db.all(`SELECT 'episodes' AS tbl, e.id, t.id AS tid, e.kind, e.file_id, t.name, t.parts, e.season, e.number ${EPS} ORDER BY t.id, e.season, e.number LIMIT ${SIZE - out.length}`));
  if (out.length < SIZE) out.push(...await db.all(`SELECT 'extra_files' AS tbl, x.id, t.id AS tid, x.kind, x.file_id, t.name, t.parts, x.q, e.season, e.number ${EXTRA} ORDER BY x.id LIMIT ${SIZE - out.length}`));
  return out;
}
const label = (r) => `#${codeOf(r.tid)} ${r.name}${r.number ? `, ${r.parts ? '' : `${r.season}-fasl `}${r.number}-qism` : ''}${r.q ? `, ${levelName(r.q)}` : ''}`;

export async function startCopy(chatId, msgId) {
  if (!(await getSetting('storage')) || (await state())?.on) return null;
  const total = await lackCopies();
  if (!total) return null;
  await setSetting('copy', { on: true, chat: chatId, msg: msgId, total, done: 0, fail: 0, seq: 1, run: `${Date.now()}${Math.floor(Math.random() * 1000)}` });
  await progress(await state());
  await tasks.enqueue('copyOld', { seq: 1 });
  return true;
}
export async function stopCopy() {
  const s = await state();
  if (s?.on) { await setSetting('copy', { ...s, on: false }); await progress({ ...s, on: false }, 'toʻxtatildi ⏹'); }
}
async function progress(s, end = null) {
  const left = Math.max(0, s.total - s.done - s.fail);
  const mins = Math.ceil(left / SIZE * (GAP + 6) / 60);
  const text = `📦 <b>Eski videolarni koʻchirish ${end || ''}</b>\n\n${fmt(s.done)} / ${fmt(s.total)}${s.fail ? `\nKoʻchmadi: ${fmt(s.fail)}` : ''}${end ? '' : `\nTaxminan ${mins < 60 ? `${mins} daqiqa` : `${Math.floor(mins / 60)} soat ${mins % 60} daqiqa`} qoldi. Telefonni yopib qoʻysangiz ham davom etadi, bot shu paytda odatdagidek ishlayveradi.`}`;
  try { await edit(s.chat, s.msg, text, { kb: [end ? [] : [{ t: '⏹ Toʻxtatish', d: 'a:cps', style: 'danger' }], HUB.store], strict: true }); } catch (_) { /* xabar oʻchirilgan */ }
}

export async function runCopy({ seq }) {
  const s = await state(); const to = await getSetting('storage');
  if (!s?.on || !to || s.seq !== seq || !(await kv.add(`copy:${s.run}:${seq}`, 1, { ttl: 86400 }))) return;
  await kv.set('copy:alive', 1, { ttl: 280 });
  const rows = await next();
  let wait = GAP;
  for (const r of rows) {
    let id = 0; // 0: nusxa olinmadi, qayta urinilmaydi
    try {
      const p = { chat_id: to.id, caption: label(r), disable_notification: true };
      id = (r.kind === 'document' ? await api.sendDocument({ ...p, document: r.file_id }) : await api.sendVideo({ ...p, video: r.file_id })).message_id;
    } catch (e) {
      if (e?.code === 429) { wait = Math.max(GAP, (Number(e.parameters?.retry_after) || 30) + 2); break; }
      if (e?.code === 403 || (e?.code === 400 && /chat not found|not enough rights|need administrator/i.test(e.description || ''))) {
        await setSetting('copy', { ...s, on: false });
        await send(s.chat, '⚠️ Koʻchirish toʻxtadi: bot zaxira kanalda admin emas yoki post yozish huquqi yoʻq. Huquqini berib, qayta boshlang.', { kb: [HUB.store] });
        return;
      }
      if (!e?.code) { wait = 60; break; } // tarmoq uzildi: keyingi safar
      console.warn('koʻchirish', r.tbl, r.id, e.description);
    }
    await db.run(`UPDATE ${r.tbl} SET storage_msg_id = :m WHERE id = :i AND storage_msg_id IS NULL`, { ':m': id, ':i': r.id });
    if (id) s.done++; else s.fail++;
  }
  if (!(await state())?.on) return; // toʻxtatildi
  const end = !rows.length;
  const now = { ...s, on: !end, seq: seq + 1 };
  await setSetting('copy', now);
  if (end) {
    await progress(now, 'tugadi ✅');
    await send(s.chat, `📦 Eski videolar zaxira kanalga koʻchirildi ✅\n\nKoʻchdi: <b>${fmt(s.done)}</b>${s.fail ? `\nKoʻchmadi: ${fmt(s.fail)} (fayli yaroqsiz)` : ''}`, { kb: [HUB.store] });
    return;
  }
  if (seq % 4 === 1) await progress(now);
  await tasks.enqueue('copyOld', { seq: seq + 1 }, { delay: wait });
}
// Watchdog: uzilib qolgan boʻlsa davom ettiradi
export async function resumeCopy() {
  const s = await state();
  if (!s?.on || await kv.get('copy:alive')) return;
  const seq = s.seq + 1;
  await setSetting('copy', { ...s, seq });
  await kv.set('copy:alive', 1, { ttl: 280 });
  await tasks.enqueue('copyOld', { seq });
}
