import { api, InputFile, tasks } from 'sdk';
import { OWNER_ID } from '../config.js';
import { edit, getMe, send } from '../tg.js';
import { esc } from '../util.js';
import { BACK } from './panel.js';
import { EMOJI, STICKERS } from './brandAssets.js';

// Vaqtinchalik boʻlim: CineGo emoji va stiker toʻplamlarini Telegramda yaratadi. Bot tugmalariga tegmaydi.
const SETS = {
  e: { slug: 'cinego_jonli', title: 'CineGo emoji', type: 'custom_emoji', items: EMOJI, ext: 'tgs', mime: 'application/x-tgsticker', format: 'animated', url: 'addemoji', name: 'Harakatli emoji toʻplami' },
  s: { slug: 'cinego_stiker', title: 'CineGo stikerlar', type: 'regular', items: STICKERS, ext: 'webp', mime: 'image/webp', format: 'static', url: 'addstickers', name: 'Stiker toʻplami' },
};
const PART = 20;
const OLD = 'cinego_emoji'; // birinchi, harakatsiz toʻplam
const setName = async (k) => `${SETS[k].slug}_by_${(await getMe()).username}`;

const oldName = async () => `${OLD}_by_${(await getMe()).username}`;
export async function dropOld() { try { await api.deleteStickerSet({ name: await oldName() }); } catch (_) { /* allaqachon yoʻq */ } }

async function exists(name) {
  try { await api.getStickerSet({ name }); return true; } catch (e) {
    if (/STICKERSET_INVALID|not found/i.test(e?.description || '')) return false;
    throw e;
  }
}

export async function showBrand(chatId, msgId = null) {
  const kb = []; const lines = [];
  for (const [k, s] of Object.entries(SETS)) {
    const name = await setName(k);
    const ready = await exists(name);
    lines.push(`${ready ? '✅' : '▫️'} <b>${s.name}</b>: ${s.items.length} ta${ready ? '' : ', hali yaratilmagan'}`);
    kb.push([ready ? { t: `📥 ${s.name}ni olish`, url: `https://t.me/${s.url}/${name}` } : { t: `➕ ${s.name}ni yaratish`, d: `a:brg:${k}`, style: 'success' }]);
  }
  if (await exists(await oldName())) kb.push([{ t: '🗑 Eski harakatsiz emojilarni oʻchirish', d: 'a:bro' }]);
  const text = `🎨 <b>CineGo toʻplami</b>\n\n${lines.join('\n')}\n\nBotdagi tugma va emojilar oʻzgarmaydi. Toʻplam yaratilgach, havolasini ochib, Telegramingizga qoʻshib olasiz.`;
  return msgId ? edit(chatId, msgId, text, { kb: [...kb, BACK] }) : send(chatId, text, { kb: [...kb, BACK] });
}

export async function startBrand(chatId, k, msgId) {
  if (!Object.hasOwn(SETS, k)) return null;
  if (await exists(await setName(k))) return showBrand(chatId, msgId);
  await tasks.enqueue('brand', { chat: chatId, k, ids: [] });
  return edit(chatId, msgId, `⏳ ${SETS[k].name} yaratilmoqda, yarim daqiqacha kuting.`);
}

// Fon vazifasi: rasmlar 20 tadan yuklanadi, oxirida toʻplam bir marta yaratiladi
export async function runBrand({ chat, k, ids }) {
  const s = SETS[k];
  try {
    const next = [...ids];
    for (const [, data] of s.items.slice(ids.length, ids.length + PART)) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const f = await api.uploadStickerFile({ user_id: OWNER_ID, sticker_format: s.format, sticker: new InputFile(bytes, `s.${s.ext}`, { type: s.mime }) });
      next.push(f.file_id);
    }
    if (next.length < s.items.length) { await tasks.enqueue('brand', { chat, k, ids: next }); return; }
    const name = await setName(k);
    if (!(await exists(name))) {
      await api.createNewStickerSet({ user_id: OWNER_ID, name, title: s.title, sticker_type: s.type,
        stickers: next.map((id, i) => ({ sticker: id, format: s.format, emoji_list: [s.items[i][0]] })) });
    }
    await showBrand(chat);
  } catch (e) {
    console.error('brand', e?.description || e);
    await send(chat, `❌ ${s.name} yaratilmadi: ${esc(e?.description || e?.message)}`, { kb: [[{ t: '🔄 Qayta urinish', d: `a:brg:${k}` }], BACK] });
  }
}
