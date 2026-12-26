import { api, db, InputFile } from 'sdk';
import { OWNER_ID, TYPES, TZ_OFFSET_SEC } from '../config.js';
import { chunk, cut, esc, fmt, fmtDate, nowSec, todayStart } from '../util.js';
import { edit, em, send } from '../tg.js';
import { clearSession, setSession, setSetting } from '../store.js';
import { banKb, banned, KINDS, LEVELS, levelOf, setBan, setTrust, who } from '../guard.js';
import { logAdmin } from '../audit.js';
import { CANCEL } from './panel.js';

// Hisobot paneli: faqat asosiy admin (OWNER_ONLY). Boshqa adminlarga tugmasi ham koʻrinmaydi.
const HOME = [{ t: '🛡 Hisobot paneli', d: 'a:rp' }];
const paint = (chatId, msgId, text, kb) => (msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb }));
const pager = (act, page, pages, tail = '') => (pages < 2 ? [] : [
  ...(page > 1 ? [{ s: 'oldin', t: 'Oldingi', d: `a:${act}:${page - 1}${tail}` }] : []), ...(page < pages ? [{ s: 'keyin', t: 'Keyingi', d: `a:${act}:${page + 1}${tail}` }] : [])]);
const clamp = (page, total, size) => { const pages = Math.max(1, Math.ceil(total / size)); return [Math.min(Math.max(1, page || 1), pages), pages]; };
const BANNED = '(ban_until = -1 OR ban_until > :now)';

export async function showReport(chatId, msgId = null) {
  const p = { ':now': nowSec(), ':today': todayStart(), ':week': nowSec() - 7 * 86400 };
  const u = await db.get('SELECT count(*) AS n, sum(created_at >= :today) AS new FROM users', { ':today': p[':today'] });
  const b = (await db.get(`SELECT count(*) AS n FROM users WHERE ban_until IS NOT NULL AND ${BANNED}`, { ':now': p[':now'] })).n;
  const al = (await db.get('SELECT count(*) AS n FROM alerts WHERE created_at >= :week', { ':week': p[':week'] })).n;
  const lg = (await db.get('SELECT count(*) AS n FROM admin_log WHERE created_at >= :today', { ':today': p[':today'] })).n;
  const m = (await mediaRows()); const bad = m.filter((x) => x.miss.length).length;
  const max = await levelOf();
  return paint(chatId, msgId, `🛡 <b>Hisobot paneli</b>\n<i>Faqat sizga koʻrinadi, boshqa adminlar kira olmaydi.</i>\n\n👤 Foydalanuvchilar: <b>${fmt(u.n)}</b> (bugun +${fmt(u.new)})\n🎬 Media: <b>${fmt(m.length)}</b>, kamchiligi bor: <b>${fmt(bad)}</b>\n🧾 Bugungi admin amallari: <b>${fmt(lg)}</b>\n⚠️ 7 kunda ogohlantirish: <b>${fmt(al)}</b>\n⛔ Cheklanganlar: <b>${fmt(b)}</b>`, [
    [{ t: '🎬 Media holati', d: 'a:rpm:1:0' }, { t: '🧾 Oʻzgarishlar', d: 'a:rpl:1:0' }],
    [{ t: '📊 Toʻliq statistika', d: 'a:rps' }, { t: '👤 Foydalanuvchilar', d: 'a:rpu:1' }],
    [{ t: `⚠️ Ogohlantirishlar (${fmt(al)})`, d: 'a:rpa:1' }, { t: `⛔ Cheklanganlar (${fmt(b)})`, d: 'a:rpn:1' }],
    [{ t: `⏱ Sezgirlik: ${max ? `10 daqiqada ${max} ta video` : 'oʻchiq'}`, d: 'a:rpg' }],
    [{ t: '⬅️ Panel', d: 'a:home' }],
  ]);
}
export async function nextLevel() { const n = await levelOf(); await setSetting('guard', { n: LEVELS[(LEVELS.indexOf(n) + 1) % LEVELS.length] }); }

// ---------- Media holati ----------
async function mediaRows() {
  const rows = await db.all(`SELECT t.id, t.name, t.type, t.multi, t.views, t.created_at, t.poster IS NOT NULL AS poster, t.descr IS NOT NULL AS descr, t.imdb, t.genre, t.year, t.country, coalesce(t.alt, '') <> '' AS alt, t.posted_at, coalesce(e.seasons, 0) AS seasons, coalesce(e.eps, 0) AS eps, coalesce(e.gap, 0) AS gap
    FROM titles t LEFT JOIN (SELECT title_id, count(*) AS seasons, sum(n) AS eps, sum(top - n) AS gap FROM (SELECT title_id, season, count(*) AS n, max(number) AS top FROM episodes GROUP BY title_id, season) GROUP BY title_id) e ON e.title_id = t.id ORDER BY t.name COLLATE NOCASE`);
  return rows.map((r) => ({ ...r, miss: [r.multi && !r.eps && 'qismlari yoʻq', r.gap > 0 && `${r.gap} ta qism tushib qolgan`, !r.poster && 'afisha', !r.descr && 'tavsif', !r.imdb && 'IMDb', !r.genre && 'janr', !r.year && 'yil', !r.country && 'davlat', !r.alt && 'boshqa nomlar'].filter(Boolean) }));
}
export async function showMedia(chatId, page, onlyBad, msgId) {
  const all = await mediaRows(); const list = onlyBad ? all.filter((r) => r.miss.length) : all;
  const size = 10; const [p, pages] = clamp(page, list.length, size);
  const text = `🎬 <b>Media holati</b>: ${fmt(list.length)} ta${onlyBad ? ' (kamchiligi borlar)' : ''}\n\n${list.slice((p - 1) * size, p * size).map((r) => `${em(TYPES[r.type].slot)} <b>${esc(cut(r.name, 40))}</b> <code>#${r.id}</code>\n${r.multi ? `${r.seasons} fasl, ${fmt(r.eps)} qism, ` : ''}${fmt(r.views)} koʻrish${r.posted_at > 0 ? ', postlangan' : ''}\n${r.miss.length ? `❌ ${r.miss.join(', ')}` : '✅ toʻliq'}`).join('\n\n') || 'Hech narsa yoʻq.'}${pages > 1 ? `\n\n${p}/${pages}-sahifa` : ''}`;
  return paint(chatId, msgId, text, [pager('rpm', p, pages, `:${onlyBad ? 1 : 0}`), [{ t: onlyBad ? '🎬 Hammasi' : '❌ Faqat kamchiligi borlar', d: `a:rpm:1:${onlyBad ? 0 : 1}` }], [{ t: '📥 Fayl qilib olish', d: 'a:rpf:m' }], HOME]);
}

// ---------- Oʻzgarishlar jurnali ----------
export async function showLog(chatId, page, admin, msgId) {
  const w = admin ? 'WHERE l.admin_id = :a' : ''; const a = admin ? { ':a': admin } : {};
  const total = (await db.get(`SELECT count(*) AS n FROM admin_log l ${w}`, a)).n;
  const size = 12; const [p, pages] = clamp(page, total, size);
  const rows = await db.all(`SELECT l.*, u.first_name, u.username FROM admin_log l LEFT JOIN users u ON u.tg_id = l.admin_id ${w} ORDER BY l.id DESC LIMIT ${size} OFFSET ${(p - 1) * size}`, a);
  const staff = await db.all('SELECT l.admin_id AS id, max(u.first_name) AS name, count(*) AS n FROM admin_log l LEFT JOIN users u ON u.tg_id = l.admin_id GROUP BY l.admin_id ORDER BY n DESC LIMIT 6');
  const label = (r) => (r.admin_id === OWNER_ID ? 'Siz' : `${esc(cut(r.first_name || String(r.admin_id), 25))}${r.username ? ` @${esc(r.username)}` : ''}`);
  const text = `🧾 <b>Oʻzgarishlar</b>${total ? `: ${fmt(total)} ta` : ''}\n\n${rows.map((r) => `${fmtDate(r.created_at)}, <b>${label(r)}</b>\n${esc(r.action)}${r.detail ? `: <i>${esc(r.detail)}</i>` : ''}`).join('\n\n') || 'Hali yozuv yoʻq. Panel yaratilgan paytdan boshlab har bir amal shu yerga yoziladi.'}${pages > 1 ? `\n\n${p}/${pages}-sahifa` : ''}`;
  return paint(chatId, msgId, text, [pager('rpl', p, pages, `:${admin || 0}`), ...chunk(staff.map((s) => ({ t: `${s.id === admin ? '☑️ ' : '👤 '}${s.id === OWNER_ID ? 'Siz' : cut(s.name || String(s.id), 18)} (${fmt(s.n)})`, d: `a:rpl:1:${s.id === admin ? 0 : s.id}` })), 2), HOME]);
}

// ---------- Toʻliq statistika ----------
const table = (rows) => `<pre>${rows.map(([l, n]) => cut(l, 20).padEnd(20) + String(typeof n === 'number' || n == null ? fmt(n) : n).padStart(8)).join('\n')}</pre>`;
export async function showFullStats(chatId, msgId) {
  const now = nowSec(); const today = todayStart(); const day = `(created_at + ${TZ_OFFSET_SEC}) / 86400`;
  const u = await db.get(`SELECT count(*) AS total, sum(bot_blocked) AS blocked, sum(username IS NOT NULL) AS named, sum(ref_by IS NOT NULL) AS refs, sum(created_at >= :t) AS d1, sum(created_at >= :w) AS d7, sum(created_at >= :m) AS d30,
    sum(last_active_at >= :now - 3600) AS a1, sum(last_active_at >= :now - 86400) AS a24, sum(last_active_at >= :w) AS a7, sum(last_active_at >= :m) AS a30 FROM users`, { ':t': today, ':w': now - 7 * 86400, ':m': now - 30 * 86400, ':now': now });
  const v = await db.get('SELECT sum(created_at >= :t) AS d1, sum(created_at >= :w) AS d7, count(*) AS d30, count(DISTINCT user_id) AS people FROM views WHERE created_at >= :m', { ':t': today, ':w': now - 7 * 86400, ':m': now - 30 * 86400 });
  const nu = await db.all(`SELECT ${day} AS d, count(*) AS n FROM users WHERE created_at >= :s GROUP BY d`, { ':s': today - 6 * 86400 });
  const nv = await db.all(`SELECT ${day} AS d, count(*) AS n FROM views WHERE created_at >= :s GROUP BY d`, { ':s': today - 6 * 86400 });
  const types = await db.all('SELECT type, count(*) AS n, sum(views) AS v FROM titles GROUP BY type');
  const c = await db.get('SELECT (SELECT count(*) FROM episodes) AS eps, (SELECT count(*) FROM favorites) AS fav, (SELECT count(*) FROM ratings) AS rate, (SELECT round(avg(stars), 1) FROM ratings) AS avg, (SELECT count(*) FROM requests) AS rq, (SELECT count(*) FROM admins) AS adm, (SELECT sum(views) FROM titles) AS views');
  const top = await db.all('SELECT name, views FROM titles WHERE views > 0 ORDER BY views DESC LIMIT 10');
  const refs = await db.all('SELECT r.first_name AS name, count(*) AS n FROM users x JOIN users r ON r.tg_id = x.ref_by GROUP BY x.ref_by ORDER BY n DESC LIMIT 5');
  const want = await db.all('SELECT max(text) AS text, count(*) AS n FROM requests GROUP BY norm ORDER BY n DESC LIMIT 5');
  const gate = await db.all('SELECT c.title, count(j.user_id) AS seen, sum(j.joined_at IS NOT NULL) AS ok FROM channels c LEFT JOIN channel_joins j ON j.chat_id = c.chat_id WHERE c.active = 1 GROUP BY c.id LIMIT 6');
  const today0 = Math.floor((now + TZ_OFFSET_SEC) / 86400);
  const days = Array.from({ length: 7 }, (_, i) => { const d = today0 - i; return [fmtDate(d * 86400 - TZ_OFFSET_SEC).slice(0, 5), nu.find((x) => x.d === d)?.n || 0, nv.find((x) => x.d === d)?.n || 0]; });
  const list = (h, rows, f) => (rows.length ? `\n${h}\n${rows.map(f).join('\n')}\n` : '');
  const text = `📊 <b>Toʻliq statistika</b>\n\n👥 <b>Foydalanuvchilar</b>\n${table([['Jami', u.total], ['Bugun qoʻshildi', u.d1], ['7 kunda', u.d7], ['30 kunda', u.d30], ['Hozir faol (1 soat)', u.a1], ['24 soatda faol', u.a24], ['7 kunda faol', u.a7], ['30 kunda faol', u.a30], ['Referal bilan', u.refs], ['Username bor', u.named], ['Botni bloklagan', u.blocked]])}`
    + `\n📅 <b>Kunma-kun</b> (yangi / koʻrish)\n<pre>${days.map(([d, a, b]) => `${d}${fmt(a).padStart(9)}${fmt(b).padStart(10)}`).join('\n')}</pre>`
    + `\n▶️ <b>Koʻrishlar</b>\n${table([['Bugun', v.d1], ['7 kunda', v.d7], ['30 kunda', v.d30], ['30 kunda koʻrgan odam', v.people], ['Jami ochilgan', c.views]])}`
    + `\n🗂 <b>Katalog</b>\n${table([...Object.keys(TYPES).map((k) => { const t = types.find((x) => x.type === k); return [TYPES[k].many, t?.n || 0]; }), ['Qismlar', c.eps], ['Saqlanganlar', c.fav], ['Baholar', c.rate], ['Oʻrtacha baho', c.avg == null ? '-' : String(c.avg)], ['Soʻrovlar', c.rq], ['Qoʻshimcha adminlar', c.adm]])}`
    + list('🔥 <b>Eng koʻp ochilgan</b>', top, (t, i) => `${i + 1}. ${esc(cut(t.name, 35))}: ${fmt(t.views)}`)
    + list('🔗 <b>Majburiy obuna</b> (soʻralgan / bajargan)', gate, (g) => `${esc(cut(g.title, 30))}: ${fmt(g.seen)} / ${fmt(g.ok)}`)
    + list('👥 <b>Eng koʻp taklif qilgan</b>', refs, (r) => `${esc(cut(r.name || 'Ismsiz', 30))}: ${fmt(r.n)}`)
    + list('🙋 <b>Eng koʻp soʻralgan</b>', want, (r) => `${esc(cut(r.text, 35))}: ${fmt(r.n)}`)
    + `\n<i>${fmtDate(now)}, Toshkent vaqti</i>`;
  return paint(chatId, msgId, text, [[{ t: '🔄 Yangilash', d: 'a:rps' }], HOME]);
}

// ---------- Foydalanuvchilar ----------
const line = (r) => `${banned(r) ? '⛔ ' : ''}<b>${esc(cut(r.first_name || 'Ismsiz', 25))}</b>${r.username ? ` @${esc(r.username)}` : ''}\n<code>${r.tg_id}</code>`;
const picks = (rows) => chunk(rows.map((r) => ({ t: `${banned(r) ? '⛔ ' : '👤 '}${cut(r.first_name || String(r.tg_id), 18)}`, d: `a:rpc:${r.tg_id}` })), 2);
export async function showUsers(chatId, page, msgId, onlyBanned = false) {
  const w = onlyBanned ? `WHERE ban_until IS NOT NULL AND ${BANNED}` : ''; const a = onlyBanned ? { ':now': nowSec() } : {};
  const total = (await db.get(`SELECT count(*) AS n FROM users ${w}`, a)).n;
  const size = 10; const [p, pages] = clamp(page, total, size);
  const rows = await db.all(`SELECT * FROM users ${w} ORDER BY created_at DESC, tg_id LIMIT ${size} OFFSET ${(p - 1) * size}`, a);
  const text = `${onlyBanned ? '⛔ <b>Cheklanganlar</b>' : '👤 <b>Foydalanuvchilar</b>'}: ${fmt(total)} ta\n\n${rows.map((r) => `${line(r)}, ${onlyBanned ? (r.ban_until === -1 ? 'butunlay' : `${fmtDate(r.ban_until)} gacha`) : `${fmtDate(r.created_at).slice(0, 10)} dan`}`).join('\n\n') || 'Hech kim yoʻq.'}${pages > 1 ? `\n\n${p}/${pages}-sahifa` : ''}`;
  return paint(chatId, msgId, text, [...picks(rows), pager(onlyBanned ? 'rpn' : 'rpu', p, pages), onlyBanned ? [] : [{ t: '🔎 Qidirish', d: 'a:rpq' }, { t: '📥 Fayl qilib olish', d: 'a:rpf:u' }], HOME]);
}
export async function askUser(chatId, userId) {
  await setSession(userId, 'rp_user');
  return send(chatId, '🔎 Foydalanuvchining ID raqami, @username i yoki ismini yozing.', { kb: [CANCEL] });
}
export async function findUser(chatId, userId, text) {
  const q = text.trim().replace(/^@/, '');
  const rows = /^\d{4,}$/.test(q) ? await db.all('SELECT * FROM users WHERE tg_id = :v', { ':v': Number(q) })
    : await db.all('SELECT * FROM users WHERE lower(username) = lower(:v) OR instr(lower(first_name), lower(:v)) > 0 OR instr(lower(username), lower(:v)) > 0 ORDER BY lower(username) = lower(:v) DESC, last_active_at DESC LIMIT 10', { ':v': q });
  if (!rows.length) return send(chatId, 'Bunday foydalanuvchi topilmadi. Boshqacha yozib koʻring.', { kb: [CANCEL] });
  await clearSession(userId);
  return rows.length === 1 ? showUser(chatId, rows[0].tg_id) : send(chatId, `🔎 Topildi: ${rows.length} ta\n\n${rows.map(line).join('\n\n')}`, { kb: [...picks(rows), HOME] });
}
export async function showUser(chatId, id, msgId = null) {
  const u = await db.get('SELECT * FROM users WHERE tg_id = :u', { ':u': id });
  if (!u) return send(chatId, 'Foydalanuvchi topilmadi.', { kb: [HOME] });
  const s = await db.get('SELECT (SELECT count(*) FROM views WHERE user_id = :u) AS v, (SELECT count(*) FROM favorites WHERE user_id = :u) AS f, (SELECT count(*) FROM ratings WHERE user_id = :u) AS r, (SELECT count(*) FROM users WHERE ref_by = :u) AS refs, (SELECT count(*) FROM alerts WHERE user_id = :u) AS al, (SELECT 1 FROM admins WHERE tg_id = :u) AS adm', { ':u': id });
  const last = await db.all('SELECT t.name, v.created_at FROM views v JOIN titles t ON t.id = v.title_id WHERE v.user_id = :u ORDER BY v.id DESC LIMIT 5', { ':u': id });
  const staff = id === OWNER_ID || s.adm;
  const text = `👤 ${who(u)}\n\nHolati: ${id === OWNER_ID ? 'asosiy admin' : s.adm ? 'admin' : banned(u) ? `⛔ cheklangan, ${u.ban_until === -1 ? 'butunlay' : `${fmtDate(u.ban_until)} gacha`}` : u.bot_blocked ? 'botni bloklagan' : '✅ faol'}${u.trust ? ', eʼtiborsiz qoldirilgan' : ''}\nQoʻshilgan: ${fmtDate(u.created_at)}\nOxirgi faollik: ${u.last_active_at ? fmtDate(u.last_active_at) : 'botga kirmagan'}\nKoʻrishlari: ${fmt(s.v)}, saqlagan: ${fmt(s.f)}, baholagan: ${fmt(s.r)}\nTaklif qilgan: ${fmt(s.refs)} kishi\nOgohlantirishlar: ${fmt(s.al)}${last.length ? `\n\n<b>Oxirgi koʻrganlari</b>\n${last.map((x) => `${fmtDate(x.created_at)}: ${esc(cut(x.name, 35))}`).join('\n')}` : ''}`;
  return paint(chatId, msgId, text, [
    ...(staff ? [] : banned(u) ? [[{ t: '✅ Cheklovni olib tashlash', d: `a:rpb:${id}:x`, style: 'success' }]] : banKb(id)),
    staff ? [] : [u.trust ? { t: '👁 Yana kuzatish', d: `a:rpi:${id}:x` } : { t: '🙈 Eʼtiborsiz qoldirish', d: `a:rpi:${id}` }],
    [{ t: '👤 Foydalanuvchilar', d: 'a:rpu:1' }], HOME,
  ]);
}
// days: '1' | '7' | '30' | '0' (butunlay) | 'x' (olib tashlash)
export async function banUser(chatId, id, days, msgId) {
  const u = await db.get('SELECT first_name, username, (SELECT 1 FROM admins WHERE tg_id = :u) AS adm FROM users WHERE tg_id = :u', { ':u': id });
  if (!u || id === OWNER_ID || u.adm || !['1', '7', '30', '0', 'x'].includes(days)) return null;
  await setBan(id, days === 'x' ? null : Number(days));
  await logAdmin(OWNER_ID, days === 'x' ? 'Cheklovni olib tashladi' : days === '0' ? 'Foydalanuvchini blokladi' : `Foydalanuvchini ${days} kunga chekladi`, `${u.first_name || ''}${u.username ? ` @${u.username}` : ''} ${id}`);
  await showUser(chatId, id, msgId);
  return true;
}
export async function ignoreUser(chatId, id, off, msgId) { await setTrust(id, !off); return showUser(chatId, id, msgId); }

export async function showAlerts(chatId, page, msgId) {
  const total = (await db.get('SELECT count(*) AS n FROM alerts')).n;
  const size = 6; const [p, pages] = clamp(page, total, size);
  const rows = await db.all(`SELECT a.*, u.first_name, u.username, u.ban_until, a.user_id AS tg_id FROM alerts a LEFT JOIN users u ON u.tg_id = a.user_id ORDER BY a.id DESC LIMIT ${size} OFFSET ${(p - 1) * size}`);
  const uniq = [...new Map(rows.map((r) => [r.tg_id, r])).values()];
  return paint(chatId, msgId, `⚠️ <b>Ogohlantirishlar</b>: ${fmt(total)} ta\n\n${rows.map((r) => `${fmtDate(r.created_at)}, ${KINDS[r.kind] || r.kind}\n${line(r)}\n<i>${esc(cut(r.detail || '', 110))}</i>`).join('\n\n') || 'Hozircha shubhali holat yoʻq.'}${pages > 1 ? `\n\n${p}/${pages}-sahifa` : ''}`, [...picks(uniq), pager('rpa', p, pages), HOME]);
}

// ---------- Fayl (CSV): Google Sheets yoki Excelda ochiladi. Qatorlarni baza yigʻadi: protsessor vaqti tejaladi ----------
const cell = (x) => `'"' || CASE WHEN substr(${x}, 1, 1) IN ('=', '+', '-', '@') THEN '''' ELSE '' END || replace(replace(coalesce(${x}, ''), '"', '""'), char(10), ' ') || '"'`; // formula boʻlib ishlab ketmasin
const when = (x) => `CASE WHEN ${x} > 0 THEN strftime('%Y-%m-%d %H:%M', ${x} + ${TZ_OFFSET_SEC}, 'unixepoch') ELSE '' END`;
export async function sendFile(chatId, kind) {
  let head; let sql; let name; let total;
  if (kind === 'u') {
    name = 'foydalanuvchilar'; head = 'ID,Username,Ism,Qoshilgan,Oxirgi faollik,Botni bloklagan,Cheklov,Taklif qilgan ID';
    sql = `tg_id || ',' || ${cell('username')} || ',' || ${cell('first_name')} || ',' || ${when('created_at')} || ',' || ${when('last_active_at')} || ',' || CASE bot_blocked WHEN 1 THEN 'ha' ELSE '' END || ',' || CASE WHEN ban_until = -1 THEN 'butunlay' ELSE ${when('coalesce(ban_until, 0)')} END || ',' || coalesce(ref_by, '')`;
    total = (await db.get('SELECT count(*) AS n FROM users')).n;
  } else {
    const rows = await mediaRows(); total = rows.length; name = 'media-holati';
    head = 'ID,Nomi,Bolimi,Fasllar,Qismlar,Korishlar,Yili,IMDb,Yuklangan,Kamchiliklari';
    const q = (s) => { const t = String(s ?? ''); return `"${/^[=+\-@]/.test(t) ? "'" : ''}${t.replace(/"/g, '""')}"`; };
    sql = null; head += `\n${rows.map((r) => [r.id, q(r.name), TYPES[r.type].many, r.seasons, r.eps, r.views, q(r.year), q(r.imdb), fmtDate(r.created_at), q(r.miss.join(', '))].join(',')).join('\n')}`;
  }
  let body = head;
  for (let off = 0; sql && off < total; off += 5000) body += `\n${(await db.get(`SELECT group_concat(l, char(10)) AS s FROM (SELECT ${sql} AS l FROM users ORDER BY created_at, tg_id LIMIT 5000 OFFSET ${off})`)).s}`;
  await api.sendDocument({ chat_id: chatId, document: new InputFile(new TextEncoder().encode(`\uFEFF${body}`), `cinego-${name}.csv`, { type: 'text/csv' }), caption: `${fmt(total)} ta qator. Google Sheets yoki Excelda ochiladi.` });
}
