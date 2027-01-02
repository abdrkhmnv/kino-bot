import { api, db } from 'sdk';
import { EMOJI_ADMIN, EMOJI_SLOTS, EMOJI_USER, TYPES } from '../config.js';
import { chunk, cut, esc, fmt, nowSec } from '../util.js';
import { bare, charValue, slotValue } from '../emoji.js';
import { edit, em, getMe, loadEmojis, send } from '../tg.js';
import { setAdminMenu } from '../commands.js';
import { logAdmin } from '../audit.js';
import { parseRef } from '../links.js';
import { clearSession, getSetting, isOwner, setSession, setSetting } from '../store.js';
import { undoRow } from './newLook.js';
import { BANNER_SLOTS, banners, soonSections } from '../catalog.js';
import { isClosed } from '../closed.js';
import { lackCopies } from './copy.js';
import { BACK, CANCEL, HUB } from './panel.js';

// ---------- Kanalni aniqlash: @username yoki kanaldan forward ----------
async function resolveChannel(message, needPost) {
  const origin = message.forward_origin;
  const m = (message.text || '').trim().match(/^(?:https?:\/\/t\.me\/|@)([A-Za-z]\w{3,31})\/?$/);
  const ref = origin?.type === 'channel' ? origin.chat.id : m ? `@${m[1]}` : null;
  if (!ref) return { error: 'Kanalning @username ini yozing yoki kanaldan bitta post forward qiling.' };
  return checkChannel(ref, needPost);
}
// Kanal bormi va bot u yerda adminmi
export async function checkChannel(ref, needPost = false, groups = false) {
  try {
    const chat = await api.getChat({ chat_id: ref });
    if (chat.type !== 'channel' && !(groups && /group$/.test(chat.type))) return { error: groups ? 'Bu kanal yoki guruh emas.' : 'Bu kanal emas. Kanal yuboring.' };
    const mine = await api.getChatMember({ chat_id: chat.id, user_id: (await getMe()).id });
    if (mine.status !== 'administrator') return { error: `Avval botni shu ${groups ? 'yerga' : 'kanalga'} admin qiling, keyin qayta yuboring.` };
    if (needPost && !mine.can_post_messages) return { error: 'Botga kanalda post yozish huquqini bering, keyin qayta yuboring.' };
    return { chat };
  } catch (e) {
    return { error: `${groups ? 'Kanal yoki guruh' : 'Kanal'} topilmadi yoki bot u yerda admin emas. Botni admin qilib, qayta yuboring.` };
  }
}

// ---------- Majburiy obuna: kanal, guruh, boshqa bot, ijtimoiy tarmoq ----------
const KIND_ICON = { channel: '📢', group: '👥', bot: '🤖', link: '🔗' };

export async function showChannels(chatId, msgId) {
  const rows = await db.all(`SELECT c.*, (SELECT count(*) FROM channel_joins j WHERE j.chat_id = c.chat_id AND j.joined_at IS NOT NULL) AS joins FROM channels c ORDER BY c.id`);
  const text = '🔗 <b>Majburiy obuna</b>\n\n' + (rows.length
    ? '🟢 soʻraladi, ⚪️ oʻchirilgan. Ochish yoki sozlash uchun bosing.\nYonidagi son: bot orqali qoʻshilganlar, bot va havolalarda esa bosganlar.\n\n📢 kanal, 👥 guruh, 🤖 bot, 🔗 havola'
    : 'Hali hech narsa yoʻq, bot hammaga ochiq.');
  const kb = [
    ...rows.map((c) => [{ t: `${c.active ? '🟢' : '⚪️'} ${KIND_ICON[c.kind]} ${cut(c.title, 26)}: +${fmt(c.joins)}`, d: `a:chi:${c.id}` }]),
    [{ t: '➕ Qoʻshish', d: 'a:cha' }], rows.some((c) => c.active) ? [{ t: '👁 Odamlarga koʻrinishi', d: 'a:chv' }] : [], HUB.k,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
const OPEN_TEXT = { channel: 'Kanalga oʻtish', group: 'Guruhga oʻtish', bot: 'Botga oʻtish', link: 'Havolani ochish' };
export async function showChannel(chatId, id, msgId) {
  const c = await db.get(`SELECT c.*, (SELECT count(*) FROM channel_joins j WHERE j.chat_id = c.chat_id AND j.joined_at IS NOT NULL) AS joins FROM channels c WHERE c.id = :id`, { ':id': id });
  if (!c) return showChannels(chatId, msgId);
  const chat = c.kind === 'channel' || c.kind === 'group';
  const bad = chat ? (await checkChannel(c.chat_id, false, true)).error : null;
  const text = `${KIND_ICON[c.kind]} <b>${esc(c.title)}</b>\n\nHolati: ${c.active ? '🟢 soʻraladi' : '⚪️ oʻchirilgan, odamlardan soʻralmaydi'}\n`
    + `Tekshiruv: ${!chat ? 'havolasi bosilsa kifoya' : c.req ? 'aʼzolik yoki yuborilgan zayavka' : 'aʼzolik'}\n`
    + `${chat ? 'Bot orqali qoʻshilgan' : 'Bosgan'}: ${fmt(c.joins)}${bad ? '\n\n⚠️ Bot u yerda admin emas, tekshira olmaydi.' : ''}`;
  return edit(chatId, msgId, text, { kb: [
    [{ s: 'ulash', t: OPEN_TEXT[c.kind], url: c.url }],
    [c.active ? { t: '⚪️ Oʻchirib turish', d: `a:cht:${id}` } : { t: '🟢 Yoqish', d: `a:cht:${id}`, style: 'success' }, { t: '🗑 Roʻyxatdan olish', d: `a:chd:${id}` }],
    [{ t: '⬅️ Majburiy obuna', d: 'a:ch' }],
  ] });
}
export async function askChannel(chatId, userId, msgId) {
  await setSession(userId, 'ch_add');
  const me = `https://t.me/${(await getMe()).username}`;
  return edit(chatId, msgId, '➕ <b>Nima qoʻshamiz?</b>\n\n'
    + '📢 👥 <b>Kanal yoki guruh</b> (ochiq, yopiq, zayavkali): pastdagi tugma bilan tanlab, botni admin qiling, davomini oʻzim soʻrayman. Bot u yerda allaqachon admin boʻlsa, @username ini, kanal postini yoki ichidagi xabar havolasini yuboring.\n\n'
    + '🤖 <b>Telegram bot:</b> havolasini yuboring, referal havola ham boʻladi.\nMasalan: <code>https://t.me/misol_bot?start=ref123</code>\n\n'
    + '🔗 <b>Ijtimoiy tarmoq:</b> Instagram, YouTube, TikTok yoki boshqa sayt havolasini yuboring.', {
    kb: [[{ t: '📢 Kanalni tanlash', url: `${me}?startchannel&admin=invite_users` }, { t: '👥 Guruhni tanlash', url: `${me}?startgroup&admin=invite_users` }], CANCEL],
  });
}
export async function gotChannel(chatId, userId, message) {
  const origin = message.forward_origin;
  const ref = origin?.type === 'channel' ? { chat: origin.chat.id } : parseRef(message.text);
  if (!ref) return send(chatId, 'Tushunmadim. @username, havola yoki kanaldan bitta post yuboring.', { kb: [CANCEL] });
  if (ref.error) return send(chatId, 'Bu yopiq joyning taklif havolasi, u orqali obunani tekshirib boʻlmaydi. Tepadagi <b>Kanalni tanlash</b> yoki <b>Guruhni tanlash</b> tugmasi bilan botni admin qiling, havolani oʻzim yarataman.', { kb: [CANCEL] });
  if (ref.chat) return addedToChat(chatId, ref.chat);
  await setSession(userId, 'ch_name', { kind: ref.kind, url: ref.url, name: ref.name });
  return send(chatId, `${KIND_ICON[ref.kind]} <code>${esc(cut(ref.url, 200))}</code>\n\nTugmada nima deb yozilsin? Nomini yozing.`, { kb: [[{ t: `Shu nom: ${cut(ref.name, 35)}`, d: 'a:chn' }], CANCEL] });
}
// Kanal yoki guruh tanlandi. Yopiq boʻlsa, qanday kirilishi soʻraladi. Shaxsiy chatda chatId = userId
export async function addedToChat(chatId, ref) {
  const { chat, error } = await checkChannel(ref, false, true);
  if (error) return send(chatId, error, { kb: [CANCEL] });
  const data = { id: chat.id, title: chat.title, kind: chat.type === 'channel' ? 'channel' : 'group' };
  if (chat.username) return saveChat(chatId, { ...data, url: `https://t.me/${chat.username}`, req: chat.join_by_request ? 1 : 0 });
  await setSession(chatId, 'ch_kind', data);
  return send(chatId, `${KIND_ICON[data.kind]} <b>${esc(chat.title)}</b> yopiq. Odamlar qanday kirsin?\n\n<b>Zayavka bilan:</b> soʻrov yuborishi kifoya, uni qabul qilish-qilmaslik sizning ixtiyoringizda.\n<b>Darhol:</b> havolani bosgan odam soʻrovsiz aʼzo boʻladi.`, {
    kb: [[{ t: '📨 Zayavka bilan', d: 'a:chk:1' }], [{ t: '⚡ Darhol qoʻshiladi', d: 'a:chk:0' }], CANCEL],
  });
}
export async function pickEntry(chatId, data, req) {
  let url;
  try {
    url = (await api.createChatInviteLink({ chat_id: data.id, name: 'Kino-bot', ...(req ? { creates_join_request: true } : {}) })).invite_link;
  } catch (e) {
    return send(chatId, 'Havola yaratib boʻlmadi. Botga “Odam qoʻshish” (taklif havolasi) huquqini bering, keyin shu tugmani yana bosing.', { kb: [CANCEL] });
  }
  return saveChat(chatId, { ...data, url, req: req ? 1 : 0 });
}
const UPSERT = `INSERT INTO channels (chat_id, title, url, kind, req, active, created_at) VALUES (:c, :t, :u, :k, :r, 1, :now)
    ON CONFLICT(chat_id) DO UPDATE SET title = :t, url = :u, kind = :k, req = :r, active = 1`;
async function saveChat(chatId, d) {
  await db.run(UPSERT, { ':c': d.id, ':t': d.title, ':u': d.url, ':k': d.kind, ':r': d.req, ':now': nowSec() });
  await logAdmin(chatId, 'Majburiy obunaga qoʻshdi', d.title);
  await clearSession(chatId);
  await send(chatId, `${KIND_ICON[d.kind]} <b>${esc(d.title)}</b> qoʻshildi ✅${d.req ? '\nOdam zayavka yuborishi bilan bot uni obuna boʻlgan deb hisoblaydi.' : ''}`);
  return showChannels(chatId);
}
export async function saveLink(chatId, d, name) {
  const title = cut(String(name).replace(/\s+/g, ' ').trim(), 60);
  const old = await db.get('SELECT chat_id FROM channels WHERE url = :u AND chat_id > 0', { ':u': d.url });
  // Haqiqiy chat raqamlari manfiy, shuning uchun musbat son toʻqnashmaydi
  const last = (await db.get('SELECT max(chat_id) AS n FROM channels')).n || 0;
  await db.run(UPSERT, { ':c': old?.chat_id ?? Math.max(Date.now(), last + 1), ':t': title, ':u': d.url, ':k': d.kind, ':r': 0, ':now': nowSec() });
  await logAdmin(chatId, 'Majburiy obunaga qoʻshdi', title);
  await clearSession(chatId);
  await send(chatId, `${KIND_ICON[d.kind]} <b>${esc(title)}</b> qoʻshildi ✅\nHavolasi bosilsa, bajarilgan hisoblanadi.`);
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
    n ? [{ t: '↩️ Hammasini asliga qaytarish', d: 'a:emr' }] : [], HUB.look,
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
const backTo = (chatId, ref) => (EMOJI_SLOTS[ref] ? showEmojis(chatId) : showEmojiList(chatId, String(ref).split('-')[0]));

export async function gotEmoji(chatId, userId, message, ref) {
  const t = target(ref);
  const e = message.sticker?.custom_emoji_id ? { id: message.sticker.custom_emoji_id } : emojisIn(message.text || '', message.entities)[0]
    || ((id) => id && { id })((message.entities || []).find((x) => x.type === 'custom_emoji')?.custom_emoji_id);
  if (!t || !e) return send(chatId, 'Bitta emoji yuboring: oddiy yoki premium.', { kb: [CANCEL] });
  await db.batch([saveEmoji(t.key, e)]);
  await clearSession(userId);
  await loadEmojis(true);
  await send(chatId, `${target(ref).show} <b>${t.name}</b>: almashtirildi.`);
  return backTo(chatId, ref);
}
export async function hideEmoji(chatId, userId, ref) {
  const t = target(ref);
  if (!t) return null;
  await db.batch([saveEmoji(t.key, null)]);
  await clearSession(userId);
  await loadEmojis(true);
  await send(chatId, `<b>${t.name}</b>: endi emojisiz chiqadi.`);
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
  await loadEmojis(true);
  await send(chatId, `Emojilar almashtirildi.${miss.length ? ` Botda yoʻq: ${miss.join(' ')}` : ''}`);
  return showEmojis(chatId);
}
export async function resetEmoji(ref = null) {
  if (ref) await db.run('DELETE FROM emojis WHERE slot = :s', { ':s': target(ref)?.key || '' });
  else await db.run('DELETE FROM emojis');
  await loadEmojis(true);
}

// ---------- Adminlar ----------
export async function showAdmins(chatId, msgId) {
  const rows = await db.all('SELECT * FROM admins ORDER BY created_at');
  const text = '👥 <b>Adminlar</b>\n\nQoʻshimcha adminlar botning hamma boʻlimini boshqaradi, shu jumladan adminlar va sozlamalarni ham.\n\n'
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
  if (isOwner(row.tg_id)) return send(chatId, 'Bu odam asosiy admin.', { kb: [CANCEL] });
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

// ---------- Sozlamalar ----------
export async function showSettings(chatId, msgId) {
  const protect = await getSetting('protect');
  const closed = await isClosed();
  const st = await getSetting('storage');
  const text = `⚙️ <b>Sozlamalar</b>\n\n${closed ? '🔒 Bot yopiq' : '🟢 Bot ochiq'}\n${protect ? '🔒 Himoya yoqilgan: videolarni uzatib ham, saqlab ham boʻlmaydi.' : '🔓 Himoya oʻchiq: videolarni uzatish va saqlash mumkin.'}\n🗄 Zaxira kanal: ${st ? `<b>${esc(st.title)}</b>` : '⚠️ ulanmagan'}`;
  const kb = [
    [{ t: '🎨 Koʻrinish va matnlar', d: 'a:sk' }],
    [{ t: `🗄 Zaxira${st ? '' : ' ⚠️'}`, d: 'a:sz' }],
    [protect ? { t: '🔓 Uzatish va saqlashga ruxsat berish', d: 'a:prot:0' } : { t: '🔒 Uzatish va saqlashni taqiqlash', d: 'a:prot:1' }],
    [closed ? { t: '🔓 Botni ochish', d: 'a:open', style: 'success' } : { t: '🔒 Botni yopish', d: 'a:lock' }], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
// Foydalanuvchi koʻradigan hamma narsa: rasmlar, matnlar, emojilar
export async function showLook(chatId, msgId) {
  const look = await startLook();
  const text = `🎨 <b>Koʻrinish va matnlar</b>\n\n🖼 Start: ${look.photo ? 'rasm bor' : 'rasmsiz'}, ${look.text ? 'oʻz matningiz' : 'asl matn'}.`;
  const kb = [
    [{ t: '👁 /start qanday koʻrinadi', d: 'a:sv' }],
    [{ t: '🖼 Start rasmi', d: 'a:sp' }, { t: '✏️ Start matni', d: 'a:st' }],
    look.photo || look.text ? [
      ...(look.photo ? [{ t: '🗑 Rasmni olib tashlash', d: 'a:spx' }] : []),
      ...(look.text ? [{ t: '↩️ Asl matn', d: 'a:stx' }] : []),
    ] : [],
    [{ t: '✏️ Yordam matni', d: 'a:pg:help' }, { t: '✏️ Donat matni', d: 'a:pg:donat' }],
    [{ t: '🖼 Boʻlim rasmlari', d: 'a:bn' }, { t: '⏳ “Tez orada”', d: 'a:sn' }],
    [{ t: '✨ Emojilar', d: 'a:em' }, { t: '🎨 CineGo toʻplami', d: 'a:br' }], HUB.set,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function showStore(chatId, msgId, prefix = '') {
  const st = await getSetting('storage');
  const lack = await lackCopies();
  const run = (await getSetting('copy'))?.on;
  const text = `${prefix}🗄 <b>Zaxira</b>\n\nKanal: ${st ? `<b>${esc(st.title)}</b>` : '⚠️ ulanmagan'}\nNusxasi yoʻq videolar: <b>${fmt(lack)}</b> ta\n\n${st
    ? `Har bir yangi video va har kecha katalog hamda foydalanuvchilar roʻyxati shu kanalga tushadi.${run ? '\n\n📦 Eski videolar koʻchirilmoqda.' : lack ? '\n\nEski videolarni ham koʻchirib qoʻying: bot bloklansa, qayta yuklash kerak boʻlmaydi.' : ''}`
    : 'Bot bloklansa, videolar va foydalanuvchilar roʻyxati shu kanaldan tiklanadi. Yangi <b>yopiq</b> kanal oching va ulang.'}`;
  const kb = [
    [{ t: st ? '🗄 Kanalni almashtirish' : '🗄 Zaxira kanalni ulash', d: 'a:setc:storage', ...(st ? {} : { style: 'success' }) }],
    st && run ? [{ t: '⏹ Koʻchirishni toʻxtatish', d: 'a:cps', style: 'danger' }] : st && lack ? [{ t: `📦 Eski videolarni koʻchirish (${fmt(lack)})`, d: 'a:cp', style: 'success' }] : [],
    st ? [{ t: '💾 Roʻyxatni hozir saqlash', d: 'a:bkp' }] : [], [{ t: '♻️ Zaxiradan tiklash', d: 'a:rst' }], HUB.set,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
// ---------- “Tez orada” boʻlimlari ----------
export async function showSoon(chatId, msgId) {
  const soon = await soonSections();
  const kb = [
    ...chunk(Object.entries(TYPES).map(([k, v]) => ({ s: v.slot, t: `${v.many}: ${soon[k] ? '⏳ tez orada' : 'ochiq'}`, d: `a:snt:${k}` })), 1),
    HUB.look,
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
    await undoRow(), HUB.look,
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
  const old = await getSetting(key);
  await setSetting(key, { id: chat.id, title: chat.title });
  await clearSession(userId);
  if (key === 'post') return send(chatId, `📢 Postlar endi <b>${esc(chat.title)}</b> kanaliga chiqadi ✅`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }], BACK] });
  // Nusxalar raqami eski kanalniki: yangi kanalda ular boshqa xabarga toʻgʻri kelib qolmasin
  if (old && old.id !== chat.id) await db.batch(['titles', 'episodes', 'extra_files'].map((t) => [`UPDATE ${t} SET storage_msg_id = NULL WHERE storage_msg_id IS NOT NULL`, {}]));
  return showStore(chatId, null, 'Zaxira kanal ulandi ✅\n\n');
}
