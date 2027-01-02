import { api, kv } from 'sdk';
import { OWNER_ID } from '../config.js';
import { banners } from '../catalog.js';
import { getSetting, setSetting } from '../store.js';
import { send } from '../tg.js';
import { esc } from '../util.js';
import { HUB } from './panel.js';
import { startLook } from './manage.js';

// Bir martalik ish: start va boʻlim rasmlarini bezaksiz nusxasiga almashtiradi (assets/banners).
// Telegram rasmni shu manzildan oladi. Manzil aniq commitga bogʻlangan, fayl keyin oʻzgarsa ham buzilmaydi.
const BASE = 'https://raw.githubusercontent.com/abdrkhmnv/kino-bot/c6908758469d125282f9e22d0c9176507d3db938/assets/banners';
const FILES = ['start', 'kino', 'serial', 'mult', 'anime', 'top', 'saqla', 'qidiruv', 'qosh'];
const KEY = 'look1'; // { done, tries, old: { start, banners } }
const TRIES = 5;

const current = async () => ({ start: (await startLook()).photo || null, banners: await banners() });
async function apply({ start, banners: b }) {
  const { photo, ...look } = await startLook(); // start matni oʻzgarmaydi
  const next = start ? { ...look, photo: start } : look;
  await setSetting('start', Object.keys(next).length ? next : null);
  await setSetting('banners', Object.keys(b).length ? b : null);
}
const UNDO = [{ t: '↩️ Oldingi rasmlarga almashtirish', d: 'a:bno' }];

export async function runNewLook() {
  const st = (await getSetting(KEY)) || { tries: 0 };
  if (st.done || st.tries >= TRIES) return;
  const old = await current();
  if (!old.start && !Object.keys(old.banners).length) return; // rasm qoʻyilmagan botda almashtiradigan narsa yoʻq
  if (!(await kv.add('look1:lock', 1, { ttl: 240 }))) return;
  try {
    const msgs = await api.sendMediaGroup({ chat_id: OWNER_ID, media: FILES.map((f) => ({ type: 'photo', media: `${BASE}/${f}.jpg` })) });
    const ids = Object.fromEntries(FILES.map((f, i) => [f, msgs[i].photo.at(-1).file_id]));
    const now = await current(); // yuborish paytida admin oʻzgartirgan boʻlishi mumkin
    // Faqat rasmi bor joylar almashadi, rasmsiz boʻlim rasmsiz qoladi
    await setSetting(KEY, { done: true, old: now });
    await apply({ start: now.start && ids.start, banners: Object.fromEntries(Object.keys(now.banners).map((s) => [s, ids[s] || ids.start])) });
  } catch (e) {
    st.tries++; st.err = String(e?.description || e?.message || e);
    await setSetting(KEY, st);
    console.error('newLook', st.err);
    if (st.tries === TRIES) await send(OWNER_ID, `❌ Yangi rasmlar qoʻyilmadi: ${esc(st.err)}`, { kb: [HUB.look] });
    return;
  } finally { await kv.delete('look1:lock'); }
  await send(OWNER_ID, '✅ Start va boʻlim rasmlari yangi yil bezagisiz nusxasiga almashdi.', { kb: [UNDO, HUB.look] });
}

// Hozirgi va oldingi rasmlar oʻrin almashadi: yana bosilsa, yangisi qaytadi
export async function swapLook() {
  const st = await getSetting(KEY);
  if (!st?.old) return false;
  const now = await current();
  await setSetting(KEY, { ...st, old: now });
  await apply(st.old);
  return true;
}
export const undoRow = async () => ((await getSetting(KEY))?.old ? UNDO : []);
