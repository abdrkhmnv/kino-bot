import { db } from 'sdk';
import { TYPES } from '../config.js';
import { esc, fmt, fmtDate, nowSec, todayStart } from '../util.js';
import { edit, send } from '../tg.js';
import { getSetting, isOwner } from '../store.js';
import { isClosed } from '../closed.js';
import { weekTop } from '../catalog.js';
import { appRow } from '../links.js';

export const BACK = [{ t: '⬅️ Panel', d: 'a:home' }];
export const CANCEL = [{ t: '✖️ Bekor qilish', d: 'a:cancel' }];

// Panel ikki pogʻonali: kundalik ishlar tepada, qolgani uchta boʻlim ichida
export const HUB = { y: [{ t: '⬅️ Yuklash vositalari', d: 'a:hub:y' }], k: [{ t: '⬅️ Kanal va reklama', d: 'a:hub:k' }], look: [{ t: '⬅️ Koʻrinish', d: 'a:sk' }], store: [{ t: '⬅️ Zaxira', d: 'a:sz' }], set: [{ t: '⬅️ Sozlamalar', d: 'a:set' }] };

export async function showPanel(chatId, userId, msgId = null) {
  const closed = await isClosed();
  const n = await db.get(`SELECT (SELECT count(*) FROM titles WHERE pending = 1) AS wait, (SELECT count(*) FROM titles) AS media, (SELECT count(DISTINCT norm) FROM requests) AS rq`);
  const st = await getSetting('storage');
  const kb = [
    isOwner(userId) ? [{ t: '🛡 Hisobot paneli', d: 'a:rp' }] : [], // faqat asosiy adminda
    [{ t: '➕ Media qoʻshish', d: 'a:add' }, { t: `🎬 Medialar (${fmt(n.media)})`, d: 'a:md:all:1' }],
    await appRow(),
    n.wait ? [{ t: `⏳ Tasdiq kutmoqda (${fmt(n.wait)})`, d: 'a:wt:1', style: 'success' }] : [],
    [{ t: '📥 Yuklash vositalari', d: 'a:hub:y' }, { t: '📢 Kanal va reklama', d: 'a:hub:k' }],
    [{ t: `🙋 Soʻrovlar${n.rq ? ` (${fmt(n.rq)})` : ''}`, d: 'a:rq' }, { t: '📊 Statistika', d: 'a:stat' }],
    [{ t: '👥 Adminlar', d: 'a:ad' }, { t: '⚙️ Sozlamalar', d: 'a:set' }],
    closed ? [{ t: '🔓 Botni ochish', d: 'a:open', style: 'success' }] : [],
  ];
  const text = `🛠 <b>Admin panel</b>\n\n${closed ? '🔒 <b>Bot yopiq:</b> foydalanuvchilar “tez orada” xabarini koʻradi.' : '🟢 <b>Bot ochiq.</b>'}${st ? '' : '\n⚠️ Zaxira kanal ulanmagan: Sozlamalar → Zaxira.'}\n\n`
    + '<b>Qoʻshish:</b> videoni shu chatga yuboring.\n<b>Tahrirlash:</b> Medialar tugmasini bosib, nomini yozing.';
  if (msgId) return edit(chatId, msgId, text, { kb });
  return send(chatId, text, { kb });
}
export async function showHub(chatId, which, msgId) {
  const y = which === 'y';
  return edit(chatId, msgId, y
    ? '📥 <b>Yuklash vositalari</b>\n\n<b>Kanaldan yuklash:</b> seriallarni kanal postlaridan yigʻadi.\n<b>AI yordamchi:</b> tavsif yozadi, boʻlimini aniqlaydi.\n<b>Tayyor postlar:</b> videosi kutilayotgan kino va multfilmlar.\n<b>Tik posterlar:</b> keng afishalarni tik posterga almashtiradi.\n<b>Boʻlimlarga ajratish:</b> koʻp mediani birdaniga koʻchiradi.'
    : '📢 <b>Kanal va reklama</b>\n\n<b>Avtopost:</b> kanalga oʻzi post chiqaradi.\n<b>Broadcast:</b> hamma foydalanuvchiga xabar.\n<b>Majburiy obuna:</b> kanal, guruh, bot va havolalar.', {
    kb: [...(y ? [[{ t: '📥 Kanaldan yuklash', d: 'a:im' }], [{ t: '🤖 AI yordamchi', d: 'a:ai' }], [{ t: '🗃 Tayyor postlar', d: 'a:rd:kino:1' }], [{ t: '🖼 Tik posterlar', d: 'a:tp:1' }], [{ t: '🗂 Boʻlimlarga ajratish', d: 'a:bm' }]]
      : [[{ t: '📢 Avtopost', d: 'a:ap' }], [{ t: '📣 Broadcast', d: 'a:bc' }], [{ t: '🔗 Majburiy obuna', d: 'a:ch' }]]), BACK],
  });
}
// Bir bosishda jiddiy oʻzgaradigan amallar avval soʻraladi
export const askSure = (chatId, msgId, text, yes, no) => edit(chatId, msgId, text, { kb: [[{ t: yes[0], d: yes[1], style: 'danger' }, { t: 'Yoʻq', d: no }]] });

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
