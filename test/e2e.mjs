// Botni Cloudflare dvigatelida (wrangler dev) boshidan oxirigacha sinaydi. Ishga tushirish: npm run e2e
import { createHash } from 'node:crypto';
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
const say = (id, b) => post({ message: { message_id: ++mid, date: 0, chat: { id, type: 'private' }, from: from(id), ...(typeof b === 'string' ? { text: b } : b) } });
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
await tap(OWNER, 'a:type:kino');
check(calls().some((c) => /Saqlandi ✅[\s\S]*101/.test(c.p.text || '')), 'kino qoʻshildi, kod 101');

await say(USER, '/start');
check(/Tez orada ochilamiz/.test(calls().at(-1).p.text || ''), 'yangi bazada bot yopiq: foydalanuvchiga “tez orada”');
await tap(OWNER, 'a:open');
await say(USER, '/start');
const menu = calls().filter((c) => c.method === 'sendMessage' && c.p.chat_id === USER).at(-1);
check(menu?.p.reply_markup?.keyboard?.[1]?.[0]?.text === '🎬 Kinolar (1)', 'foydalanuvchiga menyu');
await say(USER, '101');
check(calls().some((c) => c.method === 'sendVideo' && c.p.video === 'VID1' && c.p.chat_id === USER), 'kod boʻyicha video yuborildi');
await say(USER, 'тунги');
check(calls().some((c) => /Topildi: 1 ta/.test(c.p.text || '')), 'kirillcha qidiruv');

// serial: batch orqali tartiblash
await say(OWNER, { video: { file_id: 'S1' } }); await say(OWNER, 'Eski mahalla'); await tap(OWNER, 'a:type:serial');
for (const [m, f] of [[904, 'S4'], [902, 'S2'], [903, 'S3']]) await post({ message: { message_id: m, date: 0, chat: { id: OWNER, type: 'private' }, from: from(OWNER), video: { file_id: f } } });
await tap(OWNER, 'a:epdone');
await tap(USER, 't:2');
const lastVideo = () => calls().filter((c) => c.method === 'sendVideo').at(-1).p;
const eps = lastVideo().reply_markup.inline_keyboard[0].map((b) => b.text).join(',');
check(eps === '◆ 1,2,3,4' && lastVideo().video === 'S1', `serial ochilib 1-qism keldi, klaviatura: ${eps}`);
await post({ callback_query: { id: 'q', data: lastVideo().reply_markup.inline_keyboard[0].find((b) => b.text === '3').callback_data, from: from(USER), message: { message_id: 7, chat: { id: USER, type: 'private' }, video: {} } } });

check(calls().filter((c) => c.method === 'editMessageMedia').at(-1)?.p.media.media === 'S3', '3-qism = S3, oʻsha xabarda almashdi');

// butun serial birdaniga: 25 ta video parallel, aralash tartibda
const asked = () => calls().filter((c) => /Nomini yozing/.test(c.p.text || '')).length;
const before = asked();
const nums = Array.from({ length: 25 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
await Promise.all(nums.map((n) => post({ message: { message_id: 3000 + n, date: 0, chat: { id: OWNER, type: 'private' }, from: from(OWNER), video: { file_id: `B${n}` } } })));
check(asked() - before === 1, 'nom bir marta soʻraldi');
await say(OWNER, 'Katta serial'); await tap(OWNER, 'a:type:serial');
check(calls().some((c) => /25 ta qism saqlandi \(1–25\)/.test(c.p.text || '')), '25 ta qism toʻliq, tartib bilan');
await tap(OWNER, 'a:epdone');

// afisha: rasm ostiga kod, keyin video muqova bilan ketadi
await say(OWNER, { photo: [{ file_id: 'POSTER' }], caption: '101' });
await say(USER, '101');
check(calls().filter((c) => c.method === 'sendVideo').at(-1).p.cover === 'POSTER', 'afisha video muqovasi boʻldi');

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
await say(USER, '101'); check(/topilmadi/.test(calls().at(-1).p.text || ''), 'oʻchirilgan kino topilmaydi');
