import { api, db, InputFile, kv, tasks } from 'sdk';
import { EMOJI_SLOTS, OWNER_ID } from '../config.js';
import { bare } from '../emoji.js';
import { edit, em, getMe, loadEmojis, remove, send } from '../tg.js';
import { esc, nowSec } from '../util.js';
import { HUB } from './panel.js';
import { EMOJI, STICKERS } from './brandAssets.js';

// Vaqtinchalik boʻlim: CineGo emoji va stiker toʻplamlarini Telegramda yaratadi. Bot tugmalariga tegmaydi.
const SETS = {
  e: { slug: 'cinego_jonli', title: 'CineGo emoji', type: 'custom_emoji', items: EMOJI, ext: 'tgs', mime: 'application/x-tgsticker', format: 'animated', url: 'addemoji', name: 'Harakatli emoji toʻplami' },
  s: { slug: 'cinego_stiker', title: 'CineGo stikerlar', type: 'regular', items: STICKERS, ext: 'webp', mime: 'image/webp', format: 'static', url: 'addstickers', name: 'Stiker toʻplami' },
};
const PART = 5; // Telegram stiker yuklashni qattiq cheklaydi: oz-ozdan, kutib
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
  return msgId ? edit(chatId, msgId, text, { kb: [...kb, HUB.look] }) : send(chatId, text, { kb: [...kb, HUB.look] });
}

// Holat kv da turadi: { ids, apply, chat, msg, until, live }. Yuklangan rasmlar qayta yuklanmaydi,
// bir vaqtda bitta zanjir ishlaydi.
const stateKey = (k) => `brand:${k}`;
async function begin(chat, k, apply, msg = null) {
  const st = (await kv.get(stateKey(k))) || { ids: [] };
  const busy = st.live > nowSec();
  Object.assign(st, { chat, apply: apply || !!st.apply, msg: msg || st.msg || null, live: busy ? st.live : nowSec() + 60 });
  await kv.set(stateKey(k), st);
  if (!busy) await tasks.enqueue('brand', { k });
  return st;
}
const progress = (k, st) => {
  const wait = Math.ceil(((st.until || 0) - nowSec()) / 60);
  return `⏳ <b>${SETS[k].name}</b>: ${st.ids.length} / ${SETS[k].items.length} yuklandi.${wait > 0 ? `\n\nTelegram tezlikni chekladi, taxminan ${wait} daqiqadan keyin oʻzi davom etadi.` : ''}\n\nHech narsa bosish shart emas, tugagach xabar beraman.`;
};
async function report(k, st) {
  try {
    if (st.msg) await edit(st.chat, st.msg, progress(k, st), { strict: true }); else st.msg = (await send(st.chat, progress(k, st)))?.message_id || null;
  } catch (_) { st.msg = null; }
}

export const startPack = async (chat, k) => (await exists(await setName(k)) ? showBrand(chat) : begin(chat, k, false));

export async function startBrand(chatId, k, msgId) {
  if (!Object.hasOwn(SETS, k)) return null;
  if (await exists(await setName(k))) return showBrand(chatId, msgId);
  return edit(chatId, msgId, progress(k, await begin(chatId, k, false, msgId)));
}

// ---------- Botning oʻziga qoʻyish ----------
// Toʻplamdagi tartib: avval joylar (EMOJI_SLOTS dagi nomlar), keyin umumiy emojilar
const ORDER = ['kino', 'serial', 'mult', 'anime', 'drama', 'qidiruv', 'top', 'saqla', 'salom', 'yangi', 'nomi', 'davlat', 'til', 'yil', 'janr', 'qism', 'kanal', 'ok', 'ulash', 'kormoq', 'baho', 'menyu',
  'fasl', 'fasllar', 'yopish', 'oldin', 'keyin', 'royxat', 'sahifa', 'jami', 'qosh', 'random', 'yordam', 'kabinet', 'referal', 'donat', 'c:⏳', 'c:⏪', 'c:⏩', 'c:➕'];
// Maʼnosi yaqin boshqa emojilar ham shu toʻplamdan oladi
const ALIKE = { qidiruv: '🔎', oldin: '⬅↩', keyin: '➡', nomi: '✏', yopish: '❌', kanal: '📣', royxat: '🗂', sahifa: '📃📋📖', saqla: '🤍', ok: '☑', ulash: '🔗', fasllar: '♻', jami: '🗄', yangi: '✨' };

export async function startApply(chatId, msgId = null) {
  if (await exists(await setName('e'))) { try { return await applyBrand(chatId); } catch (e) { return send(chatId, `❌ Emojilar qoʻyilmadi: ${esc(e?.description || e?.message)}`, { kb: [HUB.look] }); } }
  const st = await begin(chatId, 'e', true, msgId);
  return msgId ? edit(chatId, msgId, progress('e', st)) : null;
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
  await loadEmojis(true);
  await send(chat, `${em('ok')} CineGo emojilari botga qoʻyildi. Koʻrish uchun /start bosing.\n\nAsliga qaytarish: /admin → Sozlamalar → Koʻrinish → <b>Emojilar</b>, “Hammasini asliga qaytarish”.`, { kb: [HUB.look] });
}

// Fon vazifasi: rasmlar 5 tadan yuklanadi, oxirida toʻplam bir marta yaratiladi
export async function runBrand({ k }) {
  const s = SETS[k];
  const st = s && await kv.get(stateKey(k));
  if (!st) return;
  const save = () => kv.set(stateKey(k), st);
  const again = async (delay) => { st.live = nowSec() + delay + 120; await save(); await tasks.enqueue('brand', { k }, { delay }); };
  try {
    const name = await setName(k);
    if (!(await exists(name))) {
      for (const [, data] of s.items.slice(st.ids.length, st.ids.length + PART)) {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const f = await api.uploadStickerFile({ user_id: OWNER_ID, sticker_format: s.format, sticker: new InputFile(bytes, `s.${s.ext}`, { type: s.mime }) });
        st.ids.push(f.file_id);
        await save();
      }
      if (st.ids.length < s.items.length) { st.until = 0; await report(k, st); await again(5); return; }
      await api.createNewStickerSet({ user_id: OWNER_ID, name, title: s.title, sticker_type: s.type,
        stickers: st.ids.map((id, i) => ({ sticker: id, format: s.format, emoji_list: [s.items[i][0]] })) });
    }
    await kv.delete(stateKey(k));
    if (st.msg) await remove(st.chat, st.msg);
    await showBrand(st.chat);
    if (st.apply) await applyBrand(st.chat);
  } catch (e) {
    st.err = `${e?.method || ''} ${e?.description || e?.message || e}`;
    if (e?.code === 429) {
      const wait = (Number(e.parameters?.retry_after) || 60) + 10;
      st.until = nowSec() + wait;
      await report(k, st);
      await again(wait);
      return;
    }
    console.error('brand', st.err);
    st.live = 0; await save();
    await send(st.chat, `❌ ${s.name}: ${esc(st.err)}`, { kb: [[{ t: '🔄 Davom ettirish', d: `a:brg:${k}` }], HUB.look] });
  }
}

// Watchdog: uzilib qolgan yuklash davom etadi
export async function resumeBrand() {
  for (const k of Object.keys(SETS)) {
    const st = await kv.get(stateKey(k));
    if (st && st.live && st.live < nowSec()) { st.live = nowSec() + 120; await kv.set(stateKey(k), st); await tasks.enqueue('brand', { k }); }
  }
}
