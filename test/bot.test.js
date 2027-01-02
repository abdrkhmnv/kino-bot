import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, BotApiError, calls, db, kv, queue, reset, world } from './sdk.js';
import onMessage from '../src/bot/handlers/message.js';
import onCallback from '../src/bot/handlers/callback_query.js';
import onChatMember from '../src/bot/handlers/my_chat_member.js';
import onJoinRequest from '../src/bot/handlers/chat_join_request.js';
import broadcastTask from '../src/bot/tasks/broadcast.js';
import scanTask from '../src/bot/tasks/scan.js';
import importTask from '../src/bot/tasks/importRun.js';
import onChannelPost from '../src/bot/handlers/channel_post.js';
import brandTask from '../src/bot/tasks/brand.js';
import aiTask from '../src/bot/tasks/aiRun.js';
import altTask from '../src/bot/tasks/altRun.js';
import postTask from '../src/bot/tasks/autopost.js';
import nameTask from '../src/bot/tasks/nameList.js';
import { guessName, matchName, parseEpisode, parseNames } from '../src/bot/lib/names.js';
import { setSetting } from '../src/bot/lib/store.js';
import backupTask from '../src/bot/tasks/backup.js';
import notifyTask from '../src/bot/tasks/notify.js';
import posterTask from '../src/bot/tasks/poster.js';
import copyTask from '../src/bot/tasks/copyOld.js';
import { checkLimit, weekly } from '../src/bot/lib/admin/pulse.js';
import watchdog from '../src/bot/tasks/watchdog.js';
import settleRun from '../src/bot/tasks/epSettle.js';
import backupEpisodesTask from '../src/bot/tasks/backupEpisodes.js';
import { OWNER_ID as OWNER } from '../src/bot/lib/config.js';
import { episodeNumber, norm } from '../src/bot/lib/util.js';

const USER = 777;
let msgId = 1;
const errors = [];
console.error = (...a) => errors.push(a.map(String).join(' '));

const say = (id, body) => {
  calls.length = 0;
  const b = typeof body === 'string' ? { text: body } : body;
  return onMessage({ message_id: ++msgId, chat: { id, type: 'private' }, from: { id, first_name: `U${id}`, username: `user${id}` }, ...b });
};
// Faqat sarlavhasi bor JPEG: oʻlchamini oʻqish uchun yetadi (APP0 dan keyin SOF2)
const jpeg = (w, h) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
// Yuklash oxiridagi sifat savollari: testlarda oʻzi javob beradi (Standart, boshqa sifat yoʻq). Alohida test: askQ = true
let askQ = false;
const tap = async (id, data, extra = {}) => {
  await press(id, data, extra);
  if (askQ || !/^a:(?:epdone|type:)/.test(data) || !buttons().some((b) => b.callback_data === 'a:ql:2')) return;
  await press(id, 'a:ql:2'); await press(id, buttons().find((b) => /^a:qdone:/.test(b.callback_data)).callback_data);
};
const press = (id, data, extra = {}) => {
  calls.length = 0;
  return onCallback({ id: 'q', from: { id, first_name: `U${id}`, username: `user${id}` }, data, message: { message_id: 50, chat: { id, type: 'private' }, ...extra } });
};
const video = (file_id, caption) => ({ video: { file_id }, caption });
const of = (method) => calls.filter((c) => c.method === method).map((c) => c.params);
const texts = () => calls.map((c) => c.params?.text ?? c.params?.caption).filter(Boolean).join('\n---\n');
const buttons = () => calls.flatMap((c) => (c.params?.reply_markup?.inline_keyboard || []).flat());
// /start xabari (undan oldin eski pastki menyuni olib tashlaydigan xabar ketishi mumkin)
const homeMsg = () => calls.filter((c) => /Assalomu alaykum/.test(c.params?.text || c.params?.caption || '')).at(-1).params;
const btn = (part) => { const b = buttons().find((x) => x.text.includes(part)); assert.ok(b, `tugma yoʻq: ${part}\n${buttons().map((x) => x.text)}`); return b.callback_data; };

async function addFilm(name, type = 'kino', file = `f-${name}`) {
  await say(OWNER, video(file));
  await say(OWNER, name);
  await tap(OWNER, `a:type:${type}`);
}

// Bot yopiq holda boshlanadi (0006_closed.sql), qolgan testlar ochiq bot bilan ishlaydi
// Media qoʻshilishi bilan tasdiqlangan hisoblanadi, tasdiqlashning oʻzi alohida testlarda (needOk) tekshiriladi
const AUTO_OK = 'CREATE TRIGGER auto_ok AFTER INSERT ON titles WHEN NEW.pending = 1 BEGIN UPDATE titles SET pending = 0, ok_at = NEW.created_at WHERE id = NEW.id; END';
const needOk = () => db.run('DROP TRIGGER auto_ok');
beforeEach(async () => { await reset(); await db.run(AUTO_OK); await db.run('DELETE FROM ready'); await db.run("DELETE FROM settings WHERE key IN ('closed', 'soon')"); errors.length = 0; askQ = false; });
// Avtopost: egasining chatida tayyorlanib uzatiladi (premium emoji saqlanadi), kanalga nusxa yoki toʻgʻridan-toʻgʻri post ketmaydi
const channelPosts = (ch = -500) => {
  assert.equal(of('sendPhoto').filter((p) => p.chat_id === ch).length + of('copyMessage').filter((p) => p.chat_id === ch).length, 0);
  return of('forwardMessage').some((p) => p.chat_id === ch) ? of('sendPhoto').filter((p) => p.chat_id === OWNER && /Tomosha qilish/.test(p.caption) && !p.reply_markup) : [];
};
const clean = () => assert.deepEqual(errors, []);

test('kino qoʻshiladi, katalog, kod va nom orqali ochiladi', async () => {
  await say(OWNER, video('F1'));
  assert.match(texts(), /Nomini yozing/);
  await say(OWNER, 'Tungi reys <2024>');
  await tap(OWNER, btn('Kino'));
  assert.match(texts(), /Saqlandi ✅[\s\S]*Tungi reys &lt;2024&gt;[\s\S]*101/);

  await say(USER, '🎬 Kinolar');
  assert.match(texts(), /Jami: 1 ta/);
  await tap(USER, btn('1'));
  assert.equal(of('sendVideo')[0].video, 'F1');
  assert.ok(!buttons().some((b) => b.text.includes('Boshqarish')), 'oddiy odamga admin tugmasi chiqmasin');

  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 1);
  await say(USER, 'ТУНГИ');
  assert.match(texts(), /Topildi: 1 ta/);
  assert.equal((await db.get('SELECT views FROM titles')).views, 2);
  await tap(OWNER, 't:1');
  btn('Boshqarish');
  clean();
});

test('tur tugmasi ikki marta bosilsa, bitta media yaratiladi', async () => {
  await say(OWNER, video('F1')); await say(OWNER, 'Bir');
  await Promise.all([tap(OWNER, 'a:type:kino'), tap(OWNER, 'a:type:kino')]);
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1);
  clean();
});

test('majburiy obuna: havola obunadan keyin aynan oʻsha kinoni ochadi', async () => {
  await addFilm('Tungi reys');
  world.chats['@kanal'] = { id: -1001, type: 'channel', title: 'Kanal 1', username: 'kanal' };
  await tap(OWNER, 'a:cha'); await say(OWNER, '@kanal');
  assert.match(texts(), /qoʻshildi/);

  await say(USER, '/start 101');
  assert.equal(of('sendVideo').length, 0);
  assert.ok(buttons().some((b) => b.url === 'https://t.me/kanal'));
  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 0, 'tugma orqali ham chetlab oʻtilmasin');
  await tap(USER, 'sub');
  assert.equal(of('answerCallbackQuery')[0].show_alert, true);

  world.members.add('-1001:777');
  await tap(USER, 'sub');
  assert.equal(of('sendVideo')[0].video, 'f-Tungi reys');
  await tap(OWNER, 'a:ch');
  // Roʻyxatda bosish kanalni oʻchirib qoʻymaydi: kartasi ochiladi
  await tap(OWNER, btn('🟢 📢 Kanal 1: +1')); assert.equal((await db.get('SELECT active FROM channels')).active, 1);
  assert.ok(buttons().some((b) => b.url === 'https://t.me/kanal')); assert.match(texts(), /Tekshiruv: aʼzolik/);
  // Admin foydalanuvchi koʻrinishini sinab koʻradi
  await tap(OWNER, 'a:chv'); btn('Tekshirish'); assert.ok(buttons().some((b) => b.url === 'https://t.me/kanal'));
  await tap(OWNER, 'sub'); assert.equal(of('answerCallbackQuery')[0].show_alert, true, 'admin ham aʼzo boʻlmasa oʻtmaydi');
  await tap(OWNER, 'a:cht:1'); btn('🟢 Yoqish'); assert.match(texts(), /oʻchirilgan/); await tap(OWNER, 'a:chv'); assert.equal(of('sendMessage').length, 0);
  await tap(OWNER, 'a:ch'); btn('⚪️ 📢 Kanal 1');
  await say(888, '/start');
  assert.match(texts(), /Assalomu alaykum/);
  clean();
});

test('bot kanalda admin boʻlmasa, odam ushlanib qolmaydi va admin ogohlantiriladi', async () => {
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-5, 'X', 'https://t.me/x', 0)");
  world.fail = (m) => (m === 'getChatMember' ? new BotApiError(400, 'Bad Request: member list is inaccessible') : null);
  await say(USER, '/start');
  assert.match(texts(), /Assalomu alaykum/);
  assert.equal(of('sendMessage').filter((p) => p.chat_id === OWNER).length, 1);
  await say(USER, '/start');
  assert.equal(of('sendMessage').filter((p) => p.chat_id === OWNER).length, 0, 'takror ogohlantirmasin');
});

test('botga yozmagan odam sabab kanal haqida yolgʻon ogohlantirish kelmaydi, haqiqiysi keladi', async () => {
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-5, 'X', 'https://t.me/x', 0)");
  const toOwner = () => of('sendMessage').filter((p) => p.chat_id === OWNER).length;
  for (const d of ['PARTICIPANT_ID_INVALID', 'member not found', 'user not found']) { world.fail = (m) => (m === 'getChatMember' ? new BotApiError(400, `Bad Request: ${d}`) : null); await say(USER, '/start'); assert.equal(toOwner(), 0, d); }
  world.fail = (m) => (m === 'getChatMember' ? new BotApiError(403, 'Forbidden: bot was kicked from the channel chat') : null); await say(USER, '/start'); assert.equal(toOwner(), 1);
});

test('serial: aralash kelgan qismlar tartiblanadi, izohdagi raqam hurmat qilinadi', async () => {
  await addFilm('Eski mahalla', 'serial', 'E1');
  const s = (id, file, caption) => onMessage({ message_id: id, chat: { id: OWNER, type: 'private' }, from: { id: OWNER, first_name: 'A' }, ...video(file, caption) });
  await s(903, 'E4'); await s(901, 'E2'); await s(902, 'E3');
  await say(OWNER, video('E9', 'Eski mahalla 9-qism'));
  await tap(OWNER, 'a:epdone');
  assert.deepEqual((await db.all('SELECT number, file_id FROM episodes ORDER BY number')).map((r) => `${r.number}${r.file_id}`), ['1E1', '2E2', '3E3', '4E4', '9E9']);

  await tap(OWNER, 'a:ser:1'); btn('1-fasl (5 qism)'); await tap(OWNER, btn('Yangi fasl: 2-fasl')); await say(OWNER, video('S2E1')); await tap(OWNER, 'a:epdone');
  await say(USER, 'Seriallar'); await tap(USER, 't:1');
  assert.match(texts(), /2 fasl, 6 qism/);
  assert.equal(of('sendVideo').length, 0, 'serial tanlanganda faqat karta chiqadi');
  const card = of('sendMessage').at(-1);
  const names = (m) => m.reply_markup.inline_keyboard.map((row) => row.map((b) => b.text));
  assert.deepEqual(names(card), [['🎥 1-fasl', '🎥 2-fasl'], ['↗️ Ulashish'], ['🔖 Saqlash', '⭐ Baholash'], ['🏠 Asosiy menyu']]);
  const press = (m, text) => m.reply_markup.inline_keyboard.flat().find((x) => x.text === text).callback_data;
  await tap(USER, press(card, '🎥 1-fasl'));
  const e1 = of('sendVideo')[0];
  assert.equal(e1.video, 'E1', 'fasl bosilganda 1-qism');
  assert.match(e1.caption, /Eski mahalla<\/b>\n🎞 1-fasl, 1-qism/);
  assert.deepEqual(names(e1), [['▶️ Keyingi qism'], ['◆ 1', '2', '3', '4', '9'], ['🔄 Fasllar', '✖️ Yopish'], ['↗️ Ulashish']]);
  await tap(USER, press(e1, '9'), { video: { file_id: 'E1' } });
  const e9 = of('sendVideo')[0];
  assert.equal(e9.video, 'E9', 'har bir qism alohida xabar'); assert.equal(names(e9)[1].at(-1), '◆ 9'); assert.deepEqual(names(e9)[0], ['▶️ 2-faslga oʻtish']);
  assert.equal(of('deleteMessage').length, 0, 'avvalgi qism qoladi'); assert.ok(!calls.some((c) => c.method.startsWith('edit')));
  await tap(USER, press(e9, '🔄 Fasllar'), { video: { file_id: 'E9' } });
  const list = of('editMessageReplyMarkup')[0];
  assert.deepEqual(names(list), [['🎥 ◆ 1-fasl', '🎥 2-fasl'], ['◀️ Qismlar', '✖️ Yopish']]);
  await tap(USER, press(list, '◀️ Qismlar')); assert.deepEqual(names(of('editMessageReplyMarkup')[0]), names(e9));
  await tap(USER, press(list, '🎥 2-fasl')); assert.equal(of('sendVideo')[0].video, 'S2E1');
  await tap(USER, 'x'); assert.equal(of('deleteMessage').length, 1);
  await say(USER, '9'); assert.equal(of('sendVideo').length, 0, 'raqam yozish hech narsa ochmaydi');
  await tap(OWNER, 'a:epdel:1'); await say(OWNER, '1-fasl 9-qism');
  assert.match(texts(), /9-qism oʻchirildi/);
  clean();
});

test('mavjud serialga qism qoʻshish', async () => {
  await addFilm('Serial', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  await say(OWNER, video('E2')); await tap(OWNER, 'a:toser'); await tap(OWNER, btn('Serial'));
  assert.match(texts(), /Qaysi faslga/); await tap(OWNER, btn('1-fasl (1 qism)'));
  assert.equal((await db.get('SELECT file_id FROM episodes WHERE number = 2')).file_id, 'E2');
  clean();
});

test('broadcast: hammaga bir martadan, 429 qayta uriniladi, bloklagan belgilanadi', async () => {
  for (let i = 1; i <= 60; i++) await db.run('INSERT INTO users (tg_id, first_name, created_at, last_active_at) VALUES (:i, \'x\', 0, 0)', { ':i': i });
  world.gone.add(7);
  await tap(OWNER, 'a:bc'); await say(OWNER, 'Yangi kino!');
  assert.match(texts(), /<b>61<\/b> kishiga/);
  await tap(OWNER, 'a:bsend');
  const got = [];
  let limited = false;
  world.fail = (m, p) => {
    if (m !== 'copyMessage') return null;
    if (p.chat_id === 30 && !limited) { limited = true; return new BotApiError(429, 'Too Many Requests', { retry_after: 9 }); }
    if (p.chat_id !== 7) got.push(p.chat_id);
    return null;
  };
  const delays = [];
  while (queue.length) { const t = queue.shift(); delays.push(t.options.delay); await broadcastTask(t.input); await broadcastTask(t.input); }
  assert.equal(got.length, 60); assert.equal(new Set(got).size, 60); assert.ok(delays.includes(9));
  const b = await db.get('SELECT * FROM broadcasts');
  assert.deepEqual([b.status, b.sent, b.blocked, b.failed], ['done', 60, 1, 0]);
  assert.equal((await db.get('SELECT bot_blocked AS x FROM users WHERE tg_id = 7')).x, 1);
  clean();
});

test('broadcast: havolali tugmalar qoʻshiladi, hammaga boradi, xato havola xabarni buzmaydi', async () => {
  await db.run("INSERT INTO users (tg_id, first_name, created_at, last_active_at) VALUES (5, 'x', 0, 0)"); const copied = () => of('copyMessage').at(-1); const kbOf = (p) => (p.reply_markup?.inline_keyboard || []).flat().map((b) => [b.text, b.url]);
  await tap(OWNER, 'a:bc'); await say(OWNER, 'Instagram!'); assert.deepEqual(kbOf(copied()), []); await tap(OWNER, btn('Tugma qoʻshish')); assert.match(texts(), /yangi qatordan/);
  await say(OWNER, 'havolasiz gap'); assert.match(texts(), /tushunmadim/); assert.equal(of('copyMessage').length, 0);
  await say(OWNER, '📸 Obuna boʻlish - https://www.instagram.com/cinego.uz?fqnt=abc'); assert.deepEqual(kbOf(copied()), [['📸 Obuna boʻlish', 'https://www.instagram.com/cinego.uz']]);
  await tap(OWNER, btn('Yana tugma')); await say(OWNER, 'Reklama: kurs\nhttps://t.me/+AbCdEf\n@cinegouz\nexample.com/a?b=1'); assert.deepEqual(kbOf(copied()).slice(1), [['Reklama: kurs', 'https://t.me/+AbCdEf'], ['@cinegouz', 'https://t.me/cinegouz'], ['example.com', 'https://example.com/a?b=1']]);
  await tap(OWNER, 'a:bbt'); await say(OWNER, Array.from({ length: 5 }, (_, i) => `t${i} - a.uz`).join('\n')); assert.match(texts(), /Koʻpi bilan 8/); await tap(OWNER, 'a:bbk'); assert.equal(kbOf(copied()).length, 4);
  await tap(OWNER, 'a:bsend'); calls.length = 0; while (queue.length) await broadcastTask(queue.shift().input); assert.ok(of('copyMessage').length >= 2); assert.ok(of('copyMessage').every((p) => kbOf(p).length === 4));
  // Uzatilgan reklama postining tugmasi oʻzi olinadi, olib tashlasa boʻladi
  await tap(OWNER, 'a:bc'); await say(OWNER, { text: 'Reklama', reply_markup: { inline_keyboard: [[{ text: 'Kirish', url: 'https://t.me/x' }, { text: 'Ovoz', callback_data: 'v' }]] } }); assert.deepEqual(kbOf(copied()), [['Kirish', 'https://t.me/x']]);
  await tap(OWNER, btn('olib tashlash')); assert.deepEqual(kbOf(copied()), []);
  world.fail = (m, p) => (m === 'copyMessage' && p.reply_markup ? new BotApiError(400, 'Bad Request: BUTTON_URL_INVALID') : null); await tap(OWNER, 'a:bbt'); await say(OWNER, 'X - a.uz'); assert.match(texts(), /qabul qilmadi/); world.fail = null;
  await tap(OWNER, 'a:bsend'); calls.length = 0; while (queue.length) await broadcastTask(queue.shift().input); assert.ok(of('copyMessage').every((p) => !p.reply_markup)); await tap(USER, 'a:bbt'); assert.equal(calls.filter((c) => c.method === 'sendMessage' && c.params?.chat_id === USER).length, 0);
  clean();
});

test('uzilib qolgan broadcast davom etadi, toʻxtatilgani yurmaydi', async () => {
  await say(USER, '/start');
  await tap(OWNER, 'a:bc'); await say(OWNER, 'Salom'); await tap(OWNER, 'a:bsend');
  queue.length = 0;
  await db.run('UPDATE broadcasts SET updated_at = 0');
  await watchdog({});
  assert.equal(queue.length, 1);
  await tap(OWNER, 'a:bstop:1'); calls.length = 0;
  await broadcastTask(queue[0].input);
  assert.equal(of('copyMessage').length, 0);
  clean();
});

test('premium emoji almashadi, rad etilsa oddiy emoji bilan ketadi', async () => {
  await tap(OWNER, 'a:eme:kino');
  await say(OWNER, { text: '🎥', entities: [{ type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '555' }] });
  await say(USER, '/start');
  const k = homeMsg().reply_markup.inline_keyboard[1][0];
  assert.deepEqual(k, { text: 'Kinolar', icon_custom_emoji_id: '555', callback_data: 'm:kino' });
  world.fail = (m, p) => (JSON.stringify(p.reply_markup || '').includes('icon_custom') ? new BotApiError(400, 'Bad Request: DOCUMENT_INVALID') : null);
  await say(USER, '/start');
  assert.equal(homeMsg().reply_markup.inline_keyboard[1][0].text, '🎬 Kinolar');
  world.fail = null;
  await tap(OWNER, 'a:eme:top'); await say(OWNER, 'salom');
  assert.match(texts(), /Bitta emoji yuboring/);
  clean();
});

test('admin huquqlari: begona odam hech narsa qila olmaydi, qoʻshimcha adminda hisobot panelidan boshqa hammasi bor', async () => {
  await addFilm('Bir'); await say(USER, '/start');
  for (const d of ['a:delok:1', 'a:bc', 'a:bsend', 'a:set', 'a:adx:5']) { await tap(USER, d); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0, d); }
  await say(USER, '/admin'); assert.ok(!texts().includes('Admin panel'));
  await say(USER, video('zz')); assert.equal((await db.get('SELECT count(*) AS n FROM sessions')).n, 0);
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1);

  await tap(OWNER, 'a:ada'); await say(OWNER, `@user${USER}`);
  await say(USER, '/admin'); assert.match(texts(), /Admin panel/);
  // Hisobot panelidan boshqa hamma boʻlim ochiladi: tugmalari egasiniki bilan bir xil
  const mine = buttons().map((b) => b.callback_data); await say(OWNER, '/admin'); const all = buttons().map((b) => b.callback_data);
  assert.deepEqual(all.filter((d) => !mine.includes(d)), ['a:rp']);
  for (const d of mine.filter((x) => !['a:lock', 'a:add'].includes(x))) { await tap(USER, d); assert.ok(!of('answerCallbackQuery').some((c) => c.show_alert), d); assert.ok(of('editMessageText').length + of('sendMessage').length > 0, d); }
  await tap(USER, 'a:lockok'); await tap(USER, 'a:open'); assert.match(texts(), /Bot ochiq/);
  await tap(USER, 'a:st'); await say(USER, 'Yangi start matni'); assert.equal((await db.get("SELECT count(*) AS n FROM settings WHERE value LIKE '%Yangi start matni%'")).n, 1);
  await say(888, '/start'); await tap(USER, 'a:ada'); await say(USER, String(OWNER)); assert.match(texts(), /asosiy admin|topilmadi/); await say(USER, '888'); assert.ok(await db.get('SELECT 1 AS x FROM admins WHERE tg_id = 888'));
  await tap(USER, `a:adx:${OWNER}`); await say(OWNER, '/admin'); assert.match(texts(), /Admin panel/, 'egasini olib tashlab boʻlmaydi');
  await tap(OWNER, `a:adx:${USER}`);
  await say(USER, '/admin'); assert.ok(!texts().includes('Admin panel'));
  clean();
});

test('topilmagan kino soʻrovga aylanadi', async () => {
  await say(USER, 'Yoʻq film'); await tap(USER, btn('Soʻrov')); await say(888, "Yo'q film"); await tap(888, 'rq');
  await tap(OWNER, 'a:rq'); assert.match(texts(), /2 kishi/);
  await tap(OWNER, btn('1')); assert.match(texts(), /soʻrov yoʻq/);
  clean();
});

test('saqlanganlar, top, statistika va sahifalash', async () => {
  for (let i = 1; i <= 23; i++) await db.run("INSERT INTO titles (type, name, search, kind, file_id, created_at) VALUES ('kino', :n, :n, 'video', 'f', 0)", { ':n': `film ${i}` });
  await say(USER, 'Kinolar'); await tap(USER, btn('Keyingi'));
  assert.match(texts(), /Sahifa 2\/3[\s\S]*<b>11\.<\/b> film 13/); btn('Oldingi'); btn('Keyingi'); btn('Asosiy menyu');
  await tap(USER, 't:5');
  const kb = of('sendVideo')[0].reply_markup;
  await tap(USER, 'f:5', { reply_markup: kb });
  assert.ok(of('editMessageReplyMarkup')[0].reply_markup.inline_keyboard.flat().some((b) => b.text === '✅ Saqlangan'));
  await say(USER, 'Saqlanganlar'); assert.match(texts(), /<b>1\.<\/b> film 5/);
  await say(OWNER, 'Top'); assert.match(texts(), /<b>1\.<\/b> film 5/); await tap(OWNER, 'm:top'); assert.match(texts(), /film 5: 1 marta/); for (const go of [() => tap(USER, 'm:top'), () => say(USER, 'Top')]) { await go(); assert.match(texts(), /Hafta topi[\s\S]*<b>1\.<\/b> film 5(\n|$)/); assert.doesNotMatch(texts(), /marta/, 'soni faqat adminlarga'); } await say(USER, '/start'); btn('Top');
  await onChatMember({ chat: { id: USER, type: 'private' }, new_chat_member: { status: 'kicked' } });
  await tap(OWNER, 'a:stat');
  assert.match(texts(), /Jami odam +2\n/); assert.match(texts(), /Botni bloklagan +1</); assert.match(texts(), /Kinolar +23\n/);
  clean();
});

test('kanalga post va zaxiradan tiklash', async () => {
  world.chats['@arxiv'] = { id: -9, type: 'channel', title: 'Arxiv' };
  world.chats['@kinolar'] = { id: -8, type: 'channel', title: 'Kinolar', username: 'kinolar' };
  await tap(OWNER, 'a:setc:storage'); await say(OWNER, '@arxiv');
  await tap(OWNER, 'a:setc:post'); await say(OWNER, '@kinolar');
  await addFilm('Oʻgʻri');
  assert.ok((await db.get('SELECT storage_msg_id AS s FROM titles')).s);

  await tap(OWNER, 'a:post:1'); await say(OWNER, { photo: [{ file_id: 'small' }, { file_id: 'big' }], caption: 'Bugun <yangi>' });
  await Promise.all([tap(OWNER, 'a:psend'), tap(OWNER, 'a:psend')]);
  clean();
  assert.equal(of('forwardMessage').filter((p) => p.chat_id === -8 && p.from_chat_id === OWNER).length, 1); assert.equal(of('sendPhoto').filter((p) => p.chat_id === -8).length, 0); assert.equal(of('deleteMessage').length, 1);
  const posts = of('sendPhoto').filter((p) => p.photo === 'big' && p.disable_notification);
  assert.equal(posts.length, 1); assert.equal(posts[0].photo, 'big'); assert.equal(posts[0].caption, 'Bugun &lt;yangi&gt;');
  assert.equal(posts[0].reply_markup.inline_keyboard[0][0].url, 'https://t.me/kinotest_bot?start=101');

  await tap(OWNER, 'a:bkp');
  const { bytes } = of('sendDocument')[0].document;
  await reset(); world.files.set('B', bytes);
  await tap(OWNER, 'a:rst'); await say(OWNER, { document: { file_id: 'B' } });
  assert.match(texts(), /Tiklandi ✅\nMedia: 1/);
  await tap(OWNER, 'a:open'); // yangi baza yopiq holda boshlanadi
  // eski file_id yangi botda ishlamaydi: zaxira kanaldagi nusxa ketadi
  world.fail = (m) => (m === 'sendVideo' ? new BotApiError(400, 'Bad Request: wrong file identifier') : null);
  await tap(USER, 't:1');
  assert.equal(of('copyMessage')[0].from_chat_id, -9); assert.match(of('copyMessage')[0].caption, /Oʻgʻri/);
  clean();
});

test('tahrirlash, oʻchirish, guruhda jim turish', async () => {
  await addFilm('Eski nom');
  await tap(OWNER, 'a:name:1'); await say(OWNER, 'Yangi nom'); await tap(OWNER, 'a:meta:1'); await say(OWNER, 'Yili: 2024\nJanri: drama');
  await say(USER, 'yangi'); btn('Yangi nom (2024)');
  await tap(OWNER, 'a:del:1'); await tap(OWNER, 'a:delok:1');
  await say(USER, '/start 101'); assert.match(texts(), /topilmadi/);
  await addFilm('Ikkinchi'); assert.match(texts(), /102/, 'oʻchirilgan kod qayta ishlatilmaydi');
  await say(USER, { chat: { id: -3, type: 'group' }, text: '/start' }); assert.equal(calls.length, 0);
  clean();
});

test('yopiq kanalga zayavka yuborgan odam oʻtadi', async () => {
  await addFilm('Bir');
  world.chats['-77'] = { id: -77, type: 'channel', title: 'Yopiq' };
  await tap(OWNER, 'a:cha'); await say(OWNER, { forward_origin: { type: 'channel', chat: { id: -77 } } }); assert.equal(of('createChatInviteLink').length, 0); await tap(OWNER, btn('Zayavka bilan'));
  assert.equal(of('createChatInviteLink')[0].creates_join_request, true);
  await say(USER, '/start 101'); assert.equal(of('sendVideo').length, 0);
  await onJoinRequest({ chat: { id: -77 }, from: { id: USER } });
  await tap(USER, 'sub'); assert.equal(of('sendVideo').length, 1);
  clean();
});

test('Premium tugasa, matndagi premium emoji ham oddiyga almashadi', async () => {
  await db.run("INSERT INTO emojis VALUES ('salom', '9')");
  world.fail = (m, p) => (JSON.stringify(p).includes('tg-emoji') || JSON.stringify(p).includes('icon_custom') ? new BotApiError(400, 'Bad Request: ENTITY_TEXT_INVALID') : null);
  await say(USER, '/start');
  assert.match(of('sendMessage').at(-1).text, /^<blockquote>👋 Assalomu alaykum/);
  clean();
});

test('serialning hamma qismi birdaniga: bittasi ham tushib qolmaydi', async () => {
  world.chats['@arxiv'] = { id: -9, type: 'channel', title: 'Arxiv' };
  await tap(OWNER, 'a:setc:storage'); await say(OWNER, '@arxiv');
  calls.length = 0;
  // 12 ta video bir vaqtda, aralash tartibda keladi (Telegram shunday yuboradi)
  const order = [7, 2, 12, 1, 5, 3, 9, 11, 4, 6, 10, 8];
  await Promise.all(order.map((n) => onMessage({ message_id: 2000 + n, chat: { id: OWNER, type: 'private' }, from: { id: OWNER, first_name: 'A' }, video: { file_id: `Q${n}` } })));
  assert.equal(of('sendMessage').filter((p) => /Nomini yozing/.test(p.text)).length, 1, 'nom faqat bir marta soʻraladi');
  await say(OWNER, 'Katta serial');
  assert.match(texts(), /12 ta video/);
  assert.ok(!buttons().some((b) => b.callback_data === 'a:type:kino'), 'koʻp video kino boʻla olmaydi');
  await tap(OWNER, 'a:type:kino');
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 0);
  await tap(OWNER, 'a:type:serial');
  assert.match(texts(), /12 ta qism saqlandi \(1–12\)/);
  const eps = await db.all('SELECT number, file_id FROM episodes ORDER BY number');
  assert.deepEqual(eps.map((e) => e.file_id), Array.from({ length: 12 }, (_, i) => `Q${i + 1}`));

  // Yana 3 tasi + bittasi raqamli izoh bilan, keyin Tugatish
  calls.length = 0;
  await Promise.all([[2013, 'Q13'], [2015, 'Q15'], [2014, 'Q14']].map(([m, f]) => onMessage({ message_id: m, chat: { id: OWNER, type: 'private' }, from: { id: OWNER, first_name: 'A' }, video: { file_id: f } })));
  assert.equal(of('sendMessage').filter((p) => /qabul qilinmoqda/.test(p.text)).length, 1, 'har bir videoga alohida xabar yoʻq');
  await say(OWNER, video('Q20', 'Katta serial 20-qism'));
  assert.equal(of('sendMessage').length, 0, 'keyingi video ham jim qabul qilinadi');
  askQ = true; await tap(OWNER, 'a:epdone'); askQ = false;
  assert.match(texts(), /4 ta qism saqlandi \(13–15, 20\)/);
  assert.equal((await db.get('SELECT file_id FROM episodes WHERE number = 14')).file_id, 'Q14');

  // Zaxira nusxalari fon vazifasida 10 tadan
  const jobs = queue.filter((t) => t.name === 'backupEpisodes');
  assert.ok(jobs.length >= 1);
  calls.length = 0;
  while (queue.length) { const t = queue.shift(); if (t.name === 'backupEpisodes') await backupEpisodesTask(t.input); }
  assert.equal(of('copyMessage').filter((p) => p.chat_id === -9).length, 16);
  assert.equal((await db.get('SELECT count(*) AS n FROM episodes WHERE storage_msg_id > 0')).n, 16);
  clean();
});

test('Tugatish bosilmasa ham qismlar yoʻqolmaydi', async () => {
  await addFilm('Serial', 'serial', 'E1');
  await say(OWNER, video('E2'));
  await db.run('UPDATE inbox SET created_at = 0');
  calls.length = 0;
  await watchdog({});
  assert.match(texts(), /oʻzim joyladim[\s\S]*1 ta qism saqlandi \(2\)/);
  clean();
});

test('Bekor qilinsa, qutidagi videolar keyingi yuklashga aralashmaydi', async () => {
  await say(OWNER, video('A')); await say(OWNER, video('B')); await tap(OWNER, 'a:cancel');
  await addFilm('Yangi kino', 'kino', 'C');
  assert.equal((await db.get('SELECT file_id FROM titles')).file_id, 'C');
  clean();
});

test('/start ekrani: ism, katalog sonlari, yangi qoʻshilganlar, admin rasmi va matni', async () => {
  await addFilm('Tungi reys'); await addFilm('Eski mahalla', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  await say(USER, { text: '/start', from: { id: USER, first_name: 'Ali <3' } });
  const m = of('sendMessage')[0];
  assert.match(m.text, /Assalomu alaykum, <b>Ali &lt;3<\/b>/);
  assert.match(m.text, /Kinolar: <b>1<\/b> ta\n📺 Seriallar: <b>1<\/b> ta\n🧸 Multfilmlar: <i>tez orada<\/i>\n🌸 Animelar: <i>tez orada<\/i>\n🎞 Jami qismlar: <b>1<\/b> ta/);
  assert.match(m.text, /• <code>Eski mahalla<\/code>\n• <code>Tungi reys<\/code>/);
  const kb = m.reply_markup.inline_keyboard.map((r) => r.map((b) => b.text));
  assert.deepEqual(kb, [['🔍 Qidiruv'], ['🎬 Kinolar (1)', '📺 Seriallar (1)'], ['🌸 Animelar', '🧸 Multfilmlar'], ['🔥 Top', '❤️ Saqlanganlar'], ['🧩 Qoʻshimcha']]);
  await say(USER, '🎬 Kinolar (1)'); assert.match(texts(), /Jami: 1 ta/);
  await say(USER, 'Saqlanganlar (12)'); assert.match(texts(), /Saqlanganlar/);

  await tap(OWNER, 'a:st'); await say(OWNER, 'Eng yaxshi kinolar shu yerda!');
  await tap(OWNER, 'a:sp'); await say(OWNER, { photo: [{ file_id: 'p1' }, { file_id: 'BANNER' }] });
  await say(USER, '/start');
  const p = of('sendPhoto')[0];
  assert.equal(p.photo, 'BANNER'); assert.match(p.caption, /Eng yaxshi kinolar shu yerda!/); assert.ok(p.reply_markup.inline_keyboard);
  await tap(USER, 'a:sp'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0, 'oddiy odam sozlay olmaydi');
  await tap(OWNER, 'a:spx'); await tap(OWNER, 'a:stx');
  await say(USER, '/start'); assert.equal(of('sendPhoto').length, 0); assert.match(of('sendMessage')[0].text, /bepul koʻrishingiz mumkin/);
  clean();
});

test('afisha: kino muqovasi, serial rasmi, kod bilan tez yuklash, kanal posti', async () => {
  await addFilm('Tungi reys'); await addFilm('Eski mahalla', 'serial', 'E1'); await say(OWNER, video('E2')); await tap(OWNER, 'a:epdone');
  await tap(OWNER, 'a:pst:1'); await say(OWNER, { photo: [{ file_id: 's' }, { file_id: 'POSTER1' }] });
  assert.match(texts(), /Vertikal afisha saqlandi ✅/);
  // Tez usul: rasm ostiga kodini yozib yuborish
  await say(OWNER, { photo: [{ file_id: 'POSTER2' }], caption: '102' });
  assert.equal((await db.get('SELECT poster FROM titles WHERE id = 2')).poster, 'POSTER2');
  await say(OWNER, { photo: [{ file_id: 'X' }], caption: '999' }); assert.match(texts(), /Bunday kodli media yoʻq/);

  await tap(USER, 't:1');
  assert.equal(of('sendVideo')[0].cover, 'POSTER1');
  await tap(USER, 't:2');
  const sp = of('sendPhoto')[0];
  assert.equal(sp.photo, 'POSTER2'); assert.match(sp.caption, /Nomi:<\/b> Eski mahalla[\s\S]*2 qism/);
  await tap(USER, sp.reply_markup.inline_keyboard[0][0].callback_data);
  assert.equal(of('sendVideo')[0].cover, 'POSTER2', 'serial qismida ham muqova');

  // Telegram muqovani rad etsa, video muqovasiz ketadi
  world.fail = (m, p) => (m === 'sendVideo' && p.cover ? new BotApiError(400, 'Bad Request: wrong cover') : null);
  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 2); assert.equal(of('sendVideo')[1].cover, undefined);
  world.fail = null;

  world.chats['@kinolar'] = { id: -8, type: 'channel', title: 'Kinolar', username: 'kinolar' };
  await tap(OWNER, 'a:setc:post'); await say(OWNER, '@kinolar');
  await tap(OWNER, 'a:post:1'); await tap(OWNER, btn('Afishadan'));
  await tap(OWNER, 'a:psend');
  assert.equal(of('sendPhoto')[0].photo, 'POSTER1'); assert.equal(of('forwardMessage')[0].chat_id, -8);
  await tap(OWNER, 'a:psx:1');
  assert.equal((await db.get('SELECT poster FROM titles WHERE id = 1')).poster, null);
  clean();
});

test('boʻlim rasmlari: katalog, varaqlash, qidiruv, top', async () => {
  for (let i = 1; i <= 15; i++) await db.run("INSERT INTO titles (type, name, search, kind, file_id, created_at) VALUES ('kino', :n, :n, 'video', 'f', 0)", { ':n': `film ${i}` });
  await tap(OWNER, 'a:bn'); await tap(OWNER, 'a:bns:kino'); await say(OWNER, { photo: [{ file_id: 'BK' }] });
  assert.match(texts(), /Saqlandi ✅[\s\S]*Boʻlim rasmlari/); btn('✅ Kinolar');
  await tap(OWNER, 'a:bns:qidiruv'); await say(OWNER, { photo: [{ file_id: 'BQ' }] });
  await say(USER, 'Kinolar');
  const p = of('sendPhoto')[0];
  assert.equal(p.photo, 'BK'); assert.match(p.caption, /Jami: 15 ta/);
  await tap(USER, 'c:kino:2', { photo: [{ file_id: 'BK' }] });
  assert.match(of('editMessageCaption')[0].caption, /<b>11\.<\/b> film 5/);
  await say(USER, 'Qidiruv'); assert.equal(of('sendPhoto')[0].photo, 'BQ');
  await say(USER, 'Seriallar'); assert.equal(of('sendPhoto').length, 0, 'rasmi yoʻq boʻlim oddiy matn');
  await tap(USER, 'a:bns:top'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  await tap(OWNER, 'a:bnx:kino'); await say(USER, 'Kinolar'); assert.equal(of('sendPhoto').length, 0);
  clean();
});

test('maʼlumot kartasi: forward qilingan izohdan oʻqiladi, admin andoza bilan tahrirlaydi', async () => {
  const caption = '🎬 Nomi: Pingvin\n🌍 Davlati: AQSH\n🗣 Tarjima: Uzb, Eng, Rus\n📅 Yili: 2024 | 1080p\n🎭 Janri: Kriminal, drama, triller';
  await say(OWNER, { video: { file_id: 'P1' }, caption });
  await tap(OWNER, btn('Shu nom: Pingvin'));
  await tap(OWNER, 'a:type:serial'); await tap(OWNER, 'a:epdone');
  const t = await db.get('SELECT * FROM titles');
  assert.deepEqual([t.name, t.country, t.lang, t.year, t.quality, t.genre], ['Pingvin', 'AQSH', 'Uzb, Eng, Rus', '2024', '1080p', 'Kriminal, drama, triller']);

  await tap(USER, 't:1');
  const card = of('sendMessage').find((p) => /Nomi:/.test(p.text)).text;
  assert.match(card, /<blockquote>📝 <b>Nomi:<\/b> Pingvin\n🌍 <b>Davlati:<\/b> AQSH\n🗣 <b>Tarjima:<\/b> Uzb, Eng, Rus\n📅 <b>Yili:<\/b> 2024 \| 1080p\n🎭 <b>Janri:<\/b> Kriminal, drama, triller<\/blockquote>/); assert.doesNotMatch(card, /Kod/);

  await tap(OWNER, 'a:meta:1');
  assert.match(texts(), /<pre>IMDb: \nDavlati: AQSH\nTarjima: Uzb, Eng, Rus\nYili: 2024\nSifati: 1080p\nJanri: Kriminal, drama, triller<\/pre>/);
  await say(OWNER, 'Davlati: Janubiy Koreya\nSifati: -');
  const u = await db.get('SELECT country, quality, genre FROM titles');
  assert.deepEqual([u.country, u.quality, u.genre], ['Janubiy Koreya', null, 'Kriminal, drama, triller']);
  await tap(OWNER, 'a:meta:1'); await say(OWNER, 'nimadir');
  assert.match(texts(), /Hech bir maydon topilmadi/);

  // kino ham shu kartani oladi (video izohida)
  await say(OWNER, { video: { file_id: 'K1' }, caption: 'Nomi: Uzoq yoʻl\nYili: 2023\nJanri: drama' });
  await tap(OWNER, 'a:guess'); await tap(OWNER, 'a:type:kino');
  await tap(USER, 't:2');
  assert.match(of('sendVideo')[0].caption, /Nomi:<\/b> Uzoq yoʻl\n📅 <b>Yili:<\/b> 2023 \| 720p\n🎭 <b>Janri:<\/b> drama/);
  await say(USER, 'Kinolar'); assert.match(texts(), /<b>1\.<\/b> Uzoq yoʻl \(2023\)/);
  clean();
});

test('uzun serial: tugmalar 20 tadan, varaqlanadi', async () => {
  await db.run("INSERT INTO titles (type, multi, name, search, created_at) VALUES ('serial', 1, 'Uzun', 'uzun', 0)");
  for (let n = 1; n <= 95; n++) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (1, 1, :n, 'video', :f)", { ':n': n, ':f': `U${n}` });
  await tap(USER, 'so:1:1');
  let kb = of('sendVideo')[0].reply_markup.inline_keyboard.flat();
  assert.ok(kb.some((b) => b.text === '◆ 1') && kb.some((b) => b.text === '20') && !kb.some((b) => b.text === '21'));
  await tap(USER, kb.find((b) => b.text === '21–40 ⏩').callback_data);
  kb = of('editMessageReplyMarkup')[0].reply_markup.inline_keyboard.flat();
  assert.ok(kb.some((b) => b.text === '21') && kb.some((b) => b.text === '40') && kb.some((b) => b.text === '⏪ 1–20') && kb.some((b) => b.text === '41–60 ⏩'));
  await tap(USER, kb.find((b) => b.text === '37').callback_data);
  assert.equal(of('sendVideo')[0].video, 'U37');
  kb = of('sendVideo')[0].reply_markup.inline_keyboard.flat(); assert.ok(kb.some((b) => b.text === '◆ 37') && kb.some((b) => b.text === '⏪ 1–20'), 'oʻsha 20 talikda ochiladi');
  await tap(USER, 'e:95'); kb = of('sendVideo')[0].reply_markup.inline_keyboard.flat(); assert.ok(kb.some((b) => b.text === '⏪ 61–80') && !kb.some((b) => b.text.includes('⏩')));
  clean();
});

test('yuklangan videoning oʻz muqovasi saqlanadi', async () => {
  const v = (id, cover, extra = {}) => ({ video: { file_id: id, cover: [{ file_id: `${cover}-s` }, { file_id: cover }] }, ...extra });
  await say(OWNER, v('K1', 'KCOVER')); await say(OWNER, 'Kino'); await tap(OWNER, 'a:type:kino');
  await tap(USER, 't:1');
  assert.equal(of('sendVideo')[0].cover, 'KCOVER', 'kinoning oʻz muqovasi');
  await Promise.all([1, 2].map((n) => onMessage({ message_id: 900 + n, chat: { id: OWNER, type: 'private' }, from: { id: OWNER, first_name: 'A' }, ...v(`S${n}`, `C${n}`) })));
  await say(OWNER, 'Serial'); await tap(OWNER, 'a:type:serial'); await tap(OWNER, 'a:epdone');
  assert.equal((await db.get('SELECT poster FROM titles WHERE id = 2')).poster, 'C1', 'afisha boʻlmasa, birinchi muqova afisha');
  await tap(USER, 't:2');
  assert.equal(of('sendPhoto')[0].photo, 'C1');
  await tap(USER, btn('1-fasl')); assert.equal(of('sendVideo')[0].cover, 'C1');
  await tap(USER, btn('2')); assert.equal(of('sendVideo')[0].cover, 'C2', 'har bir qism oʻz muqovasi bilan');
  clean();
});

test('yordamchilar', () => {
  assert.equal(norm("Oʻzbek o'g'il"), norm('Ўзбек ўғил'));
  assert.equal(episodeNumber('Eski mahalla 12-qism'), 12); assert.equal(episodeNumber('show.S01E07.mkv'), 7);
  assert.equal(episodeNumber('Film 2024 1080p'), null);
  assert.ok(api);
});

test('yopiq bot: foydalanuvchi faqat “tez orada” koʻradi, admin ishlayveradi, ochilgach hammasi qaytadi', async () => {
  await addFilm('Tungi reys');
  await tap(OWNER, 'a:lock'); assert.match(texts(), /yopilsinmi/); await tap(OWNER, btn('Ha, yopish'));
  for (const text of ['/start 101', '101']) {
    await say(USER, text);
    assert.match(texts(), /Tez orada ochilamiz/);
    assert.equal(of('sendVideo').length, 0);
  }
  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 0);
  assert.ok(of('answerCallbackQuery')[0].show_alert);
  await tap(USER, 'a:open'); // begona odam ocha olmaydi
  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 0);
  await tap(OWNER, 't:1');
  assert.equal(of('sendVideo').length, 1);
  await tap(OWNER, 'a:open');
  await tap(USER, 't:1');
  assert.equal(of('sendVideo').length, 1);
  assert.deepEqual(errors, []);
});

test('kod bilan qidiruv yoʻq, anime boʻlimi, drama yoʻq, “tez orada” boʻlimi, boʻlim almashtirish', async () => {
  await addFilm('Tungi reys');
  await say(USER, '101'); assert.equal(of('sendVideo').length, 0); assert.match(texts(), /hali botda yoʻq/);
  await say(OWNER, video('A1')); await say(OWNER, 'Naruto'); btn('Anime film'); await tap(OWNER, 'a:type:animes'); await tap(OWNER, 'a:epdone');
  await addFilm('Goblin', 'multi', 'D1'); await tap(OWNER, 'a:epdone');
  assert.deepEqual((await db.all('SELECT type, multi FROM titles ORDER BY id')).map((r) => `${r.type}${r.multi}`), ['kino0', 'anime1', 'mult1']);
  await say(USER, '🌸 Animelar (1)'); assert.match(texts(), /Animelar roʻyxati<\/b>[\s\S]*Jami: 1 ta[\s\S]*Naruto/);
  await say(USER, '/start'); assert.doesNotMatch(texts() + JSON.stringify(homeMsg().reply_markup), /[Dd]rama/); assert.doesNotMatch(JSON.stringify(homeMsg().reply_markup), /Admin panel/);
  await tap(USER, 'm:drama'); assert.match(texts(), /Assalomu alaykum/); await say(USER, 'Dramalar'); assert.doesNotMatch(texts(), /Dramalar roʻyxati/);

  await tap(OWNER, 'a:snt:kino'); assert.ok(buttons().some((b) => /Kinolar: ⏳ tez orada/.test(b.text)));
  await say(USER, 'Kinolar'); assert.match(texts(), /Tez orada qoʻshiladi!/); assert.doesNotMatch(texts(), /Tungi reys/);
  await say(USER, '/start');
  assert.match(texts(), /Kinolar: <i>tez orada<\/i>/); assert.doesNotMatch(texts(), /Tungi reys/);
  assert.equal(homeMsg().reply_markup.inline_keyboard[1][0].text, '🎬 Kinolar');
  await needOk(); await addFilm('Yangi kino'); assert.match(texts(), /“tez orada” holatida/);
  await tap(USER, 'a:snt:kino'); await say(USER, 'Kinolar'); assert.match(texts(), /Tez orada/, 'begona odam ocholmaydi');
  await tap(OWNER, 'a:snt:kino'); await say(USER, 'Kinolar'); assert.match(texts(), /Tungi reys/);

  await tap(OWNER, 'a:mt:3'); await tap(OWNER, btn('Seriallar'));
  assert.equal((await db.get('SELECT type FROM titles WHERE id = 3')).type, 'serial');
  assert.match(texts(), /Boʻlimi:<\/b> Seriallar/);
  clean();
});

test('qism qoʻshishda fasl soʻraladi, yangi fasl qoʻshish', async () => {
  const eps = async () => (await db.all('SELECT season, number, file_id FROM episodes ORDER BY season, number')).map((r) => `${r.season}.${r.number}${r.file_id}`);
  await addFilm('Serial', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  // Boshqarishdan yangi fasl
  await tap(OWNER, 'a:m:1'); await tap(OWNER, btn('Fasl va qismlar')); await tap(OWNER, btn('Yangi fasl')); assert.match(texts(), /Serial<\/b>, 2-fasl/);
  await say(OWNER, video('F1')); await tap(OWNER, 'a:epdone');
  // Fasl tanlanguncha kelgan videolar yoʻqolmaydi
  await tap(OWNER, 'a:ser:1'); await say(OWNER, video('E2')); await say(OWNER, video('E3')); await tap(OWNER, 'a:se:1:1');
  assert.match(texts(), /1-fasl: 2 ta qism saqlandi \(2–3\)/);
  // Yuklash oʻrtasida boshqa faslga oʻtish: kelganlari joyida qoladi
  await say(OWNER, video('E4')); await tap(OWNER, 'a:ser:1'); btn('1-fasl (4 qism)'); await tap(OWNER, btn('2-fasl (1 qism)'));
  await say(OWNER, video('F2')); await tap(OWNER, 'a:sadd:1'); assert.match(texts(), /3-fasl/);
  // Raqam yozib tanlash
  await tap(OWNER, 'a:ser:1'); await say(OWNER, 'salom'); assert.match(texts(), /raqamini yozing/);
  await say(OWNER, '5'); assert.match(texts(), /5-fasl/);
  await say(OWNER, video('G1')); await tap(OWNER, 'a:epdone');
  assert.deepEqual(await eps(), ['1.1E1', '1.2E2', '1.3E3', '1.4E4', '2.1F1', '2.2F2', '5.1G1']);
  clean();
});

test('birdaniga tashlangan qismlar: kechikkanlari kutiladi, tartibi buzilmaydi, oʻzi joylanadi; faslni oʻchirish', async () => {
  const eps = async (w = '') => (await db.all(`SELECT season, number, file_id FROM episodes ${w} ORDER BY season, number`)).map((r) => `${r.season}.${r.number}${r.file_id}`);
  const at = (n, date) => { calls.length = 0; return onMessage({ message_id: 90000 + n, date, chat: { id: OWNER, type: 'private' }, from: { id: OWNER, first_name: 'A' }, video: { file_id: `V${n}` } }); };
  const want = (k) => Array.from({ length: k }, (_, i) => `1.${i + 1}V${i + 1}`);
  const settle = async () => { while (queue.some((q) => q.name === 'epSettle')) { const i = queue.findIndex((q) => q.name === 'epSettle'); const [q] = queue.splice(i, 1); await settleRun(q.input); } };
  await addFilm('Serial', 'serial', 'X'); await tap(OWNER, 'a:epdone'); await db.run('DELETE FROM episodes'); queue.length = 0;
  // Yarmi keldi, Tugatish bosildi, qolgan yarmi (aralash) kutish paytida yetib keldi
  await tap(OWNER, 'a:ser:1'); await tap(OWNER, 'a:se:1:1');
  for (let i = 1; i <= 20; i += 2) await at(i, 100);
  assert.deepEqual(await eps(), [], 'kelishi bilan joylanmaydi'); assert.equal(queue.filter((q) => q.name === 'epSettle').length, 1);
  let late = [20, 18, 16, 14, 12, 10, 8, 6, 4, 2];
  world.onSleep = async () => { const c = calls.slice(); for (const n of late.splice(0, 4)) await at(n, 100); calls.unshift(...c); };
  await tap(OWNER, 'a:epdone'); world.onSleep = null;
  assert.deepEqual(await eps(), want(20)); assert.equal((await db.get('SELECT count(*) AS n FROM inbox')).n, 0); assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1);
  // Tugatishdan ham keyin yetib kelgani (oldin yuborilgan): yangi media deb olinmaydi
  await at(21, 1); assert.doesNotMatch(texts(), /Nomini yozing/); await settle(); assert.deepEqual(await eps(), want(21)); assert.match(texts(), /Kechikib kelganlari ham/);
  await at(500, 9e9); assert.match(texts(), /Nomini yozing/); await tap(OWNER, 'a:cancel'); queue.length = 0;
  // Tugatish bosilmasa ham joylanadi, 10 daqiqadan keyin yakunlanadi
  await tap(OWNER, 'a:sadd:1'); for (const n of [32, 31, 33]) await at(n, 9e9); await settle();
  assert.deepEqual(await eps('WHERE season = 2'), ['2.1V31', '2.2V32', '2.3V33']); assert.equal((await db.get('SELECT step FROM sessions WHERE user_id = :u', { ':u': OWNER })).step, 'add_ep');
  await at(34, 9e9); await settle(); assert.equal((await eps('WHERE season = 2')).at(-1), '2.4V34'); assert.ok(of('deleteMessage').length, 'eski holat xabari oʻchadi');
  await watchdog(); assert.ok(await db.get('SELECT 1 FROM sessions WHERE user_id = :u', { ':u': OWNER }));
  await db.run('UPDATE sessions SET updated_at = 0'); await watchdog(); assert.match(texts(), /yuklashni oʻzim tugatdim/); assert.equal(await db.get('SELECT 1 FROM sessions WHERE user_id = :u', { ':u': OWNER }), null);
  // Faslni oʻchirish: avval soʻraladi, boshqa faslga tegmaydi
  await tap(USER, 'a:sdx:1:2'); assert.equal((await eps()).length, 25);
  await tap(OWNER, 'a:m:1'); await tap(OWNER, btn('Fasl va qismlar')); await tap(OWNER, btn('Fasl oʻchirish')); btn('1-fasl (21 qism)'); await tap(OWNER, btn('2-fasl (4 qism)')); assert.match(texts(), /4 ta qismi oʻchirilsinmi/); assert.equal((await eps()).length, 25);
  await tap(OWNER, btn('Ha, oʻchirish')); assert.match(texts(), /2-fasl oʻchirildi/); assert.deepEqual(await eps(), want(21));
  assert.match((await db.get("SELECT detail FROM admin_log WHERE action = 'Faslni oʻchirdi'")).detail, /Serial: 2-fasl/);
  await tap(OWNER, 'a:sdx:1:2'); assert.match(of('answerCallbackQuery')[0].text, /allaqachon/);
  // “1-fasl” deb yozilsa, 1-qism emas, butun fasl soʻraladi
  await tap(OWNER, 'a:epdel:1'); await say(OWNER, '1-fasl'); assert.match(texts(), /yagona fasli/); assert.equal((await eps()).length, 21);
  clean();
});

test('himoya: video uzatilmaydi va saqlanmaydi, admin oʻchirib-yoqadi', async () => {
  await addFilm('Tungi reys'); await addFilm('Serial', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].protect_content, true, 'boshidan yoqilgan');
  await tap(USER, 'e:1'); assert.equal(of('sendVideo')[0].protect_content, true);
  await tap(USER, 'a:prot:0'); await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].protect_content, true, 'begona odam oʻchira olmaydi');
  // zaxira kanaldagi nusxa ham himoyalangan holda ketadi
  await db.run("INSERT INTO settings (key, value) VALUES ('storage', '{\"id\":-9,\"title\":\"A\"}')"); await db.run('UPDATE titles SET storage_msg_id = 5 WHERE id = 1');
  world.fail = (m) => (m === 'sendVideo' ? new BotApiError(400, 'Bad Request: wrong file identifier') : null);
  await tap(USER, 't:1'); assert.equal(of('copyMessage')[0].protect_content, true);
  world.fail = null;
  await tap(OWNER, 'a:set'); await tap(OWNER, btn('ruxsat berish')); assert.match(texts(), /Himoya oʻchiq/);
  await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].protect_content, undefined);
  await tap(OWNER, 'a:prot:1'); assert.match(texts(), /Himoya yoqilgan/);
  clean();
});

test('kanal posti matnidan fasl, qism va nomni aniqlash', () => {
  const p = (t) => { const r = parseEpisode(t); return `${r.season}/${r.num}`; };
  for (const [t, want] of [
    ['Pingvin 2-fasl 5-qism', '2/5'], ['Pingvin\nFasl: 2\nQism: 5', '2/5'], ['Pingvin fasl 2 qism 5', '2/5'], ['5-qism 2-fasl', '2/5'], ['Пингвин 2 фасл 5 қисм', '2/5'],
    ['Pingvin S02E05 1080p', '2/5'], ['Pingvin_s1e12.mkv', '1/12'], ['Сезон 3 Серия 14', '3/14'], ['3 сезон 14 серия', '3/14'], ['1-fasl | Qism 7', '1/7'], ['12-qism', 'null/12'],
    ['Pingvin 1x05', '1/5'], ['640x360 5-qism', 'null/5'], ['1-fasl 5-6-qism', '1/5'], ['Treyler 1080p', 'null/null'], ['Pingvin 2024 1-mavsum 3-qismi', '1/3'],
  ]) assert.equal(p(t), want, t);
  const m = matchName;
  for (const t of ['🎬 Pingvin 2-fasl 5-qism', 'Serial: Pingvin | uzbek tilida', 'ПИНГВИН 1-фасл', '#pingvin 5qism', 'Pingvin seriali', 'Pingvin.S01E02.1080p.mkv', 'Yangi serial Pingvin (2024)', 'Pingvin - 5-qism']) assert.equal(m(t, 'Pingvin'), '', t);
  assert.equal(m('Naruto Shippuden 5-qism', 'Naruto'), 'shippuden'); assert.equal(m('Boruto: Naruto Next', 'Naruto'), 'next'); assert.equal(m('Qora Pingvin 1-fasl', 'Pingvin'), 'qora');
  assert.equal(m('Pingvin 2 1-fasl 3-qism', 'Pingvin'), '2'); assert.equal(m('Pingvin 2 1-fasl 3-qism', 'Pingvin 2'), ''); assert.equal(m('Pingvinlar oroli', 'Pingvin'), null);
  assert.equal(m("O'gay ona 3-qism", 'Oʻgay ona'), '');
  assert.deepEqual(parseNames('1. Pingvin\n• Goblin = Гоблин\n\npingvin\n1917'), [['Pingvin'], ['Goblin', 'Гоблин'], ['1917']]);
});

const runQueue = async () => { calls.length = 0; while (queue.length) { const t = queue.shift(); if (t.name === 'scan') await scanTask(t.input); if (t.name === 'importRun') await importTask(t.input); if (t.name === 'nameList') await nameTask(t.input); if (t.name === 'aiRun') await aiTask(t.input); if (t.name === 'brand') await brandTask(t.input); } };
const SRC = -1001234;
const srcPost = (id, caption, extra = {}) => { world.posts[`${SRC}/${id}`] = { caption, video: { file_id: `V${id}`, width: 1920, height: 1080, file_size: 1000, ...extra } }; };

test('kanaldan yuklash: aralash postlar, takror va past sifat, hisobot, saqlash, bekor qilish', async () => {
  world.chats[SRC] = { id: SRC, type: 'channel', title: 'Manba' };
  srcPost(3, 'Pingvin 1-fasl 2-qism', { width: 640, height: 360 });
  srcPost(4, 'Goblin 1-fasl 1-qism\nJanri: fantastika');
  srcPost(5, 'Pingvin 2-fasl 1-qism');
  srcPost(7, 'Pingvin 1-fasl 1-qism', { width: 854, height: 480 });
  world.posts[`${SRC}/8`] = { text: 'Reklama' };
  srcPost(9, 'Pingvin 1-fasl 2-qism', { cover: [{ file_id: 'C9' }] });
  srcPost(10, 'Pingvin 1-fasl 2-qism', { file_size: 500 });
  srcPost(25, 'Pingvin 1-fasl 4-qism');
  srcPost(26, 'Pingvin 1-fasl 4-qism rus tilida', { file_size: 9000 });
  srcPost(30, 'Naruto Shippuden 1-fasl 1-qism'); srcPost(31, 'Naruto 1-fasl 1-qism'); srcPost(32, 'Pingvin treyler');
  await addFilm('Goblin', 'serial', 'OLD'); await tap(OWNER, 'a:epdone');

  await tap(USER, 'a:im'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  await tap(OWNER, 'a:im'); await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/c/1234/45');
  assert.match(texts(), /45 ta post/);
  world.fail = (mth, p) => (mth === 'forwardMessage' && p.message_id === 25 && !world.hit ? (world.hit = 1, new BotApiError(429, 'Too Many Requests', { retry_after: 3 })) : null);
  await runQueue(); world.fail = null;
  assert.match(texts(), /11<\/b> ta video topildi/, '429 dan keyin ham hech narsa tushib qolmaydi');
  assert.equal(of('deleteMessages').flatMap((p) => p.message_ids).length, 12, 'uzatilgan postlar tozalanadi');

  await tap(OWNER, 'a:imn'); await say(OWNER, 'Pingvin\nGoblin\nNaruto\nYoʻq serial'); await runQueue();
  const rep = texts();
  assert.match(rep, /1\. Pingvin<\/b>\n1-fasl: 1–2, 4 <i>\(yoʻq: 3\)<\/i>\n2-fasl: 1\n♻️ 3 ta takror tashlandi, ⚠️ 1 tasi past sifat, 1 ta raqamsiz/);
  assert.match(rep, /2\. Goblin<\/b> \(botda bor\)\n1-fasl: 1\n1 tasi botda bor/);
  assert.match(rep, /3\. Naruto[\s\S]*❓ 1 ta shubhali \(yonida: shippuden\)/); assert.match(rep, /Topilmadi \(1 ta\)<\/b>\nYoʻq serial/);
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1, 'tasdiqlanmaguncha hech narsa saqlanmaydi');
  const save = btn('Saqlash: 2 serial, 5 qism');
  await tap(OWNER, 'a:imd:1:0'); assert.match(texts(), /<a href="https:\/\/t\.me\/c\/1234\/9">2<\/a>/); assert.match(texts(), />1<\/a>⚠️/);
  await tap(OWNER, save); assert.match(texts(), /Sifati qaysi\?[\s\S]*Pingvin<\/b>: 1080p/); assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1, 'sifat tanlanmaguncha saqlanmaydi');
  await tap(OWNER, btn('Telegram koʻrsatgani')); await tap(OWNER, 'a:imz:1:1080'); assert.match(of('answerCallbackQuery')[0].text, /eskirgan/); await runQueue();
  assert.match(texts(), /Saqlandi:<\/b> 2 ta serial, 5 ta qism/);
  const eps = async (n) => (await db.all('SELECT e.season, e.number, e.file_id FROM episodes e JOIN titles t ON t.id = e.title_id WHERE t.name = :n ORDER BY e.season, e.number', { ':n': n })).map((e) => `${e.season}.${e.number}${e.file_id}`);
  assert.deepEqual(await eps('Pingvin'), ['1.1V7', '1.2V9', '1.4V25', '2.1V5'], 'eng yaxshi nusxa, oʻzbekchasi');
  assert.deepEqual(await eps('Goblin'), ['1.1OLD']); assert.deepEqual(await eps('Naruto'), ['1.1V31']);
  assert.equal((await db.get("SELECT poster FROM titles WHERE name = 'Pingvin'")).poster, 'C9');

  // file_id ishlamasa, asl postdan nusxa ketadi
  const ep = await db.get("SELECT id FROM episodes WHERE file_id = 'V9'");
  world.fail = (mth) => (mth === 'sendVideo' ? new BotApiError(400, 'Bad Request: wrong file identifier') : null);
  await tap(USER, `e:${ep.id}`); assert.deepEqual([of('copyMessage')[0].from_chat_id, of('copyMessage')[0].message_id], [SRC, 9]);
  world.fail = null;

  // Yangi post oʻzi qoʻshiladi, boshqa kanal va notanish nom eʼtiborsiz
  const post = (chat, id, caption) => { calls.length = 0; return onChannelPost({ message_id: id, chat: { id: chat, type: 'channel' }, caption, video: { file_id: `V${id}`, width: 1280, height: 720 } }); };
  await post(SRC, 46, 'Pingvin 2-fasl 2-qism'); assert.match(texts(), /Pingvin<\/b>: 2-fasl 2-qism kanaldan qoʻshildi/);
  await post(SRC, 47, 'Pingvin oroli 2-fasl 3-qism'); await post(-100999, 48, 'Pingvin 2-fasl 4-qism'); assert.equal(calls.length, 0);
  assert.equal((await db.get('SELECT next_id FROM src_channels')).next_id, 48);

  await tap(OWNER, 'a:im'); await tap(OWNER, btn('Oxirgi yuklashni bekor')); await tap(OWNER, btn('Ha, oʻchirish'));
  assert.deepEqual((await db.all('SELECT name FROM titles ORDER BY id')).map((t) => t.name), ['Goblin', 'Pingvin'], 'keyin qoʻshilgan qismi bor serial qoladi');
  assert.deepEqual(await eps('Pingvin'), ['2.2V46']);
  clean();
});

test('kanaldan yuklashda sifati soʻraladi: hammasiga, alohida, keyin toʻgʻrilash; yangi qism shu sifatda', async () => {
  world.chats[SRC] = { id: SRC, type: 'channel', title: 'Manba' };
  const low = { width: 1280, height: 720, file_size: 3700000000 };
  srcPost(1, 'Pingvin 1-fasl 1-qism', low); srcPost(2, 'Pingvin 2-fasl 1-qism', low); srcPost(3, 'Goblin 1-fasl 1-qism', low); srcPost(4, 'Eskicha 1-fasl 1-qism', { width: 1440, height: 1080 });
  await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/c/1234/4'); await runQueue();
  await tap(OWNER, 'a:imn'); await say(OWNER, 'Pingvin\nGoblin\nEskicha'); await runQueue(); await tap(OWNER, btn('Saqlash: 3 serial'));
  assert.match(texts(), /Pingvin<\/b>: 720p, qismi oʻrtacha 3,7 GB/); assert.match(texts(), /Eskicha<\/b>: 1080p/);
  // Alohida: Pingvin 1080, Goblin 1080 → 720, Eskicha belgilanmagan
  await tap(OWNER, btn('alohida')); await tap(OWNER, btn('Pingvin')); btn('✅ 1080p · Pingvin'); await tap(OWNER, btn('Goblin')); await tap(OWNER, btn('Goblin')); btn('✅ 720p · Goblin');
  const sv = btn('Saqlash'); await tap(USER, 'a:imz:1:480'); await tap(OWNER, sv); await runQueue(); assert.match(texts(), /Saqlandi/);
  const px = async () => (await db.all('SELECT t.name, e.season, e.px FROM episodes e JOIN titles t ON t.id = e.title_id ORDER BY t.id, e.season')).map((r) => `${r.name}${r.season}:${r.px}`);
  assert.deepEqual(await px(), ['Pingvin1:1080', 'Pingvin2:1080', 'Goblin1:720', 'Eskicha1:1080']);
  await onChannelPost({ message_id: 9, chat: { id: SRC, type: 'channel' }, caption: 'Pingvin 2-fasl 2-qism', video: { file_id: 'V9', ...low } });
  assert.equal((await db.get("SELECT px FROM episodes WHERE file_id = 'V9'")).px, 1080, 'yangi qism ham aytilgan sifatda');
  // Keyin toʻgʻrilash: bitta fasl yoki hammasi, “Sifati” yozuvi ham yangilanadi, qoʻlda yozilganiga tegilmaydi
  await db.run("UPDATE titles SET quality = '1080p', qauto = 1"); await tap(OWNER, 'a:qm:1'); await tap(OWNER, btn('Hamma faslining')); assert.match(texts(), /hamma fasllari[\s\S]*Hozir 1080p/); await press(OWNER, 'a:ql:2');
  assert.deepEqual((await px()).slice(0, 3), ['Pingvin1:720', 'Pingvin2:720', 'Pingvin2:720']); assert.equal((await db.get('SELECT quality FROM titles WHERE id = 1')).quality, '720p');
  await tap(OWNER, 'a:qm:1:2'); await tap(OWNER, btn('notoʻgʻri yozilgan')); await press(OWNER, 'a:ql:3'); assert.deepEqual((await px()).slice(0, 3), ['Pingvin1:720', 'Pingvin2:1080', 'Pingvin2:1080']);
  await db.run("UPDATE titles SET quality = 'WEB-DL', qauto = 0 WHERE id = 2"); await tap(OWNER, 'a:qm:2'); await tap(OWNER, btn('notoʻgʻri yozilgan')); await press(OWNER, 'a:ql:3'); assert.match(texts(), /unga tegilmadi/);
  assert.equal((await db.get('SELECT quality FROM titles WHERE id = 2')).quality, 'WEB-DL');
  await tap(OWNER, 'a:imz:1:1080'); assert.match(of('answerCallbackQuery')[0].text, /eskirgan/);
  clean();
});

test('kanaldan yuklash: shubhalilarni olish, borini almashtirish, himoyalangan kanal, 50 ta nom', async () => {
  world.chats['@manba'] = { id: SRC, type: 'channel', title: 'Manba', username: 'manba' };
  const names = Array.from({ length: 50 }, (_, i) => `Serial${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`);
  names.forEach((n, i) => { srcPost(2 * i + 1, `${n} 1-fasl 1-qism`); srcPost(2 * i + 2, `${n} 1-fasl 2-qism`); });
  srcPost(101, 'Naruto Shippuden 1-fasl 1-qism'); srcPost(102, 'Naruto kundaligi 1-fasl 2-qism');
  await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/manba/1 https://t.me/manba/102'); await runQueue();
  await tap(OWNER, 'a:imn'); await say(OWNER, names.join('\n')); await runQueue();
  await tap(OWNER, btn('Saqlash: 50 serial, 100 qism')); await tap(OWNER, btn('Telegram koʻrsatgani')); await runQueue();
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 50); assert.equal((await db.get('SELECT count(*) AS n FROM episodes')).n, 100);

  await tap(OWNER, 'a:imn'); await say(OWNER, `Naruto\nNaruto Shippuden\n${names[0]}`); await runQueue();
  await tap(OWNER, btn('Shubhalilarni ham')); await runQueue();
  assert.match(texts(), /1\. Naruto<\/b>\n1-fasl: 2/, 'roʻyxatdagi uzunroq nomning posti aralashmaydi');
  await tap(OWNER, btn('Botda borlarini ham')); await runQueue();
  btn('Saqlash: 3 serial, 4 qism'); await tap(OWNER, btn('Bekor qilish'));
  assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 50);

  // Boʻlimlarga ajratish: bosib va roʻyxat bilan
  await tap(OWNER, 'a:bm'); await tap(OWNER, btn('Animelar')); await tap(OWNER, btn('Serialaa')); btn('Serialab');
  await say(OWNER, 'Serialab\nSerialac\nBunaqasi yoʻq'); assert.match(texts(), /2 ta media <b>Animelar<\/b>[\s\S]*Topilmadi: Bunaqasi yoʻq/);
  assert.equal((await db.get("SELECT count(*) AS n FROM titles WHERE type = 'anime'")).n, 3);

  world.fail = (mth) => (mth === 'forwardMessage' ? new BotApiError(400, "Bad Request: message can't be forwarded") : null);
  await db.run('DELETE FROM src_posts'); await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/manba/1 https://t.me/manba/5'); await runQueue();
  assert.match(texts(), /Kontentni saqlashni taqiqlash/);
  clean();
});

test('kanaldagi nomlar roʻyxati: matndan nom ajratish, belgilash, hisobot', async () => {
  for (const [cap, want] of [
    ['🎬 Pingvin 2-fasl 5-qism', 'Pingvin'], ['5-qism Pingvin', 'Pingvin'], ['Pingvin | 1-fasl 3-qism | Oʻzbek tilida', 'Pingvin'], ['Nomi: Pingvin\nJanri: drama\nFasl: 1\nQism: 2', 'Pingvin'],
    ['Pingvin seriali oʻzbek tilida 1-fasl 5-qism', 'Pingvin'], ['Eski mahalla\n1-fasl 5-qism\nJanri: drama\n@kanal', 'Eski mahalla'], ['Naruto Shippuden 1-fasl 5-6-qism', 'Naruto Shippuden'],
    ['Pingvin 2 1-fasl 5-qism', 'Pingvin 2'], ['The.Penguin.S01E02.1080p.mkv', 'The Penguin'], ['Пингвин 3 сезон 4 серия', 'Пингвин'], ["#O'gay_ona 12-qism", "O'gay ona"], ['Boruto: Naruto Next Generations 5-qism', 'Boruto: Naruto Next Generations'],
    ['1-fasl 5-qism', ''], ['Yangi hayot 5-qism', 'Yangi hayot'], ['Yangi hayot seriali 5-qism', 'Yangi hayot'], ['Yangi serial “Goblin” 5-qism 1080p', 'Goblin'], ['https://t.me/kanal', ''],
  ]) assert.equal(guessName(cap), want, cap);

  world.chats[SRC] = { id: SRC, type: 'channel', title: 'Manba' };
  for (let i = 1; i <= 320; i++) srcPost(i, `Qissa${String.fromCharCode(97 + (i % 20))} 1-fasl ${Math.ceil(i / 20)}-qism`);
  srcPost(321, 'PINGVIN 1-fasl 1-qism'); srcPost(322, 'Pingvin 1-fasl 2-qism'); srcPost(323, 'Pingvin 1-fasl 2-qism'); srcPost(324, 'Tungi reys kinosi');
  await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/c/1234/324'); await runQueue(); btn('Seriallar roʻyxati');
  await tap(OWNER, 'a:iml'); await runQueue();
  assert.match(texts(), /Kanaldagi seriallar: 21 ta[\s\S]*1 ta videoda/); btn('▫️ Qissaa: 16'); btn('1 / 2');
  await tap(OWNER, btn('➡️')); const pin = btn('PINGVIN: 2'); await tap(OWNER, pin); btn('✅ PINGVIN: 2');
  await tap(OWNER, btn('Hisobot olish (1 ta)')); await runQueue();
  assert.match(texts(), /1\. PINGVIN<\/b>\n1-fasl: 1–2\n♻️ 1 ta takror/); await tap(OWNER, btn('Saqlash: 1 serial, 2 qism')); await tap(OWNER, btn('1080p')); await runQueue();
  await tap(OWNER, 'a:iml'); await runQueue(); await tap(OWNER, 'a:imo:2'); btn('▫️ PINGVIN: 2 🟢');
  await tap(OWNER, btn('Hammasini belgilash')); await tap(OWNER, btn('Hisobot olish (21 ta)')); await runQueue(); btn('Saqlash: 20 serial, 320 qism');
  await tap(USER, 'a:img'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  clean();
});

test('kanalni koʻrish: Telegram kuttirsa xabar chiqadi, buzuq post jarayonni toʻxtatib qoʻymaydi', async () => {
  world.chats[SRC] = { id: SRC, type: 'channel', title: 'Manba' };
  for (let i = 1; i <= 60; i++) srcPost(i, `Pingvin ${i}-qism`);
  await tap(OWNER, 'a:imc'); await say(OWNER, 'https://t.me/c/1234/60');
  let hit = 0;
  world.fail = (m, p) => {
    if (m === 'forwardMessage' && p.message_id === 30 && !hit++) return new BotApiError(429, 'Too Many Requests', { retry_after: 400 });
    if (m === 'forwardMessage' && p.message_id === 45) return new BotApiError(500, 'Internal Server Error');
    return null;
  };
  await runQueue(); world.fail = null;
  assert.ok(of('editMessageText').some((p) => /29 \/ 60[\s\S]*Taxminan 7 daqiqadan keyin oʻzi davom etadi/.test(p.text)));
  assert.match(texts(), /59<\/b> ta video topildi/);
  clean();
});

test('AI: asl nom, tavsif, takliflarni tekshirish va saqlash', async () => {
  for (const n of ['Iblislar qotili', 'Kalmar oʻyini', 'Pingvin', 'Nomaʼlum serial']) { await addFilm(n, 'serial', `F${n}`); await tap(OWNER, 'a:epdone'); }
  await db.run("UPDATE titles SET country = 'Koreya' WHERE id = 2");
  const known = { 'Iblislar qotili': ['Demon Slayer', 2019, 'Japan', 'anime', 95], 'Kalmar oʻyini': ['Squid Game', 2021, 'South Korea', 'cartoon', 100] };
  const asked = [];
  world.ai = (model, { messages }) => {
    const user = messages[1].content; asked.push(model);
    if (/gemma/.test(model)) return { choices: [{ message: { content: `"O'smir yigit oilasini yo'qotgach, <iblislar> bilan kurashga otlanadi. ${/Pingvin/.test(user) ? 'Gotham shahrida.' : 'U singlisini qutqarmoqchi.'}"` } }] };
    const list = user.split('\n').map((l, i) => [i + 1, l.replace(/^\d+\. /, '').split(' | ')[0]]);
    if (/llama/.test(model)) return { response: list.map(([n, name]) => { const k = known[name]; return { n, original: k?.[0] || '', year: k?.[1] ?? null, country: k?.[2] || '', kind: k?.[3] || '', sure: k?.[4] || 0 }; }) };
    return { choices: [{ message: { content: `Mana:\n${JSON.stringify(list.map(([n, name]) => ({ n, original: name === 'Pingvin' ? 'The Penguin' : '', year: 2024, country: 'United States', kind: 'serial', sure: 90 })))}` } }] };
  };
  world.http = (url) => { if (/tvmaze/.test(url)) return { ok: true, json: async () => [] }; const q = decodeURIComponent(url); const title = ['Demon Slayer', 'Squid Game', 'The Penguin'].find((x) => q.includes(x));
    return { ok: true, json: async () => ({ query: { pages: { 1: { index: 2, title: `${title} (TV series)`, extract: `${title} is a television series.`, fullurl: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}` }, 2: { index: 1, title: `List of ${title} episodes`, extract: 'series' } } } }) }; };
  await tap(OWNER, 'a:ai'); await tap(OWNER, btn('Boshlash: 4 ta serial')); await runQueue();
  const list = texts();
  assert.match(list, /AI takliflari: 4 ta<\/b>, animelar: 1/); assert.match(list, /✅ <b>\d\. Iblislar qotili<\/b> → 🌸 Anime\n<i>Demon Slayer, 2019<\/i>\nOʻsmir yigit oilasini yoʻqotgach, &lt;iblislar&gt;/);
  assert.match(list, /⚠️ <b>\d\. Pingvin<\/b> → 📺 Serial\n<i>The Penguin, 2024/, 'ikkinchi model javobi tekshiruvga chiqadi'); assert.match(list, /asl nomi topilmadi/); assert.match(list, /Kalmar oʻyini<\/b> → 📺 Serial/);
  assert.equal((await db.get('SELECT count(*) AS n FROM titles WHERE descr IS NOT NULL')).n, 0, 'tasdiqsiz hech narsa oʻzgarmaydi');
  await tap(OWNER, 'a:aii:3:1'); await tap(OWNER, btn('Toʻgʻri, saqlansin')); assert.match(texts(), /✅ Saqlanadi/);
  await tap(OWNER, btn('Asl nomi yoki IMDb')); await say(OWNER, 'Squid Game 2021'); await runQueue(); assert.match(texts(), /Asl nomi: <b>Squid Game<\/b> \(2021\)/);
  await tap(OWNER, 'a:aii:4:1'); await tap(OWNER, btn('Tavsifni oʻzim')); await say(OWNER, 'Oʻzim yozdim'); assert.match(texts(), /Oʻzim yozdim[\s\S]*✅ Saqlanadi/);
  await tap(OWNER, 'a:ail:1'); await tap(OWNER, btn('Multfilmlarni ham')); assert.match(texts(), /Kalmar oʻyini<\/b> → 🧸 Multfilm/); await tap(OWNER, btn('Multfilmlar ham ajratiladi'));
  await tap(OWNER, btn('Hammasini saqlash (4 ta)')); assert.match(texts(), /4 ta tavsif, 1 ta serial/);
  assert.deepEqual((await db.all('SELECT type, country, year FROM titles ORDER BY id')).map((r) => `${r.type}|${r.country}|${r.year}`), ['anime|Yaponiya|2019', 'serial|Koreya|2021', 'serial|null|2021', 'serial|null|null']);
  await tap(USER, 't:1'); assert.match(texts(), /<i>Oʻsmir yigit/);
  await tap(OWNER, 'a:dsc:1'); await say(OWNER, '-'); assert.equal((await db.get('SELECT descr FROM titles WHERE id = 1')).descr, null);
  await tap(USER, 'a:ai'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);

  // Kunlik limit: ertaga davom etadi. Xato boʻlaversa, navbat aylanib qolmaydi
  await addFilm('Yangi serial X', 'serial', 'X1'); await tap(OWNER, 'a:epdone');
  world.ai = () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); };
  await tap(OWNER, 'a:aig'); await runQueue(); assert.match(texts(), /bepul limiti tugadi/);
  await setSetting('ai_pause', null); await db.run('UPDATE ai_items SET updated_at = 1');
  world.ai = () => { throw new Error('boshqa xato'); }; const err = console.error; console.error = () => {};
  await watchdog(); await runQueue(); console.error = err;
  assert.equal((await db.get('SELECT status FROM ai_items WHERE title_id = 5')).status, 'ready'); assert.match(texts(), /asl nomi topilmadi/);
  clean();
});

test('AI: IMDb havolasi, kino, roʻyxat bilan asl nomlar, boʻsh javobda ikkinchi model', async () => {
  for (const n of ['Taxt', 'Qora oyna', 'Bilmadim']) { await addFilm(n, 'serial', `F${n}`); await tap(OWNER, 'a:epdone'); }
  await addFilm('Boshlanish', 'kino', 'K1');
  const urls = []; const models = [];
  const show = (name, premiered, x = {}) => ({ name, premiered, type: 'Scripted', language: 'English', genres: ['Drama', 'Fantasy', 'Xyz'], network: { country: { name: 'United States' } }, url: 'https://www.tvmaze.com/shows/1', summary: `<p><b>${name}</b> plot &amp; more.</p>`, ...x });
  world.http = (url) => { urls.push(url); const u = decodeURIComponent(url); const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (u.includes('lookup/shows?imdb=tt0944947')) return ok(show('Game of Thrones', '2011-04-17'));
    if (u.includes('search/shows?q=Black Mirror')) return ok([{ show: show('Black Mirror: Labyrinth', '1999-01-01') }, { show: show('Black Mirror', '2011-12-04', { network: null, webChannel: { country: null }, genres: ['Science-Fiction'] }) }]);
    if (u.includes('P345=tt1375666')) return ok({ query: { search: [{ title: 'Q25188' }] } });
    if (u.includes('wbgetentities')) return ok({ entities: { Q25188: { sitelinks: { enwiki: { title: 'Inception' } } } } });
    if (u.includes('titles=Inception')) return ok({ query: { pages: { 9: { title: 'Inception', extract: 'Inception is a 2010 film about dreams.', fullurl: 'https://en.wikipedia.org/wiki/Inception' } } } });
    if (/lookup\/shows/.test(u)) return { ok: false, status: 404 };
    return ok({}); };
  world.ai = (model) => { models.push(model); return /llama/.test(model) ? { response: '[]' } : /gemma/.test(model) ? { choices: [{ message: { content: null } }] } : { choices: [{ message: { content: 'Qahramonlar katta sirni ochishga urinadi va xavfga duch keladi.' } }] }; };
  await tap(OWNER, 'a:aig'); await runQueue(); assert.match(texts(), /4 ta<\/b>|3 ta<\/b>/);
  await tap(OWNER, btn('roʻyxat qilib yozish (3)')); assert.match(texts(), /<pre>Bilmadim = \nQora oyna = \nTaxt = <\/pre>/);
  await say(OWNER, 'Bilmadim = \nQora oyna = Black Mirror 2011\nTaxt = https://www.imdb.com/title/tt0944947/?ref_=fn_1\nBoshqa = X'); assert.match(texts(), /2 tasi toʻldirilmoqda[\s\S]*Roʻyxatda yoʻq: Boshqa/);
  await runQueue();
  assert.match(texts(), /✅ <b>\d\. Qora oyna<\/b> → 📺 Serial\n<i>Black Mirror, 2011/); assert.match(texts(), /Taxt<\/b> → 📺 Serial\n<i>Game of Thrones, 2011/);
  assert.ok(models.some((m) => /gpt-oss/.test(m)));
  // Kino: Boshqarishdan, IMDb raqami Vikidata orqali topiladi
  await tap(OWNER, 'a:m:4'); await tap(OWNER, btn('Maʼlumotlari')); await tap(OWNER, btn('Oʻzi topib')); await say(OWNER, 'https://m.imdb.com/title/tt1375666'); await runQueue();
  assert.match(texts(), /Boshlanish<\/b>\nKino\nAsl nomi: <b>Inception<\/b> \(2010\)/); assert.ok(!buttons().some((b) => /Anime/.test(b.text)));
  await tap(OWNER, 'a:ais');
  assert.deepEqual((await db.all('SELECT type, year, country, genre, descr IS NOT NULL AS d FROM titles ORDER BY id')).map((r) => Object.values(r).join('|')), ['serial|2011|AQSH|drama, fantastika|1', 'serial|2011||ilmiy fantastika|1', 'serial||||0', 'kino|2010|||1']);
  clean();
});

test('/admin buyrugʻi menyuda faqat adminlarda koʻrinadi', async () => {
  await say(USER, '/start'); assert.equal(of('setMyCommands').length, 0);
  await say(USER, '/admin'); assert.ok(!/Admin panel/.test(texts()));
  await say(OWNER, '/start'); assert.deepEqual(of('setMyCommands').map((c) => [c.scope, c.commands.map((x) => x.command)]), [[{ type: 'chat', chat_id: OWNER }, ['start', 'admin']]]);
  await tap(OWNER, 'a:ada'); await say(OWNER, String(USER)); assert.equal(of('setMyCommands')[0].scope.chat_id, USER);
  await tap(OWNER, `a:adx:${USER}`); assert.equal(of('deleteMyCommands')[0].scope.chat_id, USER);
  clean();
});

test('emojilar: har qanday emoji oddiy, premium yoki emojisizga almashadi, hamma joyda', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await say(OWNER, video('E2')); await tap(OWNER, 'a:epdone');
  // Joy boʻyicha oddiy emoji, menyu tugmasi ham tanib olinadi
  await tap(OWNER, 'a:em'); await tap(OWNER, 'a:eme:serial'); await say(OWNER, '🍿');
  await say(USER, '/start'); assert.equal(homeMsg().reply_markup.inline_keyboard[1][1].text, '🍿 Seriallar (1)');
  await say(USER, '🍿 Seriallar (1)'); assert.match(texts(), /🍿 <b>Seriallar roʻyxati<\/b>/);
  await say(USER, '@Seriallar'); assert.match(texts(), /hali botda yoʻq/);
  // Belgi boʻyicha premium: matnda teg, tugmada icon
  await tap(OWNER, 'a:emg:u'); await tap(OWNER, btn('Keyingi qismlar')); await say(OWNER, { text: '👉', entities: [{ type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: '77' }] });
  for (let n = 3; n <= 27; n++) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (1, 1, :n, 'video', 'f')", { ':n': n });
  await tap(USER, 'e:1'); const nav = of('sendVideo')[0].reply_markup.inline_keyboard[5][0];
  assert.deepEqual([nav.text, nav.icon_custom_emoji_id], ['21–27', '77']);
  // Birdaniga: oddiy, premium, emojisiz, notanish
  await tap(OWNER, 'a:emb'); const text = '🛠 🔧\n➕ ⭐\n✨ -\n⏩ 👉\n🦄 🐴';
  await say(OWNER, { text, entities: [{ type: 'custom_emoji', offset: text.indexOf('⭐'), length: 1, custom_emoji_id: '88' }] }); assert.match(texts(), /Botda yoʻq: 🦄/);
  await say(OWNER, '/admin');
  const panel = of('sendMessage').at(-1); const b = panel.reply_markup.inline_keyboard.flat();
  assert.match(panel.text, /^🔧 <b>Admin panel/); assert.deepEqual([b[1].text, b[1].icon_custom_emoji_id], ['Media qoʻshish', '88']); await tap(OWNER, 'a:sk'); assert.ok(buttons().some((x) => x.text === 'Emojilar'));
  await tap(USER, 'e:1'); assert.equal(of('sendVideo')[0].reply_markup.inline_keyboard[5][0].text, '21–27 👉');
  // Almashtirilgan emojilar zanjir boʻlib ketmaydi, nusxalanadigan matnga tegilmaydi
  await tap(OWNER, 'a:eme:salom'); await say(OWNER, '✅'); await tap(OWNER, 'a:emb'); await say(OWNER, '✅ 👌');
  await db.run("DELETE FROM emojis WHERE slot = 'ok'"); await say(USER, '/start'); assert.match(texts(), /✅ Assalomu/);
  await tap(OWNER, 'a:eme:ok'); assert.match(texts(), /👌 <b>Tasdiq<\/b>[\s\S]*<code>✅<\/code>/);
  await tap(OWNER, 'a:emn:salom'); await say(USER, '/start'); assert.match(texts(), /<blockquote>Assalomu/);
  await tap(OWNER, 'a:eme:a-0'); await tap(OWNER, btn('Asliga')); await tap(OWNER, 'a:emr'); await tap(OWNER, btn('Ha, qaytarish'));
  await say(OWNER, '/admin'); assert.match(texts(), /🛠 <b>Admin panel/); btn('⚙️ Sozlamalar');
  clean();
});

test('emojilar: kodda ishlatilgan har bir emoji sozlamada bor', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { EMOJI_ADMIN, EMOJI_SLOTS, EMOJI_USER } = await import('../src/bot/lib/config.js');
  const root = new URL('../src/bot/', import.meta.url);
  const known = new Set([...Object.values(EMOJI_SLOTS), ...EMOJI_USER, ...EMOJI_ADMIN].map((x) => x[0].replace(/\uFE0F/g, '')));
  const skip = new Set(['🎨', '🎥', '©', '®']); // yordamchi matn va misollar
  for (const f of readdirSync(root, { recursive: true }).filter((x) => x.endsWith('.js') && !/(emoji|brandAssets)\.js$/.test(x))) {
    for (const m of readFileSync(new URL(f.replaceAll('\\\\', '/'), root), 'utf8').matchAll(/\p{Extended_Pictographic}/gu)) assert.ok(known.has(m[0]) || skip.has(m[0]), `${m[0]} (${f})`);
  }
});

test('baholash, asosiy menyu, qoʻshimcha: tasodifiy, yordam, donat, kabinet, referal', async () => {
  await addFilm('Tungi reys'); await addFilm('Serial', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  await tap(USER, 't:2'); await tap(USER, btn('Baholash')); assert.deepEqual(of('editMessageReplyMarkup')[0].reply_markup.inline_keyboard[0].map((b) => b.text), ['⭐ 1', '⭐ 2', '⭐ 3', '⭐ 4', '⭐ 5']);
  await tap(USER, 'rs:2:4'); btn('Baho: 4.0 (1)'); btn('1-fasl'); await tap(OWNER, 'rs:2:5'); btn('Baho: 4.5 (2)'); await tap(USER, 'rs:2:5'); btn('Baho: 5.0 (2)');
  await tap(USER, 'rs:2:9'); await tap(USER, 'rs:77:5'); assert.equal((await db.get('SELECT count(*) AS n FROM ratings')).n, 2);
  // Asosiy menyu: roʻyxat oʻchadi, kinoning videosi qoladi
  await tap(USER, 'home'); assert.equal(of('deleteMessage').length, 1); btn('Seriallar');
  await tap(USER, 'home', { video: { file_id: 'x' } }); assert.equal(of('deleteMessage').length, 0);

  await tap(OWNER, 'a:snt:kino'); await say(USER, '🧩 Qoʻshimcha');
  assert.match(texts(), /<b>Qoʻshimcha<\/b>/); btn('Tasodifiy serial'); assert.ok(!buttons().some((b) => /Tasodifiy kino|Donat/.test(b.text)), 'yopiq boʻlim va matnsiz donat chiqmaydi');
  await tap(USER, btn('Tasodifiy serial')); assert.match(texts(), /Nomi:<\/b> Serial/);
  await tap(USER, 'q:help'); assert.match(texts(), /avval faslni/);
  await tap(OWNER, 'a:pg:donat'); await say(OWNER, 'Karta: <misol>'); await tap(OWNER, 'a:pg:help'); await say(OWNER, 'Yangi yordam');
  await say(USER, 'Qoʻshimcha'); await tap(USER, btn('Donat')); assert.match(texts(), /Karta: &lt;misol&gt;/); await tap(USER, 'q:help'); assert.match(texts(), /Yangi yordam/);
  await tap(OWNER, 'a:pg:help'); await say(OWNER, '-'); await tap(USER, 'q:help'); assert.match(texts(), /avval faslni/);
  await tap(USER, 'a:pg:donat'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);

  // Referal: faqat yangi odam, bir marta, oʻzi emas
  const from = (id) => ({ text: `/start r${USER}`, from: { id, first_name: 'Yangi' }, chat: { id, type: 'private' } });
  await say(901, from(901)); await say(901, from(901)); await say(USER, `/start r${USER}`); await say(OWNER, `/start r${USER}`); await say(902, { text: '/start r555555', from: { id: 902, first_name: 'B' }, chat: { id: 902, type: 'private' } });
  await tap(USER, 'q:ref'); assert.match(texts(), new RegExp(`start=r${USER}[\\s\\S]*<b>1</b> kishi`));
  await tap(USER, 'q:cab'); assert.match(texts(), /Baholangan:<\/b> 1 ta\n<b>Taklif qilingan:<\/b> 1 kishi/);
  // Umumiy rasm rasmi yoʻq boʻlimda chiqadi
  await tap(OWNER, 'a:bns:umumiy'); await say(OWNER, { photo: [{ file_id: 'UM' }] }); await say(USER, 'Seriallar'); assert.equal(of('sendPhoto')[0].photo, 'UM');
  clean();
});

test('CineGo toʻplami: emoji va stikerlar yaratiladi, tugmalar oʻzgarmaydi', async () => {
  world.sets = new Set();
  await tap(USER, 'a:brg:e'); assert.equal(queue.length, 0);
  await tap(OWNER, 'a:br'); await tap(OWNER, btn('Harakatli emoji toʻplamini yaratish')); await runQueue();
  const set = of('createNewStickerSet')[0]; assert.equal(await kv.get('brand:e'), null);
  assert.equal(set.name, 'cinego_jonli_by_kinotest_bot'); assert.equal(set.sticker_type, 'custom_emoji'); assert.equal(set.stickers.length, 40);
  assert.equal(new Set(set.stickers.map((x) => x.sticker)).size, 40); assert.equal(of('uploadStickerFile').length, 40);
  assert.ok(buttons().some((b) => b.url === 'https://t.me/addemoji/cinego_jonli_by_kinotest_bot'));
  assert.ok(set.stickers.every((x) => x.format === 'animated')); assert.equal(of('uploadStickerFile')[0].sticker_format, 'animated');
  world.sets.add('cinego_emoji_by_kinotest_bot'); await tap(OWNER, 'a:br'); await tap(OWNER, btn('Eski harakatsiz')); assert.ok(!world.sets.has('cinego_emoji_by_kinotest_bot'));
  await tap(OWNER, btn('Stiker toʻplamini yaratish')); await runQueue(); assert.equal(of('createNewStickerSet')[0].stickers.length, 6);
  await tap(OWNER, 'a:brg:s'); assert.equal(queue.length, 0, 'ikkinchi marta yaratilmaydi');
  assert.equal((await db.get('SELECT count(*) AS n FROM emojis')).n, 0);
  clean();
});

test('menyu xabar tagida, eski pastki menyu olib tashlanadi, tanlanganda roʻyxat oʻchadi', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await say(OWNER, video('E2')); await tap(OWNER, 'a:epdone');
  const gone = () => of('deleteMessage').some((p) => p.message_id === 50);
  await say(77, '/start'); assert.equal(of('sendMessage').length, 1, 'yangi odamga ortiqcha xabar yoʻq');
  await say(USER, 'pingvin'); await say(USER, '/start'); assert.deepEqual(of('sendMessage')[0].reply_markup, { remove_keyboard: true }); assert.ok(!calls.some((c) => c.params?.reply_markup?.keyboard));
  await say(USER, '/start'); assert.equal(of('sendMessage').length, 1, 'faqat bir marta');
  await tap(USER, btn('Seriallar')); assert.match(texts(), /Seriallar roʻyxati/); assert.ok(gone());
  await tap(USER, btn('1')); assert.match(texts(), /Nomi:<\/b> Pingvin/); assert.ok(gone(), 'serial tanlandi: roʻyxat oʻchadi');
  await tap(USER, btn('1-fasl')); assert.equal(of('sendVideo')[0].video, 'E1'); assert.ok(!gone(), 'fasl tanlanganda karta qoladi');
  await tap(USER, btn('2'), { video: { file_id: 'E1' } }); assert.equal(of('sendVideo')[0].video, 'E2'); assert.ok(!gone(), 'avvalgi qism chatda qoladi');
  world.fail = (m) => (m === 'sendVideo' ? new BotApiError(500, 'x') : null); const err = console.error; console.error = () => {};
  await addFilm('Kino'); await tap(USER, 't:2'); console.error = err; world.fail = null; assert.ok(!gone(), 'yangisi kelmasa, eskisi oʻchmaydi');
  for (const k of ['qidiruv', 'saqla', 'kino']) { await tap(USER, `m:${k}`); assert.ok(buttons().some((b) => b.callback_data === 'home'), k); }
  await tap(OWNER, 'a:m:1'); await tap(OWNER, btn('Koʻrish')); assert.ok(!gone());
  clean();
});

test('CineGo emojilari botga qoʻyiladi: joylar va oʻxshash emojilar', async () => {
  world.sets = new Set(['cinego_jonli_by_kinotest_bot']); world.stickers = Array.from({ length: 40 }, (_, i) => ({ custom_emoji_id: String(1000 + i) }));
  await tap(OWNER, 'a:br'); await tap(OWNER, btn('Botdagi emojilarga')); assert.match(texts(), /botga qoʻyildi/);
  await say(USER, '/start'); const kb = homeMsg().reply_markup.inline_keyboard;
  assert.deepEqual([kb[1][0].icon_custom_emoji_id, kb[1][1].icon_custom_emoji_id], ['1000', '1001']); assert.match(homeMsg().text, /emoji-id="1008">👋/);
  await say(OWNER, '/admin'); assert.ok(buttons().some((b) => b.text === 'Media qoʻshish' && b.icon_custom_emoji_id === '1039') && true); await tap(OWNER, 'a:hub:k'); assert.ok(buttons().some((b) => b.text === 'Broadcast' && b.icon_custom_emoji_id === '1016'));
  clean();
});

test('CineGo toʻplami: Telegram cheklasa kutib davom etadi, yuklangani qayta yuklanmaydi', async () => {
  world.sets = new Set(); world.stickers = Array.from({ length: 40 }, (_, i) => ({ custom_emoji_id: String(1000 + i) }));
  let up = 0; world.fail = (m) => (m === 'uploadStickerFile' && ++up === 13 ? new BotApiError(429, 'Too Many Requests: retry after 293', { retry_after: 293 }) : null);
  await tap(OWNER, 'a:br'); await tap(OWNER, btn('Botdagi emojilarga'));
  await tap(OWNER, 'a:brg:e'); assert.equal(queue.length, 1, 'ikkinchi zanjir ochilmaydi');
  const delays = []; calls.length = 0; while (queue.length) { delays.push(queue[0].options.delay); await brandTask(queue.shift().input); }
  world.fail = null;
  assert.ok(delays.includes(303)); assert.equal(up, 41, '40 ta fayl + bitta rad etilgan'); assert.match(texts(), /12 \/ 40 yuklandi[\s\S]*6 daqiqadan keyin oʻzi davom etadi/);
  assert.equal(of('createNewStickerSet').length, 1); assert.match(texts(), /botga qoʻyildi/); assert.equal((await db.get("SELECT custom_id AS c FROM emojis WHERE slot = 'top'")).c, '1006');
  clean();
});

test('start xabari Qoʻshimchaga va ortga oʻchmasdan oʻzgaradi', async () => {
  const quiet = () => { for (const m of ['deleteMessage', 'sendMessage', 'sendPhoto']) assert.equal(of(m).length, 0, m); };
  // Rasmsiz start: matn almashadi
  await say(USER, '/start'); await tap(USER, btn('Qoʻshimcha')); quiet(); assert.match(of('editMessageText')[0].text, /<b>Qoʻshimcha<\/b>/);
  await tap(USER, btn('Yordam')); quiet(); await tap(USER, btn('Orqaga')); quiet(); assert.match(texts(), /<b>Qoʻshimcha<\/b>/);
  await tap(USER, btn('Asosiy menyu')); quiet(); assert.match(of('editMessageText')[0].text, /Assalomu alaykum/); btn('Seriallar');
  // Rasmli start, boʻlim rasmi bilan va usiz
  const pic = { photo: [{ file_id: 'S' }] };
  await tap(USER, 'm:qosh', pic); quiet(); assert.match(of('editMessageCaption')[0].caption, /<b>Qoʻshimcha<\/b>/);
  await tap(OWNER, 'a:bns:qosh'); await say(OWNER, { photo: [{ file_id: 'QB' }] });
  await tap(OWNER, 'a:sp'); await say(OWNER, pic);
  await tap(USER, 'm:qosh', pic); quiet(); assert.equal(of('editMessageMedia')[0].media.media, 'QB'); assert.match(of('editMessageMedia')[0].media.caption, /<b>Qoʻshimcha<\/b>/);
  await tap(USER, 'q:cab', { photo: [{ file_id: 'QB' }] }); quiet(); await tap(USER, 'fav:1', { photo: [{ file_id: 'QB' }] }); quiet();
  await tap(USER, 'home:e', { photo: [{ file_id: 'QB' }] }); quiet(); assert.equal(of('editMessageMedia')[0].media.media, 'S'); assert.match(of('editMessageMedia')[0].media.caption, /Assalomu alaykum/);
  // Boʻlim rasmi bor, start esa matnli: baribir oʻsha xabar oʻzgaradi
  await tap(USER, 'm:qosh'); quiet(); await tap(USER, 'q:ref'); quiet(); await tap(USER, 'home:e'); quiet();
  // Boshqa tugmalar avvalgidek
  await tap(USER, 'm:serial'); assert.equal(of('deleteMessage').length, 1);
  clean();
});

test('majburiy obuna: guruh, bot va ijtimoiy tarmoq havolalari', async () => {
  const { openLink, saveOrigin } = await import('../src/bot/lib/links.js');
  await addFilm('Bir'); await saveOrigin('https://bot.dev');
  const list = async () => (await db.all('SELECT kind, title, url, req FROM channels ORDER BY id')).map((r) => Object.values(r).join('|'));
  // Bot (referal havola) va ijtimoiy tarmoq
  await tap(OWNER, 'a:cha'); assert.ok(buttons().some((b) => /\?startgroup&admin=/.test(b.url)) && buttons().some((b) => /\?startchannel&admin=/.test(b.url)));
  await say(OWNER, 'https://t.me/Misol_bot?start=ref_1'); await tap(OWNER, btn('Shu nom: @Misol_bot')); assert.match(texts(), /qoʻshildi/);
  await tap(OWNER, 'a:cha'); await say(OWNER, 'instagram.com/cinego'); btn('Shu nom: Instagram'); await say(OWNER, 'Bizning Instagram');
  // Yopiq guruh: bot admin qilingach oʻzi soʻraydi. Begona odam yoki boshqa payt bot jim turadi
  world.chats['-1009'] = { id: -1009, type: 'supergroup', title: 'Guruh' };
  const admin = (id) => { calls.length = 0; return onChatMember({ chat: { id: -1009, type: 'supergroup' }, from: { id }, new_chat_member: { status: 'administrator' } }); };
  await admin(OWNER); assert.equal(calls.length, 0);
  await tap(OWNER, 'a:cha'); await admin(USER); assert.equal(calls.length, 0);
  await admin(OWNER); await tap(OWNER, btn('Darhol')); assert.ok(!of('createChatInviteLink')[0].creates_join_request);
  world.chats['@ochiq'] = { id: -1010, type: 'supergroup', title: 'Ochiq guruh', username: 'ochiq', join_by_request: true };
  await tap(OWNER, 'a:cha'); await say(OWNER, 'https://t.me/ochiq/15');
  assert.deepEqual(await list(), ['bot|@Misol_bot|https://t.me/Misol_bot?start=ref_1|0', 'link|Bizning Instagram|https://instagram.com/cinego|0', 'group|Guruh|https://t.me/+abc|0', 'group|Ochiq guruh|https://t.me/ochiq|1']);
  // Yaroqsizlari
  await tap(OWNER, 'a:cha'); await say(OWNER, 'https://t.me/+AbCd'); assert.match(texts(), /tekshirib boʻlmaydi/); await say(OWNER, 'salom'); assert.match(texts(), /Tushunmadim/); await say(OWNER, 'javascript:alert(1)'); assert.match(texts(), /Tushunmadim/); await tap(OWNER, 'a:cancel');

  await say(USER, '/start 101'); assert.match(texts(), /👥 guruhlarga qoʻshiling\n🤖 botga kirib, <b>Start<\/b> bosing\n🔗 havolani oching/); assert.doesNotMatch(texts(), /Zayavka/);
  const url = (t) => buttons().find((b) => b.text.includes(t)).url;
  const [bot, insta] = [url('🤖 @Misol_bot'), url('🔗 Bizning Instagram')]; assert.match(bot, /^https:\/\/bot\.dev\/go\/1\/777\/[0-9a-f]{20}$/);
  world.members.add('-1009:777'); await onJoinRequest({ chat: { id: -1010 }, from: { id: USER } });
  await tap(USER, 'sub'); assert.deepEqual(buttons().map((b) => b.text), ['🤖 @Misol_bot', '🔗 Bizning Instagram', '✅ Tekshirish'], 'faqat qolganlari');
  // Imzo boshqa odamniki: ochiladi, lekin hisoblanmaydi
  assert.equal(await openLink(new URL(bot).pathname.replace('/777/', '/778/')), 'https://t.me/Misol_bot?start=ref_1'); assert.equal(await openLink('/go/3/777/' + 'a'.repeat(20)), null);
  assert.equal(await openLink(new URL(bot).pathname), 'https://t.me/Misol_bot?start=ref_1'); await openLink(new URL(insta).pathname); await openLink(new URL(insta).pathname);
  await tap(USER, 'sub'); assert.equal(of('sendVideo').length, 1);
  await tap(OWNER, 'a:ch'); btn('🟢 🤖 @Misol_bot: +1'); btn('🟢 🔗 Bizning Instagram: +1'); btn('🟢 👥 Ochiq guruh: +1');
  // Zayavka qabul qilinib, keyin chiqib ketsa, yana soʻraladi
  world.members.add('-1010:777'); await tap(USER, 'sub'); world.members.delete('-1010:777'); await tap(USER, 'sub'); assert.deepEqual(buttons().map((b) => b.text), ['👥 Ochiq guruh', '✅ Tekshirish']);
  // Guruh superguruhga aylansa, yangi raqami saqlanadi
  world.fail = (m, p) => (m === 'getChatMember' && p.chat_id === -1009 && p.user_id === USER ? new BotApiError(400, 'Bad Request: group chat was upgraded', { migrate_to_chat_id: -100777 }) : null);
  await tap(USER, 'sub'); world.fail = null; assert.equal((await db.get('SELECT chat_id FROM channels WHERE id = 3')).chat_id, -100777);
  clean();
});

test('imlo xatosi va boshqa nomlar: solishtirish', async () => {
  const { fuzzy } = await import('../src/bot/lib/search.js');
  const rows = [['Kalmar oʻyini', 'Squid Game | Игра в кальмара'], ['Pul talonchiligi', 'Money Heist | La casa de papel | Бумажный дом'], ['Muhtasham yuz yil', 'Magnificent Century | Великолепный век | Muhteşem Yüzyıl'],
    ['Taxtlar oʻyini', 'Game of Thrones | Игра престолов'], ['Iblislar qotili', 'Demon Slayer | Kimetsu no Yaiba | Клинок, рассекающий демонов'], ['Titanlar hujumi', 'Attack on Titan | Shingeki no Kyojin'],
    ['Pingvin', 'The Penguin'], ['Vednesday', 'Wednesday | Уэнсдей'], ['Oʻta gʻaroyib ishlar', 'Stranger Things | Очень странные дела'], ['Qashqirlar makoni', 'Kurtlar Vadisi | Долина волков'], ['Sherlok', 'Sherlock'], ['Qora oyna', 'Black Mirror']]
    .map(([name, alt], i) => ({ id: i + 1, name, alt, views: 0 }));
  const first = (q) => fuzzy(rows, q)[0]?.name;
  for (const [q, want] of [['kalmar oyni', 'Kalmar oʻyini'], ['kalmaroyini', 'Kalmar oʻyini'], ['kolmar uyini', 'Kalmar oʻyini'], ['skuid game', 'Kalmar oʻyini'], ['sqiud gmae', 'Kalmar oʻyini'], ['игра кальмара', 'Kalmar oʻyini'],
    ['mony heist', 'Pul talonchiligi'], ['lacasa de papel', 'Pul talonchiligi'], ['pul talanchiligi 2 fasl', 'Pul talonchiligi'], ['muxtasham yuz yil', 'Muhtasham yuz yil'], ['muhtashm yuzyil uzbek tilida', 'Muhtasham yuz yil'], ['magnifisent century', 'Muhtasham yuz yil'],
    ['taxlar oyini', 'Taxtlar oʻyini'], ['game of trones', 'Taxtlar oʻyini'], ['iblislar kotili', 'Iblislar qotili'], ['demon slaer', 'Iblislar qotili'], ['kimetsu no yaeba', 'Iblislar qotili'], ['titanlar xujumi', 'Titanlar hujumi'], ['atack on titan', 'Titanlar hujumi'],
    ['pinguin', 'Pingvin'], ['wensday', 'Vednesday'], ['strenger things', 'Oʻta gʻaroyib ishlar'], ['kurtlar vadisi pusu', 'Qashqirlar makoni'], ['kashkirlar makoni', 'Qashqirlar makoni'], ['sherlook', 'Sherlok'], ['blak miror', 'Qora oyna'], ['kora oyna', 'Qora oyna']]) assert.equal(first(q), want, q);
  // Boshqa narsa taklif qilinmaydi
  for (const q of ['spartak', 'breaking bad', 'naruto', 'avatar', 'qora kuch', 'shaxzoda', 'dark', '101', 'salom', 'interstellar', 'yulduzlar jangi']) assert.equal(first(q), undefined, q);
});

test('qidiruv: asl nom, xato imlo, AI taxmini, boshqa nomlarni toʻldirish', async () => {
  for (const [n, f] of [['Kalmar oʻyini', 'A'], ['Pingvin', 'B'], ['Nomsiz', 'C']]) { await addFilm(n, 'serial', f); await tap(OWNER, 'a:epdone'); }
  await db.run("INSERT INTO ai_items (title_id, status, original, source, sure, updated_at) VALUES (1, 'done', 'Squid Game', 'https://en.wikipedia.org/wiki/Squid_Game', 100, 0)");
  // Fon vazifasi: Vikidata va AI. Taxallus boshqa medianing nomi boʻlsa olinmaydi
  const asked = [];
  world.http = async (u) => { asked.push(u); return { ok: true, status: 200, json: async () => ({ entities: { Q1: { labels: { en: { value: 'Squid Game' }, ru: { value: 'Игра в кальмара' }, uz: { value: 'Kalmar oʻyini' } }, aliases: { en: [{ value: 'Round Six' }, { value: 'Pingvin' }] }, claims: { P1476: [{ mainsnak: { datavalue: { value: { text: '오징어 게임', language: 'ko' } } } }] } } } }) }; };
  world.ai = (m, { messages }) => ({ response: /JSON array of at most 6/.test(messages[0].content) ? '["Skvid geym", "Kalmar oʻyini", "<b>x</b>"]' : /identify TV titles/.test(messages[0].content) ? '[{"n":1,"original":"","sure":0}]' : '{"ids":[]}' });
  queue.length = 0; await db.run('UPDATE titles SET real_at = 9000000000'); await watchdog(); assert.ok(queue.some((j) => j.name === 'altRun'));
  for (let i = 0; i < 4; i++) await altTask();
  assert.deepEqual((await db.all('SELECT alt FROM titles ORDER BY id')).map((r) => r.alt), ['Squid Game | Игра в кальмара | Round Six | Skvid geym | b x /b', '', '']);
  assert.match(asked[0], /titles=Squid%20Game/); queue.length = 0; await watchdog(); assert.ok(!queue.some((j) => j.name === 'altRun'), 'hammasi toʻldirilgan');

  await tap(OWNER, 'a:mi:1'); assert.match(texts(), /Boshqa nomlari:<\/b> Squid Game, Игра/); // indeks ham yangilanadi
  await say(OWNER, 'squid'); await say(USER, 'Squid Game'); assert.match(texts(), /Topildi: 1 ta[\s\S]*<b>Squid Game<\/b> bizda: Kalmar oʻyini/); btn('Kalmar oʻyini');
  await say(USER, 'игра в кальмара'); assert.match(texts(), /Topildi: 1 ta/);
  await say(USER, 'Kalmar oʻyini 2-fasl uzbek tilida'); assert.match(texts(), /Kalmar oʻyini/);
  let n = 0; const old = world.ai; world.ai = (...a) => { n++; return old(...a); };
  await say(USER, 'kolmar oyni'); assert.match(texts(), /aynan topilmadi\. Balki/); btn('Kalmar oʻyini'); assert.equal(n, 0, 'imlo xatosi uchun AI ishlatilmaydi');
  await tap(USER, btn('Bu emas')); assert.equal((await db.get('SELECT text FROM requests')).text, 'kolmar oyni');
  // AI: mazmuni boʻyicha; javob saqlanadi, roʻyxatda yoʻq raqam olinmaydi
  world.ai = () => { n++; return { response: '{"ids":[2,99]}' }; };
  await say(USER, 'soyabonli yovuz mafiya boshligʻi'); assert.match(texts(), /Balki/); btn('Pingvin'); await say(888, 'soyabonli yovuz mafiya boshligʻi'); btn('Pingvin'); assert.equal(n, 1);
  world.ai = () => { n++; return { response: '{"ids":[]}' }; };
  await say(USER, 'umuman boshqa narsa'); assert.match(texts(), /hali botda yoʻq/);
  world.ai = () => { n++; throw new Error('4006: you have used up your daily free allocation of neurons'); }; n = 0;
  await say(USER, 'yana bir narsa'); await say(USER, 'tagʻin bir narsa'); assert.equal(n, 1, 'limit tugasa AI bezovta qilinmaydi'); assert.match(texts(), /hali botda yoʻq/);
  errors.length = 0;
  // Qoʻlda yozish: avtomatik almashtirilmaydi
  await tap(OWNER, 'a:alt:2'); await say(OWNER, 'The Penguin\nPingvin\nПингвин'); assert.match(texts(), /Boshqa nomlari:<\/b> The Penguin/);
  assert.equal((await db.get('SELECT alt_by FROM titles WHERE id = 2')).alt_by, 1);
  await tap(USER, 'a:alt:2'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  // Serial tanlashda ham ishlaydi
  await say(OWNER, video('Z1')); await tap(OWNER, btn('Mavjud serialga')); await say(OWNER, 'skuid game'); btn('Kalmar oʻyini');
  clean();
});

test('avtopost: navbat, koʻrinishi, yangi media, yoqish-oʻchirish', async (t) => {
  const { initAutopost } = await import('../src/bot/lib/admin/autopost.js');
  const day = Date.UTC(2026, 11, 26, 7, 0, 0); // Toshkentda 12:00
  t.mock.timers.enable({ apis: ['Date'], now: day });
  const later = (min) => t.mock.timers.setTime(Date.now() + min * 60000);
  const run = async () => { calls.length = 0; await watchdog(); const l = queue.filter((j) => j.name === 'autopost' && j.input.id); queue.length = 0; for (const j of l) await postTask(j.input); return l; };
  const posts = () => channelPosts();
  for (const [n, f] of [['Pingvin', 'A'], ['Taxtlar', 'B'], ['Afishasiz', 'C']]) { await addFilm(n, 'serial', f); await tap(OWNER, 'a:epdone'); }
  await addFilm('Eski kino'); await db.run("UPDATE titles SET ok_at = NULL, poster = 'P' || id, descr = 'Tavsif <matni>', posted_at = CASE multi WHEN 0 THEN 0 END WHERE name <> 'Afishasiz'");
  await db.run("UPDATE titles SET poster = NULL, descr = 'x' WHERE name = 'Afishasiz'");
  await db.run("UPDATE titles SET imdb = '8.5', genre = 'kriminal, drama', lang = 'Uzb, Eng', year = '2024', quality = '1080p' WHERE id = 1");
  await db.run("INSERT INTO channels (chat_id, title, url, req, created_at) VALUES (-500, 'CineGo', 'https://t.me/+abc', 1, 0)");
  world.http = async () => ({ ok: true, status: 200, json: async () => [{ show: { name: 'Game of Thrones', premiered: '2011-04-17', rating: { average: 8.9 }, genres: ['Drama', 'Fantasy'], summary: '' } }] });
  await db.run("INSERT INTO ai_items (title_id, status, original, sure, updated_at) VALUES (2, 'done', 'Game of Thrones', 100, 0)");
  later(1); queue.length = 0; await initAutopost();
  assert.deepEqual(await db.get("SELECT value FROM settings WHERE key = 'post'"), { value: '{"id":-500,"title":"CineGo"}' });
  calls.length = 0; await postTask(queue.shift().input); assert.match(texts(), /Avtopost yoqildi/); assert.match(texts(), /Navbatda: <b>2<\/b> ta/); assert.match(texts(), /chiqmaydi: Afishasiz/); assert.equal(posts().length, 0);

  assert.equal((await run()).length, 0); later(16);
  const got = [];
  for (let i = 0; i < 2; i++) { assert.equal((await run()).length, 1); assert.equal(posts().length, 1); got.push(posts()[0]); assert.equal((await run()).length, 0, 'keyingisi oraliqdan keyin'); later(181); }
  assert.equal((await run()).length, 0, 'navbat tugadi: afishasiz va eski kino chiqmaydi');
  const by = (n) => got.find((p) => p.caption.includes(`<b>${n}</b>`));
  assert.equal(by('Pingvin').caption, '📺 <b>Pingvin</b>\n\n<b>IMDb:</b> 8.5/10\n<b>Janr:</b> Kriminal, drama\n<b>Ovoz:</b> Uzb, Eng\n<b>Fasllar soni:</b> 1 ta\n<b>Sifat:</b> 1080p\n<b>Chiqarilgan yili:</b> 2024\n\n<blockquote expandable><b>Qisqacha tavsif:</b>\nTavsif &lt;matni&gt;</blockquote>\n\n🎥 <a href="https://t.me/test_bot?start=101"><b>Tomosha qilish</b></a>\n\n📢 <a href="https://t.me/+abc">CineGo</a> - <b>Asosiy kanalimiz</b>'.replace('test_bot', by('Pingvin').caption.match(/t\.me\/(\w+)\?/)[1]));
  assert.doesNotMatch(by('Taxtlar').caption, /TVmaze|Reyting|IMDb/); assert.match(by('Taxtlar').caption, /<b>Janr:<\/b> Drama, fantastika[\s\S]*yili:<\/b> 2011/);

  // Yangi kino: tasdiqlangach navbatsiz
  await addFilm('Yangi kino', 'kino', 'N'); await db.run("UPDATE titles SET descr = 'z', poster = 'PN' WHERE name = 'Yangi kino'"); assert.equal((await run()).length, 0); later(2);
  assert.equal((await run()).length, 1); assert.match(posts()[0].caption, /🎬 <b>Yangi kino<\/b>/); assert.doesNotMatch(posts()[0].caption, /Fasllar/);
  // Takroriy vazifa ikkinchi marta chiqarmaydi
  const { id } = await db.get("SELECT id FROM titles WHERE name = 'Yangi kino'"); calls.length = 0; await postTask({ id }); assert.equal(calls.length, 0);

  // Oʻchirilganda va kechasi chiqmaydi
  await db.run('UPDATE titles SET posted_at = NULL WHERE id = 1'); await tap(OWNER, 'a:ap'); later(400);
  await tap(OWNER, 'a:apt'); assert.match(texts(), /🔕 oʻchirilgan/); assert.equal((await run()).length, 0);
  await tap(OWNER, 'a:apt'); assert.match(texts(), /🔔 yoqilgan/); t.mock.timers.setTime(Date.UTC(2026, 11, 26, 22, 0, 0)); assert.equal((await run()).length, 0, 'Toshkentda 03:00');
  t.mock.timers.setTime(Date.UTC(2026, 11, 27, 5, 0, 0));
  // Kanal xatosi: post navbatda qoladi, admin ogohlantiriladi
  world.fail = (m, p) => (m === 'forwardMessage' && p.chat_id === -500 ? new BotApiError(403, 'Forbidden: bot is not a member of the channel chat') : null);
  await run(); assert.match(texts(), /Kanalga post chiqmadi/); assert.equal((await db.get('SELECT posted_at FROM titles WHERE id = 1')).posted_at, null); world.fail = null; errors.length = 0;
  // Qoʻlda: namuna, hozir chiqarish, ovoz, oraliq
  await tap(OWNER, 'a:apl'); await say(OWNER, 'Oʻzbek tilida'); assert.match(JSON.stringify(calls), /Ovoz: Oʻzbek tilida/);
  await tap(OWNER, 'a:apm'); await say(OWNER, 'nima'); assert.match(texts(), /Faqat ochiq/); await say(OWNER, '@cinegouz'); btn('Asosiy kanal: @cinegouz');
  await tap(OWNER, 'a:apg'); assert.match(texts(), /3–6 soat/);
  await tap(OWNER, 'a:apv:0'); assert.equal(of('sendPhoto')[0].chat_id, OWNER); queue.length = 0; await tap(OWNER, btn('Shuni hozir')); calls.length = 0; await postTask(queue.shift().input); assert.equal(posts().length, 1); assert.match(posts()[0].caption, /📢 @cinegouz - <b>Asosiy kanalimiz<\/b>$/);
  await tap(USER, 'a:apt'); assert.equal((await db.get("SELECT json_extract(value, '$.on') AS o FROM settings WHERE key = 'autopost'")).o, 1);
  clean();
});

test('yangi media: tavsif toʻldiriladi, tasdiqlanadi, keyin botda va kanalda chiqadi', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 26, 7, 0, 0) }); await needOk();
  const later = (sec) => t.mock.timers.setTime(Date.now() + sec * 1000);
  await setSetting('post', { id: -500, title: 'CineGo' }); await setSetting('autopost', { on: true, since: Math.floor(Date.now() / 1000) - 5 }); await kv.set('ap:next', 9e9);
  const work = async () => { calls.length = 0; const l = queue.splice(0).filter((j) => j.name === 'autopost'); for (const j of l) await postTask(j.input); for (const j of queue.splice(0).filter((x) => x.name === 'autopost' && x.input.id)) await postTask(j.input); return channelPosts().map((p) => /<b>(.+?)<\/b>/.exec(p.caption)[1]); };
  const guest = async () => { await say(USER, '/start'); };
  await guest(); queue.length = 0;
  // Kino: AI tavsif topolmadi, tugma chiqmaydi, foydalanuvchi koʻrmaydi
  await addFilm('Tungi reys', 'kino', 'F1'); assert.match(texts(), /toʻldirilmoqda/); assert.ok(!buttons().some((b) => /Tasdiqlash|post qilish/.test(b.text)));
  assert.deepEqual(await work(), []); assert.match(texts(), /Tasdiqlanmagan[\s\S]*Yetishmayapti: <b>tavsifi, afishasi/); await tap(OWNER, 'a:okt:1'); assert.match(of('answerCallbackQuery')[0].text, /Tasdiqlab boʻlmadi/);
  await tap(USER, 't:1'); assert.match(texts(), /topilmadi/); assert.equal(of('sendVideo').length, 0); await say(USER, '/start 101'); assert.equal(of('sendVideo').length, 0);
  await say(USER, 'Tungi reys'); assert.doesNotMatch(texts(), /Topildi/); await tap(USER, 'c:kino:1'); assert.match(texts(), /boʻsh/); await say(USER, '/start'); assert.doesNotMatch(texts(), /Tungi/); assert.ok(buttons().some((b) => /🎬 Kinolar$/.test(b.text)));
  await say(OWNER, 'Tungi'); assert.match(texts(), /Topildi/); btn('⏳ Tungi reys'); await say(OWNER, '/admin'); await tap(OWNER, btn('Tasdiq kutmoqda (1)')); assert.match(texts(), /Tasdiq kutmoqda: 1 ta/); btn('⚠️ Tungi reys');
  await tap(OWNER, 'a:dsc:1'); await say(OWNER, 'Zoʻr tavsif'); assert.match(texts(), /Yetishmayapti: <b>afishasi</); await tap(OWNER, 'a:pst:1'); await say(OWNER, { photo: [{ file_id: 'PH', width: 10, height: 20 }] });
  later(300); queue.length = 0; await watchdog(); assert.deepEqual(await work(), [], 'tasdiqsiz post chiqmaydi');
  // Tasdiqlash: botda koʻrinadi, 1 daqiqada kanalga chiqadi, nusxasi hech kimning chatiga kelmaydi
  await tap(OWNER, 'a:m:1'); await tap(OWNER, btn('Tasdiqlash va botga')); assert.match(texts(), /Tasdiqlandi va botga joylandi[\s\S]*1 daqiqada/); assert.ok(!buttons().some((b) => /Tasdiqlash va/.test(b.text))); btn('Kanalga post');
  await tap(OWNER, 'a:okt:1'); assert.equal(of('answerCallbackQuery')[0].show_alert, true, 'ikki marta tasdiqlanmaydi');
  await say(USER, 'Tungi'); assert.match(texts(), /Topildi/); await tap(USER, 't:1'); assert.equal(of('sendVideo').length, 1);
  later(62); assert.deepEqual(await work(), ['Tungi reys']); assert.equal(of('sendMessage').length, 0); assert.equal(of('deleteMessage').length, 1, 'egasining chatida iz qolmaydi'); assert.ok(of('sendPhoto')[0].disable_notification); later(62); await watchdog(); assert.deepEqual(await work(), []);
  // Serial: AI ishonchli topsa, karta tayyor holda keladi; tasdiqlangan serialga yangi qism qoʻshish qayta tasdiq soʻramaydi
  world.ai = (model) => (/llama/.test(model) ? { response: [{ n: 1, original: 'Squid Game', year: 2021, country: 'South Korea', kind: 'serial', sure: 100 }] } : { choices: [{ message: { content: 'Qarzga botgan odamlar katta pul uchun sirli oʻyinda qatnashadi va hayotini tikadi.' } }] });
  world.http = (url) => (/wikipedia/.test(url) ? { ok: true, json: async () => ({ query: { pages: { 1: { index: 1, title: 'Squid Game', extract: 'Squid Game is a television series.', fullurl: 'https://en.wikipedia.org/wiki/Squid_Game' } } } }) } : { ok: true, json: async () => [] });
  await say(OWNER, { ...video('S1'), video: { ...video('S1').video, cover: [{ file_id: 'CV', width: 9, height: 16 }] } }); await say(OWNER, 'Kalmar oʻyini'); await tap(OWNER, 'a:type:serial'); await tap(USER, 't:2'); assert.match(texts(), /topilmadi/);
  await tap(USER, 'so:2:1'); assert.equal(of('sendVideo').length, 0); await tap(OWNER, 'a:epdone'); await db.run("UPDATE titles SET poster = 'CV' WHERE id = 2"); assert.deepEqual(await work(), []); assert.match(texts(), /Tekshirib chiqing[\s\S]*Qarzga botgan/); await tap(OWNER, btn('Tasdiqlash va botga'));
  queue.length = 0; await tap(OWNER, 'a:ser:2'); await tap(OWNER, 'a:se:2:1'); await say(OWNER, video('S2')); await tap(OWNER, 'a:epdone'); assert.ok(!queue.some((j) => j.input.prep)); assert.doesNotMatch(texts(), /Tasdiqlanmagan/); assert.equal((await db.get('SELECT pending FROM titles WHERE id = 2')).pending, 0);
  // Birdaniga; avtopost oʻchiq boʻlsa ham botga joylanadi, post chiqmaydi
  await setSetting('autopost', { on: false, since: 5 }); for (const n of ['Uch', 'Toʻrt', 'Besh']) await addFilm(n, 'kino', n); await db.run("UPDATE titles SET descr = 'd', poster = 'P' WHERE name IN ('Uch', 'Toʻrt')"); queue.length = 0;
  await tap(OWNER, 'a:wt:1'); await tap(OWNER, btn('Tayyorlarini tasdiqlash (2)')); assert.match(JSON.stringify(calls), /2 ta media tasdiqlandi[^"]*Avtopost oʻchiq/); assert.equal((await db.get('SELECT count(*) AS n FROM titles WHERE pending = 1')).n, 1); later(62); assert.deepEqual(await work(), []);
  await tap(USER, 'a:okt:5'); assert.equal((await db.get('SELECT pending FROM titles WHERE id = 5')).pending, 1);
  await tap(OWNER, 'a:rpl:1:0'); assert.match(texts(), /Tasdiqlab, botga joyladi: <i>Tungi reys/);
  clean();
});
test('havola bilan kirganda start xabari chiqmaydi, media darhol ochiladi', async () => {
  await addFilm('Tungi reys', 'kino', 'F1'); await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  const messages = () => calls.filter((c) => /^send(Message|Photo|Video)$/.test(c.method));
  await say(USER, '/start 101'); assert.equal(messages().length, 1); assert.equal(of('sendVideo').length, 1); // yangi odam
  await say(USER, '/start 102'); assert.equal(messages().length, 1); assert.match(texts(), /Pingvin/); assert.doesNotMatch(texts(), /Assalomu|menyu olib/);
  await say(OWNER, '/start 101'); assert.equal(messages().length, 1);
  await say(USER, '/start'); assert.match(texts(), /Assalomu alaykum/);
  await say(USER, '/start 999'); assert.match(texts(), /Assalomu alaykum[\s\S]*topilmadi/);
  // Obunadan keyin ham
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-1, 'K', 'https://t.me/k', 0)");
  await say(888, '/start 102'); assert.match(texts(), /obuna boʻling/); world.members.add('-1:888');
  await tap(888, 'sub'); assert.equal(messages().length, 1); assert.match(texts(), /Pingvin/); assert.doesNotMatch(texts(), /Assalomu/);
  clean();
});

test('IMDb bahosi: OMDb kaliti bilan oʻzi toʻladi, kalitsiz bitta xabarda yoziladi', async () => {
  for (const [n, f] of [['Taxtlar', 'A'], ['Pingvin', 'B'], ['Nomsiz', 'C']]) { await addFilm(n, 'serial', f); await tap(OWNER, 'a:epdone'); }
  await db.run("UPDATE titles SET alt = CASE id WHEN 1 THEN 'Game of Thrones' ELSE '' END");
  await db.run("INSERT INTO ai_items (title_id, status, original, year, sure, updated_at) VALUES (1, 'done', 'Game of Thrones', 2011, 100, 0), (2, 'done', 'The Penguin', 2024, 100, 0)");
  const urls = [];
  world.http = async (u) => {
    urls.push(u); const q = new URL(u).searchParams;
    const body = /tvmaze/.test(u) ? (/Thrones/.test(u) ? [{ show: { name: 'Game of Thrones', premiered: '2011-04-17', externals: { imdb: 'tt0944947' } } }] : [])
      : q.get('i') === 'tt0944947' ? { Response: 'True', Title: 'Game of Thrones', imdbRating: '9.2' } : q.get('t') === 'The Penguin' ? { Response: 'True', Title: 'The Penguin', imdbRating: 'N/A' } : { Response: 'False' };
    return { ok: true, status: 200, json: async () => body };
  };
  await watchdog(); assert.equal(urls.filter((u) => /omdb/.test(u)).length, 0, 'kalitsiz soʻralmaydi');
  world.secrets = { OMDB_KEY: 'k' }; await watchdog();
  assert.deepEqual((await db.all('SELECT imdb FROM titles ORDER BY id')).map((r) => r.imdb), ['9.2', null, null]);
  world.secrets = null;
  await tap(OWNER, 'a:apr'); assert.match(texts(), /<pre>3\. Nomsiz = \n2\. Pingvin = <\/pre>/);
  await say(OWNER, 'salom'); assert.match(texts(), /koʻrinishida boʻlsin/);
  await say(OWNER, '3. Nomsiz = \n2. Pingvin / The Penguin = 8,5'); assert.match(texts(), /1 ta IMDb bahosi saqlandi/);
  assert.equal((await db.get('SELECT imdb FROM titles WHERE id = 2')).imdb, '8.5');
  await tap(USER, 'a:apr'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  clean();
});

test('IMDb: avval yozilmagan asl nom keyin aytilsa, darhol topiladi; boʻsh andoza bahoni yopmaydi; mashhuri tanlanadi', async () => {
  world.secrets = { OMDB_KEY: 'k' };
  await addFilm('Ruxshunos', 'serial', 'A'); await tap(OWNER, 'a:epdone'); await addFilm('Boshlanish', 'kino', 'B');
  const M = { tt1: { Title: 'The Mentalist', Year: '2008–2015', Type: 'series', imdbRating: '8.2', imdbVotes: '200,000', Plot: 'A consultant helps the police.', Country: 'United States', Genre: 'Crime' }, tt2: { Title: 'Inception', Year: '2011', Type: 'movie', imdbRating: 'N/A', imdbVotes: '12' },
    tt3: { Title: 'Inception', Year: '2010', Type: 'movie', imdbRating: '8.8', imdbVotes: '2,600,000', Plot: 'A thief enters dreams.' }, tt4: { Title: 'Money Heist: Korea', Year: '2022', Type: 'series', imdbRating: '5.9', imdbVotes: '20,000' }, tt5: { Title: 'Money Heist', Year: '2017–2021', Type: 'series', imdbRating: '8.2', imdbVotes: '600,000', Plot: 'Robbers.' } };
  const film = (id) => ({ Response: 'True', imdbID: id, ...M[id] });
  world.http = async (u) => {
    const q = new URL(u).searchParams; let b = {};
    if (/tvmaze/.test(u)) b = /search/.test(u) && /Heist/.test(u) ? [{ show: { name: 'Money Heist: Korea', premiered: '2022-06-24', externals: { imdb: 'tt4' } } }] : [];
    else if (/omdbapi/.test(u)) {
      const hit = q.get('i') || (q.get('t') === 'The Mentalist' ? 'tt1' : q.get('t') === 'Money Heist' ? 'tt5' : q.get('t') === 'Inception' ? { 2011: 'tt2', 2010: 'tt3' }[q.get('y')] : null);
      b = hit && M[hit] ? film(hit) : q.get('s') === 'Shawshank' ? { Response: 'True', Search: [{ imdbID: 'tt3', Title: 'The Shawshank Redemption', Year: '1994' }] } : { Response: 'False' };
    }
    return { ok: true, status: 200, json: async () => b };
  };
  const rating = async (id) => (await db.get('SELECT imdb FROM titles WHERE id = :i', { ':i': id })).imdb;
  await watchdog(); assert.equal(await rating(1), null, 'asl nomi yoʻq');
  await db.run("INSERT INTO ai_items (title_id, status, original, year, sure, updated_at) VALUES (1, 'done', 'Mentlist xato', 2008, 100, 0) ON CONFLICT(title_id) DO UPDATE SET status = 'done', original = 'Mentlist xato', year = 2008, sure = 100");
  await watchdog(); assert.equal(await rating(1), null);
  await db.run("UPDATE ai_items SET original = 'The Mentalist' WHERE title_id = 1"); await watchdog(); assert.equal(await rating(1), '8.2', 'nom oʻzgargach kutmaydi');
  // Andozada boʻsh qolgan qator hech narsani oʻzgartirmaydi
  await tap(OWNER, 'a:meta:2'); await say(OWNER, 'IMDb: \nDavlati: AQSH\nYili: 2011'); assert.equal(await rating(2), null);
  await db.run("UPDATE titles SET imdb = '' WHERE id = 2");
  world.ai = () => ({ choices: [{ message: { content: 'Oʻgʻri odamlarning tushiga kirib, ularning sirlarini oʻgʻirlaydi.' } }] });
  await tap(OWNER, 'a:ain:2'); await say(OWNER, 'Inception 2011'); await runQueue(); assert.match(texts(), /IMDb: <b>8\.8<\/b>/);
  await tap(OWNER, btn('Saqlash')); assert.equal(await rating(2), '8.8');
  const { findImdb, lookup } = await import('../src/bot/lib/sources.js');
  assert.equal((await findImdb({ original: 'Money Heist', film: false }, 'k')).imdbID, 'tt5'); assert.equal((await lookup({ original: 'Money Heist', film: false }, 'k')).name, 'Money Heist');
  assert.equal(await findImdb({ original: 'Umuman yoʻq narsa', film: true }, 'k'), null);
  world.secrets = null; clean();
});

test('hisobot paneli: faqat egasida, jurnal, media holati, statistika, foydalanuvchilar, fayl', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await say(OWNER, video('E3', '3-qism')); await tap(OWNER, 'a:epdone');
  await say(USER, '/start'); await say(888, '/start'); await say(OWNER, '/start'); await tap(OWNER, 'a:ada'); await say(OWNER, '888');
  // Boshqa admin: tugmasi yoʻq, toʻgʻridan-toʻgʻri bossa ham ochilmaydi
  await say(888, '/admin'); assert.ok(!buttons().some((b) => /Hisobot/.test(b.text)));
  for (const d of ['rp', 'rpm:1:0', 'rpl:1:0', 'rps', 'rpu:1', 'rpn:1', 'rpq', `rpc:${USER}`, `rpb:${USER}:0`, `rpi:${USER}`, 'rpa:1', 'rpg', 'rpf:u']) { await tap(888, `a:${d}`); assert.deepEqual(calls.map((c) => c.method), ['answerCallbackQuery'], d); assert.match(of('answerCallbackQuery')[0].text, /faqat asosiy adminda/); }
  await tap(USER, 'a:rp'); assert.deepEqual(calls.filter((c) => c.method !== 'answerCallbackQuery'), []);
  // Qoʻshimcha admin oʻzgartiradi, egasi kimligini koʻradi
  await tap(888, 'a:name:1'); await say(888, 'Pingvin 2024'); await tap(888, 'a:name:1'); await say(888, '!!!'); await tap(888, 'a:cancel');
  await addFilm('Vaqtincha', 'kino', 'V'); await tap(888, 'a:delok:2'); await tap(888, 'a:guess');
  await say(OWNER, '/admin'); await tap(OWNER, btn('Hisobot paneli')); assert.match(texts(), /Faqat sizga[\s\S]*Foydalanuvchilar: <b>3<\/b>[\s\S]*Media: <b>1<\/b>, kamchiligi bor: <b>1/);
  await tap(OWNER, btn('Oʻzgarishlar')); const t = texts();
  assert.match(t, /<b>U888 @user888<\/b>\nMediani oʻchirdi: <i>Vaqtincha/); assert.match(t, /<b>Siz<\/b>\nMedia qoʻshdi: <i>Vaqtincha \(Kino\)/); assert.match(t, /U888 @user888<\/b>\nNomini oʻzgartirdi: <i>Pingvin: Pingvin 2024/); assert.doesNotMatch(t, /Botni yopdi|!!!/, 'ruxsatsiz va xato amallar yozilmaydi');
  assert.match(t, /Qism yukladi: <i>Pingvin: 1-fasl, 1 ta qism \(3\)/); assert.match(t, /Admin qoʻshdi: <i>888/);
  await tap(OWNER, btn('U888 (2)')); assert.doesNotMatch(texts(), /<b>Siz<\/b>/);
  await tap(OWNER, 'a:rpm:1:1'); assert.match(texts(), /Pingvin 2024<\/b> <code>#1<\/code>\n1 fasl, 2 qism[\s\S]*1 ta qism tushib qolgan, afisha, tavsif/);
  await say(USER, 'yoʻq narsa'); await tap(USER, 'rq'); await tap(USER, `e:1`); await tap(OWNER, 'a:rps'); assert.match(texts(), /Toʻliq statistika[\s\S]*Kunma-kun[\s\S]*Eng koʻp ochilgan[\s\S]*Eng koʻp soʻralgan/); assert.ok(texts().length < 4000);
  await tap(OWNER, 'a:rpu:1'); assert.match(texts(), /U777<\/b> @user777\n<code>777<\/code>/);
  await tap(OWNER, 'a:rpq'); await say(OWNER, '@USER777'); assert.match(texts(), /ID: <code>777<\/code>[\s\S]*Koʻrishlari: 1/);
  await tap(OWNER, 'a:rpq'); await say(OWNER, 'bunaqasi'); assert.match(texts(), /topilmadi/); await say(OWNER, 'U'); assert.match(texts(), /Topildi: 3 ta/);
  await db.run("UPDATE users SET first_name = '=HYPERLINK(\"x\")' WHERE tg_id = 777"); await tap(OWNER, 'a:rpf:u'); let csv = new TextDecoder().decode(of('sendDocument')[0].document.bytes);
  assert.match(csv, /ID,Username/); assert.match(csv, /777,"user777","'=HYPERLINK\(""x""\)"/); assert.equal(csv.trim().split('\n').length, 4);
  await tap(OWNER, 'a:rpf:m'); csv = new TextDecoder().decode(of('sendDocument')[0].document.bytes); assert.match(csv, /1,"Pingvin 2024",Seriallar,1,2,/);
  clean();
});

test('himoya: tez yuklash va tarqatish haqida ogohlantirish, cheklash, eʼtiborsiz qoldirish', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); for (let i = 2; i <= 16; i++) await say(OWNER, video(`E${i}`, `${i}-qism`)); await tap(OWNER, 'a:epdone');
  const warned = () => of('sendMessage').filter((p) => p.chat_id === OWNER && /⚠️/.test(p.text));
  await say(USER, '/start'); await say(888, '/start');
  for (let i = 1; i <= 14; i++) { await tap(USER, `e:${i}`); assert.equal(warned().length, 0); }
  await tap(USER, 'e:15'); assert.equal(warned().length, 1); assert.match(warned()[0].text, /Juda tez[\s\S]*@user777[\s\S]*<code>777<\/code>[\s\S]*15 ta video[\s\S]*isbot emas/);
  const act = btn('7 kun'); await tap(USER, 'e:16'); assert.equal(warned().length, 0, 'kuniga bir marta');
  // Cheklangan odam hech narsa ocholmaydi va broadcast olmaydi
  await tap(OWNER, act); assert.match(texts(), /⛔ cheklangan/);
  await tap(USER, 'e:1'); assert.equal(of('sendVideo').length, 0); assert.match(of('answerCallbackQuery')[0].text, /vaqtincha cheklangan/); await say(USER, '/start 101'); assert.match(texts(), /cheklangan/); assert.equal(of('sendPhoto').length + of('sendVideo').length, 0);
  await tap(OWNER, 'a:rpn:1'); assert.match(texts(), /777/); await db.run('UPDATE users SET ban_until = 5 WHERE tg_id = 777'); await tap(USER, 'e:1'); assert.equal(of('sendVideo').length, 1, 'muddati tugadi');
  await tap(OWNER, 'a:rpb:777:0'); await tap(USER, 'e:1'); assert.match(of('answerCallbackQuery')[0].text, /cheklangan\.$/); await tap(OWNER, 'a:rpb:777:x'); await tap(USER, 'e:1'); assert.equal(of('sendVideo').length, 1);
  await tap(OWNER, `a:rpb:${OWNER}:0`); assert.equal(of('answerCallbackQuery')[0].show_alert, true, 'egasini cheklab boʻlmaydi');
  // Tarqatish: himoyalangan video guruhda boshqa odamdan
  const group = (id, uid) => { calls.length = 0; return onMessage({ message_id: 1, chat: { id: -9, type: 'supergroup', title: 'Chat' }, from: { id, first_name: 'Z', username: 'zed' }, video: { file_id: 'x', file_unique_id: uid } }); };
  await db.run("INSERT INTO settings (key, value) VALUES ('protect', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'");
  await group(555, 'u-E2'); assert.match(warned()[0].text, /tarqatdi[\s\S]*@zed[\s\S]*Pingvin, 1-fasl 2-qism\. Joyi: “Chat” guruhi/); await group(555, 'u-E2'); assert.equal(calls.length, 0); await group(556, 'boshqa'); assert.equal(calls.length, 0); await group(OWNER, 'u-E2'); assert.equal(calls.length, 0);
  await tap(OWNER, 'a:rpi:888'); await group(888, 'u-E2'); assert.equal(calls.length, 0, 'eʼtiborsiz qoldirilgan');
  await tap(OWNER, 'a:rpa:1'); assert.match(texts(), /Ogohlantirishlar<\/b>: 2 ta/);
  for (const n of [25, 40, 'oʻchiq', 10]) { await tap(OWNER, 'a:rpg'); btn(n === 'oʻchiq' ? 'Sezgirlik: oʻchiq' : `${n} ta video`); }
  clean();
});

test('asl nomi boʻyicha toʻldirish boshqa adminlarda ham ishlaydi, faqat shu media saqlanadi', async () => {
  await addFilm('Kalmar oʻyini', 'serial', 'K1'); await tap(OWNER, 'a:epdone'); await addFilm('Begona', 'serial', 'B1'); await tap(OWNER, 'a:epdone');
  await db.run("INSERT INTO ai_items (title_id, status, original, ok, descr, updated_at) VALUES (2, 'ready', 'Other', 1, 'Begona tavsif', 1)");
  await say(888, '/start'); await tap(OWNER, 'a:ada'); await say(OWNER, '888');
  world.ai = () => ({ choices: [{ message: { content: 'Qarzga botgan odamlar katta pul uchun sirli oʻyinda qatnashadi va hayotini tikadi.' } }] });
  world.http = (url) => (/tvmaze/.test(url) ? { ok: true, json: async () => [] } : { ok: true, json: async () => ({ query: { pages: { 1: { index: 1, title: 'Squid Game', extract: 'Squid Game is a television series.', fullurl: 'https://en.wikipedia.org/wiki/Squid_Game' } } } }) });
  await tap(888, 'a:m:1'); await tap(888, btn('Maʼlumotlari')); await tap(888, btn('Oʻzi topib')); assert.match(texts(), /Asl \(inglizcha\) nomini yozing/);
  await say(888, 'Squid Game 2021'); await runQueue();
  const card = of('sendMessage').at(-1); assert.equal(card.chat_id, 888); assert.match(card.text, /Asl nomi: <b>Squid Game<\/b> \(2021\)[\s\S]*Qarzga botgan/); assert.ok(!buttons().some((b) => /Roʻyxat|saqlansin/.test(b.text)));
  assert.equal((await db.get('SELECT descr FROM titles WHERE id = 1')).descr, null);
  await tap(888, btn('Saqlash')); assert.match(texts(), /Saqlandi ✅[\s\S]*Kalmar/);
  const [a, b] = await db.all('SELECT descr, year FROM titles ORDER BY id'); assert.match(a.descr, /Qarzga/); assert.equal(a.year, '2021'); assert.equal(b.descr, null, 'boshqasining taklifi tegilmaydi');
  await tap(888, 'a:aiv:1'); assert.match(of('answerCallbackQuery')[0].text, /eskirgan/);
  // AI boʻlimi ham ochiq: roʻyxatdan kirilganda egasiniki bilan bir xil karta
  await tap(888, 'a:ail:1'); assert.match(texts(), /AI takliflari: 1 ta/); await tap(888, 'a:aii:2:1'); btn('Roʻyxat'); btn('Saqlanmasin');
  await tap(USER, 'a:ain:1'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  // Limit tugagan boʻlsa, javobsiz qolmaydi
  world.ai = () => { throw new Error('4006: daily free allocation'); }; await tap(888, 'a:ain:1'); await say(888, 'Squid Game'); await runQueue(); assert.match(texts(), /limiti tugadi/); assert.ok(!buttons().some((x) => /Tayyorlarini/.test(x.text)));
  await tap(888, 'a:ain:1'); await say(888, 'Squid Game'); assert.match(texts(), /limiti tugadi. Ertaga/);
  await tap(OWNER, 'a:rpl:1:0'); assert.match(texts(), /U888 @user888<\/b>\nAsl nomi boʻyicha toʻldirdi: <i>Kalmar/);
  clean();
});

test('sifat: kino uch xil sifatda, foydalanuvchi almashtiradi, bitta sifatda tugma chiqmaydi', async () => {
  askQ = true; const v = (id, w, h, x = {}) => ({ video: { file_id: id, width: w, height: h }, ...x }); await say(USER, '/start');
  await say(OWNER, v('K720', 1280, 536)); await say(OWNER, 'Pingvin'); await tap(OWNER, 'a:type:kino');
  assert.match(texts(), /Sifati qaysi\?[\s\S]*Telegram 720p deb koʻrsatyapti/); assert.deepEqual(buttons().map((b) => b.text), ['Yuqori (1080p)', '◆ Standart (720p)', 'Past (480p)']);
  await say(OWNER, 'nimadir'); assert.match(texts(), /tugmalardan tanlang/);
  await tap(OWNER, 'a:ql:2'); assert.match(texts(), /Standart \(720p\)<\/b>\n\n<b>Yana boshqa sifatdagisini yuklaysizmi/); assert.ok(!buttons().some((b) => /Ha: Standart/.test(b.text))); btn('Yoʻq, tugatdim');
  await tap(OWNER, 'a:ql:2'); assert.match(of('answerCallbackQuery')[0].text, /eskirgan/);
  await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].video, 'K720'); assert.ok(!buttons().some((b) => /^qs:/.test(b.callback_data)), 'bitta sifat: tugma yoʻq');
  await tap(OWNER, 'a:qa:1:0:3'); assert.match(texts(), /Yuqori \(1080p\)<\/b> sifatdagi videoni yuboring/); await say(OWNER, 'matn'); assert.match(texts(), /videoni yuboring/); await say(OWNER, v('K1080', 1920, 800));
  assert.match(texts(), /Saqlandi ✅[\s\S]*Yuqori \(1080p\)[\s\S]*Standart/); assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1);
  await tap(OWNER, btn('Ha: Past')); await say(OWNER, v('KBAD', 1920, 1080)); assert.match(texts(), /⚠️ Bu videoning oʻlchami 1080p, lekin <b>Past/); assert.match(texts(), /Uchala sifati ham bor/); await tap(OWNER, btn('🗑 Past')); assert.match(texts(), /olib tashlandi/);
  await tap(OWNER, btn('Ha: Past')); await say(OWNER, v('K480', 854, 480)); await tap(OWNER, btn('Tugatdim')); assert.match(texts(), /Sifati:<\/b> 1080p, 720p, 480p/);
  // Foydalanuvchi: avval Standart, almashtirsa shu xabarning oʻzida; tanlovi eslab qolinadi
  await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].video, 'K720'); assert.deepEqual(of('sendVideo')[0].reply_markup.inline_keyboard[0].map((b) => b.text), ['Yuqori', '◆ Standart', 'Past']);
  await tap(USER, 'qs:t:1:1'); const m = of('editMessageMedia')[0]; assert.equal(m.media.media, 'K480'); assert.equal(m.media.type, 'video'); assert.match(m.media.caption, /Pingvin/); assert.deepEqual(m.reply_markup.inline_keyboard[0].map((b) => b.text), ['Yuqori', 'Standart', '◆ Past']); assert.equal(of('sendVideo').length, 0);
  await tap(USER, 't:1'); assert.equal(of('sendVideo')[0].video, 'K480'); await tap(USER, 'rs:1:5'); assert.match(JSON.stringify(calls), /◆ Past/);
  world.fail = (x) => (x === 'editMessageMedia' ? new BotApiError(400, 'Bad Request: message can\'t be edited') : null); await tap(USER, 'qs:t:1:3'); assert.equal(of('sendVideo')[0].video, 'K1080', 'eski xabar: yangisi keladi'); world.fail = null;
  // Uchalasi birdaniga tashlansa
  await say(OWNER, v('Z3', 1920, 1080)); await say(OWNER, v('Z1', 640, 360)); await say(OWNER, 'Zilol'); assert.match(texts(), /2 ta video, har xil sifatda: Yuqori, Past/); await tap(OWNER, 'a:type:kino'); assert.match(texts(), /Bor sifatlari:[\s\S]*Yuqori[\s\S]*Past/); await tap(OWNER, btn('tugatdim')); assert.match(texts(), /1080p, 360p/);
  // Admin yozgan sifat yozuviga tegilmaydi; oʻchirilganda qoldiq qolmaydi
  await say(OWNER, { ...v('W1', 1280, 720), caption: 'Nomi: Wok\nSifati: Zoʻr HD' }); await tap(OWNER, 'a:guess'); await tap(OWNER, 'a:type:kino'); await tap(OWNER, 'a:ql:3'); await tap(OWNER, btn('tugatdim')); assert.deepEqual({ ...(await db.get('SELECT quality, px, qauto FROM titles WHERE id = 3')) }, { quality: 'Zoʻr HD', px: 1080, qauto: 0 });
  await tap(OWNER, 'a:delok:1'); assert.equal((await db.get('SELECT count(*) AS n FROM extra_files WHERE title_id = 1')).n, 0);
  await tap(USER, 'a:qa:2:0:2'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  // Sifat savoli javobsiz qolib yangi video tashlansa, avvalgisi saqlangan boʻladi
  await say(OWNER, v('Q1', 1280, 720)); await say(OWNER, 'Birinchi'); await tap(OWNER, 'a:type:kino'); await say(OWNER, v('Q2', 1280, 720)); await say(OWNER, 'Ikkinchi'); await tap(OWNER, 'a:type:kino'); assert.deepEqual((await db.all("SELECT name, px FROM titles WHERE id > 3")).map((x) => `${x.name} ${x.px}`), ['Birinchi 720', 'Ikkinchi 720']);
  clean();
});

test('sifat: serial qismlari, yetishmagani, eski media, zaxira', async () => {
  askQ = true; const v = (id, w, cap) => ({ video: { file_id: id, width: w, height: Math.round(w / 1.78) }, caption: cap }); await say(USER, '/start');
  await say(OWNER, v('A1', 1280)); await say(OWNER, 'Pingvin'); await tap(OWNER, 'a:type:serial'); for (const n of [2, 3]) await say(OWNER, v(`A${n}`, 1280));
  await tap(OWNER, 'a:epdone'); assert.match(texts(), /Sifati qaysi/); await tap(OWNER, 'a:ql:2'); assert.match(texts(), /Standart \(720p\)<\/b>: 3 ta qism/);
  // Yuqori: raqamsiz videolar tartib bilan bor qismlarga tushadi
  await tap(OWNER, btn('Ha: Yuqori')); assert.match(texts(), /1-fasl, <b>Yuqori<\/b> sifat/); await say(OWNER, v('B1', 1920)); await say(OWNER, v('B2', 1920)); await tap(OWNER, 'a:epdone');
  assert.match(texts(), /Yuqori sifat: 2 ta qism saqlandi \(1–2\)[\s\S]*Yuqori \(1080p\)<\/b>: 2 ta qism, yoʻq: 3/); assert.deepEqual((await db.all('SELECT file_id FROM episodes ORDER BY number')).map((x) => x.file_id), ['A1', 'A2', 'A3']);
  await tap(OWNER, btn('tugatdim'));
  await tap(USER, 'e:1'); assert.equal(of('sendVideo')[0].video, 'A1'); assert.match(of('sendVideo')[0].caption, /1-qism\nSifat: <b>720p/); assert.ok(of('sendVideo')[0].reply_markup.inline_keyboard.some((l) => l.map((b) => b.text).join() === 'Yuqori,◆ Standart'));
  await tap(USER, 'qs:e:1:3'); assert.equal(of('editMessageMedia')[0].media.media, 'B1'); assert.match(of('editMessageMedia')[0].media.caption, /1080p/); await tap(USER, 'e:2'); assert.equal(of('sendVideo')[0].video, 'B2'); await tap(USER, 'e:3'); assert.equal(of('sendVideo')[0].video, 'A3', 'yuqorisi yoʻq qismda bori'); assert.ok(!buttons().some((b) => /^qs:/.test(b.callback_data))); await tap(USER, 'eg:1:0'); assert.ok(buttons().some((b) => b.text === '◆ Yuqori'));
  // Oddiy yuklashda ham boshqa oʻlchamdagisi ustidan yozilmaydi, bir xil oʻlchamdagisi almashadi
  await tap(OWNER, 'a:se:1:1'); await say(OWNER, v('C3', 854, '3-qism')); await say(OWNER, v('A2x', 1280, '2-qism')); await tap(OWNER, 'a:epdone'); assert.match(texts(), /Shulardan 1 tasi bor qismlarning boshqa sifati/); assert.deepEqual((await db.all('SELECT file_id FROM episodes ORDER BY number')).map((x) => x.file_id), ['A1', 'A2x', 'A3']); assert.equal((await db.get('SELECT file_id FROM extra_files WHERE ep_id = 3')).file_id, 'C3');
  // Eski serial: oʻlchami nomaʼlum. Boshqarishda oʻzi oʻlchaydi, foydalanuvchi ochsa ham bilib oladi va yozuvi yoʻq boʻlsa qoʻyadi
  await db.run("INSERT INTO titles (type, multi, name, search, created_at) VALUES ('serial', 1, 'Eski', 'eski', 0)"); for (const n of [1, 2]) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (2, 1, :n, 'video', :f)", { ':n': n, ':f': `O${n}` });
  world.dims = { O1: { width: 854, height: 480 }, O2: { width: 854, height: 480 } }; const ep = (await db.get('SELECT id FROM episodes WHERE title_id = 2 AND number = 1')).id;
  await tap(USER, `e:${ep}`); assert.equal((await db.get('SELECT quality FROM titles WHERE id = 2')).quality, '480p'); assert.equal((await db.get('SELECT px FROM episodes WHERE id = :i', { ':i': ep })).px, 480);
  await tap(OWNER, 'a:qm:2'); assert.equal(of('deleteMessage').length, 1); assert.match(texts(), /Past \(480p\)<\/b>: 2 ta qism/); await tap(OWNER, 'a:mv:2'); btn('Sifatlari');
  // Fayl koʻrinishidagi video: oʻlchami yoʻq, admin aytadi
  await db.run("INSERT INTO titles (type, multi, name, search, kind, file_id, created_at) VALUES ('kino', 0, 'Fayl', 'fayl', 'document', 'D1', 0)"); await tap(OWNER, 'a:qm:3'); assert.match(texts(), /oʻzingiz tanlang/); await tap(OWNER, 'a:ql:1'); assert.match(texts(), /Past/);
  // Zaxira va tiklash
  await setSetting('storage', { id: -7, title: 'Z' }); await tap(OWNER, 'a:bkp'); calls.length = 0; for (const j of queue.splice(0)) if (j.name === 'backup' && j.input.part === 'qismlar') await backupTask(j.input); const bytes = of('sendDocument')[0].document.bytes; await db.run('DELETE FROM extra_files'); world.files.set('BK', bytes); await tap(OWNER, 'a:rst'); await say(OWNER, { document: { file_id: 'BK', file_name: 'a.json' } }); assert.equal((await db.get('SELECT count(*) AS n FROM extra_files')).n, 3);
  await tap(OWNER, 'a:epdel:1'); await say(OWNER, '1-fasl 1-qism'); assert.equal((await db.get('SELECT count(*) AS n FROM extra_files')).n, 2);
  clean();
});

test('tayyor postlar: fonda toʻladi, yuklashda taklif qilinadi, tasdiqdan keyin kanalga chiqadi', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 26, 7, 0, 0) }); const later = (sec) => t.mock.timers.setTime(Date.now() + sec * 1000);
  await reset(); const all = await db.all('SELECT type, descr, search, okey FROM ready'); assert.equal(all.length, 175); assert.equal(all.filter((x) => x.type === 'mult').length, 75); assert.ok(all.every((x) => x.search && x.okey && (x.descr || '').length <= 350));
  await db.run("DELETE FROM ready WHERE okey NOT IN ('dune part two', 'the odyssey', 'moana', 'moana 2', 'nobody')"); await db.run("DELETE FROM settings WHERE key IN ('closed', 'soon')");
  world.secrets = { OMDB_KEY: 'k' }; const film = (Title, Year, Genre, x = {}) => ({ Response: 'True', Title, Year: String(Year), Genre, Country: 'United States', imdbRating: '8.4', imdbID: `tt00${Year}00`, Poster: `https://m.media-amazon.com/images/M/${Title.length}._V1_SX300.jpg`, Plot: 'A long plot about the story.', ...x });
  const omdb = { 'dune: part two|2024': film('Dune: Part Two', 2024, 'Action, Adventure, Sci-Fi'), 'the odyssey|2026': film('The Odyssey', 2026, 'Action'), 'moana|2026': film('Moana', 2026, 'Adventure'), 'moana 2|2024': film('Moana 2', 2024, 'Animation'), 'nobody|2025': film('Nobody', 2025, 'Action') };
  world.http = (url) => { if (!/omdbapi/.test(url)) return { ok: true, status: 200, json: async () => ({}) }; const q = new URL(url).searchParams; const hit = q.get('i') ? Object.values(omdb).find((x) => x.imdbID === q.get('i')) : omdb[`${(q.get('t') || '').toLowerCase()}|${q.get('y')}`]; return { ok: true, status: 200, json: async () => hit || { Response: 'False' } }; };
  world.ai = () => ({ choices: [{ message: { content: 'Urushdan qaytayotgan shoh uyiga yetib olish uchun dengizda uzoq va xavfli yoʻl bosadi.' } }] });
  const fill = async () => { for (let i = 0; i < 40; i++) { const l = queue.splice(0).filter((j) => j.name === 'autopost'); if (!l.length) { await watchdog(); if (!queue.some((j) => j.input.ready)) break; continue; } for (const j of l) await postTask(j.input); later(3); } };
  await say(OWNER, '/start'); await fill(); for (let i = 0; i < 3; i++) { later(400); await kv.delete('ready:alive'); await fill(); } errors.length = 0; // topilmaganiga uch marta uriniladi
  const row = async (k) => db.get('SELECT * FROM ready WHERE okey = :k', { ':k': k });
  const dune = await row('dune part two'); assert.deepEqual([dune.st, dune.genre, dune.country, dune.imdb], [2, 'jangari, sarguzasht, ilmiy fantastika', 'AQSH', '8.4']); assert.match(dune.poster, /^tg-https.*_V1_SX1000\.jpg$/); assert.match(dune.descr, /Pol Atreydes/, 'yozilgan tavsif almashtirilmaydi');
  assert.match((await row('the odyssey')).descr, /Urushdan qaytayotgan/); const nob = await row('nobody'); assert.deepEqual([nob.st, nob.poster], [2, null], 'multfilm oʻrniga jonli film olinmaydi');
  world.files.set(dune.poster, jpeg(1000, 1500));
  // Boʻlim
  await say(OWNER, '/admin'); await tap(OWNER, btn('Yuklash vositalari')); await tap(OWNER, btn('Tayyor postlar')); assert.match(texts(), /post tayyor, video kutilmoqda: <b>3<\/b>/); await tap(OWNER, btn('Multfilmlar (2)')); assert.match(texts(), /afishasi yoki tavsifi yoʻq: <b>1/); await tap(OWNER, btn('Hech kim')); btn('Yetishmaydi: afisha'); btn('Qayta qidirish');
  await tap(OWNER, btn('Afisha')); await say(OWNER, { photo: [{ file_id: 'QOL' }] }); assert.equal(of('sendPhoto')[0].photo, 'QOL'); await tap(OWNER, `a:rde:${nob.id}:name`); await say(OWNER, 'Hech kimman'); assert.match(texts(), /<b>Hech kimman<\/b>[\s\S]*IMDb|<b>Hech kimman/);
  // Yuklash: oʻzbekcha nomi bilan ham, asl nomi bilan ham topiladi
  await setSetting('post', { id: -500, title: 'CineGo' }); await setSetting('autopost', { on: true, since: Math.floor(Date.now() / 1000) - 5 }); await kv.set('ap:next', 9e9); queue.length = 0; askQ = true;
  await say(OWNER, { video: { file_id: 'V', width: 1920, height: 800, cover: [{ file_id: 'KADR' }] }, caption: 'Sifati: 4K' }); await say(OWNER, 'dyuna ikkinchi qism'); const offer = of('sendPhoto')[0]; assert.equal(offer.photo, dune.poster); assert.match(offer.caption, /Tayyor posti bor[\s\S]*Dune: Part Two, 2024/);
  await tap(OWNER, btn('Ha, shu')); assert.match(texts(), /Sifati qaysi/); await tap(OWNER, 'a:ql:3'); await tap(OWNER, btn('tugatdim')); const x = await db.get('SELECT * FROM titles'); assert.deepEqual([x.name, x.type, x.multi, x.year, x.imdb, x.quality, x.poster, x.pending], ['Dyuna: Ikkinchi qism', 'kino', 0, '2024', '8.4', '4K', dune.poster, 1]);
  calls.length = 0; for (const j of queue.splice(0).filter((y) => y.input.prep)) await postTask(j.input); assert.equal(of('sendPhoto')[0].photo, dune.poster, 'post koʻrinishi'); await tap(OWNER, btn('Tasdiqlash va botga')); later(62); calls.length = 0; for (const j of queue.splice(0)) if (j.name === 'autopost') await postTask(j.input); for (const j of queue.splice(0)) if (j.input.id) await postTask(j.input); assert.equal(channelPosts().length, 1); assert.match(channelPosts()[0].caption, /Dyuna: Ikkinchi qism[\s\S]*8\.4\/10[\s\S]*Pol Atreydes/);
  await tap(OWNER, `a:rdy:${dune.id}`); assert.ok(of('answerCallbackQuery')[0].text); await say(OWNER, { video: { file_id: 'V2', width: 1920, height: 800 } }); await say(OWNER, 'Dune: Part Two'); assert.match(texts(), /Turi qaysi/, 'ishlatilgan post qayta taklif qilinmaydi');
  await tap(OWNER, 'a:cancel'); await say(OWNER, { video: { file_id: 'V3', width: 1920, height: 800 } }); await say(OWNER, 'Moana'); assert.match(texts(), /Moana \(film\)|Qaysi biri/); await tap(OWNER, btn('boshqa media')); assert.match(texts(), /<b>Moana<\/b>\nTuri qaysi/); await tap(OWNER, 'a:cancel');
  await tap(OWNER, 'a:delok:1'); assert.equal((await row('dune part two')).title_id, null, 'oʻchirilsa, posti yana kutadi');
  await tap(USER, `a:rdc:${dune.id}`); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  world.secrets = null; assert.deepEqual(errors, []);
});

test('kinoda qism boʻlmaydi: har bir video alohida kino', async () => {
  askQ = true; const v = (id, w, cap) => ({ video: { file_id: id, width: w, height: Math.round(w / 2.4) }, caption: cap });
  await say(OWNER, v('P1', 1280)); await say(OWNER, 'Pingvinlar'); await tap(OWNER, 'a:type:kino'); await tap(OWNER, 'a:ql:2'); btn('Ha: Yuqori'); assert.ok(!buttons().some((b) => /qism/.test(b.text))); assert.doesNotMatch(texts(), /qismi/); await tap(OWNER, btn('tugatdim'));
  await tap(OWNER, 'a:mv:1'); assert.ok(!buttons().some((b) => /qism/i.test(b.text)));
  // Kinoga qism qoʻshib boʻlmaydi, eski tugmalar ham ishlamaydi
  for (const d of ['a:pa:1', 'a:ser:1', 'a:sadd:1', 'a:se:1:1']) await tap(OWNER, d); assert.deepEqual({ ...(await db.get('SELECT multi, file_id FROM titles')) }, { multi: 0, file_id: 'P1' }); assert.equal((await db.get('SELECT count(*) AS n FROM episodes')).n, 0);
  // Bir nechta video: faqat serial turlari
  await say(OWNER, v('Q1', 1280)); await say(OWNER, v('Q2', 1280)); await say(OWNER, 'Uch oʻq'); assert.ok(!buttons().some((b) => /kino/i.test(b.text))); btn('Serial'); await tap(OWNER, 'a:type:kinos'); assert.equal((await db.get('SELECT count(*) AS n FROM titles')).n, 1); await tap(OWNER, 'a:type:kino'); assert.match(texts(), /alohida yuboring/); await tap(OWNER, 'a:cancel');
  clean();
});

// ---------- Boshqaruv: har bir maydon va qism tugmadan ----------
test('medialar: roʻyxat, nom boʻyicha topish, maydonni bittadan tahrirlash, bekor qilinsa oʻsha oynaga qaytish', async () => {
  await addFilm('Tungi reys'); await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  await say(OWNER, '/admin'); await tap(OWNER, btn('Medialar (2)')); btn('Tungi reys'); btn('⚠️ Toʻliq emas (2)');
  await tap(OWNER, btn('Seriallar')); assert.ok(!buttons().some((b) => /Tungi/.test(b.text)));
  await tap(OWNER, btn('Toʻliq emas')); btn('Tungi reys (afisha');
  await say(OWNER, 'pingvin'); await tap(OWNER, btn('Pingvin')); assert.equal(of('editMessageText').length, 1, 'yangi xabar emas, oʻsha oyna'); assert.match(texts(), /Yozilmagan: IMDb/);
  assert.equal(await db.get('SELECT 1 AS x FROM sessions'), null, 'roʻyxat yopildi, qidiruv odatdagidek');
  await tap(OWNER, btn('Maʼlumotlari')); await tap(OWNER, btn('⚠️ Davlati')); await tap(OWNER, btn('Yaponiya')); assert.match(texts(), /Davlati saqlandi ✅[\s\S]*Davlati:<\/b> Yaponiya/);
  await tap(OWNER, btn('IMDb')); await say(OWNER, 'zoʻr'); assert.match(texts(), /1 dan 10 gacha/); await say(OWNER, '8,55/10'); assert.match(texts(), /IMDb:<\/b> 8.6/);
  await tap(OWNER, btn('Yili')); await say(OWNER, 'bultur'); assert.match(texts(), /toʻrt xonali/); await tap(OWNER, btn('Bekor')); assert.match(texts(), /Nimani oʻzgartiramiz/, 'panelga emas, shu oynaga qaytadi');
  await tap(OWNER, btn('Janri')); await say(OWNER, 'drama, kriminal'); await tap(OWNER, btn('Davlati')); await tap(OWNER, btn('Tozalash')); await tap(OWNER, btn('Sifati')); await tap(OWNER, btn('1080p'));
  assert.deepEqual({ ...(await db.get('SELECT country, imdb, genre, quality, qauto FROM titles WHERE id = 2')) }, { country: null, imdb: '8.6', genre: 'drama, kriminal', quality: '1080p', qauto: 0 });
  await tap(OWNER, 'a:fv:2:0'); assert.match(of('answerCallbackQuery')[0].text, /eskirgan/);
  await tap(OWNER, 'a:mi:2'); await tap(OWNER, btn('Nomi')); await say(OWNER, 'Pingvin 2'); assert.match(texts(), /Nomi oʻzgardi/);
  await tap(OWNER, 'a:mp:2'); await say(OWNER, { photo: [{ file_id: 'PP' }] }); assert.match(texts(), /Vertikal afisha saqlandi/); await tap(OWNER, 'a:mp:2'); await tap(OWNER, btn('Vertikal')); await tap(OWNER, btn('Koʻrish')); assert.equal(of('sendPhoto')[0].photo, 'PP'); await tap(OWNER, 'a:psx:2'); assert.equal((await db.get('SELECT poster FROM titles WHERE id = 2')).poster, null);
  for (const d of ['a:md:all:1', 'a:mi:2', 'a:mv:2', 'a:fe:2:year', 'a:edx:1', 'a:cp', 'a:sz']) { await tap(USER, d); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0, d); }
  // Har bir boʻlim ochiladi va orqaga yoʻli bor
  for (const d of ['a:hub:y', 'a:hub:k', 'a:im', 'a:ai', 'a:rd:kino:1', 'a:bm', 'a:ap', 'a:bc', 'a:ch', 'a:set', 'a:sk', 'a:sz', 'a:bn', 'a:sn', 'a:em', 'a:br', 'a:ad']) { await tap(OWNER, d); assert.ok(texts().length, d); assert.ok(buttons().some((b) => /⬅️|Bekor/.test(b.text)), `${d}: orqaga yoʻq`); }
  clean();
});

test('qism raqami tugmadan oʻchiriladi, tushib qolgani koʻrinadi, xavfli tugmalar avval soʻraydi', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  for (const [s, n] of [[1, 2], [1, 4], [2, 1]]) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (1, :s, :n, 'video', 'f')", { ':s': s, ':n': n });
  await tap(OWNER, 'a:mv:1'); assert.match(texts(), /1-fasl: 3 qism \(1–2, 4\)\n   ⚠️ yoʻq: 3/);
  await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (1, 4, 1, 'video', 'Z'), (1, 4, 2, 'video', 'Z')"); await tap(OWNER, 'a:md:all:1'); await tap(OWNER, btn('muammo bor'));
  assert.match(texts(), /Pingvin<\/b>\n• 1-fasl: <b>3-qism<\/b> yoʻq\n• 3-fasl yoʻq/); assert.match(texts(), /4-fasl 1-qism va 4-fasl 2-qism<\/b>: bitta video/); await tap(OWNER, btn('Pingvin')); assert.match(texts(), /⚠️ yoʻq: 3/);
  await db.run('DELETE FROM episodes WHERE season = 4'); await db.run("UPDATE episodes SET file_id = 'F' || id");
  await tap(OWNER, btn('Qism oʻchirish')); await tap(OWNER, btn('1-fasl (3)')); await tap(OWNER, btn('4')); assert.match(texts(), /1-fasl 4-qism<\/b> oʻchirilsinmi/); assert.equal((await db.get('SELECT count(*) AS n FROM episodes')).n, 4);
  const yes = btn('Ha, oʻchirish'); await tap(OWNER, yes); assert.match(texts(), /1-fasl 4-qism oʻchirildi ✅/); btn('2'); await tap(OWNER, yes); assert.match(of('answerCallbackQuery')[0].text, /allaqachon/);
  assert.equal((await db.get("SELECT detail FROM admin_log WHERE action = 'Qismni oʻchirdi'")).detail, 'Pingvin: 1-fasl 4-qism');
  await tap(OWNER, 'a:epdel:1:2'); await tap(OWNER, btn('1')); await tap(OWNER, btn('Ha, oʻchirish')); assert.match(texts(), /2-fasl 1-qism oʻchirildi/, 'fasl boʻshadi');
  await say(888, '/start'); await tap(OWNER, 'a:ada'); await say(OWNER, '888'); await tap(OWNER, 'a:add_x:888'); assert.ok(await db.get('SELECT 1 AS x FROM admins')); await tap(OWNER, btn('Ha, olib')); assert.equal(await db.get('SELECT 1 AS x FROM admins'), null);
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-5, 'X', 'https://t.me/x', 0)"); await tap(OWNER, 'a:chd:1'); assert.ok(await db.get('SELECT 1 AS x FROM channels')); await tap(OWNER, btn('Ha, olib')); assert.equal(await db.get('SELECT 1 AS x FROM channels'), null);
  await tap(OWNER, 'a:lock'); await tap(OWNER, btn('Yoʻq')); assert.match(texts(), /Bot ochiq/);
  clean();
});

test('eski videolar zaxira kanalga koʻchadi: 10 tadan, 429 kutiladi, yaroqsizi oʻtkaziladi, kanal almashsa qaytadan', async () => {
  world.chats['@arxiv'] = { id: -9, type: 'channel', title: 'Arxiv' }; world.chats['@boshqa'] = { id: -10, type: 'channel', title: 'Boshqa' };
  await addFilm('Tungi reys', 'kino', 'K1'); await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone');
  for (let n = 2; n <= 14; n++) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (2, 1, :n, :k, :f)", { ':n': n, ':k': n === 3 ? 'document' : 'video', ':f': `E${n}` });
  await tap(OWNER, 'a:sz'); assert.match(texts(), /ulanmagan[\s\S]*<b>15<\/b> ta/); assert.ok(!buttons().some((b) => /koʻchirish/.test(b.text)));
  await tap(OWNER, btn('Zaxira kanalni ulash')); await say(OWNER, '@arxiv'); await tap(OWNER, btn('Eski videolarni koʻchirish (15)')); await tap(OWNER, 'a:cp'); assert.equal(queue.filter((j) => j.name === 'copyOld').length, 1, 'ikkinchi marta boshlanmaydi');
  let once = true; world.fail = (m, p) => { if (p.chat_id !== -9) return null; if (p.video === 'E5' && once) { once = false; return new BotApiError(429, 'Too Many Requests', { retry_after: 50 }); } return p.video === 'E7' ? new BotApiError(400, 'Bad Request: wrong file identifier') : null; };
  const delays = []; calls.length = 0;
  while (queue.length) { const j = queue.shift(); if (j.name !== 'copyOld') continue; delays.push(j.options.delay); await copyTask(j.input); await copyTask(j.input); }
  assert.ok(delays.includes(52)); assert.equal(of('sendDocument').filter((p) => p.chat_id === -9)[0].document, 'E3'); assert.match(texts(), /#102 Pingvin, 1-fasl 14-qism/);
  assert.match(of('sendMessage').at(-1).text, /Koʻchdi: <b>14<\/b>\nKoʻchmadi: 1/);
  assert.deepEqual({ ...(await db.get('SELECT sum(storage_msg_id > 0) AS a, sum(storage_msg_id = 0) AS b FROM episodes')) }, { a: 13, b: 1 }); assert.equal(new Set((await db.all('SELECT storage_msg_id AS s FROM episodes WHERE storage_msg_id > 0')).map((r) => r.s)).size, 13);
  world.fail = null; await tap(OWNER, 'a:setc:storage'); await say(OWNER, '@boshqa'); btn('koʻchirish (15)');
  // Bot kanaldan chiqarilsa toʻxtaydi, qoʻlda ham toʻxtaydi
  await tap(OWNER, btn('koʻchirish (15)')); world.fail = (m, p) => (p.chat_id === -10 ? new BotApiError(403, 'Forbidden: bot was kicked') : null); await copyTask(queue.pop().input); assert.match(texts(), /Koʻchirish toʻxtadi/); assert.equal(queue.length, 0); world.fail = null;
  await tap(OWNER, 'a:sz'); await tap(OWNER, btn('koʻchirish (15)')); await tap(OWNER, 'a:cps'); await copyTask(queue.pop().input); assert.equal(of('sendVideo').length, 0);
  clean();
});

test('zaxira uch fayl: foydalanuvchilar ham tiklanadi, bor yozuvlar ustidan yozilmaydi', async () => {
  await setSetting('storage', { id: -9, title: 'Arxiv' }); await addFilm('Tungi reys'); await say(USER, '/start'); await say(888, '/start'); await tap(USER, 'f:1'); await tap(USER, 'rs:1:5');
  queue.length = 0; calls.length = 0; await backupTask(); while (queue.length) await backupTask(queue.shift().input);
  const files = of('sendDocument').map((p) => p.document); assert.deepEqual(files.map((f) => f.name.split('-')[2]), ['katalog', 'qismlar', 'odamlar']);
  await reset(); await db.run("INSERT INTO users (tg_id, first_name, created_at, last_active_at) VALUES (888, 'Yangi ism', 5, 5)");
  await tap(OWNER, 'a:rst'); for (const [i, f] of files.entries()) { world.files.set(`F${i}`, f.bytes); await say(OWNER, { document: { file_id: `F${i}` } }); assert.match(texts(), /Tiklandi ✅/); }
  assert.equal((await db.get('SELECT first_name AS n FROM users WHERE tg_id = 888')).n, 'Yangi ism'); assert.ok(await db.get('SELECT 1 AS x FROM users WHERE tg_id = 777'));
  assert.equal((await db.get('SELECT stars FROM ratings')).stars, 5); assert.equal((await db.get('SELECT count(*) AS n FROM favorites')).n, 1);
  await say(OWNER, { document: { file_id: 'YOQ' } }); assert.match(texts(), /Tiklanmadi/); await tap(OWNER, 'a:sz'); assert.equal(await db.get("SELECT 1 AS x FROM sessions WHERE step = 'restore'"), null);
  clean();
});

test('fon ishlari: bittasi xato bersa, qolganlari bajariladi', async () => {
  await db.run("INSERT INTO broadcasts (admin_id, message_id, total, created_at, updated_at) VALUES (1, 1, 1, 0, 0)");
  await db.run('ALTER TABLE imports RENAME TO imports_x'); await db.run("INSERT INTO requests (user_id, text, norm, created_at) VALUES (777, 'Dark', 'dark', 0)"); await db.run("INSERT INTO titles (type, name, search, kind, file_id, created_at) VALUES ('kino', 'Dark', 'dark', 'video', 'f', 0)");
  await watchdog(); assert.ok(errors.some((e) => /watchdog/.test(e))); assert.ok(queue.some((j) => j.name === 'broadcast')); assert.match(texts(), /Soʻraganingiz qoʻshildi: <b>Dark/);
});

test('davom ettirish, keyingi qism, janrlar, oʻxshashlari, nom boʻyicha darhol ochilishi', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await say(OWNER, video('E2')); await tap(OWNER, 'a:epdone'); await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (1, 2, 1, 'video', 'S2')");
  await say(USER, '/start'); assert.ok(!buttons().some((b) => /Davom/.test(b.text)));
  await tap(USER, 'so:1:1'); await tap(USER, btn('Keyingi qism')); assert.equal(of('sendVideo')[0].video, 'E2'); await say(USER, '/start'); btn('Davom: Pingvin, 1-fasl 2-qism'); await tap(USER, btn('Davom:')); await tap(USER, btn('2-faslga oʻtish')); assert.equal(of('sendVideo')[0].video, 'S2'); assert.ok(!buttons().some((b) => /Keyingi|oʻtish/.test(b.text)));
  await db.run('DELETE FROM episodes WHERE season = 2'); await say(USER, '/start'); assert.ok(!buttons().some((b) => /Davom/.test(b.text)), 'oʻchirilgan qism taklif qilinmaydi');
  for (let i = 1; i <= 14; i++) await db.run("INSERT INTO titles (type, name, search, kind, file_id, created_at, genre, views) VALUES ('kino', :n, :n, 'video', 'f', 0, :g, :i)", { ':n': `film ${i}`, ':g': i <= 12 ? 'Drama, qoʻrqinchli' : 'komediya', ':i': i });
  await say(USER, 'Kinolar'); await tap(USER, btn('Janr boʻyicha')); btn('Komediya (2)'); await tap(USER, btn('Qoʻrqinchli (12)')); assert.match(texts(), /Sahifa 1\/2/); await tap(USER, btn('Keyingi')); assert.match(texts(), /<b>11\.<\/b> film 2/); await tap(USER, btn('Janrlar')); btn('Drama (12)');
  await say(USER, 'film 14'); assert.equal(of('sendVideo').length, 1, 'aniq nom darhol ochiladi'); await tap(USER, btn('Oʻxshashlari')); assert.match(texts(), /oʻxshashlari[\s\S]*<b>1\.<\/b> film 13$/);
  await say(USER, 'film 1'); assert.equal(of('sendVideo').length, 1, 'nusxalangan nom: boshqalarida ham shu soʻz bor'); await say(USER, 'film'); assert.match(texts(), /Topildi/);
  await tap(USER, 'g:nima'); await tap(USER, 'gl:kino:yoq:1'); btn('Drama (12)');
  clean();
});

test('ulashilgan kino orqali kelgan odam taklifga qoʻshiladi va kino ochiladi', async () => {
  await addFilm('Tungi reys'); await say(USER, '/start'); await tap(USER, 't:1');
  const link = decodeURIComponent(buttons().find((b) => /Ulashish/.test(b.text)).url); const arg = /start=(\w+)/.exec(link)[1]; assert.equal(arg, `101r${USER.toString(36)}`);
  await say(888, `/start ${arg}`); assert.equal(of('sendVideo')[0].video, 'f-Tungi reys'); assert.equal((await db.get('SELECT ref_by AS r FROM users WHERE tg_id = 888')).r, USER);
  await say(USER, `/start ${arg}`); assert.equal((await db.get('SELECT ref_by AS r FROM users WHERE tg_id = 777')).r, null);
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-5, 'X', 'https://t.me/x', 0)"); await say(999, `/start ${arg}`); assert.equal(of('sendVideo').length, 0); world.members.add('-5:999'); await tap(999, 'sub'); assert.equal(of('sendVideo').length, 1);
  clean();
});

test('saqlangan serialga yangi qism: 10 daqiqada yigʻilib, bitta xabar boradi, oʻchirib qoʻysa kelmaydi', async () => {
  await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone'); for (const u of [USER, 888, 889]) { await say(u, '/start'); await tap(u, 'f:1'); }
  const news = async () => { calls.length = 0; for (const j of queue.splice(0)) if (j.name === 'notify') await notifyTask(j.input); };
  await news(); queue.length = 0; world.gone.add(889);
  await tap(OWNER, 'a:se:1:1'); await say(OWNER, video('E2')); await say(OWNER, video('E3')); await tap(OWNER, 'a:epdone'); await tap(OWNER, 'a:se:1:2'); await say(OWNER, video('T1')); await tap(OWNER, 'a:epdone');
  assert.equal(queue.filter((j) => j.name === 'notify').length, 1); assert.equal(queue.find((j) => j.name === 'notify').options.delay, 600);
  await db.run('DELETE FROM episodes WHERE file_id = :f', { ':f': 'E3' }); await news();
  assert.deepEqual(of('sendMessage').map((p) => p.chat_id).sort(), [USER, 888, 889]); assert.match(texts(), /Pingvin<\/b>\n\n1-fasl: 2-qism qoʻshildi\.\n2-fasl: 1-qism qoʻshildi\./); assert.equal((await db.get('SELECT bot_blocked AS b FROM users WHERE tg_id = 889')).b, 1);
  await tap(USER, btn('Koʻrish')); assert.equal(of('sendVideo')[0].video, 'E2'); await tap(USER, 'q:mute:n'); assert.match(texts(), /oʻchirildi/); await tap(USER, 'q:cab'); btn('xabari: oʻchiq');
  await tap(OWNER, 'a:se:1:2'); await say(OWNER, video('T2')); await tap(OWNER, 'a:epdone'); await news(); assert.deepEqual(of('sendMessage').map((p) => p.chat_id), [888]);
  await tap(OWNER, 'a:se:1:2'); await say(OWNER, video('T2b', '2-fasl 2-qism')); await tap(OWNER, 'a:epdone'); await news(); assert.equal(calls.length, 0, 'almashtirilgan qism yangilik emas');
  clean();
});

test('soʻralgan media tasdiqlangach soʻragan odamga xabar boradi', async () => {
  await needOk(); for (const u of [USER, 888]) { await say(u, 'Interstellar'); await tap(u, btn('Soʻrov')); }
  await say(999, 'Inter'); await tap(999, btn('Soʻrov')); await addFilm('Yulduzlararo'); await db.run("UPDATE titles SET alt = 'Interstellar | Интерстеллар', descr = 'x', poster = 'p'");
  const run = async () => { calls.length = 0; for (const j of queue.splice(0)) if (j.name === 'notify') await notifyTask(j.input); };
  await notifyTask({ ok: true }); assert.ok(!/Soʻraganingiz/.test(texts()), 'tasdiqlanmagan media haqida aytilmaydi');
  await tap(OWNER, 'a:okt:1'); await run(); assert.deepEqual(of('sendMessage').map((p) => p.chat_id), [USER, 888, 999]); assert.match(texts(), /Soʻraganingiz qoʻshildi: <b>Yulduzlararo/); await run(); assert.equal(calls.length, 0);
  assert.equal((await db.get('SELECT count(*) AS n FROM requests')).n, 0); await tap(USER, 't:1:k'); assert.equal(of('sendVideo').length, 1);
  clean();
});

test('limit ogohlantirishi va dushanba hisoboti faqat egasiga', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 28, 3, 0, 0) }); // dushanba, Toshkentda 08:00
  await addFilm('Tungi reys'); await say(USER, 'yoq narsa'); await tap(USER, 'rq'); await tap(USER, 't:1'); calls.length = 0;
  await weekly(); assert.equal(calls.length, 0, '09:00 gacha kutadi'); t.mock.timers.setTime(Date.UTC(2026, 11, 28, 4, 30, 0)); await weekly(); await weekly();
  assert.deepEqual(of('sendMessage').map((p) => p.chat_id), [OWNER]); assert.match(texts(), /Haftalik hisobot[\s\S]*1\. Tungi reys: 1[\s\S]*yoq narsa: 1 kishi[\s\S]*Zaxira kanal ulanmagan/);
  const use = (kind, n, day = Math.floor(Date.now() / 86400000)) => db.run('INSERT INTO usage (day, kind, n) VALUES (:d, :k, :n) ON CONFLICT(day, kind) DO UPDATE SET n = :n', { ':d': day, ':k': kind, ':n': n });
  calls.length = 0; await checkLimit(); await use('req', 74000); await use('read', 1000000); await use('write', 99000, 1); await checkLimit(); assert.equal(calls.length, 0, '75% gacha va eski kun boʻyicha jim');
  await use('write', 76000); await checkLimit(); await use('req', 90000); await checkLimit(); assert.deepEqual(of('sendMessage').map((p) => p.chat_id), [OWNER], 'kuniga bir marta');
  assert.match(texts(), /76 foizi[\s\S]*▫️ Soʻrovlar: <b>74%[\s\S]*▫️ Bazadan oʻqish: <b>20%[\s\S]*⚠️ Bazaga yozish: <b>76%/);
  t.mock.timers.setTime(Date.UTC(2026, 11, 29, 4, 30, 0)); calls.length = 0; await checkLimit(); assert.equal(calls.length, 0, 'yangi kun noldan');
  clean();
});

test('asl qismlar soni: yetishmagan qism va fasllar aniq koʻrinadi, raqamlashi boshqacha serial tekshirilmaydi', async () => {
  const add = async (id, name, seasons) => { await db.run("INSERT INTO titles (id, type, multi, name, search, created_at, year) VALUES (:i, 'serial', 1, :n, :n, 0, '2020')", { ':i': id, ':n': name }); await db.run("INSERT INTO ai_items (title_id, status, original, year, updated_at) VALUES (:i, 'done', :n, 2020, 0)", { ':i': id, ':n': name }); for (const [s, n] of seasons) for (let k = 1; k <= n; k++) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (:i, :s, :k, 'video', :f)", { ':i': id, ':s': s, ':k': k, ':f': `${id}-${s}-${k}` }); };
  await add(1, 'Pingvin', [[1, 8], [2, 3]]); await add(2, 'Naruto', [[1, 30]]);
  const eps = (l) => l.flatMap(([season, n]) => Array.from({ length: n }, (_, i) => ({ season, number: i + 1, airstamp: '2020-01-01T00:00:00Z' })));
  world.http = async (u) => { const body = /shows\?q=Pingvin/.test(u) ? [{ show: { id: 7, name: 'Pingvin', premiered: '2020-01-01' } }] : /shows\?q=Naruto/.test(u) ? [{ show: { id: 8, name: 'Naruto', premiered: '2020-01-01' } }] : /shows\/7\/episodes/.test(u) ? [...eps([[1, 8], [2, 8], [3, 4]]), { season: 4, number: 1, airstamp: '2999-01-01T00:00:00Z' }] : eps([[1, 10], [2, 10]]); return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }; };
  await watchdog(); await tap(OWNER, 'a:gp'); assert.match(texts(), /Pingvin<\/b>\n• 2-fasl: <b>4–8-qismlar<\/b> hali yuklanmagan\n• 3-fasl hali yuklanmagan$/); assert.doesNotMatch(texts(), /Naruto/);
  await tap(OWNER, btn('Pingvin')); assert.match(texts(), /⚠️ 2-fasl: <b>4–8/); await tap(USER, 'a:gp'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0);
  clean();
});

test('yangi emojilar: toʻplamga oʻzi qoʻshiladi, 429 dan keyin takrorlanmaydi, admin tanlagani qoladi, tugmada oddiy emoji qolmaydi', async () => {
  world.sets = new Set(['cinego_jonli_by_kinotest_bot']); world.stickers = Array.from({ length: 40 }, (_, i) => ({ custom_emoji_id: String(1000 + i), emoji: 'x' }));
  await tap(OWNER, 'a:bra'); await db.run("INSERT INTO emojis (slot, custom_id) VALUES ('c:🔔', '777'), ('c:🤖', '=')");
  let up = 0; world.fail = (m) => (m === 'addStickerToSet' && ++up === 8 ? new BotApiError(429, 'Too Many Requests: retry after 200', { retry_after: 200 }) : null);
  queue.length = 0; await watchdog(); await watchdog(); assert.equal(queue.filter((j) => j.name === 'brand').length, 1);
  const delays = []; calls.length = 0; while (queue.length) { const j = queue.shift(); if (j.name !== 'brand') continue; delays.push(j.options.delay); await kv.delete('emoji2:lock'); await brandTask(j.input); }
  world.fail = null; assert.ok(delays.includes(210)); assert.equal(world.stickers.length, 72, 'takrorlanmagan'); assert.equal(of('addStickerToSet')[0].sticker.format, 'animated');
  assert.equal(of('sendMessage').length, 1); assert.equal(of('sendMessage')[0].chat_id, OWNER);
  const val = async (c) => (await db.get('SELECT custom_id AS v FROM emojis WHERE slot = :s', { ':s': `c:${c}` }))?.v; assert.equal(await val('🔔'), '777'); assert.equal(await val('🤖'), '='); assert.equal(await val('⚙'), '2062'); assert.equal(await val('🗑'), '2041');
  await kv.delete('emoji2:tick'); await watchdog(); assert.ok(!queue.some((j) => j.name === 'brand'), 'bir marta bajariladi');
  // Asosiy oynalar tugmalarida oddiy emoji qolmagan
  await db.run("DELETE FROM emojis WHERE slot = 'c:🤖'"); await db.run("INSERT INTO emojis (slot, custom_id) VALUES ('c:🤖', '5')"); await addFilm('Tungi reys'); await addFilm('Pingvin', 'serial', 'E1'); await tap(OWNER, 'a:epdone'); await setSetting('storage', { id: -9, title: 'Z' });
  const left = new Set(); const scan = (d) => { for (const b of buttons()) if (/\p{Extended_Pictographic}/u.test(b.text)) left.add(`${d}: ${b.text}`); };
  for (const d of ['home', 'hub:y', 'hub:k', 'set', 'sk', 'sz', 'ad', 'im', 'ai', 'rd:kino:1', 'bm', 'ap', 'bc', 'ch', 'bn', 'sn', 'br', 'rq', 'stat', 'rp', 'md:all:1', 'md:kam:1', 'gp', 'm:1', 'm:2', 'mi:1', 'mv:1', 'mv:2', 'mp:1', 'fe:1:country', 'epdel:2', 'sdl:2', 'qm:1', 'del:1', 'lock', 'setc:storage', 'post:1', 'add']) { await tap(OWNER, `a:${d}`); scan(d); }
  for (const d of ['t:1', 't:2', 'so:2:1', 'q:menu', 'q:cab', 'q:ref', 'q:help', 'm:kino', 'fav:1', 'e:1']) { await tap(USER, d); scan(d); }
  assert.deepEqual([...left], []);
  clean();
});

test('tik posterlar: kengi oʻzi almashadi, shubhalisi tasdiqlanadi, topilmagani aytiladi, eskisi qaytadi', async () => {
  const add = (id, name, type, multi, original, year, st = 'done') => db.batch([
    ['INSERT INTO titles (id, type, multi, name, search, kind, file_id, poster, year, created_at, pending) VALUES (:i, :t, :m, :n, :n, :k, :f, :p, :y, 1, 0)', { ':i': id, ':t': type, ':m': multi, ':n': name, ':k': multi ? null : 'video', ':f': multi ? null : `V${id}`, ':p': `P${id}`, ':y': String(year) }],
    ...(original ? [['INSERT INTO ai_items (title_id, status, original, year, sure, updated_at) VALUES (:i, :s, :o, :y, 100, 1)', { ':i': id, ':s': st, ':o': original, ':y': year }]] : [])]);
  await add(1, 'Boshlanish', 'kino', 0, 'Inception', 2010); await add(2, 'Van pis', 'serial', 1, 'One Piece', 2023); await add(3, 'Tik', 'kino', 0, 'Tall', 2020);
  await add(4, 'Moana', 'mult', 0, 'Moana', 2026); await add(5, 'Yoʻq narsa', 'kino', 0, 'Missing', 2020); await add(6, 'Qoʻlda', 'kino', 0, 'Manual', 2020); await add(7, 'Keng', 'kino', 0, 'Wide', 2020); await add(8, 'Taxmin', 'kino', 0, null, 2019);
  await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (2, 1, 1, 'video', 'E1')");
  for (const i of [1, 2, 4, 5, 6, 7, 8]) world.files.set(`P${i}`, jpeg(1280, 720)); world.files.set('P3', jpeg(800, 1200)); world.files.set('ADMIN', jpeg(1280, 720));
  const M = { Inception: ['Inception', '2010', 'movie', 'Action'], 'One Piece': ['One Piece', '2023–', 'series', 'Action', 'N/A'], Moana: ['Moana', '2026', 'movie', 'Adventure'], Wide: ['Wide', '2020', 'movie', 'Drama'], Guess: ['Guess', '2019', 'movie', 'Drama'] };
  const rec = (k) => { const [Title, Year, Type, Genre, Poster] = M[k]; return { Response: 'True', imdbID: `tt000000${Object.keys(M).indexOf(k)}`, Title, Year, Type, Genre, imdbVotes: '900,000', Poster: Poster || `https://img/${k}.jpg` }; };
  const asked = [];
  world.http = async (u) => {
    asked.push(u); const q = new URL(u).searchParams; const k = Object.keys(M).find((x) => x === q.get('t') || rec(x).imdbID === q.get('i'));
    const show = { id: 9, name: 'One Piece', premiered: '2023-08-31', externals: { imdb: 'tt0000001' }, image: { original: 'https://tvmaze/op.jpg' } };
    return { ok: true, status: 200, json: async () => (/tvmaze/.test(u) ? (/lookup/.test(u) ? show : /One/.test(u) ? [{ show }] : []) : /omdbapi/.test(u) ? (k ? rec(k) : { Response: 'False' }) : {}) };
  };
  for (const u of ['https://img/Inception.jpg', 'https://img/Moana.jpg', 'https://img/Guess.jpg', 'https://tvmaze/op.jpg']) world.dims[u] = { width: 1000, height: 1500 }; world.dims['https://img/Wide.jpg'] = { width: 1500, height: 800 };
  world.ai = () => ({ response: '[{"n":1,"original":"Guess","year":2019,"country":"USA","kind":"serial","sure":90}]' });
  const run = async () => { queue.length = 0; await kv.delete('poster:alive'); await watchdog(); for (let i = 0; i < 20; i++) { const l = queue.splice(0).filter((j) => j.name === 'poster'); if (!l.length) break; for (const j of l) await posterTask(j.input); } };
  const pics = async () => Object.fromEntries((await db.all('SELECT id, poster FROM titles')).map((r) => [r.id, r.poster])); const cover = async (i) => (await db.get('SELECT cover FROM titles WHERE id = :i', { ':i': i })).cover;
  await run(); assert.ok(!asked.some((u) => /omdb/.test(u)) && (await pics())[1] === 'P1', 'kalitsiz ishlamaydi');
  world.secrets = { OMDB_KEY: 'k' }; await tap(OWNER, 'a:mp:6'); await say(OWNER, { photo: [{ file_id: 'ADMIN' }] });
  await run();
  assert.deepEqual(await pics(), { 1: 'tg-https://img/Inception.jpg', 2: 'tg-https://tvmaze/op.jpg', 3: 'P3', 4: 'P4', 5: 'P5', 6: 'ADMIN', 7: 'P7', 8: 'P8' });
  assert.deepEqual([await cover(1), await cover(2), await cover(4)], ['P1', 'P2', null], 'keng rasm video muqovasi boʻlib qoladi');
  assert.deepEqual((await db.all('SELECT title_id, st FROM poster_fix ORDER BY title_id')).map((r) => r.st), ['done', 'done', 'ok', 'ask', 'none', 'keep', 'none', 'ask']);
  await tap(OWNER, 'e:1'); const n = asked.length; await run(); assert.equal(asked.length, n, 'qayta soʻralmaydi');
  // Oyna: tasdiqlash, rad etish, qaytarish
  await say(OWNER, '/admin'); await tap(OWNER, btn('Yuklash vositalari')); await tap(OWNER, btn('Tik posterlar')); assert.match(texts(), /almashtirildi: <b>2<\/b>[\s\S]*tasdiqingiz kerak: <b>2<\/b>[\s\S]*topilmadi: <b>2/);
  await tap(OWNER, btn('Moana')); assert.equal(of('sendPhoto')[0].photo, 'tg-https://img/Moana.jpg'); assert.match(of('sendPhoto')[0].caption, /Moana \(2026\)/); await tap(OWNER, btn('Ha, qoʻyish')); assert.equal((await pics())[4], 'tg-https://img/Moana.jpg');
  await tap(OWNER, 'a:tpn:8'); await tap(OWNER, 'a:tpy:8'); assert.equal((await pics())[8], 'P8'); await tap(OWNER, 'a:tpc:5'); btn('Oʻzim rasm'); btn('Asl nomi');
  await tap(OWNER, 'a:tpc:2'); await tap(OWNER, btn('Eskisini')); assert.equal((await pics())[2], 'P2'); assert.equal(await cover(2), null); await run(); assert.deepEqual([(await pics())[2], (await pics())[8]], ['P2', 'P8'], 'admin tanlagani qayta almashtirilmaydi');
  // Asl nomi keyin toʻgʻrilansa, qayta qidiriladi
  M.Found = ['Found', '2020', 'movie', 'Drama']; world.dims['https://img/Found.jpg'] = { width: 1000, height: 1500 }; await db.run("UPDATE ai_items SET original = 'Found' WHERE title_id = 5"); await run(); assert.equal((await pics())[5], 'tg-https://img/Found.jpg');
  await tap(USER, 'a:tpu:1'); assert.equal((await pics())[1], 'tg-https://img/Inception.jpg'); assert.deepEqual(errors, []);
  // Manba band boʻlsa, afishaga tegilmaydi va keyinroq qayta uriniladi
  await add(9, 'Xato', 'kino', 0, 'Down', 2020); world.files.set('P9', jpeg(1280, 720)); world.http = async () => ({ ok: false, status: 503 }); await run(); assert.deepEqual({ ...(await db.get('SELECT st, tries FROM poster_fix WHERE title_id = 9')) }, { st: 'err', tries: 1 }); assert.equal((await pics())[9], 'P9');
  errors.length = 0; world.secrets = null;
});

test('afisha oynasi: keng va tik rasm alohida almashadi', async () => {
  await addFilm('Pingvin', 'kino', 'F'); const pic = (id, w, h) => ({ photo: [{ file_id: 'kichik', width: 9, height: 9 }, { file_id: id, width: w, height: h }] });
  const row = async () => { const r = await db.get('SELECT poster, cover FROM titles WHERE id = 1'); return [r.poster, r.cover]; };
  // Tik hali yoʻq: keng rasm vaqtincha ikkalasida turadi
  await tap(OWNER, 'a:mp:1'); await tap(OWNER, btn('Gorizontal')); assert.ok(!buttons().some((b) => /Koʻrish|Olib/.test(b.text))); await tap(OWNER, btn('Qoʻshish')); await say(OWNER, pic('K1', 1280, 720)); assert.match(texts(), /Gorizontal afisha saqlandi/); assert.deepEqual(await row(), ['K1', 'K1']);
  await tap(OWNER, 'a:mp:1'); assert.deepEqual(buttons().map((b) => b.text.replace(/^\W+ /, '')), ['Vertikal (9:16)', 'Gorizontal (16:9)', 'Orqaga']); await tap(OWNER, btn('Vertikal')); btn('Koʻrish'); btn('Olib tashlash'); await tap(OWNER, btn('Almashtirish')); await say(OWNER, pic('X', 1280, 720)); assert.match(texts(), /Bu gorizontal rasm/); assert.deepEqual(await row(), ['K1', 'K1']);
  await say(OWNER, pic('T1', 800, 1200)); assert.match(texts(), /Vertikal afisha saqlandi/); assert.deepEqual(await row(), ['T1', 'K1']);
  await tap(OWNER, 'a:mp:1:w'); await say(OWNER, pic('X', 800, 1200)); assert.match(texts(), /Bu vertikal rasm/); await tap(OWNER, 'a:cancel');
  // Tugmasiz: shakliga qarab
  await tap(OWNER, 'a:mp:1'); await say(OWNER, pic('K2', 1920, 1080)); assert.deepEqual(await row(), ['T1', 'K2']); await say(OWNER, { ...pic('T2', 600, 900), caption: '101' }); assert.deepEqual(await row(), ['T2', 'K2']);
  await tap(OWNER, 'a:psv:1:w'); assert.equal(of('sendPhoto')[0].photo, 'K2'); await tap(OWNER, 'a:psv:1:t'); assert.equal(of('sendPhoto')[0].photo, 'T2');
  await tap(USER, 't:1:k'); await tap(OWNER, 'a:psx:1:w'); assert.deepEqual(await row(), ['T2', null]); await tap(OWNER, 'a:mp:1'); assert.match(texts(), /Gorizontal: yoʻq/); await tap(OWNER, 'a:psx:1:t'); assert.deepEqual(await row(), [null, null]);
  await tap(USER, 'a:mp:1:w'); assert.equal(calls.filter((c) => c.method !== 'answerCallbackQuery').length, 0); clean();
});

test('bezaksiz rasmlar: bir marta, faqat rasmi bor joylarga qoʻyiladi va qaytariladi', async () => {
  const get = async (k) => { const r = await db.get('SELECT value FROM settings WHERE key = :k', { ':k': k }); return r && JSON.parse(r.value); };
  const albums = () => calls.filter((c) => c.method === 'sendMediaGroup').length;
  calls.length = 0; await watchdog(); assert.equal(albums(), 0, 'rasmsiz botda ishlamaydi');
  await setSetting('start', { photo: 'eski', text: 'Salom' }); await setSetting('banners', { kino: 'k', umumiy: 'u' });
  world.fail = (m) => (m === 'sendMediaGroup' ? new BotApiError(400, 'Bad Request: failed to get HTTP URL content') : null);
  await watchdog(); assert.equal((await get('start')).photo, 'eski', 'xatoda eski rasm qoladi');
  world.fail = null; calls.length = 0; await watchdog(); await watchdog();
  assert.equal(albums(), 1);
  assert.deepEqual(await get('start'), { text: 'Salom', photo: 'tg-start.jpg' });
  assert.deepEqual(await get('banners'), { kino: 'tg-kino.jpg', umumiy: 'tg-start.jpg' });
  await tap(OWNER, 'a:bno'); assert.deepEqual(await get('banners'), { kino: 'k', umumiy: 'u' }); assert.equal((await get('start')).photo, 'eski');
  await tap(OWNER, 'a:bno'); assert.equal((await get('banners')).kino, 'tg-kino.jpg');
});
