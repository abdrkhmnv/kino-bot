// Bir martalik: emoji/vibe dagi harakatli emojilarni CineGo toʻplami oxiriga qoʻshadi. Bot kodiga va bazaga tegmaydi.
import fs from 'node:fs';
const OWNER = 5375243478;
const BASE = 72; // toʻplamda oldin bor emojilar
const ITEMS = JSON.parse(fs.readFileSync('emoji/vibe/list.json', 'utf8'));
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const call = async (m, body) => {
  for (let i = 0; i < 6; i++) {
    const json = !(body instanceof FormData);
    const res = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${m}`, { method: 'POST', body: json ? JSON.stringify(body) : body, headers: json ? { 'content-type': 'application/json' } : {} });
    const t = await res.text();
    let r; try { r = JSON.parse(t); } catch { r = { ok: false, error_code: res.status, description: 'boʻsh javob' }; }
    if (r.error_code !== 429) return r;
    const w = (r.parameters?.retry_after || 30) + 3;
    console.log(`kutish ${w}s`);
    await sleep(w);
  }
  return { ok: false, description: 'cheklov tugamadi' };
};
const die = (...x) => { console.log(...x); process.exit(1); };
const me = (await call('getMe', {})).result || die('getMe xato');
const name = `cinego_jonli_by_${me.username}`;
const get = async () => { const r = await call('getStickerSet', { name }); return r.ok ? r.result : die('toʻplam', r.description); };
let n = (await get()).stickers.length;
console.log('hozir', n);
if (n < BASE || n > BASE + ITEMS.length) die('kutilmagan son, hech narsa qoʻshilmadi');
for (const [k, e] of ITEMS.slice(n - BASE)) {
  const f = new FormData();
  f.append('user_id', String(OWNER)); f.append('name', name);
  f.append('sticker', JSON.stringify({ sticker: 'attach://file', format: 'animated', emoji_list: [e] }));
  f.append('file', new Blob([fs.readFileSync(`emoji/vibe/${k}.tgs`)], { type: 'application/x-tgsticker' }), `${k}.tgs`);
  const r = await call('addStickerToSet', f);
  if (!r.ok) die('xato', k, e, r.description);
  console.log('+', k, e);
  await sleep(1.5);
}
await sleep(4);
const s = await get();
console.log('TAYYOR', JSON.stringify({ title: s.title, n: s.stickers.length, yangi: s.stickers.slice(BASE).map((x) => x.emoji).join(' '), ids: s.stickers.filter((x) => x.custom_emoji_id).length, link: `https://t.me/addemoji/${s.name}` }));
