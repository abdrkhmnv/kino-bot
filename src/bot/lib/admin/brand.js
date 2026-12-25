import { api, db, InputFile, kv, tasks } from 'sdk';
import { EMOJI_SLOTS, OWNER_ID } from '../config.js';
import { bare } from '../emoji.js';
import { edit, em, getMe, loadEmojis, send } from '../tg.js';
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
  kb.push([{ t: '✨ Botdagi emojilarga qoʻyish', d: 'a:bra' }]);
  if (await exists(await oldName())) kb.push([{ t: '🗑 Eski harakatsiz emojilarni oʻchirish', d: 'a:bro' }]);
  const text = `🎨 <b>CineGo toʻplami</b>\n\n${lines.join('\n')}\n\nToʻplam yaratilgach, havolasini ochib, Telegramingizga qoʻshib olasiz. Emojilarni botning oʻziga ham bitta tugma bilan qoʻyasiz.`;
  return msgId ? edit(chatId, msgId, text, { kb: [...kb, BACK] }) : send(chatId, text, { kb: [...kb, BACK] });
}

export async function startBrand(chatId, k, msgId) {
  if (!Object.hasOwn(SETS, k)) return null;
  if (await exists(await setName(k))) return showBrand(chatId, msgId);
  await tasks.enqueue('brand', { chat: chatId, k, ids: [] });
  return edit(chatId, msgId, `⏳ ${SETS[k].name} yaratilmoqda, yarim daqiqacha kuting.`);
}

// ---------- Botning oʻziga qoʻyish ----------
// Toʻplamdagi tartib: avval joylar (EMOJI_SLOTS dagi nomlar), keyin umumiy emojilar
const ORDER = ['kino', 'serial', 'mult', 'anime', 'drama', 'qidiruv', 'top', 'saqla', 'salom', 'yangi', 'nomi', 'davlat', 'til', 'yil', 'janr', 'qism', 'kanal', 'ok', 'ulash', 'kormoq', 'baho', 'menyu',
  'fasl', 'fasllar', 'yopish', 'oldin', 'keyin', 'royxat', 'sahifa', 'jami', 'qosh', 'random', 'yordam', 'kabinet', 'referal', 'donat', 'c:⏳', 'c:⏪', 'c:⏩', 'c:➕'];
// Maʼnosi yaqin boshqa emojilar ham shu toʻplamdan oladi
const ALIKE = { qidiruv: '🔎', oldin: '⬅↩', keyin: '➡', nomi: '✏', yopish: '❌', kanal: '📣', royxat: '🗂', sahifa: '📃📋📖', saqla: '🤍', ok: '☑', ulash: '🔗', fasllar: '♻', jami: '🗄', yangi: '✨' };

export async function startApply(chatId, msgId = null) {
  await tasks.enqueue('brand', { chat: chatId, k: 'e', ids: [], apply: true });
  return msgId ? edit(chatId, msgId, '⏳ Emojilar qoʻyilmoqda, yarim daqiqacha kuting.') : null;
}
async function applyBrand(chat) {
  const { stickers = [] } = await api.getStickerSet({ name: await setName('e') });
  if (stickers.length < ORDER.length || stickers.some((x) => !x.custom_emoji_id)) throw new Error('toʻplam toʻliq emas');
  const map = new Map();
  ORDER.forEach((key, i) => {
    const id = stickers[i].custom_emoji_id;
    map.set(key, id);
    if (EMOJI_SLOTS[key]) for (const c of [EMOJI_SLOTS[key][0], ...(ALIKE[key] || '')]) map.set(`c:${bare(c)}`, id);
  });
  await db.batch([...map].map(([s, i]) => ['INSERT INTO emojis (slot, custom_id) VALUES (:s, :i) ON CONFLICT(slot) DO UPDATE SET custom_id = :i', { ':s': s, ':i': i }]));
  await loadEmojis();
  await kv.set('brand:log', 'qoʻyildi');
  await send(chat, `${em('ok')} CineGo emojilari botga qoʻyildi. Koʻrish uchun /start bosing.\n\nAsliga qaytarish: /admin, <b>Emojilar</b>, “Hammasini asliga qaytarish”.`, { kb: [BACK] });
}

// Fon vazifasi: rasmlar 20 tadan yuklanadi, oxirida toʻplam bir marta yaratiladi
// Telegram "Too Many Requests" desa, yuklangan rasmlar saqlanib, aytilgan vaqtdan keyin oʻzi davom etadi
const MAX_WAITS = 12;
export async function runBrand({ chat, k, ids, apply = false, waits = 0 }) {
  const s = SETS[k];
  const next = [...ids];
  await kv.set('brand:log', `boshlandi ${k} ${ids.length} ${apply}`);
  try {
    if (await exists(await setName(k))) { await (apply ? applyBrand(chat) : showBrand(chat)); return; }
    for (const [, data] of s.items.slice(ids.length, ids.length + PART)) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const f = await api.uploadStickerFile({ user_id: OWNER_ID, sticker_format: s.format, sticker: new InputFile(bytes, `s.${s.ext}`, { type: s.mime }) });
      next.push(f.file_id);
    }
    if (next.length < s.items.length) { await tasks.enqueue('brand', { chat, k, ids: next, apply }); return; }
    const name = await setName(k);
    if (!(await exists(name))) {
      await api.createNewStickerSet({ user_id: OWNER_ID, name, title: s.title, sticker_type: s.type,
        stickers: next.map((id, i) => ({ sticker: id, format: s.format, emoji_list: [s.items[i][0]] })) });
    }
    await (apply ? applyBrand(chat) : showBrand(chat));
  } catch (e) {
    const wait = Number(e?.parameters?.retry_after) || 0;
    if (e?.code === 429 && wait && waits < MAX_WAITS) {
      console.error('brand', `kutish ${wait}s, ${next.length}/${s.items.length}`);
      await kv.set('brand:log', `kutish ${wait}s (${next.length}/${s.items.length}, ${waits + 1}-marta)`);
      await tasks.enqueue('brand', { chat, k, ids: next, apply, waits: waits + 1 }, { delay: wait + 5 });
      if (!waits) await send(chat, `⏳ Telegram ${Math.ceil(wait / 60)} daqiqacha kutishni soʻradi. ${s.name} keyin oʻzi davom etadi (${next.length}/${s.items.length} yuklandi), hech narsa bosish shart emas.`);
      return;
    }
    console.error('brand', e?.description || e);
    await kv.set('brand:log', `xato (${ids.length}): ${e?.method || ''} ${e?.description || e?.message || e}`);
    await send(chat, `❌ ${s.name} yaratilmadi: ${esc(e?.description || e?.message)}`, { kb: [[{ t: '🔄 Qayta urinish', d: `a:brg:${k}` }], BACK] });
  }
}
