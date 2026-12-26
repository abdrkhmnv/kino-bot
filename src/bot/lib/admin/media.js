import { api, db, kv, sleep, tasks } from 'sdk';
import { TYPES } from '../config.js';
import { chunk, codeOf, cut, episodeNumber, esc, fmt, norm, nowSec } from '../util.js';
import { deepLink, edit, mediaOf, remove, send, sendPhoto } from '../tg.js';
import { clearSession, getSession, getSetting, setSession, storageId } from '../store.js';
import { getTitle, soonSections } from '../catalog.js';
import { logAdmin } from '../audit.js';
import { findTitles } from '../search.js';
import { postText, toChannel } from '../post.js';
import { FIELDS, metaCard, parseMeta } from '../meta.js';
import { levelName, lv, pick, pxFor, writeQuality } from '../quality.js';
import { addFilmFile, askLevel, askMore } from './quality.js';
import { getReady, matchReady, offerReady, useReady } from './ready.js';
import { showInfo, showVideos } from './edit.js';
import { noteNew } from '../notify.js';
import { BACK, CANCEL } from './panel.js';

const TEXT_LIMIT = 120;

// Zaxira kanalga nusxa. Xato boʻlsa ham media saqlanadi, admin ogohlantiriladi.
export async function backup(chatId, messageId, caption) {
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
// Admin yuborgan har bir video avval "qabul qutisi"ga (inbox) tushadi. Telegram birdaniga
// tashlangan videolarni bir vaqtda, aralash tartibda yuboradi: ular keyin bir martada,
// yuborilgan tartibi boʻyicha joylanadi.
const NAMING = new Set(['add_name', 'add_type', 'pick_series', 'pick_season']);
const STALE_SEC = 1800;

async function toInbox(userId, message) {
  const m = mediaOf(message);
  await db.run(`INSERT INTO inbox (admin_id, msg_id, kind, file_id, cover, cap, px, created_at) VALUES (:a, :m, :k, :f, :v, :c, :p, :now)
    ON CONFLICT(admin_id, msg_id) DO NOTHING`, {
    ':a': userId, ':m': message.message_id, ':k': m.kind, ':f': m.file_id, ':v': m.cover || null, ':p': m.px,
    ':c': `${message.caption || ''}\n${m.name || ''}`.trim().slice(0, 1000), ':now': nowSec(),
  });
}
const inboxRows = (userId) => db.all('SELECT * FROM inbox WHERE admin_id = :a ORDER BY msg_id', { ':a': userId });
export const clearInbox = (userId) => db.run('DELETE FROM inbox WHERE admin_id = :a', { ':a': userId });

// Telegram birdaniga tashlangan 20 ta videoni boʻlib-boʻlib yetkazadi. Yangi video kelmay qolguncha (4 soniya) kutiladi,
// aks holda yarmi oldin joylanib, qolganlarining raqami adashadi.
const QUIET = 5;
const inboxState = (userId) => db.get('SELECT count(*) AS n, max(created_at) AS at FROM inbox WHERE admin_id = :a', { ':a': userId });
async function calm(chatId, userId) {
  let was = await inboxState(userId);
  if (!was.n || was.at < nowSec() - QUIET) return;
  const note = await send(chatId, '⏳ Qolgan videolar kelishini kutyapman…', { extra: { disable_notification: true } });
  for (let i = 0, same = 0; i < 14 && same < 2; i++) {
    await sleep(2000);
    const now = await inboxState(userId);
    same = now.n === was.n ? same + 1 : 0;
    was = now;
    if (!was.n) break; // boshqa joyda joylandi
  }
  if (note?.message_id) await remove(chatId, note.message_id);
}
// Bitta adminning qutisini bir vaqtda ikki joy (tugma va fon vazifasi) joylamasin
async function alone(userId, fn) {
  const key = `epbusy:${userId}`;
  for (let i = 0; i < 12; i++) {
    if (await kv.add(key, 1, { ttl: 60 })) { try { return await fn(); } finally { await kv.delete(key); } }
    await sleep(1500);
  }
  return fn();
}
// Tugatish bosilmasa ham: qismlar kelib boʻlgach fonda joylanadi
const watchBox = async (userId) => { if (await kv.add(`epwait:${userId}`, 1, { ttl: 240 })) await tasks.enqueue('epSettle', { user: userId }, { delay: 5 }); };
export async function settleTask({ user, n = -1, round = 0 }) {
  const box = await inboxState(user);
  if (box.n && box.n !== n && round < 40) { await tasks.enqueue('epSettle', { user, n: box.n, round: round + 1 }, { delay: 4 }); return; }
  await kv.delete(`epwait:${user}`);
  if (!box.n) return;
  await calm(user, user);
  // Kutish paytida boshqa fasl yoki media tanlangan boʻlishi mumkin: holat aynan joylash oldidan oʻqiladi
  await alone(user, async () => {
    const s = await getSession(user);
    if (s?.step === 'add_ep') { await placeInbox(user, user, s.data, ''); return; }
    const late = NAMING.has(s?.step) ? null : (await kv.get(`eplast:${user}`))?.data; // Tugatishdan keyin yetib kelganlari
    if (late) await placeInbox(user, user, late, '📥 Kechikib kelganlari ham qoʻshildi.\n');
  });
}
// Tugatishdan oldin yuborilgan, lekin keyin yetib kelgan qism yangi media deb olinmaydi
export async function gotLate(userId, message, step) {
  if (!mediaOf(message) || step === 'add_ep' || step === 'add_media' || NAMING.has(step)) return false;
  const last = await kv.get(`eplast:${userId}`);
  if (!last || !(message.date <= last.at)) return false;
  await toInbox(userId, message);
  await watchBox(userId);
  return true;
}

export async function askMedia(chatId, userId, msgId) {
  await setSession(userId, 'add_media');
  return edit(chatId, msgId, '➕ <b>Media qoʻshish</b>\n\nVideoni yuboring yoki forward qiling. Serial boʻlsa, hamma qismini birdaniga tashlang.', { kb: [CANCEL] });
}

export async function gotMedia(chatId, userId, message, session) {
  if (!mediaOf(message)) return send(chatId, 'Video kerak. Video yoki video fayl yuboring.', { kb: [CANCEL] });
  const step = session?.step;
  if (await gotLate(userId, message, step)) return null;
  if (step === 'add_ep') {
    await toInbox(userId, message);
    await watchBox(userId);
    return episodeNotice(chatId, userId, session.data);
  }
  if (!NAMING.has(step)) {
    await db.run('DELETE FROM inbox WHERE admin_id = :a AND created_at < :t', { ':a': userId, ':t': nowSec() - STALE_SEC });
  }
  await toInbox(userId, message);
  // Bir vaqtda kelgan videolardan faqat bittasi nom soʻraydi, qolganlari jim qoʻshiladi
  // Forward qilingan postda "Nomi: ..." boʻlsa, nom shundan; boʻlmasa izohning birinchi qatori
  const guess = cut(parseMeta(message.caption).name || (message.caption || '').split('\n')[0].replace(/^[^\p{L}\p{N}]+/u, '').trim(), 60);
  const won = await db.run(`INSERT INTO sessions (user_id, step, data, updated_at) VALUES (:u, 'add_name', :d, :now)
    ON CONFLICT(user_id) DO UPDATE SET step = 'add_name', data = :d, updated_at = :now
    WHERE sessions.step NOT IN ('add_name', 'add_type', 'pick_series', 'pick_season', 'add_ep')`,
  { ':u': userId, ':d': JSON.stringify({ guess }), ':now': nowSec() });
  if (!won.rowsAffected) return null;
  return send(chatId, 'Video qabul qilindi. Bir nechta yuborsangiz, hammasi saqlanadi.\n\nNomini yozing.', {
    kb: [...(guess ? [[{ t: `Shu nom: ${cut(guess, 35)}`, d: 'a:guess' }]] : []), [{ t: '📺 Mavjud mediaga qoʻshish', d: 'a:toser' }], CANCEL],
  });
}

// Tanlov -> boʻlim va qismli-qismsizligi
const CHOICES = {
  kino: ['kino', 0, 'Kino'], mult: ['mult', 0, 'Multfilm'], anime: ['anime', 0, 'Anime film'],
  serial: ['serial', 1, 'Serial'], animes: ['anime', 1, 'Qismli anime'], multi: ['mult', 1, 'Qismli multfilm'],
  kinos: ['kino', 1, 'Qismli kino', 1], mults: ['mult', 1, 'Multfilm qismlari', 1], // 1: fasllarsiz, faqat qismlar
};
const typeKb = (many) => {
  const b = (k) => ({ s: CHOICES[k][0], t: CHOICES[k][2], d: `a:type:${k}` });
  return [...(many ? [] : [[b('kino'), b('mult'), b('anime')]]), [b('serial'), ...(many ? [b('kinos')] : [])], [b('animes'), b('multi')], CANCEL];
};

// Bir vaqtda kelgan 2-3 ta video har xil sifatda boʻlsa, ular bitta kinoniki boʻlishi mumkin
const sameFilm = (rows) => rows.length > 1 && rows.length <= 3 && rows.every((r) => lv(r.px)) && new Set(rows.map((r) => lv(r.px))).size === rows.length;
const byLevel = (rows) => rows.map((r) => levelName(lv(r.px))).join(', ');

export async function gotName(chatId, userId, name, data) {
  const clean = cut(name.replace(/\s+/g, ' ').trim(), TEXT_LIMIT);
  if (!norm(clean)) return send(chatId, 'Nomda kamida bitta harf yoki raqam boʻlsin.', { kb: [CANCEL] });
  await setSession(userId, 'add_type', { ...data, title: clean });
  const cards = await matchReady(clean);
  if (cards.length) return offerReady(chatId, cards);
  return askType(chatId, userId, clean);
}
export async function askType(chatId, userId, clean) {
  const rows = await inboxRows(userId);
  const n = rows.length;
  const same = sameFilm(rows);
  return send(chatId, `<b>${esc(clean)}</b>\n${n > 1 ? `${n} ta video${same ? `, har xil sifatda: ${byLevel(rows)}. Bitta kinoniki boʻlsa, <b>Kino</b> ni tanlang` : ''}. ` : ''}Turi qaysi?`, { kb: typeKb(n > 1 && !same) });
}

// Tayyor posti bor media: turi soʻralmaydi, hamma maʼlumoti kartadan olinadi
export async function gotReadyCard(chatId, userId, id, data, msgId) {
  const card = await getReady(id);
  if (!card || card.title_id) return null;
  await calm(chatId, userId);
  const rows = await inboxRows(userId);
  return gotType(chatId, userId, `${card.type}${rows.length > 1 && !sameFilm(rows) ? 's' : ''}`, { ...data, title: card.name }, msgId, card);
}
export async function gotType(chatId, userId, choice, data, msgId, card = null) {
  if (!Object.hasOwn(CHOICES, choice)) return null;
  const [type, multi, , parts = 0] = CHOICES[choice];
  // Ikki marta bosilsa, ikkinchi nusxa yaratilmasin: sessiyani olgan soʻrov davom etadi
  if (!card) await calm(chatId, userId);
  const own = await db.run("DELETE FROM sessions WHERE user_id = :u AND step = 'add_type'", { ':u': userId });
  if (!own.rowsAffected) return null;
  const rows = await inboxRows(userId);
  if (!rows.length) return send(chatId, 'Videolar topilmadi. Qaytadan yuboring.', { kb: [BACK] });
  const same = !multi && sameFilm(rows);
  if (!multi && rows.length > 1 && !same) {
    await setSession(userId, 'add_type', data);
    return edit(chatId, msgId, `<b>${esc(data.title)}</b>\n${rows.length} ta video keldi. Bir nechta video faqat qismli turda boʻla oladi.`, { kb: typeKb(true) });
  }
  const first = same ? pick(rows.map((x) => ({ ...x, q: lv(x.px) })), 2) : rows[0];
  const res = await db.run(
    `INSERT INTO titles (type, multi, name, search, kind, file_id, cover, poster, px, parts, created_at, pending)
     VALUES (:t, :m, :n, :s, :k, :f, :v, :p, :px, :parts, :now, 1) RETURNING id`,
    { ':t': type, ':parts': parts, ':m': multi ? 1 : 0, ':n': data.title, ':s': norm(data.title), ':k': multi ? null : first.kind,
      ':f': multi ? null : first.file_id, ':v': multi ? null : first.cover,
      // Videoning muqovasi boʻlsa, u afisha ham boʻladi (keyin almashtirsa boʻladi)
      ':p': rows.find((r) => r.cover)?.cover || null, ':px': multi ? null : first.px, ':now': nowSec() });
  const { id } = res.rows[0];
  await applyMeta(id, parseMeta(first.cap));
  if (card) await useReady(card, id);
  await logAdmin(userId, 'Media qoʻshdi', `${data.title} (${TYPES[type].one})`);

  if (multi) {
    const s = await startEpisodes(chatId, userId, id, 1, false);
    return processInbox(chatId, userId, s, `Saqlandi ✅ <b>${esc(data.title)}</b>\n\n`);
  }
  await clearInbox(userId);
  const copy = await backup(chatId, first.msg_id, `#${codeOf(id)} ${data.title}`);
  if (copy) await db.run('UPDATE titles SET storage_msg_id = :c WHERE id = :id', { ':c': copy, ':id': id });
  if (same) {
    const t = await getTitle(id);
    for (const x of rows) if (x.id !== first.id) await addFilmFile(chatId, t, x, lv(x.px));
    return askMore(chatId, id, 0, msgId, 'Saqlandi ✅\n\n');
  }
  return askLevel(chatId, userId, { id }, msgId, 'Saqlandi ✅\n\n');
}

// ---------- Qismlar ----------
export async function askSeries(chatId, userId, data, msgId) {
  await setSession(userId, 'pick_series', data);
  const rows = await db.all('SELECT id, name FROM titles WHERE multi = 1 ORDER BY id DESC LIMIT 8');
  if (!rows.length) {
    await setSession(userId, 'add_name', data);
    return send(chatId, 'Hali serial yoʻq. Nomini yozing, keyin turini “Serial” deb tanlang.', { kb: [CANCEL] });
  }
  return edit(chatId, msgId, 'Qaysi serial yoki kino? Tanlang yoki nomini yozib qidiring.', { kb: [...rows.map((r) => [{ t: cut(r.name, 50), d: `a:ser:${r.id}` }]), CANCEL] });
}

export async function filterSeries(chatId, text) {
  const rows = await findTitles(text, { limit: 8 });
  return send(chatId, rows.length ? 'Tanlang:' : 'Bunday media topilmadi, boshqacha yozib koʻring.', { kb: [...rows.map((r) => [{ t: cut(r.name, 50), d: `a:ser:${r.id}` }]), CANCEL] });
}

const seasonRows = (titleId) => db.all('SELECT season, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': titleId });
const nextSeason = (rows) => (rows.length ? rows[rows.length - 1].season + 1 : 1);

// Yangi serial yoki fasl tanlashdan oldin: boshlangan yuklash boʻlsa, kelgan qismlari joylanadi
async function settle(chatId, userId, session) {
  if (session?.step === 'add_ep') await processInbox(chatId, userId, session.data);
  else if (!['pick_series', 'pick_season'].includes(session?.step)) await clearInbox(userId);
}

// Qism qaysi faslga qoʻshilsin?
export async function askSeason(chatId, userId, titleId, session) {
  const t = await getTitle(titleId);
  if (!t) return null;
  if (!t.multi || t.parts) return (await pickSeason(chatId, userId, titleId, 1, session)) && t; // kinoda fasl boʻlmaydi
  await settle(chatId, userId, session);
  await setSession(userId, 'pick_season', { titleId });
  const rows = await seasonRows(titleId);
  const n = nextSeason(rows);
  await send(chatId, `<b>${esc(t.name)}</b>\n\nQaysi faslga qoʻshamiz? Tugmani bosing yoki fasl raqamini yozing.`, {
    kb: [...chunk(rows.map((r) => ({ t: `${r.season}-fasl (${r.n} qism)`, d: `a:se:${titleId}:${r.season}` })), 2),
      [{ t: `➕ Yangi fasl: ${n}-fasl`, d: `a:se:${titleId}:${n}`, style: 'success' }], CANCEL],
  });
  return t;
}

export async function pickSeason(chatId, userId, titleId, season, session) {
  if (!Number.isInteger(season) || season < 1 || season > 99) return null;
  if (!(await getTitle(titleId))) return null;
  await settle(chatId, userId, session);
  const waiting = (await inboxRows(userId)).length > 0; // fasl tanlanguncha kelgan videolar
  const s = await startEpisodes(chatId, userId, titleId, season, !waiting);
  if (waiting) await processInbox(chatId, userId, s);
  return s;
}

export async function addSeason(chatId, userId, titleId, session) {
  await settle(chatId, userId, session);
  return pickSeason(chatId, userId, titleId, nextSeason(await seasonRows(titleId)), { step: 'pick_season' });
}

const epKb = (s) => (s.q || s.part ? [[{ t: '✅ Tugatish', d: 'a:epdone', style: 'success' }]] : [
  [{ t: `▶️ ${s.season + 1}-faslga oʻtish`, d: `a:season:${s.season + 1}` }, { t: '🗂 Boshqa fasl', d: `a:ser:${s.titleId}` }],
  [{ t: '✅ Tugatish', d: 'a:epdone', style: 'success' }]]);

// q: shu sifatdagi nusxalari qoʻshilyapti (qismlarning oʻzi bor)
export async function startEpisodes(chatId, userId, titleId, season, announce = true, q = 0) {
  const t = await getTitle(titleId);
  if (!t) return null;
  const part = !t.multi || !!t.parts;
  const data = { titleId, season, name: t.name, ...(q ? { q } : {}), ...(part ? { part } : {}) };
  await setSession(userId, 'add_ep', data);
  if (announce && part && !q) {
    const n = t.multi ? ((await db.get('SELECT max(number) AS n FROM episodes WHERE title_id = :t', { ':t': titleId })).n || 0) + 1 : 2;
    await send(chatId, `<b>${esc(t.name)}</b>\n\n<b>${n}-qism</b> videosini yuboring. Yana qismlari boʻlsa, tartibi bilan hammasini tashlang. Yuborib boʻlgach <b>Tugatish</b> ni bosing.`, { kb: epKb(data) });
  } else if (announce) {
    await send(chatId, `<b>${esc(t.name)}</b>${part ? '' : `, ${season}-fasl`}${q ? `, <b>${levelName(q)}</b> sifat` : ''}\n\n${q ? 'Shu sifatdagi q' : 'Q'}ismlarni yuboring, hammasini birdaniga tashlasangiz ham boʻladi. Yuborib boʻlgach <b>Tugatish</b> ni bosing.\n\nRaqamlar yuborilgan tartibda qoʻyiladi. Izohida yoki fayl nomida “5-qism” yoki “S01E05” boʻlsa, raqami oʻshandan olinadi.`, { kb: epKb(data) });
  }
  return data;
}

// Qismlar kelayotganda adminga bitta xabar (har biriga emas)
async function episodeNotice(chatId, userId, s) {
  if (!(await kv.add(`epnote:${userId}`, 1, { ttl: 30 }))) return null;
  await showBox(chatId, userId, '📥 Qismlar qabul qilinmoqda. Hammasi kelib boʻlgach oʻzim tartibi bilan joylayman. Yuborib boʻlgach <b>Tugatish</b> ni bosing.', s);
  return true;
}

// Yuklash holati bitta xabarda: yangisi pastga tushadi, eskisi oʻchadi
async function showBox(chatId, userId, text, s) {
  const key = `epmsg:${userId}`;
  const old = await kv.get(key);
  const m = await send(chatId, text, { kb: epKb(s) });
  if (m?.message_id) await kv.set(key, m.message_id, { ttl: 3600 });
  if (old) await remove(chatId, old);
}

// 1,2,3,4,7 -> "1–4, 7"
export function ranges(nums) {
  const out = [];
  for (const n of [...nums].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
}

// Bitta videoli kinoga davomi qoʻshilsa: oʻzi 1-qism boʻladi, afishasi va maʼlumotlari umumiy qoladi
export const toParts = (id) => db.batch([
  ['INSERT INTO episodes (title_id, season, number, kind, file_id, cover, storage_msg_id, src_msg_id, px, auto) SELECT id, 1, 1, kind, file_id, cover, storage_msg_id, 0, px, 0 FROM titles WHERE id = :t AND multi = 0', { ':t': id }],
  ['UPDATE extra_files SET ep_id = (SELECT id FROM episodes WHERE title_id = :t AND season = 1 AND number = 1) WHERE title_id = :t AND ep_id = 0', { ':t': id }],
  ['UPDATE titles SET multi = 1, parts = 1, kind = NULL, file_id = NULL, cover = NULL, storage_msg_id = NULL, px = NULL WHERE id = :t AND multi = 0', { ':t': id }],
]);

// Qutidagi videolarni serialga qoʻshadi: hammasi bitta soʻrovda.
export async function processInbox(chatId, userId, s, prefix = '') {
  await calm(chatId, userId);
  return alone(userId, () => placeInbox(chatId, userId, s, prefix));
}
async function placeInbox(chatId, userId, s, prefix) {
  const rows = await inboxRows(userId);
  await kv.delete(`epnote:${userId}`);
  if (!rows.length) {
    if (prefix) await send(chatId, `${prefix}Qismlarni yuboring. Yuborib boʻlgach <b>Tugatish</b> ni bosing.`, { kb: epKb(s) });
    return 0;
  }
  const owner = await getTitle(s.titleId);
  if (!owner) { await clearInbox(userId); return 0; }
  if (!owner.multi) await toParts(owner.id);
  const label = s.part ? '' : `${s.season}-fasl`;
  const what = [label, s.q ? `${levelName(s.q)} sifat` : ''].filter(Boolean).join(', ');
  const args = { ':t': s.titleId, ':s': s.season };
  const eps = await db.all(`SELECT number, px, (SELECT group_concat(q) FROM extra_files x WHERE x.title_id = :t AND x.ep_id = episodes.id) AS more
    FROM episodes WHERE title_id = :t AND season = :s ORDER BY number`, args);
  const level = new Map(eps.map((e) => [e.number, lv(e.px)])); // qismning asosiy fayli qaysi sifatda
  const plan = rows.map((r) => ({ r, n: episodeNumber(r.cap), q: s.q || lv(r.px) }));
  const explicit = new Set(plan.map((p) => p.n).filter(Boolean));
  // Boshqa sifati qoʻshilayotganda raqamsiz videolar shu sifati yoʻq qismlarga tartib bilan tushadi
  const lack = s.q ? eps.filter((e) => lv(e.px) !== s.q && !String(e.more || '').split(',').includes(String(s.q)) && !explicit.has(e.number)).map((e) => e.number) : [];
  let next = Math.max(0, ...eps.map((e) => e.number)) + 1;
  for (const p of plan) {
    if (p.n) continue;
    if (lack.length) { p.n = lack.shift(); continue; }
    while (explicit.has(next)) next++;
    p.n = next++;
  }
  // Qism boshqa sifatda bor boʻlsa, ustidan yozilmaydi: yoniga qoʻshiladi
  for (const p of plan) {
    const old = level.get(p.n);
    p.extra = !!p.q && old !== undefined && old !== p.q && (!!old || !!s.q);
    if (!p.extra) level.set(p.n, p.q);
  }
  const mains = plan.filter((p) => !p.extra);
  const extras = plan.filter((p) => p.extra);
  const px = (p) => (s.q ? pxFor(s.q, p.r.px) : p.r.px);
  await db.batch([
    ...mains.map((p) => [`INSERT INTO episodes (title_id, season, number, kind, file_id, cover, src_msg_id, px, auto) VALUES (:t, :s, :n, :k, :f, :v, :m, :p, 0)
      ON CONFLICT(title_id, season, number) DO UPDATE SET kind = :k, file_id = :f, cover = :v, src_msg_id = :m, px = :p, storage_msg_id = NULL, src_chat_id = NULL, import_id = NULL`,
    { ...args, ':n': p.n, ':k': p.r.kind, ':f': p.r.file_id, ':v': p.r.cover || null, ':m': p.r.msg_id, ':p': px(p) }]),
    ...extras.map((p) => [`INSERT INTO extra_files (title_id, ep_id, q, px, kind, file_id, src_msg_id) SELECT :t, id, :q, :p, :k, :f, :m FROM episodes WHERE title_id = :t AND season = :s AND number = :n
      ON CONFLICT(title_id, ep_id, q) DO UPDATE SET px = :p, kind = :k, file_id = :f, src_msg_id = :m, storage_msg_id = NULL`,
    { ...args, ':n': p.n, ':q': p.q, ':p': px(p), ':k': p.r.kind, ':f': p.r.file_id, ':m': p.r.msg_id }]),
    // Serialning afishasi boʻlmasa, birinchi muqovali qism afisha boʻladi
    ...(rows.some((r) => r.cover) ? [['UPDATE titles SET poster = :p WHERE id = :t AND poster IS NULL', { ':t': s.titleId, ':p': rows.find((r) => r.cover).cover }]] : []),
    ...rows.map((r) => ['DELETE FROM inbox WHERE id = :id', { ':id': r.id }]),
  ]);
  const had = new Set(eps.map((e) => e.number));
  if (!owner.pending) await noteNew(owner.id, s.season, mains.map((p) => p.n).filter((n) => !had.has(n)));
  // Tugatishda sifati shu qismlar uchun soʻraladi
  s.nums = [...new Set([...(s.nums || []), ...mains.map((p) => p.n)])];
  await db.run("UPDATE sessions SET data = json_set(data, '$.nums', json(:n)), updated_at = :now WHERE user_id = :u AND step = 'add_ep' AND json_extract(data, '$.titleId') = :t AND json_extract(data, '$.season') = :s", { ...args, ':n': JSON.stringify(s.nums), ':u': userId, ':now': nowSec() });
  await logAdmin(userId, 'Qism yukladi', `${owner.name}: ${what ? `${what}, ` : ''}${rows.length} ta qism (${ranges(new Set(plan.map((p) => p.n)))})`);
  // Zaxira kanalga nusxa fon vazifasida, 10 tadan
  if (await storageId()) {
    const ids = (await db.all('SELECT id FROM episodes WHERE title_id = :t AND season = :s AND storage_msg_id IS NULL AND src_chat_id IS NULL ORDER BY number', args)).map((r) => r.id);
    if (ids.length) await tasks.enqueue('backupEpisodes', { chat: chatId, ids });
    const more = extras.length ? (await db.all('SELECT x.id FROM extra_files x JOIN episodes e ON e.id = x.ep_id WHERE x.title_id = :t AND e.season = :s AND x.storage_msg_id IS NULL ORDER BY e.number', args)).map((r) => r.id) : [];
    if (more.length) await tasks.enqueue('backupEpisodes', { chat: chatId, ids: more, extra: true });
  }
  await showBox(chatId, userId, `${prefix}✅ ${what ? `${what}: ` : ''}${rows.length} ta qism saqlandi (${ranges(new Set(plan.map((p) => p.n)))}).${!s.q && extras.length ? `\n🎞 Shulardan ${extras.length} tasi bor qismlarning boshqa sifati boʻlib qoʻshildi.` : ''}\n\nYana yuborsangiz, davomiga qoʻshiladi. Tugagan boʻlsa, <b>Tugatish</b> ni bosing.`, s);
  return rows.length;
}

export async function backupEpisodes({ chat, ids, extra = false }) {
  const to = await storageId();
  if (!to || !ids?.length) return;
  const now = ids.slice(0, 10);
  for (const id of now) {
    const ep = await db.get(extra
      ? 'SELECT x.id, x.title_id, x.src_msg_id, x.q, e.season, e.number, t.name, t.parts FROM extra_files x JOIN episodes e ON e.id = x.ep_id JOIN titles t ON t.id = x.title_id WHERE x.id = :id AND x.storage_msg_id IS NULL'
      : 'SELECT e.*, t.name, t.parts FROM episodes e JOIN titles t ON t.id = e.title_id WHERE e.id = :id AND e.storage_msg_id IS NULL', { ':id': id });
    if (!ep) continue;
    let copy = 0; // 0 = nusxa olinmadi, qayta urinilmaydi
    try {
      copy = (await api.copyMessage({ chat_id: to, from_chat_id: chat, message_id: ep.src_msg_id, caption: `#${codeOf(ep.title_id)} ${ep.name}, ${ep.parts ? '' : `${ep.season}-fasl `}${ep.number}-qism${extra ? `, ${levelName(ep.q)}` : ''}` })).message_id;
    } catch (e) {
      console.warn('backupEpisodes', id, e?.description || e);
    }
    await db.run(`UPDATE ${extra ? 'extra_files' : 'episodes'} SET storage_msg_id = :c WHERE id = :id`, { ':c': copy, ':id': id });
  }
  if (ids.length > now.length) await tasks.enqueue('backupEpisodes', { chat, ids: ids.slice(now.length), extra }, { delay: 1 });
}

// Yangi media: tavsif va maʼlumotlari fonda toʻldiriladi, keyin tasdiqlash kartasi keladi
const prepare = (id, chat) => tasks.enqueue('autopost', { prep: id, chat });
const FILLING = '🤖 Tavsif va maʼlumotlari toʻldirilmoqda, yarim daqiqacha kuting. Tayyor boʻlgach karta qaytadan keladi.\n\n';

export async function finishEpisodes(chatId, userId, s) {
  const { nums, ...data } = s;
  await kv.set(`eplast:${userId}`, { at: nowSec(), data }, { ttl: 300 });
  const n = await processInbox(chatId, userId, s);
  // Kutish paytida fon vazifasi joylagan boʻlsa, qismlar roʻyxati sessiyada
  const cur = await getSession(userId);
  if (cur?.step === 'add_ep' && cur.data.titleId === s.titleId && cur.data.season === s.season) s.nums = [...new Set([...(s.nums || []), ...(cur.data.nums || [])])];
  await clearSession(userId);
  await kv.delete(`epmsg:${userId}`);
  if (s.q) return askMore(chatId, s.titleId, s.season);
  if (s.nums?.length) return askLevel(chatId, userId, { id: s.titleId, season: s.season, nums: s.nums });
  return finishNew(chatId, s.titleId, null, n ? '' : 'Tayyor ✅\n');
}
// Yuklash va sifat savollari tugadi: yangi media toʻldiriladi, keyin tasdiqlash kartasi keladi
export async function finishNew(chatId, id, msgId = null, prefix = 'Saqlandi ✅\n') {
  const t = await getTitle(id);
  if (!t?.pending) return showManage(chatId, id, msgId, `${prefix}\n`);
  await prepare(id, chatId);
  const soon = (await soonSections())[t.type] ? `⏳ ${TYPES[t.type].many} boʻlimi hozir “tez orada” holatida: Sozlamalardan ochasiz.\n` : '';
  return showManage(chatId, id, msgId, `${prefix}${soon}\n${FILLING}`);
}

// Tugatish bosilmay qolsa: 10 daqiqadan eski qutilar oʻzi joylanadi
export async function flushStaleInboxes() {
  const rows = await db.all(`SELECT s.user_id, s.data FROM sessions s WHERE s.step = 'add_ep'
    AND EXISTS (SELECT 1 FROM inbox i WHERE i.admin_id = s.user_id AND i.created_at < :t) LIMIT 3`, { ':t': nowSec() - 600 });
  for (const r of rows) {
    const d = JSON.parse(r.data);
    await processInbox(r.user_id, r.user_id, d, '⏱ Tugatish bosilmagani uchun oʻzim joyladim.\n');
    await writeQuality(d.titleId);
    if ((await getTitle(d.titleId))?.pending) await prepare(d.titleId, r.user_id);
  }
  // Qismlari joylangan, lekin 10 daqiqadan beri Tugatish bosilmagan yuklash yakunlanadi
  const idle = await db.all(`SELECT user_id, data FROM sessions WHERE step = 'add_ep' AND updated_at < :t AND json_extract(data, '$.nums') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM inbox i WHERE i.admin_id = sessions.user_id) LIMIT 3`, { ':t': nowSec() - 600 });
  for (const r of idle) {
    const d = JSON.parse(r.data);
    await clearSession(r.user_id);
    await writeQuality(d.titleId);
    await finishNew(r.user_id, d.titleId, null, '⏱ 10 daqiqadan beri yangi qism kelmadi, yuklashni oʻzim tugatdim.\n');
  }
}

// ---------- Boshqarish ----------
// Tasdiqlash uchun yetishmayotgani: toʻliq boʻlmaguncha tugma chiqmaydi
const lacks = (t, eps) => [...(t.multi && !eps ? ['qismlari'] : []), ...(t.descr ? [] : ['tavsifi']), ...(t.poster ? [] : ['afishasi'])];
export async function showManage(chatId, id, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Media topilmadi.');
  const n = t.multi ? (await db.get('SELECT count(*) AS n FROM episodes WHERE title_id = :t', { ':t': id })).n : 0;
  const need = t.pending ? lacks(t, n) : [];
  const wait = !t.pending ? '' : `⏳ <b>Tasdiqlanmagan:</b> foydalanuvchilarga koʻrinmaydi.\n${need.length ? `Yetishmayapti: <b>${need.join(', ')}</b>. Toʻldirsangiz, tasdiqlash tugmasi chiqadi.` : 'Tekshirib chiqing va tasdiqlang.'}\n\n`;
  const eps = t.multi ? ` · ${t.parts ? '' : `${n ? (await seasonRows(id)).length : 0} fasl, `}${fmt(n)} qism` : t.px ? ` · ${t.px}p` : '';
  const miss = [...FIELDS.filter((f) => !t[f.col]).map((f) => f.label), ...(t.pending || t.poster ? [] : ['Afisha']), ...(t.pending || t.descr ? [] : ['Tavsif'])];
  const text = `${prefix}${wait}${metaCard(t)}\n\n${TYPES[t.type].many}${eps} · ${fmt(t.views)} marta koʻrilgan\nKod: <code>${codeOf(id)}</code> (faqat adminlarga koʻrinadi)${miss.length ? `\n⚠️ Yozilmagan: ${miss.join(', ')}` : ''}`;
  const view = {
    kb: [
      t.pending && !need.length ? [{ t: '✅ Tasdiqlash va botga joylash', d: `a:okt:${id}`, style: 'success' }] : [],
      need.length ? [...(t.descr ? [] : [{ t: '📖 Tavsif yozish', d: `a:dsc:${id}`, style: 'success' }]), ...(t.poster ? [] : [{ t: '🖼 Afisha qoʻshish', d: `a:mp:${id}`, style: 'success' }])] : [],
      [{ t: '✏️ Maʼlumotlari', d: `a:mi:${id}` }, { t: t.multi ? '🎞 Fasl va qismlar' : '🎞 Video', d: `a:mv:${id}` }],
      [...(t.pending && !t.poster ? [] : [{ t: '🖼 Afisha', d: `a:mp:${id}` }]), ...(t.pending ? [] : [{ t: '📢 Kanalga post', d: `a:post:${id}` }])],
      [{ t: '👁 Koʻrish', d: `t:${id}:k` }, { t: '🗑 Oʻchirish', d: `a:del:${id}` }],
      [t.pending ? { t: '⬅️ Tasdiq kutayotganlar', d: 'a:wt:1' } : { t: '⬅️ Medialar', d: 'a:md:all:1' }, ...BACK],
    ],
  };
  return msgId ? edit(chatId, msgId, text, view) : send(chatId, text, view);
}

export async function askSection(chatId, id, msgId) {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Media topilmadi.');
  return edit(chatId, msgId, `🗂 <b>${esc(t.name)}</b>\n\nHozir: ${TYPES[t.type].many}. Qaysi boʻlimga oʻtkazamiz?`, {
    kb: [...chunk(Object.entries(TYPES).filter(([k]) => k !== t.type).map(([k, v]) => ({ s: v.slot, t: v.many, d: `a:mts:${id}:${k}` })), 2), [{ t: '⬅️ Orqaga', d: `a:mi:${id}` }]],
  });
}
export async function setSection(id, type) {
  if (Object.hasOwn(TYPES, type)) await db.run('UPDATE titles SET type = :t WHERE id = :id', { ':t': type, ':id': id });
}

export async function setPoster(id, photo) {
  const r = await db.run('UPDATE titles SET poster = :p WHERE id = :id', { ':p': photo, ':id': id });
  return r.rowsAffected > 0;
}

export async function renameTitle(chatId, id, name) {
  const clean = cut(name.replace(/\s+/g, ' ').trim(), TEXT_LIMIT);
  if (!norm(clean)) return false;
  await db.run('UPDATE titles SET name = :n, search = :s WHERE id = :id', { ':n': clean, ':s': norm(clean), ':id': id });
  await showInfo(chatId, id, null, 'Nomi oʻzgardi ✅\n\n');
  return true;
}
// Davlati, Tarjima, Yili, Sifati, Janri. Faqat yozilgan maydonlar oʻzgaradi.
async function applyMeta(id, meta) {
  const cols = FIELDS.map((f) => f.col).filter((c) => c in meta);
  if (!cols.length) return false;
  await db.run(`UPDATE titles SET ${cols.map((c) => `${c} = :${c}`).join(', ')}${'quality' in meta ? ', qauto = 0' : ''} WHERE id = :id`,
    { ':id': id, ...Object.fromEntries(cols.map((c) => [`:${c}`, meta[c]])) });
  return true;
}
export const setMeta = (id, text) => applyMeta(id, parseMeta(text));
export async function deleteTitle(id) {
  await db.run('UPDATE ready SET title_id = NULL WHERE title_id = :id', { ':id': id }); // tayyor posti yana kutadi
  await db.batch([['episodes', 'title_id'], ['extra_files', 'title_id'], ['favorites', 'title_id'], ['views', 'title_id'], ['ratings', 'title_id'], ['ai_items', 'title_id'], ['media_uids', 'title_id'], ['titles', 'id']]
    .map(([tbl, col]) => [`DELETE FROM ${tbl} WHERE ${col} = :id`, { ':id': id }]));
}
// ---------- Faslni oʻchirish ----------
export async function askSeasonDel(chatId, id, msgId, prefix = '') {
  const t = await getTitle(id);
  const rows = t?.multi && !t.parts ? await seasonRows(id) : [];
  if (!rows.length) return null;
  return edit(chatId, msgId, `${prefix}🗑 <b>${esc(t.name)}</b>\n\nQaysi fasl oʻchirilsin?`, {
    kb: [...chunk(rows.map((r) => ({ t: `${r.season}-fasl (${r.n} qism)`, d: `a:sdq:${id}:${r.season}` })), 2), [{ t: '⬅️ Orqaga', d: `a:mv:${id}` }]],
  });
}
export async function confirmSeasonDel(chatId, id, season, msgId = null) {
  const t = await getTitle(id);
  const rows = t?.multi && !t.parts ? await seasonRows(id) : [];
  const r = rows.find((x) => x.season === season);
  if (!r) return null;
  const text = `🗑 <b>${esc(t.name)}</b>\n\n<b>${season}-fasl</b> va uning ${fmt(r.n)} ta qismi oʻchirilsinmi? Qaytarib boʻlmaydi, kerak boʻlsa qaytadan yuklanadi.${rows.length === 1 ? '\n\n⚠️ Bu yagona fasli: oʻchirilsa, serialda birorta ham qism qolmaydi.' : ''}`;
  const view = { kb: [[{ t: '🗑 Ha, oʻchirish', d: `a:sdx:${id}:${season}`, style: 'danger' }, { t: 'Yoʻq', d: `a:sdl:${id}` }]] };
  return msgId ? edit(chatId, msgId, text, view) : send(chatId, text, view);
}
export async function deleteSeason(chatId, id, season, msgId) {
  const t = await getTitle(id);
  if (!t?.multi || t.parts) return null;
  const r = await db.run('DELETE FROM episodes WHERE title_id = :t AND season = :s', { ':t': id, ':s': season });
  if (!r.rowsAffected) return null;
  await db.run('DELETE FROM extra_files WHERE title_id = :t AND ep_id > 0 AND ep_id NOT IN (SELECT id FROM episodes WHERE title_id = :t)', { ':t': id });
  await writeQuality(id);
  return showVideos(chatId, id, msgId, `${season}-fasl oʻchirildi ✅ (${fmt(r.rowsAffected)} ta qism)\n\n`);
}
// "2-fasl 5-qism", "2 5" yoki "5"
export async function deleteEpisode(titleId, text) {
  const n = (text.match(/\d+/g) || []).map(Number);
  if (!n.length || n.length > 2) return null;
  const [season, number] = n.length === 2 ? n : [1, n[0]];
  const r = await db.run('DELETE FROM episodes WHERE title_id = :t AND season = :s AND number = :n', { ':t': titleId, ':s': season, ':n': number });
  if (r.rowsAffected) await db.run('DELETE FROM extra_files WHERE title_id = :t AND ep_id > 0 AND ep_id NOT IN (SELECT id FROM episodes WHERE title_id = :t)', { ':t': titleId });
  return r.rowsAffected ? `${(await getTitle(titleId))?.parts ? '' : `${season}-fasl, `}${number}-qism oʻchirildi ✅` : null;
}

// ---------- Kanalga post ----------
export async function askPost(chatId, userId, id) {
  if (!(await getSetting('post'))) {
    return send(chatId, 'Avval post kanalini belgilang.', { kb: [[{ t: '📢 Kanalni belgilash', d: 'a:setc:post' }], BACK] });
  }
  await setSession(userId, 'post_photo', { id });
  const t = await getTitle(id);
  return send(chatId, 'Post uchun rasm yuboring. Rasm ostiga yozgan matningiz post matni boʻladi.', {
    kb: [...(t?.poster ? [[{ t: '🖼 Afishadan foydalanish', d: `a:pposter:${id}` }]] : []), [{ t: 'Rasmsiz davom etish', d: `a:nophoto:${id}` }], CANCEL],
  });
}

async function postParts(data) {
  const t = await getTitle(data.id);
  if (!t) return null;
  if (!data.text) return { text: await postText(t, await getSetting('post'), await getSetting('autopost')), watch: [] }; // avtopost bilan bir xil koʻrinish
  return { text: esc(data.text), watch: [{ s: 'kino', t: 'Botda koʻrish', url: await deepLink(codeOf(t.id)) }] };
}
const sendPost = (chatId, data, p, rows = [], extra = undefined) => (data.photo
  ? sendPhoto(chatId, data.photo, p.text, { kb: [p.watch, ...rows], extra })
  : send(chatId, p.text, { kb: [p.watch, ...rows], extra }));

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
    const m = await toChannel(ch.id, chatId, (extra) => sendPost(chatId, data, p, [], extra));
    await db.run('UPDATE titles SET posted_at = :now, post_msg = :m WHERE id = :t', { ':now': nowSec(), ':m': m?.message_id ?? null, ':t': data.id }); // avtopost takrorlamaydi
    await logAdmin(userId, 'Kanalga post chiqardi', (await getTitle(data.id))?.name);
    return send(chatId, `Post <b>${esc(ch.title)}</b> kanaliga chiqdi ✅`, { kb: [BACK] });
  } catch (e) {
    return send(chatId, `Post chiqmadi: ${esc(e?.description || 'xato')}. Bot kanalda admin va post yozish huquqi borligini tekshiring.`, { kb: [BACK] });
  }
}

// ---------- Tasdiq kutayotganlar ----------
export async function showPending(chatId, page = 1, msgId = null) {
  const rows = await db.all('SELECT t.id, t.name, t.multi, t.descr, t.poster, (SELECT count(*) FROM episodes e WHERE e.title_id = t.id) AS eps FROM titles t WHERE t.pending = 1 ORDER BY t.id DESC');
  const ready = rows.filter((r) => !lacks(r, r.eps).length).length;
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const p = Math.min(Math.max(1, page || 1), pages);
  const text = `⏳ <b>Tasdiq kutmoqda: ${fmt(rows.length)} ta</b>\n\n${rows.length ? '✅ tayyor, ⚠️ hali toʻliq emas. Ustiga bosib oching.' : 'Hammasi tasdiqlangan.'}`;
  const kb = [
    ...rows.slice((p - 1) * 10, p * 10).map((r) => [{ t: `${lacks(r, r.eps).length ? '⚠️' : '✅'} ${cut(r.name, 45)}`, d: `a:m:${r.id}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:wt:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:wt:${p < pages ? p + 1 : 1}` }] : [],
    ready > 1 ? [{ t: `✅ Tayyorlarini tasdiqlash (${fmt(ready)})`, d: 'a:okall', style: 'success' }] : [], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
