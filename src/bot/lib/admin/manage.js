import { api, db } from 'sdk';
import { EMOJI_ADMIN, EMOJI_SLOTS, EMOJI_USER, TYPES } from '../config.js';
import { chunk, cut, esc, fmt, nowSec } from '../util.js';
import { bare, charValue, slotValue } from '../emoji.js';
import { edit, em, getMe, loadEmojis, send } from '../tg.js';
import { setAdminMenu } from '../commands.js';
import { clearSession, getSetting, isOwner, setSession, setSetting } from '../store.js';
import { BANNER_SLOTS, banners, menuKeyboard, soonSections } from '../catalog.js';
import { BACK, CANCEL } from './panel.js';

// ---------- Kanalni aniqlash: @username yoki kanaldan forward ----------
async function resolveChannel(message, needPost) {
  const origin = message.forward_origin;
  const m = (message.text || '').trim().match(/^(?:https?:\/\/t\.me\/|@)([A-Za-z]\w{3,31})\/?$/);
  const ref = origin?.type === 'channel' ? origin.chat.id : m ? `@${m[1]}` : null;
  if (!ref) return { error: 'Kanalning @username ini yozing yoki kanaldan bitta post forward qiling.' };
  return checkChannel(ref, needPost);
}
// Kanal bormi va bot u yerda adminmi
export async function checkChannel(ref, needPost = false) {
  try {
    const chat = await api.getChat({ chat_id: ref });
    if (chat.type !== 'channel') return { error: 'Bu kanal emas. Kanal yuboring.' };
    const mine = await api.getChatMember({ chat_id: chat.id, user_id: (await getMe()).id });
    if (mine.status !== 'administrator') return { error: 'Avval botni shu kanalga admin qiling, keyin qayta yuboring.' };
    if (needPost && !mine.can_post_messages) return { error: 'Botga kanalda post yozish huquqini bering, keyin qayta yuboring.' };
    return { chat };
  } catch (e) {
    return { error: 'Kanal topilmadi yoki bot u yerda admin emas. Botni kanalga admin qilib, qayta yuboring.' };
  }
}

// ---------- Majburiy obuna ----------
export async function showChannels(chatId, msgId) {
  const rows = await db.all(`SELECT c.*, (SELECT count(*) FROM channel_joins j WHERE j.chat_id = c.chat_id AND j.joined_at IS NOT NULL) AS joins FROM channels c ORDER BY c.id`);
  const text = '🔗 <b>Majburiy obuna</b>\n\n' + (rows.length
    ? '🟢 soʻraladi, ⚪️ oʻchirilgan. Bosib almashtiring.\nYonidagi son: bot orqali kanalga qoʻshilganlar.'
    : 'Hali kanal yoʻq, bot hammaga ochiq.');
  const kb = [
    ...rows.map((c) => [{ t: `${c.active ? '🟢' : '⚪️'} ${cut(c.title, 28)}: +${fmt(c.joins)}`, d: `a:cht:${c.id}` }, { t: '🗑', d: `a:chd:${c.id}` }]),
    [{ t: '➕ Kanal qoʻshish', d: 'a:cha' }], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function askChannel(chatId, userId, msgId) {
  await setSession(userId, 'ch_add');
  return edit(chatId, msgId, 'Botni kanalingizga <b>admin</b> qiling. Keyin kanalning @username ini yozing yoki kanaldan bitta post forward qiling.', { kb: [CANCEL] });
}
export async function gotChannel(chatId, userId, message) {
  const { chat, error } = await resolveChannel(message, false);
  if (error) return send(chatId, error, { kb: [CANCEL] });
  let url = chat.username ? `https://t.me/${chat.username}` : null;
  if (!url) {
    try { url = (await api.createChatInviteLink({ chat_id: chat.id, name: 'Kino-bot', creates_join_request: true })).invite_link; } catch (e) {
      return send(chatId, 'Kanal yopiq, havola yaratib boʻlmadi. Botga “Odam qoʻshish” huquqini bering va qayta yuboring.', { kb: [CANCEL] });
    }
  }
  await db.run(`INSERT INTO channels (chat_id, title, url, active, created_at) VALUES (:c, :t, :u, 1, :now)
    ON CONFLICT(chat_id) DO UPDATE SET title = :t, url = :u, active = 1`, { ':c': chat.id, ':t': chat.title, ':u': url, ':now': nowSec() });
  await clearSession(userId);
  await send(chatId, `<b>${esc(chat.title)}</b> qoʻshildi ✅${chat.username ? '' : '\nKanal yopiq: odam zayavka yuborishi bilan bot uni obuna boʻlgan deb hisoblaydi.'}`);
  return showChannels(chatId);
}
export const toggleChannel = (id) => db.run('UPDATE channels SET active = 1 - active WHERE id = :id', { ':id': id });
export const deleteChannel = (id) => db.run('DELETE FROM channels WHERE id = :id', { ':id': id });

// ---------- Emojilar ----------
const LISTS = { u: EMOJI_USER, a: EMOJI_ADMIN };
const LIST_NAMES = { u: '👤 Foydalanuvchi koʻradigan boshqa emojilar', a: '🛠 Admin paneldagi emojilar' };
// "kino" yoki "u:3" (roʻyxatdagi oʻrni) -> { key, name, plain, value }
function target(ref) {
  if (EMOJI_SLOTS[ref]) return { key: ref, plain: EMOJI_SLOTS[ref][0], name: EMOJI_SLOTS[ref][1], value: slotValue(ref), show: em(ref), back: 'a:em' };
  const [list, i] = String(ref).split('-');
  const row = Object.hasOwn(LISTS, list) ? LISTS[list][Number(i)] : null;
  return row ? { key: `c:${bare(row[0])}`, plain: row[0], name: row[1], value: charValue(row[0]), show: row[0], back: `a:emg:${list}` } : null;
}

export async function showEmojis(chatId, msgId) {
  const { n } = await db.get('SELECT count(*) AS n FROM emojis');
  const kb = [
    ...chunk(Object.entries(EMOJI_SLOTS).map(([s, [, t]]) => ({ s, t, d: `a:eme:${s}` })), 2),
    [{ t: LIST_NAMES.u, d: 'a:emg:u' }], [{ t: LIST_NAMES.a, d: 'a:emg:a' }],
    [{ t: '⚡ Bir nechtasini birdaniga', d: 'a:emb' }],
    n ? [{ t: '↩️ Hammasini asliga qaytarish', d: 'a:emr' }] : [], BACK,
  ];
  const text = `✨ <b>Emojilar</b>\n\nQaysi birini almashtiramiz? Hozir ${n} tasi almashtirilgan.\n\nOddiy emoji ham, premium emoji ham qoʻysa boʻladi.`;
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function showEmojiList(chatId, list, msgId = null) {
  if (!Object.hasOwn(LISTS, list)) return null;
  const kb = [
    ...chunk(LISTS[list].map(([c, name], i) => ({ t: `${c} ${cut(name, 24)}`, d: `a:eme:${list}-${i}` })), 2),
    [{ t: '⬅️ Emojilar', d: 'a:em' }],
  ];
  const text = `<b>${LIST_NAMES[list]}</b>\n\nBittasini almashtirsangiz, u botning hamma joyida almashadi.`;
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function askEmoji(chatId, userId, ref, msgId) {
  const t = target(ref);
  if (!t) return null;
  await setSession(userId, 'emoji', { slot: ref });
  return edit(chatId, msgId, `${t.show} <b>${t.name}</b>\n\nAsli: <code>${t.plain}</code>\n\nYangi emojini yuboring: oddiy yoki premium.`, {
    kb: [[{ t: '🚫 Emojisiz qoldirish', d: `a:emn:${ref}` }], t.value ? [{ t: '↩️ Asliga qaytarish', d: `a:emx:${ref}` }] : [], CANCEL],
  });
}

// Matndagi emojilar tartib bilan: { char, id } (id: premium boʻlsa)
const RGI = new RegExp('\\p{RGI_Emoji}|\\p{Extended_Pictographic}', 'gv');
function emojisIn(text, entities = [], from = 0) {
  return [...text.matchAll(RGI)].map((m) => ({
    char: m[0], id: entities.find((e) => e.type === 'custom_emoji' && from + m.index >= e.offset && from + m.index < e.offset + e.length)?.custom_emoji_id || null,
  }));
}
const saveEmoji = (key, e) => ['INSERT INTO emojis (slot, custom_id) VALUES (:s, :i) ON CONFLICT(slot) DO UPDATE SET custom_id = :i', { ':s': key, ':i': e ? e.id || `=${e.char}` : '=' }];
const menuNote = async (chatId, userId, text) => send(chatId, text, { rk: await menuKeyboard(userId) });
const backTo = (chatId, ref) => (EMOJI_SLOTS[ref] ? showEmojis(chatId) : showEmojiList(chatId, String(ref).split('-')[0]));

export async function gotEmoji(chatId, userId, message, ref) {
  const t = target(ref);
  const e = message.sticker?.custom_emoji_id ? { id: message.sticker.custom_emoji_id } : emojisIn(message.text || '', message.entities)[0]
    || ((id) => id && { id })((message.entities || []).find((x) => x.type === 'custom_emoji')?.custom_emoji_id);
  if (!t || !e) return send(chatId, 'Bitta emoji yuboring: oddiy yoki premium.', { kb: [CANCEL] });
  await db.batch([saveEmoji(t.key, e)]);
  await clearSession(userId);
  await loadEmojis();
  await menuNote(chatId, userId, `${target(ref).show} <b>${t.name}</b>: almashtirildi. Foydalanuvchilarning pastki menyusi keyingi /start da yangilanadi.`);
  return backTo(chatId, ref);
}
export async function hideEmoji(chatId, userId, ref) {
  const t = target(ref);
  if (!t) return null;
  await db.batch([saveEmoji(t.key, null)]);
  await clearSession(userId);
  await loadEmojis();
  await menuNote(chatId, userId, `<b>${t.name}</b>: endi emojisiz chiqadi.`);
  return backTo(chatId, ref);
}

// "🔥 ⚡" har qatorda bitta juftlik: birinchisi oʻrniga ikkinchisi. "🔥 -" emojisiz
export async function askEmojiBulk(chatId, userId, msgId) {
  await setSession(userId, 'emoji_bulk');
  return edit(chatId, msgId, '⚡ <b>Bir nechtasini birdaniga</b>\n\nHar qatorda ikkita emoji yozing: avval botdagisi, keyin yangisi.\n\n<code>🎬 🎥\n🔥 ⚡\n🤍 -</code>\n\n<code>-</code> yozilsa, emojisiz qoladi. Yangisi premium ham boʻlishi mumkin.', { kb: [CANCEL] });
}
export async function gotEmojiBulk(chatId, userId, message) {
  const known = new Set([...Object.values(EMOJI_SLOTS), ...EMOJI_USER, ...EMOJI_ADMIN].map((x) => bare(x[0])));
  const jobs = []; const miss = [];
  let pos = 0;
  for (const line of (message.text || '').split('\n')) {
    const [a, b] = emojisIn(line, message.entities, pos);
    pos += line.length + 1;
    if (!a || (!b && !/-\s*$/.test(line))) continue;
    const c = bare(a.char);
    if (!known.has(c)) { miss.push(a.char); continue; }
    // Shu emojining alohida joylari ham birga almashadi
    for (const [s, [plain]] of Object.entries(EMOJI_SLOTS)) if (bare(plain) === c) jobs.push(saveEmoji(s, b));
    jobs.push(saveEmoji(`c:${c}`, b));
  }
  if (!jobs.length) return send(chatId, `${miss.length ? `Botda bunday emoji yoʻq: ${miss.join(' ')}\n\n` : ''}Har qator <code>🔥 ⚡</code> koʻrinishida boʻlsin: avval botdagi emoji, keyin yangisi.`, { kb: [CANCEL] });
  await db.batch(jobs.slice(0, 90));
  await clearSession(userId);
  await loadEmojis();
  await menuNote(chatId, userId, `Emojilar almashtirildi.${miss.length ? ` Botda yoʻq: ${miss.join(' ')}` : ''}`);
  return showEmojis(chatId);
}
export async function resetEmoji(ref = null) {
  if (ref) await db.run('DELETE FROM emojis WHERE slot = :s', { ':s': target(ref)?.key || '' });
  else await db.run('DELETE FROM emojis');
  await loadEmojis();
}

// ---------- Adminlar (faqat asosiy admin) ----------
export async function showAdmins(chatId, msgId) {
  const rows = await db.all('SELECT * FROM admins ORDER BY created_at');
  const text = '👥 <b>Adminlar</b>\n\nQoʻshimcha adminlar media, broadcast, kanal va emojilarni boshqaradi. Adminlar va sozlamalar faqat sizda.\n\n'
    + (rows.length ? 'Olib tashlash uchun ustiga bosing.' : 'Hali qoʻshimcha admin yoʻq.');
  const kb = [...rows.map((r) => [{ t: `🗑 ${cut(r.name || String(r.tg_id), 40)}`, d: `a:add_x:${r.tg_id}` }]), [{ t: '➕ Admin qoʻshish', d: 'a:ada' }], BACK];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function askAdmin(chatId, userId, msgId) {
  await setSession(userId, 'admin_add');
  return edit(chatId, msgId, 'Yangi admin avval botga /start bossin. Keyin uning @username ini yoki Telegram ID raqamini yozing.', { kb: [CANCEL] });
}
export async function gotAdmin(chatId, userId, text) {
  const t = text.trim();
  const row = /^\d+$/.test(t)
    ? await db.get('SELECT * FROM users WHERE tg_id = :v', { ':v': Number(t) })
    : await db.get('SELECT * FROM users WHERE lower(username) = :v', { ':v': t.replace(/^@/, '').toLowerCase() });
  if (!row) return send(chatId, 'Bu odam botda topilmadi. U avval botga /start bossin.', { kb: [CANCEL] });
  if (isOwner(row.tg_id)) return send(chatId, 'Siz allaqachon asosiy adminsiz.', { kb: [CANCEL] });
  await db.run('INSERT INTO admins (tg_id, name, created_at) VALUES (:i, :n, :now) ON CONFLICT(tg_id) DO UPDATE SET name = :n',
    { ':i': row.tg_id, ':n': row.first_name || row.username, ':now': nowSec() });
  await clearSession(userId);
  await setAdminMenu(row.tg_id);
  try { await send(row.tg_id, 'Siz endi bu botda adminsiz. Panel: /admin'); } catch (_) { /* bloklagan boʻlishi mumkin */ }
  return showAdmins(chatId);
}
export async function removeAdmin(id) {
  await db.run('DELETE FROM admins WHERE tg_id = :i', { ':i': id });
  if (!isOwner(id)) await setAdminMenu(id, false);
  await clearSession(id);
}

// ---------- Sozlamalar (faqat asosiy admin) ----------
export async function showSettings(chatId, msgId) {
  const st = await getSetting('storage');
  const post = await getSetting('post');
  const look = await startLook();
  const protect = await getSetting('protect');
  const text = `⚙️ <b>Sozlamalar</b>\n\n🗄 Zaxira kanal: ${st ? `<b>${esc(st.title)}</b>` : 'belgilanmagan'}\nYopiq kanal. Har bir fayl nusxasi va har kuni katalog roʻyxati shu yerga tushadi.\n\n📢 Post kanali: ${post ? `<b>${esc(post.title)}</b>` : 'belgilanmagan'}\n“Botda koʻrish” tugmali postlar shu yerga chiqadi.\n\n🖼 Start: ${look.photo ? 'rasm bor' : 'rasmsiz'}, ${look.text ? 'oʻz matningiz' : 'asl matn'}.\n\n${protect ? '🔒 Himoya yoqilgan: videolarni uzatib ham, saqlab ham boʻlmaydi.' : '🔓 Himoya oʻchiq: videolarni uzatish va saqlash mumkin.'}`;
  const kb = [
    [protect ? { t: '🔓 Uzatish va saqlashga ruxsat berish', d: 'a:prot:0' } : { t: '🔒 Uzatish va saqlashni taqiqlash', d: 'a:prot:1' }],
    [{ t: '🗄 Zaxira kanalni belgilash', d: 'a:setc:storage' }],
    [{ t: '📢 Post kanalini belgilash', d: 'a:setc:post' }],
    [{ t: '🖼 Start rasmi', d: 'a:sp' }, { t: '✏️ Start matni', d: 'a:st' }],
    look.photo || look.text ? [
      ...(look.photo ? [{ t: '🗑 Rasmni olib tashlash', d: 'a:spx' }] : []),
      ...(look.text ? [{ t: '↩️ Asl matn', d: 'a:stx' }] : []),
    ] : [],
    [{ t: '👁 /start qanday koʻrinadi', d: 'a:sv' }],
    [{ t: '✏️ Yordam matni', d: 'a:pg:help' }, { t: '✏️ Donat matni', d: 'a:pg:donat' }],
    [{ t: '🖼 Boʻlim rasmlari', d: 'a:bn' }, { t: '⏳ “Tez orada” boʻlimlari', d: 'a:sn' }],
    [{ t: '💾 Hozir zaxiralash', d: 'a:bkp' }, { t: '♻️ Tiklash', d: 'a:rst' }], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
// ---------- “Tez orada” boʻlimlari ----------
export async function showSoon(chatId, msgId) {
  const soon = await soonSections();
  const kb = [
    ...chunk(Object.entries(TYPES).map(([k, v]) => ({ s: v.slot, t: `${v.many}: ${soon[k] ? '⏳ tez orada' : 'ochiq'}`, d: `a:snt:${k}` })), 1),
    [{ t: '⬅️ Sozlamalar', d: 'a:set' }],
  ];
  return edit(chatId, msgId, '⏳ <b>“Tez orada” boʻlimlari</b>\n\nBelgilangan boʻlim ochilsa, roʻyxat oʻrniga “Tez orada qoʻshiladi!” xabari chiqadi. Almashtirish uchun ustiga bosing.', { kb });
}
export async function toggleSoon(type) {
  if (!Object.hasOwn(TYPES, type)) return;
  const soon = await soonSections();
  if (soon[type]) delete soon[type]; else soon[type] = true;
  await setSetting('soon', soon);
}

// ---------- Boʻlim rasmlari ----------
export async function showBanners(chatId, msgId, prefix = '') {
  const b = await banners();
  const text = `${prefix}🖼 <b>Boʻlim rasmlari</b>\n\nBoʻlim ochilganda roʻyxat tepasida chiqadi. <b>Umumiy</b> rasm qoʻysangiz, u rasmi yoʻq hamma boʻlimlarda chiqadi. Rasmi bor boʻlimlarda ✅ turadi.`;
  const kb = [
    ...chunk(Object.entries(BANNER_SLOTS).map(([s, t]) => ({ s: s === 'umumiy' ? undefined : s, t: `${b[s] ? '✅ ' : ''}${t}`, d: `a:bns:${s}` })), 2),
    [{ t: '⬅️ Sozlamalar', d: 'a:set' }],
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function askBanner(chatId, userId, slot, msgId) {
  if (!BANNER_SLOTS[slot]) return null;
  await setSession(userId, 'banner', { slot });
  const has = (await banners())[slot];
  return edit(chatId, msgId, `🖼 <b>${BANNER_SLOTS[slot]}</b>\n\nRasm yuboring. Keng (gorizontal) banner chiroyli chiqadi.`, {
    kb: [has ? [{ t: '🗑 Rasmni olib tashlash', d: `a:bnx:${slot}` }] : [], CANCEL],
  });
}
export async function setBanner(slot, photo) {
  if (!BANNER_SLOTS[slot]) return;
  const b = await banners();
  if (photo) b[slot] = photo; else delete b[slot];
  await setSetting('banners', Object.keys(b).length ? b : null);
}

// /start ekranining rasmi va matni
export const startLook = async () => (await getSetting('start')) || {};
export async function setStartLook(patch) {
  const next = { ...(await startLook()), ...patch };
  for (const k of Object.keys(next)) if (next[k] == null) delete next[k];
  return setSetting('start', Object.keys(next).length ? next : null);
}

export async function askSettingChannel(chatId, userId, key, msgId) {
  if (!['storage', 'post'].includes(key)) return null;
  await setSession(userId, 'set_channel', { key });
  return edit(chatId, msgId, `${key === 'storage' ? '🗄 Yangi yopiq kanal oching' : '📢 Kino kanalingizni tanlang'} va botni unga <b>admin</b> qiling (post yozish huquqi bilan). Keyin kanaldan bitta post forward qiling yoki @username ini yozing.`, { kb: [CANCEL] });
}
export async function gotSettingChannel(chatId, userId, message, key) {
  const { chat, error } = await resolveChannel(message, true);
  if (error) return send(chatId, error, { kb: [CANCEL] });
  await setSetting(key, { id: chat.id, title: chat.title });
  await clearSession(userId);
  return showSettings(chatId);
}
