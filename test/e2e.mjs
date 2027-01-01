// Botni Cloudflare dvigatelida (wrangler dev) boshidan oxirigacha sinaydi. Ishga tushirish: npm run e2e
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
const KEY = createHash('sha256').update('123:TEST').digest('hex').slice(0, 40);
const OWNER = 5375243478, USER = 777;
let mid = 1, uid = 1;
const calls = () => JSON.parse(fs.readFileSync(new URL('../.wrangler/calls.json', import.meta.url), 'utf8'));
const post = async (u, headers = { 'x-telegram-bot-api-secret-token': KEY }) => {
  const r = await fetch('http://localhost:8787/tg', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ update_id: uid++, ...u }) });
  return r.status;
};
const from = (id) => ({ id, first_name: `U${id}`, username: `u${id}` });
const say = (id, b) => post({ message: { message_id: ++mid, date: Math.floor(Date.now() / 1000), chat: { id, type: 'private' }, from: from(id), ...(typeof b === 'string' ? { text: b } : b) } });
const tap = (id, data) => post({ callback_query: { id: 'q', data, from: from(id), message: { message_id: 1, chat: { id, type: 'private' } } } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { console.log(ok ? 'OK ' : 'XATO', what); if (!ok) process.exitCode = 1; };

check(await post({ message: {} }, {}) === 403, 'kalitsiz webhook rad etiladi');
const setup = await (await fetch(`http://localhost:8787/setup?key=${KEY}`)).json();
check(setup.ok === true && setup.webhook.endsWith('/tg'), `setup: ${JSON.stringify(setup)}`);
const hook = calls().find((c) => c.method === 'setWebhook').p;
check(hook.secret_token === KEY && hook.allowed_updates.includes('chat_join_request'), 'webhook kaliti va update turlari');

await say(OWNER, { video: { file_id: 'VID1' } });
await say(OWNER, 'Tungi reys');
await tap(OWNER, 'a:type:kino'); await tap(OWNER, 'a:ql:2');
await tap(OWNER, 'a:qa:1:0:3'); await say(OWNER, { video: { file_id: 'VID1HD', width: 1920, height: 1080 } }); await tap(OWNER, 'a:qdone:1');
check(calls().some((c) => /Saqlandi ✅[\s\S]*101/.test(c.p.text || '')), 'kino qoʻshildi, kod 101');
// yangi media tasdiqlanguncha yashirin
const confirm = async (id) => { await tap(OWNER, `a:dsc:${id}`); await say(OWNER, 'Sinov tavsifi'); await tap(OWNER, `a:pst:${id}`); await say(OWNER, { photo: [{ file_id: 'PST', width: 9, height: 16 }] }); await tap(OWNER, `a:okt:${id}`); };
await tap(OWNER, 'a:okt:1'); check(!calls().some((c) => /Tasdiqlandi va botga/.test(c.p.text || '')), 'tavsifsiz tasdiqlanmaydi');
await confirm(1); check(calls().some((c) => /Tasdiqlandi va botga joylandi/.test(c.p.text || '')), 'tavsif va afishadan keyin tasdiqlandi');

await say(USER, '/start');
check(/Tez orada ochilamiz/.test(calls().at(-1).p.text || ''), 'yangi bazada bot yopiq: foydalanuvchiga “tez orada”');
await tap(OWNER, 'a:open');
await tap(OWNER, 'a:snt:kino'); await say(USER, 'Kinolar'); check(/Tez orada qoʻshiladi/.test(calls().at(-1).p.text || ''), 'Kinolar boʻlimi: tez orada');
await tap(OWNER, 'a:snt:kino');
await say(USER, '/start');
const menu = calls().filter((c) => c.method === 'sendMessage' && c.p.chat_id === USER).at(-1);
check(menu?.p.reply_markup?.inline_keyboard?.[1]?.[0]?.text === '🎬 Kinolar (1)', 'foydalanuvchiga menyu');
await tap(USER, 't:1');
check(calls().some((c) => c.method === 'sendVideo' && c.p.video === 'VID1' && c.p.chat_id === USER), 'video yuborildi');
await tap(USER, 'qs:t:1:3'); check(calls().some((c) => c.method === 'editMessageMedia' && c.p.media?.media === 'VID1HD'), 'sifat almashdi');
await say(USER, 'тунги');
check(calls().some((c) => /Topildi: 1 ta/.test(c.p.text || '')), 'kirillcha qidiruv');

// mini app: imzo, ruxsat va soʻrovlar haqiqiy dvigatelda
const initData = (id) => { const p = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) }; const key = createHmac('sha256', 'WebAppData').update('123:TEST').digest();
  return new URLSearchParams({ ...p, hash: createHmac('sha256', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')).digest('hex') }).toString(); };
const mini = (path, id, body) => fetch(`http://localhost:8787/app/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-init-data': id ? initData(id) : '' }, body: body && JSON.stringify(body) });
check((await fetch('http://localhost:8787/app')).status === 200 && (await mini('home')).status === 401 && (await mini('home', USER)).status === 200, 'mini app: imzosiz yopiq, odamlarga ochiq');
for (const p of ['home', 'list?type=kino', 'search?q=tungi', 'title?id=1', 'random?type=kino', 'favs', 'extra']) check((await mini(p, OWNER)).status === 200, `mini app: ${p}`);
check((await mini('rate', OWNER, { id: 1, stars: 5 })).ok && (await mini('seen', USER)).status === 200, 'mini app: baholash va koʻrilganlar');
check((await mini('request', USER, { q: 'Mini soʻrov' })).ok, 'mini app: soʻrov');
const vids = () => calls().filter((c) => c.method === 'sendVideo' && c.p.chat_id === OWNER).length; const v0 = vids();
check((await mini('watch', OWNER, { id: 1 })).ok && vids() === v0 + 1, 'mini app: video botga keldi');

// majburiy obuna: havola Worker orqali ochiladi va hisoblanadi
await tap(OWNER, 'a:cha'); await say(OWNER, 'https://t.me/misol_bot?start=ref1'); await tap(OWNER, 'a:chn');
await say(USER, '/start');
const gate = calls().filter((c) => c.p.chat_id === USER && c.p.reply_markup?.inline_keyboard).at(-1).p.reply_markup.inline_keyboard;
check((await (await mini('home', USER)).json()).code === 'gate', 'mini app: majburiy obuna');
const hop = await fetch(gate[0][0].url, { redirect: 'manual' });
check(hop.status === 302 && hop.headers.get('location') === 'https://t.me/misol_bot?start=ref1', `havola: ${hop.status}`);
check((await fetch('http://localhost:8787/go/99/1/' + 'a'.repeat(20), { redirect: 'manual' })).status === 404, 'nomaʼlum havola: 404');
await tap(USER, 'sub'); check(/Yangi qoʻshilganlar/.test(calls().at(-1).p.text || '') || calls().slice(-3).some((c) => /Seriallar/.test(c.p.text || '')), 'havola bosilgach yoʻl ochiq');
await tap(OWNER, 'a:chdx:1');

// hisobot paneli: hamma soʻrovlar haqiqiy D1 da
const last = () => calls().filter((c) => c.p.chat_id === OWNER).at(-1);
for (const [d, rx] of [['rp', /Hisobot paneli/], ['rpm:1:0', /Media holati/], ['rpl:1:0', /Oʻzgarishlar/], ['rps', /Toʻliq statistika/], ['rpu:1', /Foydalanuvchilar/], [`rpc:${USER}`, /Oxirgi faollik/], ['rpa:1', /Ogohlantirishlar/]]) {
  await tap(OWNER, `a:${d}`); check(rx.test(last()?.p.text || ''), `panel: ${d}`);
}
await tap(OWNER, 'a:rpf:u'); check(calls().some((c) => c.m === 'sendDocument' || c.method === 'sendDocument'), 'foydalanuvchilar fayli');

// serial: batch orqali tartiblash
await say(OWNER, { video: { file_id: 'S1' } }); await say(OWNER, 'Eski mahalla'); await tap(OWNER, 'a:type:serial');
for (const [m, f] of [[904, 'S4'], [902, 'S2'], [903, 'S3']]) await post({ message: { message_id: m, date: Math.floor(Date.now() / 1000), chat: { id: OWNER, type: 'private' }, from: from(OWNER), video: { file_id: f } } });
await tap(OWNER, 'a:epdone'); await tap(OWNER, 'a:ql:2'); await tap(OWNER, 'a:qdone:2');
await tap(USER, 't:2'); check(/topilmadi/.test(calls().filter((c) => c.p.chat_id === USER && c.p.text).at(-1).p.text), 'tasdiqlanmagan serial yashirin');
await confirm(2); await tap(USER, 't:2');
const card = calls().filter((c) => c.p.chat_id === USER && c.p.reply_markup?.inline_keyboard).at(-1);
check(['sendMessage', 'sendPhoto'].includes(card.method) && /1-fasl/.test(card.p.reply_markup.inline_keyboard[0][0].text), 'serial: faqat karta, tagida fasllar');
await tap(USER, card.p.reply_markup.inline_keyboard[0][0].callback_data);
const epKb = calls().filter((c) => c.method === 'sendVideo').at(-1).p.reply_markup.inline_keyboard; const eps = epKb[1]; check(/Keyingi qism/.test(epKb[0][0].text), 'keyingi qism tugmasi');
check(eps.map((b) => b.text).join(',') === '◆ 1,2,3,4', 'fasl: 1-qism va tagida qismlar');
await tap(USER, 'rs:2:5'); await tap(USER, 'q:cab'); check(calls().some((c) => /Baholangan:<\/b> 1 ta/.test(c.p.text || '')), 'baho va kabinet');
await tap(USER, eps[1].callback_data); await tap(USER, eps[2].callback_data);
check(calls().filter((c) => c.method === 'sendVideo').slice(-2).map((c) => c.p.video).join(',') === 'S2,S3', '2- va 3-qism alohida xabar boʻlib keldi');

// butun serial birdaniga: 25 ta video parallel, aralash tartibda
const asked = () => calls().filter((c) => /Nomini yozing/.test(c.p.text || '')).length;
const before = asked();
const nums = Array.from({ length: 25 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
await Promise.all(nums.map((n) => post({ message: { message_id: 3000 + n, date: Math.floor(Date.now() / 1000), chat: { id: OWNER, type: 'private' }, from: from(OWNER), video: { file_id: `B${n}` } } })));
check(asked() - before === 1, 'nom bir marta soʻraldi');
await say(OWNER, 'Katta serial'); await tap(OWNER, 'a:type:serial');
check(calls().some((c) => /25 ta qism saqlandi \(1–25\)/.test(c.p.text || '')), '25 ta qism toʻliq, tartib bilan');
// 20 ta qism ikki boʻlakda: ikkinchi yarmi Tugatish bosilgandan keyin yetib keladi
{
  await tap(OWNER, 'a:epdone'); await tap(OWNER, 'a:ql:2'); await tap(OWNER, 'a:cancel'); await sleep(1100);
  const n0 = asked(); const now = Math.floor(Date.now() / 1000);
  const part = (list) => Promise.all(list.map((n) => post({ message: { message_id: 5000 + n, date: now, chat: { id: OWNER, type: 'private' }, from: from(OWNER), video: { file_id: `W${n}` } } })));
  await tap(OWNER, 'a:se:3:7'); await part([1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
  const done = tap(OWNER, 'a:epdone'); await sleep(1500); await part([20, 18, 16, 14, 12]); await sleep(1500); await part([10, 8, 6, 4, 2]); await done;
  check(calls().some((c) => /7-fasl: 20 ta qism saqlandi \(1–20\)/.test(c.p.text || '')) && asked() === n0, 'kechikkan qismlar kutildi');
  await tap(OWNER, 'a:cancel'); await tap(OWNER, 'a:sdl:3'); await tap(OWNER, 'a:sdq:3:7'); await tap(OWNER, 'a:sdx:3:7'); check(calls().some((c) => /7-fasl oʻchirildi ✅ \(20 ta qism\)/.test(c.p.text || '')), 'fasl oʻchirildi');
  // Tugatish bosilmasa, navbat orqali oʻzi joylaydi
  await tap(OWNER, 'a:se:3:8'); await part([33, 31, 32]); let ok = false;
  for (let i = 0; i < 50 && !ok; i++) { await sleep(500); ok = calls().some((c) => /8-fasl: 3 ta qism saqlandi \(1–3\)/.test(c.p.text || '')); }
  check(ok, 'Tugatishsiz oʻzi joyladi'); await tap(OWNER, 'a:sdx:3:8'); await tap(OWNER, 'a:cancel');
}
await tap(OWNER, 'a:epdone');

// afisha: rasm ostiga kod, keyin video muqova bilan ketadi
await say(OWNER, { photo: [{ file_id: 'POSTER' }], caption: '101' });
await tap(USER, 't:1');
check(calls().filter((c) => c.method === 'sendVideo').at(-1).p.cover === 'POSTER', 'afisha video muqovasi boʻldi');

// kanaldan yuklash: navbat va haqiqiy D1 orqali
const until = async (re) => { for (let i = 0; i < 80; i++) { const c = calls().filter((x) => re.test(x.p.text || '')).at(-1); if (c) return c; await sleep(500); } return null; };
await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/testkanal/1 https://t.me/testkanal/45');
check(await until(/45<\/b> ta video topildi/), 'kanal koʻrib chiqildi: 45 ta video');
await tap(OWNER, 'a:iml');
check((await until(/Kanaldagi seriallar: 3 ta/))?.p.reply_markup.inline_keyboard.flat().some((b) => /Import1: 15/.test(b.text)), 'kanaldagi seriallar roʻyxati');
await tap(OWNER, 'a:imn'); await say(OWNER, 'Import0\nImport1\nImport2\nYoqserial');
const rep = await until(/qism qoʻshiladi/);
const saveBtn = rep?.p.reply_markup.inline_keyboard.flat().find((b) => /Saqlash: 3 serial, 45 qism/.test(b.text));
check(saveBtn, 'hisobot: 3 serial, 45 qism');
if (saveBtn) await tap(OWNER, saveBtn.callback_data);
check(calls().some((c) => /Sifati qaysi\?[\s\S]*Import0/.test(c.p.text || '')), 'importda sifati soʻraldi'); await tap(OWNER, 'a:imz:1:1080');
check(await until(/Saqlandi:<\/b> 3 ta serial, 45 ta qism/), 'import saqlandi');
await post({ channel_post: { message_id: 60, date: Math.floor(Date.now() / 1000), chat: { id: -100, type: 'channel' }, caption: 'Import1 1-fasl 60-qism', video: { file_id: 'CH60' } } });
check(calls().some((c) => /60-qism kanaldan qoʻshildi/.test(c.p.text || '')), 'yangi post oʻzi qoʻshildi');
await tap(OWNER, 'a:imuk:1');

// broadcast navbat orqali
for (let i = 0; i < 45; i++) await say(1000 + i, '/start');
await tap(OWNER, 'a:bc'); await say(OWNER, 'Yangi kino!'); await tap(OWNER, 'a:bsend');
let done = false;
for (let i = 0; i < 40 && !done; i++) { await sleep(500); done = calls().some((c) => /Broadcast tugadi/.test(c.p.text || '')); }
const copies = calls().filter((c) => c.method === 'copyMessage' && c.p.from_chat_id === OWNER && c.p.chat_id !== OWNER);
check(done, 'broadcast tugadi (navbat ishladi)');
check(new Set(copies.map((c) => c.p.chat_id)).size === copies.length && copies.length === 46, `broadcast: ${copies.length} kishiga, takrorsiz`);

// cron
let r = await fetch('http://localhost:8787/__scheduled?cron=*/5+*+*+*+*'); check(r.ok, 'watchdog cron');
r = await fetch('http://localhost:8787/__scheduled?cron=0+22+*+*+*'); check(r.ok, 'zaxira cron (kanal yoʻq, jim)');
await tap(OWNER, 'a:stat');
check(calls().some((c) => /Jami odam +47/.test(c.p.text || '')), 'statistika');
await tap(OWNER, 'a:del:1'); await tap(OWNER, 'a:delok:1');
await say(USER, '101'); check(/hali botda yoʻq/.test(calls().at(-1).p.text || ''), 'oʻchirilgan kino topilmaydi');

// tartibga solingan admin oynalari haqiqiy D1 da ochiladi
const text = () => calls().at(-1).method === 'answerCallbackQuery' ? calls().at(-2).p.text || '' : calls().at(-1).p.text || '';
for (const [d, rx] of [['home', /Admin panel/], ['md:all:1', /Medialar/], ['md:kam:1', /toʻliq emas/], ['m:2', /Yozilmagan/], ['mi:2', /Nimani oʻzgartiramiz/], ['fe:2:country', /Davlati/], ['fv:2:0', /saqlandi/], ['mv:2', /1-fasl: \d+ qism/], ['epdel:2', /Raqamini bosing/], ['hub:y', /Yuklash vositalari/], ['hub:k', /Kanal va reklama/], ['set', /Sozlamalar/], ['sk', /Koʻrinish/], ['sz', /ulanmagan/], ['lock', /yopilsinmi/]]) { await tap(OWNER, `a:${d}`); check(rx.test(text()), `oyna: ${d}`); }
await say(USER, '/start'); check(calls().some((c) => c.p.chat_id === USER && JSON.stringify(c.p.reply_markup || '').includes('Davom: Eski mahalla')), 'davom ettirish tugmasi');
await tap(USER, 'g:serial'); await tap(USER, 'sm:2'); await tap(USER, 'f:2');
// saqlangan serialga yangi qism xabari navbatga tushadi, eski videolar zaxiraga koʻchadi
await tap(OWNER, 'a:setc:storage'); await say(OWNER, '@zaxira'); check(/Zaxira kanal ulandi/.test(text()), 'zaxira kanal ulandi');
const had0 = calls().filter((c) => c.method === 'sendVideo' && c.p.chat_id === -100).length; await tap(OWNER, 'a:cp');
let moved = 0; for (let i = 0; i < 40 && moved < 10; i++) { await sleep(500); moved = calls().filter((c) => c.method === 'sendVideo' && c.p.chat_id === -100).length - had0; }
check(moved === 10, `eski videolar koʻchdi: ${moved}`); await tap(OWNER, 'a:cps'); check(calls().some((c) => /toʻxtatildi/.test(c.p.text || '')), 'koʻchirish toʻxtadi');
const docs = () => calls().filter((c) => c.method === 'sendDocument' && /name="document"/.test(c.p.raw || '')).length; const d0 = docs();
await fetch('http://localhost:8787/__scheduled?cron=0+22+*+*+*'); for (let i = 0; i < 20 && docs() - d0 < 3; i++) await sleep(500); check(docs() - d0 === 3, `kechki zaxira: ${docs() - d0} ta fayl`);
check(!/ERROR[^\n]*watchdog/.test(fs.readFileSync(new URL('../.wrangler/dev.log', import.meta.url), 'utf8')), 'fon ishlarida xato yoʻq');
