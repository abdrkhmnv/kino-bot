import { api, db, kv, tasks } from 'sdk';
import { TYPES } from '../config.js';
import { chunk, cut, esc, fmt, norm, nowSec } from '../util.js';
import { edit, mediaOf, send } from '../tg.js';
import { clearSession, setSession } from '../store.js';
import { bestOf, guessName, matchName, parseEpisode, parseNames, qualityOf } from '../names.js';
import { FIELDS, parseMeta } from '../meta.js';
import { noteNew } from '../notify.js';
import { CANCEL, HUB } from './panel.js';
import { checkChannel } from './manage.js';
import { ranges } from './media.js';

// Kanaldan yuklash ikki bosqichda:
// 1) kanal postlari bir marta koʻrib chiqiladi, videolari src_posts ga yoziladi;
// 2) admin yozgan nomlar shu roʻyxatdan qidiriladi, hisobot chiqadi, tasdiqlansa seriallarga yoziladi.
// Bot kanal tarixini oʻqiy olmaydi, shuning uchun har post admin chatiga uzatilib, darhol oʻchiriladi.
const SCAN = 20; // bitta chaqiruvda koʻriladigan post (Cloudflare: 50 ta tashqi soʻrov)
const SCAN_DELAY = 10;
const MENU = [{ t: '⬅️ Kanaldan yuklash', d: 'a:im' }];

const link = (chat, username, id) => (username ? `https://t.me/${username}/${id}` : `https://t.me/c/${String(chat).replace(/^-100/, '')}/${id}`);

// ---------- Boʻlim oynasi ----------
export async function showImport(chatId, msgId = null) {
  const rows = await db.all('SELECT c.*, (SELECT count(*) FROM src_posts p WHERE p.chat_id = c.chat_id) AS n FROM src_channels c ORDER BY c.title');
  const last = await db.get("SELECT i.id, (SELECT count(*) FROM episodes e WHERE e.import_id = i.id) AS n FROM imports i WHERE i.status = 'done' ORDER BY i.id DESC LIMIT 1");
  const ready = rows.some((c) => c.n);
  const text = '📥 <b>Kanaldan yuklash</b>\n\n' + (rows.length
    ? rows.map((c) => `<b>${esc(c.title)}</b>: ${fmt(c.n)} ta video topilgan${c.status === 'scan' ? `, koʻrilmoqda (${fmt(c.next_id - 1)} / ${fmt(c.last_id)})` : ''}`).join('\n')
      + '\n\n🔔 yoqilgan kanalda chiqqan yangi qism botdagi serialga oʻzi qoʻshiladi.'
    : 'Avval kanal postlari koʻrib chiqiladi, keyin serial nomlarini yozasiz. Bot nomlarni topib, fasl va qismlarga ajratadi.');
  const kb = [
    ready ? [{ t: '📃 Kanaldagi seriallar roʻyxati', d: 'a:iml', style: 'success' }] : [],
    ready ? [{ t: '📝 Nomlarni oʻzim yozaman', d: 'a:imn' }] : [],
    ...rows.map((c) => [{ t: `${c.auto ? '🔔' : '🔕'} ${cut(c.title, 30)}`, d: `a:ima:${c.chat_id}` },
      ...(c.status === 'scan' ? [{ t: '⏹ Toʻxtatish', d: `a:imstop:${c.chat_id}` }] : [])]),
    [{ t: rows.length ? '🔄 Kanal qoʻshish yoki davom ettirish' : '➕ Kanalni koʻrib chiqish', d: 'a:imc' }],
    last?.n ? [{ t: '↩️ Oxirgi yuklashni bekor qilish', d: `a:imu:${last.id}` }] : [], HUB.y,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function toggleAuto(id) {
  await db.run('UPDATE src_channels SET auto = 1 - auto WHERE chat_id = :c', { ':c': id });
}

// ---------- 1-bosqich: kanalni koʻrib chiqish ----------
export async function askSource(chatId, userId, msgId) {
  await setSession(userId, 'im_ch');
  return edit(chatId, msgId, '📥 <b>Qaysi kanal?</b>\n\n1. Botni kanalga <b>admin</b> qiling.\n2. Kanaldagi <b>eng oxirgi post havolasini</b> yuboring (postni bosib, “Havolani nusxalash”). Postni forward qilsangiz ham boʻladi.\n\n'
    + 'Kanal boshidan oʻsha postgacha koʻriladi. Faqat bir qismi kerak boʻlsa, birinchi va oxirgi post havolasini bitta xabarda yuboring.\n\n'
    + 'Kanalda “Kontentni saqlashni taqiqlash” yoqilgan boʻlsa, avval oʻchiring.', { kb: [CANCEL] });
}

// Telegram koʻp uzatishda kuttiradi: amalda daqiqasiga 40 ta post atrofida
const eta = (n) => { const m = Math.max(1, Math.ceil(n / 40)); return m < 90 ? `taxminan ${m} daqiqa` : `taxminan ${Math.round(m / 60)} soat`; };

function parseRange(message) {
  const links = [...(message.text || '').matchAll(/t\.me\/(?:c\/(\d+)|([A-Za-z]\w{3,31}))\/(\d+)/g)];
  if (links.length) {
    const ref = links[0][1] ? Number(`-100${links[0][1]}`) : `@${links[0][2]}`;
    const ids = links.slice(0, 2).map((l) => Number(l[3]));
    return { ref, from: ids.length > 1 ? Math.min(...ids) : null, to: Math.max(...ids) };
  }
  const o = message.forward_origin;
  return o?.type === 'channel' ? { ref: o.chat.id, from: null, to: o.message_id } : null;
}

export async function gotSource(chatId, userId, message) {
  const r = parseRange(message);
  if (!r?.to) return send(chatId, 'Post havolasi kerak. Masalan: <code>https://t.me/kanal/1250</code>', { kb: [CANCEL] });
  const { chat, error } = await checkChannel(r.ref);
  if (error) return send(chatId, error, { kb: [CANCEL] });
  const old = await db.get('SELECT * FROM src_channels WHERE chat_id = :c', { ':c': chat.id });
  const from = r.from ?? old?.next_id ?? 1;
  await clearSession(userId);
  if (from > r.to) {
    await send(chatId, 'Bu postgacha hammasi koʻrib chiqilgan ✅');
    return showImport(chatId);
  }
  const m = await send(chatId, `🔎 <b>${esc(chat.title)}</b>: ${fmt(r.to - from + 1)} ta post koʻriladi, ${eta(r.to - from + 1)}.\n\nBu vaqtda shu chatda postlar bir lahza koʻrinib, oʻchib turadi. Bu normal holat.`,
    { kb: [[{ t: '⏹ Toʻxtatish', d: `a:imstop:${chat.id}`, style: 'danger' }]] });
  await db.run(`INSERT INTO src_channels (chat_id, title, username, next_id, last_id, status, admin_id, progress_msg_id, updated_at)
    VALUES (:c, :t, :u, :n, :l, 'scan', :a, :m, :now)
    ON CONFLICT(chat_id) DO UPDATE SET title = :t, username = :u, next_id = :n, last_id = :l, status = 'scan', locked = 0, admin_id = :a, progress_msg_id = :m, updated_at = :now`,
  { ':c': chat.id, ':t': chat.title, ':u': chat.username || null, ':n': from, ':l': r.to, ':a': userId, ':m': m?.message_id || null, ':now': nowSec() });
  return tasks.enqueue('scan', { chat: chat.id, next: from });
}

export async function stopScan(id) {
  await db.run("UPDATE src_channels SET status = 'idle' WHERE chat_id = :c", { ':c': id });
}

// Videoli post -> src_posts yozuvi
function postRow(chat, id, message) {
  const m = mediaOf(message);
  if (!m) return null;
  const f = message.video || message.document;
  const cap = `${(message.caption || '').slice(0, 500)}\n${m.name || ''}`.trim();
  const { season, num } = parseEpisode(cap);
  return [`INSERT INTO src_posts (chat_id, msg_id, kind, file_id, w, h, size, cover, cap, search, season, num)
    VALUES (:c, :i, :k, :f, :w, :h, :z, :v, :cap, :s, :se, :n)
    ON CONFLICT(chat_id, msg_id) DO UPDATE SET kind = :k, file_id = :f, w = :w, h = :h, size = :z, cover = :v, cap = :cap, search = :s, season = :se, num = :n`,
  { ':c': chat, ':i': id, ':k': m.kind, ':f': m.file_id, ':w': f.width || 0, ':h': f.height || 0, ':z': f.file_size || 0,
    ':v': m.cover || null, ':cap': cap, ':s': norm(cap), ':se': season, ':n': num }];
}

export async function scan({ chat, next }) {
  const lock = await db.run("UPDATE src_channels SET updated_at = :now WHERE chat_id = :c AND status = 'scan' AND next_id = :n", { ':c': chat, ':n': next, ':now': nowSec() });
  if (!lock.rowsAffected) return;
  const ch = await db.get('SELECT * FROM src_channels WHERE chat_id = :c', { ':c': chat });
  const temp = []; const rows = [];
  let id = next; let delay = SCAN_DELAY; let locked = 0; let stop = null;
  for (; id <= ch.last_id && id < next + SCAN; id++) {
    try {
      const m = await api.forwardMessage({ chat_id: ch.admin_id, from_chat_id: chat, message_id: id, disable_notification: true });
      temp.push(m.message_id);
      const row = postRow(chat, id, m);
      if (row) rows.push(row);
    } catch (e) {
      const d = String(e?.description || '').toLowerCase();
      if (e?.code === 429) { delay = (Number(e.parameters?.retry_after) || 15) + 1; break; }
      if (e?.code === 403 || /chat not found|not a member|not enough rights/.test(d)) { stop = d; break; }
      if (e?.code !== 400) { // tarmoq yoki server xatosi: shu postdan qayta, ikkinchi marta ham boʻlsa oʻtkazib yuboriladi
        if (await kv.add(`scanerr:${chat}:${id}`, 1, { ttl: 86400 })) { delay = 30; break; }
        locked++;
        continue;
      }
      if (/can't be forwarded|restricted|protected/.test(d)) locked++; // qolgani: oʻchirilgan post
    }
  }
  if (temp.length) { try { await api.deleteMessages({ chat_id: ch.admin_id, message_ids: temp }); } catch (_) { /* tozalash muhim emas */ } }
  const done = !!stop || id > ch.last_id;
  await db.batch([...rows, ['UPDATE src_channels SET next_id = :i, locked = locked + :k, status = CASE WHEN :d = 1 THEN \'idle\' ELSE status END, updated_at = :now WHERE chat_id = :c AND next_id = :n',
    { ':i': id, ':k': locked, ':d': done ? 1 : 0, ':now': nowSec() + delay, ':c': chat, ':n': next }]]);

  if (!done) {
    await tasks.enqueue('scan', { chat, next: id }, { delay });
    const wait = delay > 40; // Telegram kuttirgan: xabarda koʻrinsin
    if (ch.progress_msg_id && (wait || Math.floor((next - 1) / SCAN) % 3 === 0)) {
      const { n } = await db.get('SELECT count(*) AS n FROM src_posts WHERE chat_id = :c', { ':c': chat });
      try {
        await edit(ch.admin_id, ch.progress_msg_id, `🔎 <b>${esc(ch.title)}</b>: ${fmt(id - 1)} / ${fmt(ch.last_id)} post koʻrildi\nTopilgan video: <b>${fmt(n)}</b>\nQoldi: ${eta(ch.last_id - id + 1)}${wait ? `\n\n⏳ Telegram tezlikni chekladi. Taxminan ${Math.ceil(delay / 60)} daqiqadan keyin oʻzi davom etadi, hech narsa bosish shart emas.` : ''}`,
          { kb: [[{ t: '⏹ Toʻxtatish', d: `a:imstop:${chat}`, style: 'danger' }]], strict: true });
      } catch (_) { /* keyingi safar */ }
    }
    return;
  }
  const { n } = await db.get('SELECT count(*) AS n FROM src_posts WHERE chat_id = :c', { ':c': chat });
  const locks = ch.locked + locked;
  if (stop) await send(ch.admin_id, `⚠️ <b>${esc(ch.title)}</b>: bot kanalga kira olmadi. Uni kanalga admin qilib, qaytadan davom ettiring. Koʻrilganlari saqlandi (${fmt(n)} ta video).`, { kb: [MENU] });
  else if (!n && locks) await send(ch.admin_id, `⚠️ <b>${esc(ch.title)}</b>: videolarni olib boʻlmadi. Kanal sozlamalarida “Kontentni saqlashni taqiqlash” ni oʻchiring, keyin birinchi va oxirgi post havolasini qayta yuboring.`, { kb: [MENU] });
  else await send(ch.admin_id, `✅ <b>${esc(ch.title)}</b> koʻrib chiqildi: <b>${fmt(n)}</b> ta video topildi.\n\nEndi roʻyxatdan seriallarni tanlang yoki nomlarini oʻzingiz yozing.`, { kb: [n ? [{ t: '📃 Seriallar roʻyxati', d: 'a:iml', style: 'success' }, { t: '📝 Oʻzim yozaman', d: 'a:imn' }] : [], MENU] });
}

// ---------- 2-bosqich: nomlar -> hisobot ----------
export async function askNames(chatId, userId, msgId) {
  await setSession(userId, 'im_names');
  return edit(chatId, msgId, '📝 <b>Serial nomlari</b>\n\nHar bir qatorga bittadan nom yozing, bitta xabarda 100 tagacha:\n\n<code>Pingvin\nEski mahalla\nGoblin = Гоблин</code>\n\n'
    + 'Kanalda nomi ikki xil yozilgan boʻlsa, <code>=</code> bilan qoʻshing. Avval hisobot chiqadi, tasdiqlamaguningizcha hech narsa saqlanmaydi.', { kb: [CANCEL] });
}

const start = async (id) => {
  const r = await db.get('SELECT seq FROM imports WHERE id = :i', { ':i': id });
  await tasks.enqueue('importRun', { id, seq: r.seq });
};

export async function gotNames(chatId, userId, text) {
  const names = parseNames(text);
  if (!names.length) return send(chatId, 'Nomlarni yozing, har qatorda bittadan.', { kb: [CANCEL] });
  await clearSession(userId);
  return createImport(chatId, userId, names);
}

async function createImport(chatId, userId, names) {
  // Tasdiqlanmay qolgan eski hisobotlar kerak emas
  await db.batch([
    ["UPDATE imports SET status = 'cancel' WHERE admin_id = :a AND status IN ('match', 'preview')", { ':a': userId }],
    ["DELETE FROM import_eps WHERE import_id IN (SELECT id FROM imports WHERE status NOT IN ('match', 'preview', 'save'))", {}],
    ["DELETE FROM import_names WHERE import_id IN (SELECT id FROM imports WHERE status NOT IN ('match', 'preview', 'save'))", {}],
  ]);
  const { id } = (await db.run("INSERT INTO imports (admin_id, status, updated_at) VALUES (:a, 'match', :now) RETURNING id", { ':a': userId, ':now': nowSec() })).rows[0];
  await db.run("INSERT INTO import_names (import_id, pos, names) SELECT :i, key, value FROM json_each(:j)", { ':i': id, ':j': JSON.stringify(names.map((n) => JSON.stringify(n))) });
  await start(id);
  return send(chatId, `🔎 ${names.length} ta nom qidirilmoqda. Hisobot shu yerga keladi.`);
}

// ---------- Kanaldagi nomlar roʻyxati ----------
const GUESS = 150; // bitta chaqiruvda nomi aniqlanadigan post
const PER = 15;

export async function openNames(chatId, userId) {
  const { n } = await db.get('SELECT count(*) AS n FROM src_posts WHERE guess IS NULL');
  if (n > GUESS) await send(chatId, `📃 Roʻyxat tuzilmoqda (${fmt(n)} ta video). Tayyor boʻlgach shu yerga keladi.`);
  await tasks.enqueue('nameList', { chat: chatId });
}

export async function buildNames({ chat }) {
  const rows = await db.all('SELECT chat_id, msg_id, cap FROM src_posts WHERE guess IS NULL LIMIT :l', { ':l': GUESS });
  if (rows.length) {
    const j = JSON.stringify(rows.map((r) => { const g = guessName(r.cap); return [r.chat_id, r.msg_id, g, norm(g)]; }));
    await db.run(`UPDATE src_posts SET guess = j.g, gkey = j.k FROM (SELECT json_extract(value, '$[0]') AS c, json_extract(value, '$[1]') AS m,
      json_extract(value, '$[2]') AS g, json_extract(value, '$[3]') AS k FROM json_each(:j)) AS j WHERE src_posts.chat_id = j.c AND src_posts.msg_id = j.m`, { ':j': j });
  }
  if (rows.length === GUESS) { await tasks.enqueue('nameList', { chat }); return; }
  // Raqamli qismi bor nomlar. Belgilanganlari va tartib raqami saqlanib qoladi
  await db.batch([
    ['UPDATE src_names SET n = 0', {}],
    [`INSERT INTO src_names (key, name, n, eps)
      SELECT gkey, min(guess), count(*), count(DISTINCT coalesce(season, 1) || ':' || num) FROM src_posts WHERE gkey <> '' AND num IS NOT NULL GROUP BY gkey
      ON CONFLICT(key) DO UPDATE SET name = excluded.name, n = excluded.n, eps = excluded.eps`, {}],
    ['DELETE FROM src_names WHERE n = 0', {}],
  ]);
  await showNames(chat, 1);
}

export async function showNames(chatId, page = 1, msgId = null) {
  const c = await db.get('SELECT count(*) AS n, coalesce(sum(picked), 0) AS k FROM src_names');
  if (!c.n) return send(chatId, 'Post matnlaridan serial nomi topilmadi. Nomlarni oʻzingiz yozib koʻring.', { kb: [[{ t: '📝 Nomlarni yozish', d: 'a:imn' }], MENU] });
  const pages = Math.ceil(c.n / PER);
  const p = Math.min(Math.max(1, page || 1), pages);
  const rows = await db.all(`SELECT s.*, EXISTS (SELECT 1 FROM titles t WHERE t.multi = 1 AND t.search = s.key) AS have
    FROM src_names s ORDER BY s.eps DESC, s.name LIMIT :l OFFSET :o`, { ':l': PER, ':o': (p - 1) * PER });
  const { m } = await db.get("SELECT count(*) AS m FROM src_posts WHERE guess IS NOT NULL AND (num IS NULL OR gkey = '')");
  const text = `📃 <b>Kanaldagi seriallar: ${fmt(c.n)} ta</b>\n\nKeraklilarini belgilang, keyin <b>Hisobot olish</b> ni bosing. Yonidagi son: nechta qism bor. 🟢 botda bor.`
    + (m ? `\n\n<i>${fmt(m)} ta videoda nom yoki qism raqami aniqlanmadi (kino, treyler va hokazo).</i>` : '');
  const kb = [
    ...rows.map((r) => [{ t: `${r.picked ? '✅' : '▫️'} ${cut(r.name, 34)}: ${r.eps}${r.have ? ' 🟢' : ''}`, d: `a:imp:${r.id}:${p}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:imo:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:imo:${p < pages ? p + 1 : 1}` }] : [],
    [{ t: '☑️ Hammasini belgilash', d: `a:imk:1:${p}` }, ...(c.k ? [{ t: '✖️ Tozalash', d: `a:imk:0:${p}` }] : [])],
    c.k ? [{ t: `📋 Hisobot olish (${fmt(c.k)} ta)`, d: 'a:img', style: 'success' }] : [], MENU,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export const pickName = (id) => db.run('UPDATE src_names SET picked = 1 - picked WHERE id = :i', { ':i': id });
export const pickAll = (on) => db.run('UPDATE src_names SET picked = :v', { ':v': on ? 1 : 0 });

export async function reportPicked(chatId, userId) {
  const rows = await db.all('SELECT id, name FROM src_names WHERE picked = 1 ORDER BY eps DESC, name LIMIT 100');
  if (!rows.length) return null;
  await db.run('UPDATE src_names SET picked = 0 WHERE id IN (SELECT value FROM json_each(:j))', { ':j': JSON.stringify(rows.map((r) => r.id)) });
  const { n } = await db.get('SELECT count(*) AS n FROM src_names WHERE picked = 1');
  await createImport(chatId, userId, rows.map((r) => [r.name]));
  if (n) await send(chatId, `Bir hisobotga 100 ta serial sigʻadi. Qolgan ${fmt(n)} tasi belgilangan holda turibdi: buni saqlagach, roʻyxatdan yana <b>Hisobot olish</b> ni bosing.`);
  return true;
}

async function matchOne(imp, row, all) {
  const names = JSON.parse(row.names);
  const args = {};
  const cond = names.map((n, i) => { args[`:q${i}`] = norm(n); return `instr(search, :q${i}) > 0`; }).join(' OR ');
  const posts = await db.all(`SELECT chat_id, msg_id, w, h, size, cap, search, season, num FROM src_posts WHERE ${cond} ORDER BY msg_id LIMIT 2000`, args);
  // Roʻyxatdagi uzunroq nomlar ("Naruto" uchun "Naruto Shippuden"): ularning postlari bu yerga tushmaydi
  const mine = names.map(norm);
  const longer = all.flat().filter((n) => !mine.includes(norm(n)) && mine.some((m) => ` ${norm(n)} `.includes(` ${m} `)));
  const good = []; const odd = {}; let noNum = 0;
  for (const p of posts) {
    const res = names.map((n) => matchName(p.cap, n)).filter((r) => r != null);
    if (!res.length) continue;
    if (!res.includes('')) {
      if (longer.some((n) => matchName(p.cap, n) === '')) continue;
      if (!imp.loose) { odd[res[0]] = (odd[res[0]] || 0) + 1; continue; }
    }
    if (p.num) good.push(p); else noNum++;
  }
  const best = bestOf(good);
  const t = await db.get('SELECT id FROM titles WHERE multi = 1 AND search = :s ORDER BY id LIMIT 1', { ':s': norm(names[0]) });
  const have = new Set(t ? (await db.all('SELECT season, number FROM episodes WHERE title_id = :t', { ':t': t.id })).map((e) => `${e.season}:${e.number}`) : []);
  const seasons = {};
  for (const p of best) (seasons[p.season || 1] ||= []).push(p.num);
  const old = best.filter((p) => have.has(`${p.season || 1}:${p.num}`)).length;
  const stats = { found: best.length, add: imp.over ? best.length : best.length - old, old, dup: good.length - best.length, noNum, low: best.filter((p) => p.q && p.q < 720).length, isNew: !t, seasons, odd };
  await db.batch([
    ['DELETE FROM import_eps WHERE import_id = :i AND pos = :p', { ':i': imp.id, ':p': row.pos }],
    [`INSERT INTO import_eps (import_id, pos, season, number, chat_id, msg_id, q)
      SELECT :i, :p, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]') FROM json_each(:j)`,
    { ':i': imp.id, ':p': row.pos, ':j': JSON.stringify(best.map((p) => [p.season || 1, p.num, p.chat_id, p.msg_id, p.q])) }],
    ['UPDATE import_names SET stats = :s WHERE import_id = :i AND pos = :p', { ':i': imp.id, ':p': row.pos, ':s': JSON.stringify(stats) }],
  ]);
  return posts.length;
}

const gaps = (nums) => {
  const has = new Set(nums); const out = [];
  for (let n = 1; n < Math.max(...nums); n++) if (!has.has(n)) out.push(n);
  return out;
};
const names0 = (row) => JSON.parse(row.names)[0];

function reportLine(row) {
  const s = JSON.parse(row.stats);
  const odd = Object.entries(s.odd).sort((a, b) => b[1] - a[1]);
  const notes = [
    s.old && `${s.old} tasi botda bor`, s.dup && `♻️ ${s.dup} ta takror tashlandi`, s.low && `⚠️ ${s.low} tasi past sifat`, s.noNum && `${s.noNum} ta raqamsiz`,
    odd.length && `❓ ${odd.reduce((a, o) => a + o[1], 0)} ta shubhali (yonida: ${odd.slice(0, 3).map(([w]) => esc(cut(w, 20))).join(', ')})`,
  ].filter(Boolean);
  const list = Object.entries(s.seasons).map(([n, nums]) => {
    const g = gaps(nums);
    return `${n}-fasl: ${cut(ranges(nums), 80)}${g.length ? ` <i>(yoʻq: ${cut(ranges(g), 60)})</i>` : ''}`;
  });
  return `<b>${row.pos + 1}. ${esc(names0(row))}</b>${s.isNew ? '' : ' (botda bor)'}\n${list.slice(0, 15).join('\n')}${list.length > 15 ? '\n…' : ''}${notes.length ? `\n${notes.join(', ')}` : ''}`;
}

async function sendReport(imp) {
  const rows = await db.all('SELECT * FROM import_names WHERE import_id = :i ORDER BY pos', { ':i': imp.id });
  const S = rows.map((r) => ({ r, s: JSON.parse(r.stats || '{"seasons":{},"odd":{}}') }));
  const ok = S.filter((x) => x.s.found);
  const sum = (k) => ok.reduce((a, x) => a + (x.s[k] || 0), 0);
  const adds = ok.filter((x) => x.s.add).length;
  const none = S.filter((x) => !x.s.found);
  const odd = S.some((x) => Object.keys(x.s.odd).length);
  const blocks = ok.map((x) => reportLine(x.r));
  if (none.length) {
    blocks.push(`❌ <b>Topilmadi (${none.length} ta)</b>\n${none.map(({ r, s }) => {
      const w = Object.keys(s.odd)[0];
      return `${esc(cut(names0(r), 40))}${w ? ` ❓ (yonida: ${esc(cut(w, 20))})` : ''}`;
    }).join('\n')}`);
  }
  const parts = ['📋 <b>Hisobot</b>'];
  for (const b of blocks) {
    if (parts[parts.length - 1].length + b.length > 3400) parts.push(b); else parts[parts.length - 1] += `\n\n${b}`;
  }
  for (const p of parts) await send(imp.admin_id, p);
  const text = ok.length
    ? `Topildi: ${ok.length} ta serial. <b>${adds}</b> tasiga <b>${fmt(sum('add'))}</b> ta qism qoʻshiladi.\n\nPostlarini tekshirish uchun serial raqamini bosing.${odd ? '\n\n❓ <b>Shubhali:</b> nom yonida begona soʻz bor, boshqa serial boʻlishi mumkin. Ular hozir qoʻshilmaydi.' : ''}${sum('old') ? `\n\n${imp.over ? '♻️ Botda bor qismlar ham almashtiriladi.' : 'Botda bor qismlarga tegilmaydi.'}` : ''}`
    : 'Hech narsa qoʻshib boʻlmaydi. Nomlar kanaldagidek yozilganini tekshiring.';
  return send(imp.admin_id, text, { kb: [
    ...chunk(ok.slice(0, 60).map((x) => ({ t: String(x.r.pos + 1), d: `a:imd:${imp.id}:${x.r.pos}` })), 6),
    odd || imp.loose ? [{ t: imp.loose ? '✅ Shubhalilar olindi (qaytarish)' : '❓ Shubhalilarni ham olish', d: `a:imt:${imp.id}:loose` }] : [],
    sum('old') ? [{ t: imp.over ? '✅ Borlari ham almashadi (qaytarish)' : '♻️ Botda borlarini ham almashtirish', d: `a:imt:${imp.id}:over` }] : [],
    sum('add') ? [{ t: `✅ Saqlash: ${adds} serial, ${fmt(sum('add'))} qism`, d: `a:ims:${imp.id}`, style: 'success' }] : [],
    [{ t: '✖️ Bekor qilish', d: `a:imq:${imp.id}` }],
  ] });
}

// Bitta serialning tanlangan postlari, har bir qism raqami asl postga havola
export async function showDetail(chatId, id, pos) {
  const row = await db.get('SELECT * FROM import_names WHERE import_id = :i AND pos = :p', { ':i': id, ':p': pos });
  const eps = await db.all(`SELECT e.*, c.username FROM import_eps e LEFT JOIN src_channels c ON c.chat_id = e.chat_id
    WHERE e.import_id = :i AND e.pos = :p ORDER BY e.season, e.number LIMIT 400`, { ':i': id, ':p': pos });
  if (!row || !eps.length) return null;
  const parts = [`🔎 <b>${esc(names0(row))}</b>\nRaqamni bossangiz, asl post ochiladi. ⚠️ past sifat.\n`];
  let season = null;
  chunk(eps, 80).forEach((block, k) => {
    if (k) parts.push('');
    for (const e of block) {
      if (e.season !== season || (k && !parts[k])) parts[k] += `\n<b>${e.season}-fasl:</b> `;
      season = e.season;
      parts[k] += `<a href="${link(e.chat_id, e.username, e.msg_id)}">${e.number}</a>${e.q && e.q < 720 ? '⚠️' : ''} `;
    }
  });
  for (const p of parts) await send(chatId, p);
  return true;
}

export async function toggleOption(id, key) {
  if (!['loose', 'over'].includes(key)) return false;
  const r = await db.run(`UPDATE imports SET ${key} = 1 - ${key}, status = 'match', pos = 0, tries = 0, seq = seq + 1, updated_at = :now WHERE id = :i AND status = 'preview'`, { ':i': id, ':now': nowSec() });
  if (r.rowsAffected) await start(id);
  return r.rowsAffected > 0;
}
// Saqlashdan oldin sifati soʻraladi: Telegram koʻrsatgan oʻlcham koʻpincha notoʻgʻri (1080p fayl 1280×720 deb turadi)
const PX = [1080, 720, 480];
const adding = async (id) => (await db.all(`SELECT n.pos, n.names, n.stats, n.px, (SELECT q FROM import_eps e WHERE e.import_id = n.import_id AND e.pos = n.pos GROUP BY q ORDER BY count(*) DESC LIMIT 1) AS q,
  (SELECT avg(p.size) FROM import_eps e JOIN src_posts p ON p.chat_id = e.chat_id AND p.msg_id = e.msg_id WHERE e.import_id = n.import_id AND e.pos = n.pos) AS size
  FROM import_names n WHERE n.import_id = :i ORDER BY n.pos`, { ':i': id })).filter((r) => JSON.parse(r.stats || 'null')?.add);
const preview = (id) => db.get("SELECT id FROM imports WHERE id = :i AND status = 'preview'", { ':i': id });
const hint = (r) => `${r.q ? `${r.q}p` : 'nomaʼlum'}${r.size > 1e6 ? `, qismi oʻrtacha ${r.size >= 1e9 ? `${(r.size / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.round(r.size / 1e6)} MB`}` : ''}`;
export async function askQuality(chatId, id, msgId) {
  if (!(await preview(id))) return null;
  const rows = await adding(id);
  if (!rows.length) return null;
  const list = rows.slice(0, 25).map((r) => `• <b>${esc(cut(names0(r), 40))}</b>: ${hint(r)}`).join('\n');
  return edit(chatId, msgId, `🎞 <b>Sifati qaysi?</b>\n\nTelegram koʻrsatgani:\n${list}${rows.length > 25 ? '\n…' : ''}\n\n⚠️ Bu oʻlcham notoʻgʻri boʻlishi mumkin, 1080p fayl ham koʻpincha 720p deb turadi. Haqiqiy sifatini tanlang.`, { kb: [
    ...PX.map((p) => [{ t: rows.length > 1 ? `Hammasi ${p}p` : `${p}p`, d: `a:imz:${id}:${p}` }]),
    rows.length > 1 ? [{ t: '🗂 Har birini alohida belgilash', d: `a:imy:${id}:1` }] : [],
    [{ t: 'Telegram koʻrsatgani boʻyicha', d: `a:imz:${id}:0` }], [{ t: '✖️ Bekor qilish', d: `a:imq:${id}` }],
  ] });
}
export async function showEach(chatId, id, page, msgId) {
  if (!(await preview(id))) return null;
  const rows = await adding(id);
  const pages = Math.max(1, Math.ceil(rows.length / 20)); const at = Math.min(Math.max(1, page || 1), pages);
  return edit(chatId, msgId, '🎞 <b>Har birining sifati</b>\n\nNomi ustiga bosing: 1080p, 720p, 480p boʻlib almashadi. Belgilanmagani Telegram koʻrsatgani boʻyicha saqlanadi.', { kb: [
    ...rows.slice((at - 1) * 20, at * 20).map((r) => [{ t: `${r.px ? `✅ ${r.px}p` : hint(r).split(',')[0]} · ${cut(names0(r), 30)}`, d: `a:imyt:${id}:${r.pos}:${at}` }]),
    pages > 1 ? [...(at > 1 ? [{ t: '⬅️', d: `a:imy:${id}:${at - 1}` }] : []), ...(at < pages ? [{ t: '➡️', d: `a:imy:${id}:${at + 1}` }] : [])] : [],
    [{ t: '✅ Saqlash', d: `a:imz:${id}:9`, style: 'success' }], [{ t: '⬅️ Orqaga', d: `a:ims:${id}` }],
  ] });
}
export async function turnQuality(id, pos) {
  if (await preview(id)) await db.run('UPDATE import_names SET px = CASE px WHEN 1080 THEN 720 WHEN 720 THEN 480 WHEN 480 THEN NULL ELSE 1080 END WHERE import_id = :i AND pos = :p', { ':i': id, ':p': pos });
}
// px: 1080, 720, 480: hammasiga; 0: Telegram koʻrsatgani; 9: alohida belgilangani
export async function saveWith(id, px) {
  if (px !== 9 && px !== 0 && !PX.includes(px)) return false;
  if (px !== 9 && await preview(id)) await db.run('UPDATE import_names SET px = :x WHERE import_id = :i', { ':x': px || null, ':i': id });
  return confirmImport(id);
}
export async function confirmImport(id) {
  const r = await db.run("UPDATE imports SET status = 'save', pos = 0, tries = 0, seq = seq + 1, updated_at = :now WHERE id = :i AND status = 'preview'", { ':i': id, ':now': nowSec() });
  if (r.rowsAffected) await start(id);
  return r.rowsAffected > 0;
}
export const cancelImport = (id) => db.run("UPDATE imports SET status = 'cancel' WHERE id = :i AND status IN ('match', 'preview')", { ':i': id });

// ---------- Saqlash ----------
async function saveOne(imp, row) {
  const s = JSON.parse(row.stats || 'null');
  if (!s?.add) return;
  const name = names0(row);
  const key = { ':i': imp.id, ':p': row.pos };
  let t = await db.get('SELECT id FROM titles WHERE multi = 1 AND search = :s ORDER BY id LIMIT 1', { ':s': norm(name) });
  if (!t) {
    const first = await db.get('SELECT p.cap FROM import_eps e JOIN src_posts p ON p.chat_id = e.chat_id AND p.msg_id = e.msg_id WHERE e.import_id = :i AND e.pos = :p ORDER BY e.season, e.number LIMIT 1', key);
    const meta = parseMeta(first?.cap);
    [t] = (await db.run(`INSERT INTO titles (type, multi, name, search, import_id, created_at, pending, ${FIELDS.map((f) => f.col).join(', ')})
      VALUES ('serial', 1, :n, :s, :i, :now, 1, ${FIELDS.map((f) => `:${f.col}`).join(', ')}) RETURNING id`,
    { ':n': name, ':s': norm(name), ':i': imp.id, ':now': nowSec(), ...Object.fromEntries(FIELDS.map((f) => [`:${f.col}`, meta[f.col] ?? null])) })).rows;
  }
  await db.batch([
    [`INSERT INTO episodes (title_id, season, number, kind, file_id, cover, src_msg_id, src_chat_id, import_id, auto, px)
      SELECT :t, e.season, e.number, p.kind, p.file_id, p.cover, p.msg_id, p.chat_id, :i, 0, coalesce(:px, nullif(e.q, 0))
      FROM import_eps e JOIN src_posts p ON p.chat_id = e.chat_id AND p.msg_id = e.msg_id WHERE e.import_id = :i AND e.pos = :p
      ON CONFLICT(title_id, season, number) DO ${imp.over ? `UPDATE SET kind = excluded.kind, file_id = excluded.file_id, cover = excluded.cover,
        src_msg_id = excluded.src_msg_id, src_chat_id = excluded.src_chat_id, import_id = excluded.import_id, px = excluded.px, storage_msg_id = NULL` : 'NOTHING'}`, { ...key, ':t': t.id, ':px': row.px }],
    ['UPDATE titles SET poster = (SELECT cover FROM episodes WHERE title_id = :t AND cover IS NOT NULL ORDER BY season, number LIMIT 1) WHERE id = :t AND poster IS NULL', { ':t': t.id }],
  ]);
  if (!imp.over) for (const r of await db.all('SELECT season, json_group_array(number) AS n FROM episodes WHERE title_id = :t AND import_id = :i GROUP BY season', { ':t': t.id, ':i': imp.id })) await noteNew(t.id, r.season, JSON.parse(r.n));
}

// Fon vazifasi: bir chaqiruvda bir nechta nom. seq takroriy vazifani toʻxtatadi (broadcast kabi)
export async function runImport({ id, seq }) {
  const lock = await db.run("UPDATE imports SET seq = seq + 1, tries = tries + 1, updated_at = :now WHERE id = :i AND seq = :s AND status IN ('match', 'save')", { ':i': id, ':s': seq, ':now': nowSec() });
  if (!lock.rowsAffected) return;
  const imp = await db.get('SELECT * FROM imports WHERE id = :i', { ':i': id });
  const all = await db.all('SELECT pos, names, stats, px FROM import_names WHERE import_id = :i ORDER BY pos', { ':i': id });
  const list = all.map((r) => JSON.parse(r.names));
  let { pos } = imp;
  if (imp.tries > 3) pos++; // shu nomda uch marta uzildi: oʻtkazib yuboriladi
  else {
    // Bir martalik ish kichik boʻlsin: 5 ta nom yoki 400 ta post
    for (let n = 0, load = 0; pos < all.length && n < 5 && load < 400 && (n === 0 || imp.tries === 1); n++, pos++) {
      if (imp.status === 'match') load += await matchOne(imp, all[pos], list); else await saveOne(imp, all[pos]);
    }
  }
  const end = pos >= all.length;
  const next = end ? (imp.status === 'match' ? 'preview' : 'done') : imp.status;
  const r = await db.run('UPDATE imports SET pos = :p, tries = 0, status = :st, updated_at = :now WHERE id = :i AND seq = :s AND status = :old',
    { ':p': pos, ':st': next, ':now': nowSec(), ':i': id, ':s': seq + 1, ':old': imp.status });
  if (!r.rowsAffected) return;
  if (!end) { await tasks.enqueue('importRun', { id, seq: seq + 1 }); return; }
  if (next === 'preview') { await sendReport(imp); return; }
  const c = await db.get('SELECT count(*) AS n, count(DISTINCT title_id) AS t FROM episodes WHERE import_id = :i', { ':i': id });
  await send(imp.admin_id, `✅ <b>Saqlandi:</b> ${fmt(c.t)} ta serial, ${fmt(c.n)} ta qism.\n\nYangi seriallar tasdiqlanguncha foydalanuvchilarga koʻrinmaydi. Avval AI ularga tavsif yozib, animelarni ajratib bersin, keyin tasdiqlaysiz.\n\nKanaldagi asl postlarni oʻchirmang: ular zaxira nusxa vazifasini bajaradi.`,
    { kb: [[{ t: '🤖 AI: tavsif va boʻlim', d: 'a:ai', style: 'success' }], [{ t: '⏳ Tasdiqlash roʻyxati', d: 'a:wt:1' }], [{ t: '🗂 Oʻzim ajrataman', d: 'a:bm' }], [{ t: '↩️ Shu yuklashni bekor qilish', d: `a:imu:${id}` }], HUB.y] });
}

export async function resumeImports() {
  const t = { ':t': nowSec() - 180 };
  for (const c of await db.all("SELECT chat_id, next_id FROM src_channels WHERE status = 'scan' AND updated_at < :t LIMIT 3", t)) await tasks.enqueue('scan', { chat: c.chat_id, next: c.next_id });
  for (const i of await db.all("SELECT id, seq FROM imports WHERE status IN ('match', 'save') AND updated_at < :t LIMIT 3", t)) await tasks.enqueue('importRun', { id: i.id, seq: i.seq });
}

// ---------- Bekor qilish ----------
export async function askUndo(chatId, id, msgId) {
  const c = await db.get('SELECT count(*) AS n, count(DISTINCT title_id) AS t FROM episodes WHERE import_id = :i', { ':i': id });
  if (!c.n) return null;
  return edit(chatId, msgId, `↩️ Shu yuklashda qoʻshilgan <b>${fmt(c.n)}</b> ta qism (${fmt(c.t)} ta serial) botdan oʻchirilsinmi?\n\nKanaldagi postlarga tegilmaydi. Almashtirilgan eski qismlar qaytmaydi.`, {
    kb: [[{ t: '🗑 Ha, oʻchirish', d: `a:imuk:${id}`, style: 'danger' }, { t: 'Yoʻq', d: 'a:im' }]],
  });
}
export async function undoImport(id) {
  const empty = 'SELECT t.id FROM titles t WHERE t.import_id = :i AND NOT EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id)';
  await db.batch([
    ['DELETE FROM extra_files WHERE ep_id IN (SELECT id FROM episodes WHERE import_id = :i)', { ':i': id }],
    ['DELETE FROM episodes WHERE import_id = :i', { ':i': id }],
    [`DELETE FROM favorites WHERE title_id IN (${empty})`, { ':i': id }],
    [`DELETE FROM views WHERE title_id IN (${empty})`, { ':i': id }],
    [`DELETE FROM ratings WHERE title_id IN (${empty})`, { ':i': id }],
    [`DELETE FROM ai_items WHERE title_id IN (${empty})`, { ':i': id }],
    [`DELETE FROM media_uids WHERE title_id IN (${empty})`, { ':i': id }],
    [`DELETE FROM titles WHERE id IN (${empty})`, { ':i': id }],
    ["UPDATE imports SET status = 'undone' WHERE id = :i", { ':i': id }],
  ]);
}

// ---------- Kanaldagi yangi post ----------
export async function onChannelPost(message) {
  const ch = await db.get('SELECT * FROM src_channels WHERE chat_id = :c', { ':c': message.chat.id });
  if (!ch) return;
  const id = message.message_id;
  const row = postRow(ch.chat_id, id, message);
  await db.batch([...(row ? [row] : []),
    ["UPDATE src_channels SET next_id = max(next_id, :i + 1), last_id = max(last_id, :i) WHERE chat_id = :c AND status = 'idle' AND next_id >= last_id", { ':c': ch.chat_id, ':i': id }]]);
  const p = row?.[1];
  if (!ch.auto || !p?.[':n']) return;
  const near = await db.all("SELECT id, name, poster FROM titles WHERE multi = 1 AND search <> '' AND instr(:s, search) > 0", { ':s': p[':s'] });
  const [t] = near.filter((x) => matchName(p[':cap'], x.name) === '').sort((a, b) => b.name.length - a.name.length);
  if (!t) return;
  const season = p[':se'] || 1;
  const r = await db.run(`INSERT INTO episodes (title_id, season, number, kind, file_id, cover, src_msg_id, src_chat_id, auto, px) VALUES (:t, :s, :n, :k, :f, :v, :m, :c, 0,
      coalesce((SELECT px FROM episodes WHERE title_id = :t AND season = :s AND px IS NOT NULL GROUP BY px ORDER BY count(*) DESC LIMIT 1), :px))
    ON CONFLICT(title_id, season, number) DO NOTHING`,
  { ':t': t.id, ':s': season, ':n': p[':n'], ':k': p[':k'], ':f': p[':f'], ':v': p[':v'], ':m': id, ':c': ch.chat_id, ':px': qualityOf({ w: p[':w'], h: p[':h'] }) || null });
  if (!r.rowsAffected) return;
  await noteNew(t.id, season, [p[':n']]);
  if (!t.poster && p[':v']) await db.run('UPDATE titles SET poster = :v WHERE id = :t', { ':v': p[':v'], ':t': t.id });
  await send(ch.admin_id, `🔔 <b>${esc(t.name)}</b>: ${season}-fasl ${p[':n']}-qism kanaldan qoʻshildi.`, { extra: { disable_notification: true } });
}

// ---------- Boʻlimlarga ajratish ----------
export async function showMove(chatId, userId, msgId) {
  await clearSession(userId);
  return edit(chatId, msgId, '🗂 <b>Boʻlimlarga ajratish</b>\n\nMedialarni qaysi boʻlimga oʻtkazamiz?', {
    kb: [...chunk(Object.entries(TYPES).map(([k, v]) => ({ s: v.slot, t: v.many, d: `a:bmt:${k}:1` })), 2), HUB.y],
  });
}
export async function showMoveList(chatId, userId, type, page, msgId, prefix = '') {
  if (!Object.hasOwn(TYPES, type)) return null;
  await setSession(userId, 'mv_names', { type });
  const { n } = await db.get('SELECT count(*) AS n FROM titles WHERE type <> :t', { ':t': type });
  const pages = Math.max(1, Math.ceil(n / 12));
  const p = Math.min(Math.max(1, page || 1), pages);
  const rows = await db.all('SELECT id, name, type FROM titles WHERE type <> :t ORDER BY name COLLATE NOCASE, id LIMIT 12 OFFSET :o', { ':t': type, ':o': (p - 1) * 12 });
  const text = `${prefix}🗂 <b>${TYPES[type].many}</b> boʻlimiga oʻtkazish\n\n${rows.length ? 'Nomini bossangiz, darhol oʻtadi. Koʻp boʻlsa, nomlarini har qatorda bittadan yozib yuboring.' : 'Boshqa boʻlimlarda media yoʻq.'}`;
  const view = { kb: [
    ...rows.map((r) => [{ s: TYPES[r.type]?.slot, t: cut(r.name, 45), d: `a:bmm:${type}:${r.id}:${p}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:bmt:${type}:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:bmt:${type}:${p < pages ? p + 1 : 1}` }] : [],
    [{ t: '⬅️ Boʻlimlar', d: 'a:bm' }],
  ] };
  return msgId ? edit(chatId, msgId, text, view) : send(chatId, text, view);
}
export async function moveByNames(chatId, userId, text, type) {
  const names = parseNames(text).map((n) => n[0]);
  if (!names.length) return send(chatId, 'Nomlarni yozing, har qatorda bittadan.', { kb: [CANCEL] });
  const j = JSON.stringify(names.map(norm));
  const found = new Set((await db.all('SELECT DISTINCT search FROM titles WHERE search IN (SELECT value FROM json_each(:j))', { ':j': j })).map((r) => r.search));
  const r = await db.run('UPDATE titles SET type = :t WHERE type <> :t AND search IN (SELECT value FROM json_each(:j))', { ':t': type, ':j': j });
  const miss = names.filter((n) => !found.has(norm(n)));
  return showMoveList(chatId, userId, type, 1, null,
    `✅ ${r.rowsAffected} ta media <b>${TYPES[type].many}</b> boʻlimiga oʻtdi.${miss.length ? `\n❌ Topilmadi: ${esc(cut(miss.join(', '), 600))}` : ''}\n\n`);
}
