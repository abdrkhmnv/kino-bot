import { api, db, kv } from 'sdk';
import { TYPES } from '../config.js';
import { esc, fmt, fmtDate, nowSec, todayStart } from '../util.js';
import { edit, send } from '../tg.js';
import { isOwner } from '../store.js';
import { isClosed } from '../closed.js';
import { weekTop } from '../catalog.js';

export const BACK = [{ t: '⬅️ Panel', d: 'a:home' }];
export const CANCEL = [{ t: '✖️ Bekor qilish', d: 'a:cancel' }];

export async function showPanel(chatId, userId, msgId = null) {
  const owner = isOwner(userId);
  const closed = await isClosed();
  const kb = [
    [{ t: '➕ Media qoʻshish', d: 'a:add' }, { t: '📊 Statistika', d: 'a:stat' }],
    [{ t: '📣 Broadcast', d: 'a:bc' }, { t: '🔗 Majburiy obuna', d: 'a:ch' }],
    [{ t: '✨ Emojilar', d: 'a:em' }, { t: '🙋 Soʻrovlar', d: 'a:rq' }],
    [...(owner ? [{ t: '📥 Kanaldan yuklash', d: 'a:im' }, { t: '🤖 AI yordamchi', d: 'a:ai' }] : [])],
    [{ t: '🗂 Boʻlimlarga ajratish', d: 'a:bm' }],
    // Adminlar va sozlamalar faqat asosiy adminda
    owner ? [{ t: '👥 Adminlar', d: 'a:ad' }, { t: '⚙️ Sozlamalar', d: 'a:set' }] : [],
    owner ? [closed ? { t: '🔓 Botni ochish', d: 'a:open', style: 'success' } : { t: '🔒 Botni yopish', d: 'a:lock' }] : [],
  ];
  const text = '🛠 <b>Admin panel</b>\n\n'
    + (closed ? '🔒 <b>Bot yopiq:</b> foydalanuvchilar “tez orada” xabarini koʻradi.\n\n' : '🟢 <b>Bot ochiq.</b>\n\n')
    + 'Videoni shunchaki shu chatga yuborsangiz ham qoʻshish boshlanadi. '
    + 'Mediani tahrirlash uchun uni nomi bilan toping va <b>Boshqarish</b> tugmasini bosing.';
  if (msgId) return edit(chatId, msgId, text, { kb });
  // /admin buyrugʻi faqat adminning oʻz menyusida koʻrinadi
  if (await kv.add(`cmds:${userId}`, 1)) {
    try {
      await api.setMyCommands({
        commands: [{ command: 'start', description: 'Bosh menyu' }, { command: 'admin', description: 'Admin panel' }],
        scope: { type: 'chat', chat_id: chatId },
      });
    } catch (_) { /* muhim emas */ }
  }
  return send(chatId, text, { kb });
}

export async function showStats(chatId, msgId) {
  const now = nowSec();
  const p = { ':today': todayStart(), ':week': now - 7 * 86400, ':day': now - 86400 };
  const u = await db.get(`SELECT count(*) AS total, sum(bot_blocked) AS blocked,
      sum(created_at >= :today) AS new_today, sum(created_at >= :week) AS new_week,
      sum(last_active_at >= :day) AS act_day, sum(last_active_at >= :week) AS act_week FROM users`, p);
  const v = await db.get('SELECT sum(created_at >= :today) AS today, count(*) AS week FROM views WHERE created_at >= :week',
    { ':today': p[':today'], ':week': p[':week'] });
  const all = await db.get('SELECT sum(views) AS n FROM titles');
  const types = await db.all('SELECT type, count(*) AS n FROM titles GROUP BY type');
  const eps = await db.get('SELECT count(*) AS n FROM episodes');
  const rq = await db.get('SELECT count(DISTINCT norm) AS n FROM requests');
  const last = await db.get('SELECT * FROM broadcasts ORDER BY id DESC LIMIT 1');
  const top = await weekTop(5);

  const table = (rows) => `<pre>${rows.map(([l, n]) => l.padEnd(18) + fmt(n).padStart(9)).join('\n')}</pre>`;
  const of = (t) => types.find((r) => r.type === t)?.n || 0;
  let text = '📊 <b>Statistika</b>\n\n👥 <b>Foydalanuvchilar</b>\n' + table([
    ['Jami odam', u.total], ['Bugun qoʻshildi', u.new_today], ['7 kunda qoʻshildi', u.new_week],
    ['24 soatda faol', u.act_day], ['7 kunda faol', u.act_week], ['Botni bloklagan', u.blocked],
  ]) + '\n▶️ <b>Yuborilgan media</b>\n' + table([['Bugun', v.today], ['7 kunda', v.week], ['Jami', all.n]])
    + '\n🗂 <b>Katalog</b>\n' + table([...Object.keys(TYPES).map((t) => [TYPES[t].many, of(t)]), ['Serial qismlari', eps.n], ['Ochiq soʻrovlar', rq.n]]);
  if (top.length) text += `\n🔥 <b>Hafta topi</b>\n${top.map((t, i) => `${i + 1}. ${esc(t.name)}: ${fmt(t.n)}`).join('\n')}\n`;
  if (last) text += `\n📣 <b>Oxirgi broadcast</b> (${fmtDate(last.created_at)})\nYetkazildi: ${fmt(last.sent)}, bloklagan: ${fmt(last.blocked)}, xato: ${fmt(last.failed)}\n`;
  text += `\n<i>${fmtDate(now)}, Toshkent vaqti</i>`;
  return edit(chatId, msgId, text, { kb: [[{ t: '🔄 Yangilash', d: 'a:stat' }], BACK] });
}

export async function showRequests(chatId, msgId) {
  const rows = await db.all('SELECT min(id) AS id, max(text) AS text, count(*) AS n FROM requests GROUP BY norm ORDER BY n DESC, id LIMIT 20');
  if (!rows.length) return edit(chatId, msgId, '🙋 <b>Soʻrovlar</b>\n\nHozircha soʻrov yoʻq. Odam qidirgani topilmasa, shu yerga soʻrov qoldira oladi.', { kb: [BACK] });
  const kb = [];
  rows.forEach((r, i) => { if (i % 5 === 0) kb.push([]); kb[kb.length - 1].push({ t: String(i + 1), d: `a:rqd:${r.id}` }); });
  return edit(chatId, msgId, `🙋 <b>Soʻrovlar</b>\n\n${rows.map((r, i) => `${i + 1}. ${esc(r.text)}: ${r.n} kishi`).join('\n')}\n\nYopish uchun raqamini bosing.`, { kb: [...kb, BACK] });
}
export async function closeRequest(id) {
  const r = await db.get('SELECT norm FROM requests WHERE id = :id', { ':id': id });
  if (r) await db.run('DELETE FROM requests WHERE norm = :n', { ':n': r.norm });
}
