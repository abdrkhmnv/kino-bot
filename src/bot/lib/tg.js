import { qualityOf } from './names.js';
import { api, cache, db } from 'sdk';
import { getSetting } from './store.js';
import { em, mapButton, mapHtml, setEmojis } from './emoji.js';

export { em };

// ---------- Emojilar: hamma xabar va tugma shu yerdan oʻtadi (emoji.js) ----------
// Har bir xabarda 90+ qator oʻqilmasin: roʻyxat bitta yozuvda saqlanadi. Emoji oʻzgarsa, fresh = true bilan yangilanadi.
export async function loadEmojis(fresh = false) {
  let rows = fresh ? null : await cache.get('emojis');
  if (!rows) {
    rows = await db.all('SELECT slot, custom_id FROM emojis');
    await cache.set('emojis', rows, { ttl: 3600 });
  }
  setEmojis(rows);
}

// Tugma: { t: matn, s: emoji joyi, d: callback_data, url, app: mini app manzili, style }
export function button(b, plain = false) {
  const { text, icon } = mapButton(b, plain);
  const out = { text };
  if (icon) out.icon_custom_emoji_id = icon;
  if (b.style && !plain) out.style = b.style;
  if (b.d) out.callback_data = b.d;
  if (b.url) out.url = b.url;
  if (b.app) out.web_app = { url: b.app };
  return out;
}

function markup({ kb, dropMenu }, plain) {
  if (dropMenu) return { remove_keyboard: true };
  if (kb) return { inline_keyboard: kb.filter((r) => r.length).map((r) => r.map((b) => button(b, plain))) };
  return undefined;
}

const stripEmoji = (s) => s.replace(/<tg-emoji [^>]*>([^<]*)<\/tg-emoji>/g, '$1');

const desc = (e) => String(e?.description || e?.message || '').toLowerCase();
export const notModified = (e) => desc(e).includes('message is not modified');

// Foydalanuvchi botni bloklagan yoki akkaunti oʻchirilgan
export const isGone = (e) => e?.code === 403
  || (e?.code === 400 && /chat not found|user not found|peer_id_invalid/.test(desc(e)));

// Bezakli tugmalar rad etilsa (masalan, bot egasining Premiumi tugasa),
// oʻsha xabar oddiy emojilar bilan qayta yuboriladi.
async function call(method, input, view) {
  const params = { ...input };
  for (const k of ['text', 'caption']) if (params[k]) params[k] = mapHtml(params[k]);
  const rich = markup(view, false);
  try {
    return await api[method]({ ...params, ...(rich ? { reply_markup: rich } : {}) });
  } catch (e) {
    if (e?.code !== 400 || notModified(e) || isGone(e)) throw e;
    const plain = markup(view, true);
    const p2 = { ...params };
    for (const k of ['text', 'caption']) if (p2[k]) p2[k] = stripEmoji(p2[k]);
    const same = JSON.stringify(rich) === JSON.stringify(plain) && p2.text === params.text && p2.caption === params.caption;
    if (same) throw e;
    return api[method]({ ...p2, ...(plain ? { reply_markup: plain } : {}) });
  }
}

export const send = (chatId, html, view = {}) => call('sendMessage', {
  chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...view.extra,
}, view);

export async function edit(chatId, messageId, html, view = {}) {
  try {
    return await call('editMessageText', {
      chat_id: chatId, message_id: messageId, text: html, parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    }, view);
  } catch (e) {
    if (notModified(e)) return null;
    if (e?.code === 400 && !view.strict) return send(chatId, html, view); // eski yoki media xabar
    throw e;
  }
}

export async function remove(chatId, messageId) {
  try { await api.deleteMessage({ chat_id: chatId, message_id: messageId }); } catch (_) { /* oʻchirilgan */ }
}

export const sendPhoto = (chatId, photo, caption, view = {}) => call('sendPhoto', { chat_id: chatId, photo, caption, parse_mode: 'HTML', ...view.extra }, view);

// Rasmli xabarning izohini tahrirlash (varaqlash). Boʻlmasa, yangi rasm yuboriladi.
export async function editCaption(chatId, messageId, photo, html, view = {}) {
  try {
    return await call('editMessageCaption', { chat_id: chatId, message_id: messageId, caption: html, parse_mode: 'HTML' }, view);
  } catch (e) {
    if (notModified(e)) return null;
    if (e?.code === 400) return sendPhoto(chatId, photo, html, view);
    throw e;
  }
}

// Rasmli xabarning rasmini ham, izohini ham almashtirish. Rasm oʻtmasa, faqat izoh oʻzgaradi.
export async function editPhoto(chatId, messageId, photo, html, view = {}) {
  try {
    return await call('editMessageMedia', { chat_id: chatId, message_id: messageId, media: { type: 'photo', media: photo, caption: mapHtml(html), parse_mode: 'HTML' } }, view);
  } catch (e) {
    if (notModified(e)) return null;
    if (e?.code === 400) return editCaption(chatId, messageId, photo, html, view);
    throw e;
  }
}

// Video yoki fayl yuborish. file_id ishlamasa, zaxira kanaldagi nusxasi olinadi.
// cover: video muqovasi sifatida afisha (faqat video uchun)
export async function sendMedia(chatId, media, caption, view, storageId, cover = null) {
  // Himoya yoqilgan boʻlsa, Telegram uzatish va saqlashni oʻzi bloklaydi
  const params = { chat_id: chatId, caption, parse_mode: 'HTML', ...(await getSetting('protect') ? { protect_content: true } : {}) };
  const video = (withCover) => call('sendVideo', {
    ...params, video: media.file_id, supports_streaming: true, ...(withCover ? { cover } : {}),
  }, view);
  try {
    if (media.kind === 'document') return await call('sendDocument', { ...params, document: media.file_id }, view);
    try { return await video(!!cover); } catch (e) {
      if (!cover || isGone(e) || e?.code !== 400) throw e;
      return await video(false); // muqova qabul qilinmasa, muqovasiz
    }
  } catch (e) {
    if (isGone(e)) throw e;
    if (storageId && media.storage_msg_id) return call('copyMessage', { ...params, from_chat_id: storageId, message_id: media.storage_msg_id }, view);
    // Kanaldan yuklangan qism: asl postdan nusxa
    if (media.src_chat_id) return call('copyMessage', { ...params, from_chat_id: media.src_chat_id, message_id: media.src_msg_id }, view);
    throw e;
  }
}

// Xabardagi videoni boshqa sifatdagisiga almashtiradi
export async function editMedia(chatId, messageId, media, caption, view, cover = null) {
  const put = (withCover) => call('editMessageMedia', { chat_id: chatId, message_id: messageId,
    media: { type: media.kind === 'document' ? 'document' : 'video', media: media.file_id, caption: mapHtml(caption), parse_mode: 'HTML', ...(media.kind === 'document' ? {} : { supports_streaming: true }), ...(withCover ? { cover } : {}) } }, view);
  const pic = media.kind === 'document' ? null : cover;
  try { return await put(!!pic); } catch (e) {
    if (notModified(e)) return null;
    if (!pic || isGone(e) || e?.code !== 400) throw e;
    return put(false);
  }
}

const biggest = (sizes) => (Array.isArray(sizes) && sizes.length ? sizes[sizes.length - 1].file_id : null);

export function mediaOf(message) {
  const v = message.video;
  const px = (x) => qualityOf({ w: x.width, h: x.height, search: `${x.file_name || ''} ${message.caption || ''}`.toLowerCase() }) || null;
  if (v) return { kind: 'video', file_id: v.file_id, name: v.file_name, cover: biggest(v.cover), px: px(v) };
  const d = message.document;
  if (d && String(d.mime_type || '').startsWith('video/')) return { kind: 'document', file_id: d.file_id, name: d.file_name, px: px(d) };
  return null;
}

// Xabarning faqat tugmalarini almashtiradi
export async function editKb(chatId, messageId, view) {
  try {
    return await call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId }, view);
  } catch (e) { if (notModified(e)) return null; throw e; }
}

let me = null;
export async function getMe() {
  if (!me) me = await api.getMe();
  return me;
}
export const deepLink = async (payload) => `https://t.me/${(await getMe()).username}?start=${payload}`;

// Savol oynasi: tugma bosilgan xabarning oʻzida ochiladi, chat toʻlib ketmaydi
export const ask = (chatId, msgId, html, view) => (msgId ? edit(chatId, msgId, html, view) : send(chatId, html, view));
