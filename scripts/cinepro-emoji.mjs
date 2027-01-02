// Bir martalik: emoji/cinepro dagi 10 ta videodan “CinePro” premium emoji toʻplamini yaratadi. Bot kodiga va bazaga tegmaydi.
import fs from 'node:fs';
const OWNER = 5375243478;
const TITLE = 'CinePro';
const ITEMS = [['01_camera', '🎥'], ['02_clapper', '🎬'], ['03_popcorn', '🍿'], ['04_reel', '🎞'], ['05_ticket', '🎟'], ['06_3d_glasses', '🕶'], ['07_play', '▶️'], ['08_top_star', '🌟'], ['09_megaphone', '📣'], ['10_action', '🎦']];
const call = async (m, body) => {
  const json = !(body instanceof FormData);
  const res = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${m}`, { method: 'POST', body: json ? JSON.stringify(body) : body, headers: json ? { 'content-type': 'application/json' } : {} });
  const t = await res.text();
  let r; try { r = JSON.parse(t); } catch { r = { ok: false, error_code: res.status, description: `boʻsh javob (${t.length})` }; }
  return r.ok ? { ok: true, result: r.result } : { ok: false, code: r.error_code, error: String(r.description) };
};
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v)); return f; };
const me = (await call('getMe', {})).result;
if (!me) { console.log('getMe xato'); process.exit(1); }
const name = `cinepro_by_${me.username}`;
let set = await call('getStickerSet', { name });
if (!set.ok) {
  const f = form({ user_id: OWNER, name, title: TITLE, sticker_type: 'custom_emoji', stickers: ITEMS.map(([n, e]) => ({ sticker: `attach://f_${n}`, format: 'video', emoji_list: [e] })) });
  for (const [n] of ITEMS) f.append(`f_${n}`, new Blob([fs.readFileSync(`emoji/cinepro/${n}.webm`)], { type: 'video/webm' }), `${n}.webm`);
  const made = await call('createNewStickerSet', f);
  console.log('yaratish', JSON.stringify(made));
  if (!made.ok) process.exit(1);
  await new Promise((r) => setTimeout(r, 3000));
  set = await call('getStickerSet', { name });
}
if (!set.ok) { console.log('tekshirish', JSON.stringify(set)); process.exit(1); }
const s = set.result;
console.log('TAYYOR', JSON.stringify({ title: s.title, type: s.sticker_type, n: s.stickers.length, video: s.stickers.filter((x) => x.is_video).length, ids: s.stickers.filter((x) => x.custom_emoji_id).length, emoji: s.stickers.map((x) => x.emoji).join(' '), link: `https://t.me/addemoji/${s.name}` }));
