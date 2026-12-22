import { api, db } from 'sdk';
import { TYPES } from '../config.js';
import { codeOf, cut, episodeNumber, esc, norm, nowSec } from '../util.js';
import { deepLink, edit, mediaOf, send, sendPhoto } from '../tg.js';
import { clearSession, getSetting, setSession, storageId } from '../store.js';
import { findTitles, getTitle } from '../catalog.js';
import { BACK, CANCEL } from './panel.js';

const TEXT_LIMIT = 120;

// Zaxira kanalga nusxa. Xato boʻlsa ham media saqlanadi, admin ogohlantiriladi.
async function backup(chatId, messageId, caption) {
  const to = await storageId();
  if (!to) return null;
  try {
    const m = await api.copyMessage({ chat_id: to, from_chat_id: chatId, message_id: messageId, caption });
    return m.message_id;
  } catch (e) {
    await send(chatId, `⚠️ Zaxira kanalga nusxa tushmadi: ${esc(e?.description || 'nomaʼlum xato')}. Media botning oʻzida saqlandi.`);
    return null;
  }
}

// ---------- Yangi media ----------
export async function askMedia(chatId, userId, msgId) {
  await setSession(userId, 'add_media');
  return edit(chatId, msgId, '➕ <b>Media qoʻshish</b>\n\nVideoni yuboring yoki boshqa joydan forward qiling.', { kb: [CANCEL] });
}

export async function gotMedia(chatId, userId, message) {
  const m = mediaOf(message);
  if (!m) return send(chatId, 'Video kerak. Video yoki video fayl yuboring.', { kb: [CANCEL] });
  const guess = cut((message.caption || '').split('\n')[0].trim(), 60);
  await setSession(userId, 'add_name', { ...m, msg: message.message_id, guess, cap: `${message.caption || ''} ${m.name || ''}`.slice(0, 300) });
  return send(chatId, 'Nomini yozing.', {
    kb: [...(guess ? [[{ t: `Shu nom: ${cut(guess, 35)}`, d: 'a:guess' }]] : []), [{ t: '📺 Mavjud serialga qism', d: 'a:toser' }], CANCEL],
  });
}

export async function gotName(chatId, userId, name, data) {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!norm(clean)) return send(chatId, 'Nomda kamida bitta harf yoki raqam boʻlsin.', { kb: [CANCEL] });
  await setSession(userId, 'add_type', { ...data, title: cut(clean, TEXT_LIMIT) });
  return send(chatId, `<b>${esc(cut(clean, TEXT_LIMIT))}</b>\n\nTuri qaysi?`, {
    kb: [
      [{ s: 'kino', t: 'Kino', d: 'a:type:kino' }, { s: 'serial', t: 'Serial', d: 'a:type:serial' }],
      [{ s: 'mult', t: 'Multfilm', d: 'a:type:mult' }, { s: 'mult', t: 'Qismli multfilm', d: 'a:type:multi' }], CANCEL],
  });
}

export async function gotType(chatId, userId, choice, data, msgId) {
  const type = choice === 'multi' ? 'mult' : choice;
  if (!TYPES[type]) return null;
  // Ikki marta bosilsa, ikkinchi nusxa yaratilmasin: sessiyani olgan soʻrov davom etadi.
  const own = await db.run("DELETE FROM sessions WHERE user_id = :u AND step = 'add_type'", { ':u': userId });
  if (!own.rowsAffected) return null;
  const multi = choice === 'serial' || choice === 'multi';
  const res = await db.run(
    `INSERT INTO titles (type, multi, name, search, kind, file_id, created_at) VALUES (:t, :m, :n, :s, :k, :f, :now) RETURNING id`,
    { ':t': type, ':m': multi ? 1 : 0, ':n': data.title, ':s': norm(data.title), ':k': multi ? null : data.kind, ':f': multi ? null : data.file_id, ':now': nowSec() });
  const { id } = res.rows[0];

  if (multi) {
    await edit(chatId, msgId, `Saqlandi ✅ <b>${esc(data.title)}</b>\nKod: <code>${codeOf(id)}</code>`);
    const s = await startEpisodes(chatId, userId, id, 1, false);
    return addEpisode(chatId, { msg: data.msg, kind: data.kind, file_id: data.file_id, cap: data.cap }, s);
  }
  const copy = await backup(chatId, data.msg, `#${codeOf(id)} ${data.title}`);
  if (copy) await db.run('UPDATE titles SET storage_msg_id = :c WHERE id = :id', { ':c': copy, ':id': id });
  return showManage(chatId, id, msgId, 'Saqlandi ✅ Katalogda chiqdi.\n\n');
}

// ---------- Qismlar ----------
export async function askSeries(chatId, userId, data, msgId) {
  await setSession(userId, 'pick_series', data);
  const rows = await db.all('SELECT id, name FROM titles WHERE multi = 1 ORDER BY id DESC LIMIT 8');
  if (!rows.length) {
    await setSession(userId, 'add_name', data);
    return send(chatId, 'Hali serial yoʻq. Nomini yozing, keyin turini “Serial” deb tanlang.', { kb: [CANCEL] });
  }
  return edit(chatId, msgId, 'Qaysi serial? Tanlang yoki nomini yozib qidiring.', { kb: [...rows.map((r) => [{ t: cut(r.name, 50), d: `a:ser:${r.id}` }]), CANCEL] });
}

export async function filterSeries(chatId, text) {
  const rows = await findTitles(text, { multiOnly: true, limit: 8 });
  return send(chatId, rows.length ? 'Tanlang:' : 'Bunday serial topilmadi, boshqacha yozib koʻring.', { kb: [...rows.map((r) => [{ t: cut(r.name, 50), d: `a:ser:${r.id}` }]), CANCEL] });
}

export async function lastSeason(titleId) {
  return (await db.get('SELECT max(season) AS s FROM episodes WHERE title_id = :t', { ':t': titleId }))?.s || 1;
}

export async function startEpisodes(chatId, userId, titleId, season, announce = true) {
  const t = await getTitle(titleId);
  if (!t) return null;
  const data = { titleId, season, name: t.name, batch: `${userId}-${Date.now()}` };
  await setSession(userId, 'add_ep', data);
  if (announce) await send(chatId, `<b>${esc(t.name)}</b>, ${season}-fasl\n\nQismlarni yuboring, birdaniga bir nechtasini tashlasangiz ham boʻladi. Izohida “5-qism” deb yozilgan boʻlsa, raqami oʻshandan olinadi.`, { kb: epKb(season) });
  return data;
}
const epKb = (season) => [[{ t: `▶️ ${season + 1}-faslga oʻtish`, d: `a:season:${season + 1}` }], [{ t: '✅ Tugatish', d: 'a:epdone', style: 'success' }]];

export async function addEpisode(chatId, m, s) {
  const explicit = episodeNumber(m.cap);
  const args = { ':t': s.titleId, ':s': s.season, ':k': m.kind, ':f': m.file_id, ':m': m.msg, ':b': s.batch };
  let row;
  if (explicit) {
    // Raqami koʻrsatilgan qism allaqachon boʻlsa, fayli yangilanadi
    row = (await db.run(
      `INSERT INTO episodes (title_id, season, number, kind, file_id, src_msg_id, auto, batch) VALUES (:t, :s, :n, :k, :f, :m, 0, :b)
       ON CONFLICT(title_id, season, number) DO UPDATE SET kind = :k, file_id = :f, src_msg_id = :m, auto = 0, storage_msg_id = NULL, batch = :b
       RETURNING id, number`, { ...args, ':n': explicit })).rows[0];
  } else {
    row = (await db.run(
      `INSERT INTO episodes (title_id, season, number, kind, file_id, src_msg_id, auto, batch)
       SELECT :t, :s, coalesce(max(number), 0) + 1, :k, :f, :m, 1, :b FROM episodes WHERE title_id = :t AND season = :s
       RETURNING id, number`, args)).rows[0];
  }
  const copy = await backup(chatId, m.msg, `#${codeOf(s.titleId)} ${s.name}, ${s.season}-fasl ${row.number}-qism`);
  if (copy) await db.run('UPDATE episodes SET storage_msg_id = :c WHERE id = :id', { ':c': copy, ':id': row.id });
  return send(chatId, `✅ ${s.season}-fasl, ${row.number}-qism saqlandi. Keyingisini yuboring.`, { kb: epKb(s.season) });
}

// Birdaniga tashlangan videolar Telegramdan aralash kelishi mumkin.
// Raqamini bot qoʻygan qismlar oxirida yuborilgan tartibi boʻyicha qayta raqamlanadi.
export async function sortBatch(s) {
  const rows = await db.all(
    'SELECT id, number, src_msg_id FROM episodes WHERE title_id = :t AND season = :s AND batch = :b AND auto = 1',
    { ':t': s.titleId, ':s': s.season, ':b': s.batch });
  const slots = rows.map((r) => r.number).sort((a, b) => a - b);
  const wrong = [...rows].sort((a, b) => a.src_msg_id - b.src_msg_id)
    .map((r, i) => ({ id: r.id, from: r.number, to: slots[i] })).filter((r) => r.from !== r.to);
  if (!wrong.length) return;
  // Avval manfiy raqamga, keyin musbatga: oraliqda raqamlar toʻqnashmaydi
  await db.batch([
    ...wrong.map((r) => ['UPDATE episodes SET number = :n WHERE id = :id', { ':n': -r.to, ':id': r.id }]),
    ...wrong.map((r) => ['UPDATE episodes SET number = :n WHERE id = :id', { ':n': r.to, ':id': r.id }]),
  ]);
}

export async function finishEpisodes(chatId, userId, s) {
  await sortBatch(s);
  await clearSession(userId);
  return showManage(chatId, s.titleId, null, 'Tayyor ✅\n\n');
}

// ---------- Boshqarish ----------
export async function showManage(chatId, id, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Media topilmadi.');
  const n = t.multi ? (await db.get('SELECT count(*) AS n FROM episodes WHERE title_id = :t', { ':t': id })).n : 0;
  const text = `${prefix}<b>${esc(t.name)}</b>\nTuri: ${TYPES[t.type].one}${t.multi ? `, ${n} qism` : ''}\nYili, janri: ${t.info ? esc(t.info) : 'yozilmagan'}\nKod: <code>${codeOf(id)}</code>\nKoʻrilgan: ${t.views}`;
  const view = {
    kb: [
      [{ t: '✏️ Nomi', d: `a:name:${id}` }, { t: '📅 Yili, janri', d: `a:info:${id}` }],
      t.multi ? [{ t: '➕ Qism qoʻshish', d: `a:ser:${id}` }, { t: '➖ Qismni oʻchirish', d: `a:epdel:${id}` }] : [],
      [{ t: '📢 Kanalga post qilish', d: `a:post:${id}` }],
      [{ t: '👁 Koʻrish', d: `t:${id}` }, { t: '🗑 Oʻchirish', d: `a:del:${id}` }],
      BACK,
    ],
  };
  return msgId ? edit(chatId, msgId, text, view) : send(chatId, text, view);
}

export async function renameTitle(chatId, id, name) {
  const clean = cut(name.replace(/\s+/g, ' ').trim(), TEXT_LIMIT);
  if (!norm(clean)) return false;
  await db.run('UPDATE titles SET name = :n, search = :s WHERE id = :id', { ':n': clean, ':s': norm(clean), ':id': id });
  await showManage(chatId, id, null, 'Nomi oʻzgardi ✅\n\n');
  return true;
}
export async function setInfo(chatId, id, info) {
  await db.run('UPDATE titles SET info = :i WHERE id = :id', { ':i': cut(info.replace(/\s+/g, ' ').trim(), TEXT_LIMIT), ':id': id });
  return showManage(chatId, id, null, 'Saqlandi ✅\n\n');
}
export async function deleteTitle(id) {
  await db.batch([['episodes', 'title_id'], ['favorites', 'title_id'], ['views', 'title_id'], ['titles', 'id']]
    .map(([tbl, col]) => [`DELETE FROM ${tbl} WHERE ${col} = :id`, { ':id': id }]));
}
// "2-fasl 5-qism", "2 5" yoki "5"
export async function deleteEpisode(titleId, text) {
  const n = (text.match(/\d+/g) || []).map(Number);
  if (!n.length || n.length > 2) return null;
  const [season, number] = n.length === 2 ? n : [1, n[0]];
  const r = await db.run('DELETE FROM episodes WHERE title_id = :t AND season = :s AND number = :n', { ':t': titleId, ':s': season, ':n': number });
  return r.rowsAffected ? `${season}-fasl, ${number}-qism oʻchirildi ✅` : null;
}

// ---------- Kanalga post ----------
export async function askPost(chatId, userId, id) {
  if (!(await getSetting('post'))) {
    return send(chatId, 'Avval post kanalini belgilang: Panel → Sozlamalar → Post kanali. Buni asosiy admin qiladi.', { kb: [BACK] });
  }
  await setSession(userId, 'post_photo', { id });
  return send(chatId, 'Post uchun rasm (afisha) yuboring. Rasm ostiga yozgan matningiz post matni boʻladi.', { kb: [[{ t: 'Rasmsiz davom etish', d: `a:nophoto:${id}` }], CANCEL] });
}

async function postParts(data) {
  const t = await getTitle(data.id);
  if (!t) return null;
  const text = data.text ? esc(data.text) : `<b>${esc(t.name)}</b>\n${t.info ? `${esc(t.info)}\n` : ''}Kod: <code>${codeOf(t.id)}</code>`;
  return { text, watch: [{ s: 'kino', t: 'Botda koʻrish', url: await deepLink(codeOf(t.id)) }] };
}
const sendPost = (chatId, data, p, extra = []) => (data.photo
  ? sendPhoto(chatId, data.photo, p.text, { kb: [p.watch, ...extra] })
  : send(chatId, p.text, { kb: [p.watch, ...extra] }));

export async function previewPost(chatId, userId, data) {
  const p = await postParts(data);
  if (!p) return send(chatId, 'Media topilmadi.');
  await setSession(userId, 'post_ready', data);
  const { title } = await getSetting('post');
  return sendPost(chatId, data, p, [[{ t: `✅ ${cut(title, 25)} kanaliga chiqarish`, d: 'a:psend' }], CANCEL]);
}
export async function publishPost(chatId, userId, data) {
  const own = await db.run("DELETE FROM sessions WHERE user_id = :u AND step = 'post_ready'", { ':u': userId });
  if (!own.rowsAffected) return null;
  const ch = await getSetting('post');
  const p = await postParts(data);
  if (!ch || !p) return send(chatId, 'Post chiqmadi: kanal yoki media topilmadi.');
  try {
    await sendPost(ch.id, data, p);
    return send(chatId, `Post <b>${esc(ch.title)}</b> kanaliga chiqdi ✅`, { kb: [BACK] });
  } catch (e) {
    return send(chatId, `Post chiqmadi: ${esc(e?.description || 'xato')}. Bot kanalda admin va post yozish huquqi borligini tekshiring.`, { kb: [BACK] });
  }
}
