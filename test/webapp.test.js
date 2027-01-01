import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { calls, db, kv, reset, world } from './sdk.js';
import { webapp } from '../src/webapp/api.js';
import { checkInitData } from '../src/webapp/auth.js';
import { PAGE } from '../src/webapp/page.js';
import { setAppButton } from '../src/bot/lib/commands.js';
import onMessage from '../src/bot/handlers/message.js';
import { OWNER_ID as OWNER } from '../src/bot/lib/config.js';

const TOKEN = '123:TEST'; const USER = 777; const ADMIN = 888;
const now = () => Math.floor(Date.now() / 1000);
// Telegram initData ni xuddi shunday imzolaydi
function sign(id, { token = TOKEN, at = now() } = {}) {
  const p = { auth_date: String(at), query_id: 'AAE', signature: 'x_y', user: JSON.stringify({ id, first_name: 'Ali & Vali' }) };
  const text = Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...p, hash: createHmac('sha256', key).update(text).digest('hex') }).toString();
}
const ask = async (path, { init = sign(OWNER), body } = {}) => {
  const url = new URL(`https://bot.test${path}`);
  return webapp(new Request(url, { method: body ? 'POST' : 'GET', headers: { 'x-init-data': init }, body: body && JSON.stringify(body) }), url, TOKEN);
};
const get = async (path, o) => { const r = await ask(`/app/api/${path}`, o); return { status: r.status, ...await r.json() }; };

async function add(name, o = {}) {
  const t = { type: 'kino', multi: 0, pending: 0, poster: `P-${name}`, genre: 'drama, jangari', ...o };
  const r = await db.run(`INSERT INTO titles (type, multi, name, search, kind, file_id, poster, genre, year, descr, created_at, pending) VALUES (:t, :m, :n, :s, 'video', :f, :p, :g, '2024', 'Tavsif', 1, :w)`,
    { ':t': t.type, ':m': t.multi, ':n': name, ':s': name.toLowerCase(), ':f': `F-${name}`, ':p': t.poster, ':g': t.genre, ':w': t.pending });
  return r.lastInsertRowid;
}
beforeEach(async () => {
  await reset();
  await db.run("DELETE FROM settings WHERE key IN ('closed', 'soon')");
  await db.run('INSERT INTO admins (tg_id, name, created_at) VALUES (:i, :n, 1)', { ':i': ADMIN, ':n': 'A' });
  for (const id of [OWNER, ADMIN, USER]) await db.run("INSERT INTO users (tg_id, first_name, created_at, last_active_at) VALUES (:i, 'U', 1, 1)", { ':i': id });
});

test('mini app: hammaga ochiq, lekin cheklov, yopiq bot va majburiy obuna amal qiladi', async () => {
  const id = await add('Reys'); const user = { init: sign(USER) };
  assert.equal((await get('home', user)).status, 200);
  assert.ok((await db.get('SELECT last_active_at AS a FROM users WHERE tg_id = :u', { ':u': USER })).a > 1);
  assert.equal((await get('watch', { ...user, body: { id } })).ok, true);
  // hech bir manzil va amal aylanib oʻtib boʻlmaydi
  const blocked = async (code) => {
    calls.length = 0;
    for (const p of ['home', 'list?type=kino', 'search?q=reys', `title?id=${id}`, 'random?type=kino', 'favs', 'extra', 'home?check=1']) {
      const r = await get(p, user); assert.deepEqual([r.status, r.code], [403, code], p);
    }
    for (const p of ['watch', 'fav', 'mute', 'request', 'rate']) assert.equal((await get(p, { ...user, body: { id } })).code, code, p);
    assert.ok(!calls.some((c) => /^send|^copy/.test(c.method)));
    assert.equal((await db.get('SELECT count(*) AS n FROM favorites')).n, 0);
    assert.equal((await get('home', { init: sign(ADMIN) })).status, 200); // adminga tegishli emas
  };
  await db.run('UPDATE users SET ban_until = -1 WHERE tg_id = :u', { ':u': USER }); await blocked('ban');
  await db.run('UPDATE users SET ban_until = NULL');
  await db.run("INSERT INTO settings (key, value) VALUES ('closed', 'true')"); await blocked('closed');
  await db.run("DELETE FROM settings WHERE key = 'closed'");
  await db.run("INSERT INTO channels (chat_id, title, url, created_at) VALUES (-100, 'Kanal', 'https://t.me/kanal', 1)"); await blocked('gate');
  assert.deepEqual((await get('home', user)).links, [{ title: 'Kanal', url: 'https://t.me/kanal', kind: 'channel' }]);
  world.members.add(`-100:${USER}`);
  assert.equal((await get('home?check=1', user)).status, 200);
  assert.equal((await get(`title?id=${id}`, user)).status, 200);
});

test('mini app: soxta, oʻzgartirilgan yoki eskirgan imzo oʻtmaydi', async () => {
  const good = sign(OWNER);
  assert.equal((await checkInitData(good, TOKEN)).id, OWNER);
  const p = new URLSearchParams(sign(USER)); p.set('user', JSON.stringify({ id: OWNER }));
  const twice = new URLSearchParams(sign(USER)); twice.append('user', JSON.stringify({ id: OWNER }));
  for (const bad of ['', 'hash=1', p.toString(), twice.toString(), sign(OWNER, { token: '9:X' }), sign(OWNER, { at: now() - 90000 }), good.replace(/hash=[^&]+/, `hash=${'0'.repeat(64)}`)]) {
    assert.equal((await get('home', { init: bad })).status, 401);
  }
});

test('mini app: tugma hammaga chiqadi, bot yopiq boʻlsa chiqmaydi', async () => {
  await kv.set('origin', 'https://bot.test');
  const start = async (id, text = '/start') => {
    calls.length = 0;
    await onMessage({ message_id: 1, chat: { id, type: 'private' }, from: { id, first_name: 'U' }, text });
    return calls.flatMap((c) => (c.params?.reply_markup?.inline_keyboard || []).flat()).filter((b) => b.web_app).map((b) => b.web_app.url);
  };
  assert.deepEqual(await start(OWNER), ['https://bot.test/app']);
  assert.deepEqual(await start(ADMIN), ['https://bot.test/app']);
  assert.deepEqual(await start(ADMIN, '/admin'), ['https://bot.test/app']);
  assert.deepEqual(await start(USER), ['https://bot.test/app']);
  await db.run("INSERT INTO settings (key, value) VALUES ('closed', 'true')");
  assert.deepEqual(await start(USER), []);
});

test('mini app: katalog, janr, sahifa, qidiruv; tasdiqlanmagani va “tez orada” boʻlimi koʻrinmaydi', async () => {
  for (let i = 1; i <= 25; i++) await add(`Film ${i}`, { genre: i === 1 ? 'Komediya' : 'drama' });
  const hidden = await add('Yashirin', { pending: 1 });
  await add('Naruto', { type: 'anime' });
  const one = await get('list?type=kino');
  assert.deepEqual([one.items.length, one.total, one.more, one.items[0].name], [24, 25, true, 'Film 25']);
  const two = await get('list?type=kino&page=2');
  assert.deepEqual([two.items.map((t) => t.name), two.more], [['Film 1'], false]);
  assert.deepEqual((await get('list?type=kino&genre=komediya')).items.map((t) => t.name), ['Film 1']);
  assert.equal((await get('list?type=constructor')).status, 404);
  assert.equal((await get(`title?id=${hidden}`)).status, 404);
  assert.deepEqual((await get('search?q=yashirin')).items, []);
  assert.deepEqual((await get('search?q=naruto')).items.map((t) => t.name), ['Naruto']);
  assert.deepEqual((await get('search?q=narutto')).items.map((t) => t.name), ['Naruto']);
  await db.run(`INSERT INTO settings (key, value) VALUES ('soon', '{"kino":true}')`);
  assert.equal((await get('list?type=kino')).soon, true);
  const h = await get('home');
  assert.equal(h.sections.find((s) => s.key === 'kino').n, null);
  assert.deepEqual(h.fresh.map((t) => t.name), ['Naruto']);
});

test('mini app: kino va qism botga video boʻlib boradi, saqlash va davom ettirish', async () => {
  const film = await add('Reys'); const ser = await add('Mahalla', { type: 'serial', multi: 1 });
  for (const [s, n] of [[1, 1], [1, 2], [2, 1]]) await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id) VALUES (:t, :s, :n, 'video', :f)", { ':t': ser, ':s': s, ':n': n, ':f': `E${s}${n}` });
  const sent = () => calls.filter((c) => c.method === 'sendVideo').map((c) => [c.params.chat_id, c.params.video]);
  calls.length = 0;
  assert.equal((await get('watch', { init: sign(ADMIN), body: { id: film } })).ok, true);
  const card = await get(`title?id=${ser}`, { init: sign(ADMIN) });
  assert.deepEqual(card.seasons.map((s) => [s.n, s.eps.map((e) => e[1])]), [[1, [1, 2]], [2, [1]]]);
  assert.equal((await get('watch', { init: sign(ADMIN), body: { ep: card.seasons[1].eps[0][0] } })).ok, true);
  assert.deepEqual(sent(), [[ADMIN, 'F-Reys'], [ADMIN, 'E21']]);
  const h = await get('home', { init: sign(ADMIN) });
  assert.deepEqual([h.last.name, h.last.season, h.last.number], ['Mahalla', 2, 1]);
  assert.equal((await get('watch', { body: { id: ser } })).status, 404); // serialda qism tanlanadi
  assert.equal((await get('watch', { body: { id: 9999 } })).status, 404);
  world.gone.add(OWNER);
  assert.equal((await get('watch', { body: { id: film } })).status, 409);
  assert.equal((await get('fav', { body: { id: film } })).on, true);
  assert.deepEqual((await get('favs')).items.map((t) => t.name), ['Reys']);
  assert.equal((await get(`title?id=${film}`)).fav, true);
  assert.equal((await get('fav', { body: { id: film } })).on, false);
});

test('mini app: afisha faqat imzolangan manzildan, token hech qayerda chiqmaydi', async () => {
  const id = await add('Reys'); world.files.set('P-Reys', new Uint8Array([255, 216, 255]));
  const t = await get(`title?id=${id}`);
  const r = await ask(t.img, { init: '' });
  assert.deepEqual([r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength], [200, 'image/jpeg', 3]);
  assert.equal((await ask(`/app/img/${id}/${'0'.repeat(32)}`)).status, 404);
  await db.run("UPDATE titles SET poster = 'YANGI'"); // afisha almashsa, manzil ham almashadi
  assert.notEqual((await get(`title?id=${id}`)).img, t.img);
  assert.equal((await ask(t.img)).status, 404);
  assert.ok(!JSON.stringify(t).includes(TOKEN) && !JSON.stringify(t).includes('F-Reys'));
});

test('mini app: sahifa skripti sintaksisi toʻgʻri, notanish manzil index.js ga qoladi', async () => {
  const r = await ask('/app');
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.doesNotThrow(() => new Function(PAGE.match(/<script>([\s\S]+)<\/script>/)[1]));
  assert.equal(await ask('/app/boshqa'), null);
});

test('mini app: slayd uchun keng rasm, trend belgisi va tasodifiy media', async () => {
  const a = await add('Reys'); const b = await add('Odisseya'); const ser = await add('Mahalla', { type: 'serial', multi: 1 });
  await db.run("UPDATE titles SET cover = 'W-Reys' WHERE id = :i", { ':i': a });
  assert.equal((await get('random?type=serial')).status, 404); // qismi yoʻq serial tushmaydi
  await db.run("INSERT INTO episodes (title_id, season, number, kind, file_id, cover) VALUES (:t, 1, 1, 'video', 'E', 'W-Qism')", { ':t': ser });
  for (const [u, t] of [[1, a], [2, a], [1, b], [1, b]]) await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :n)', { ':u': u, ':t': t, ':n': now() });
  await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (1, :t, :n), (2, :t, :n)', { ':t': ser, ':n': now() - 6 * 86400 });
  await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (2, :t, :n)', { ':t': b, ':n': now() - 8 * 86400 }); // bir haftadan eski: sanalmaydi
  const h = await get('home');
  assert.deepEqual(h.fresh.map((t) => [t.name, !!t.wide, t.hot]), [['Mahalla', true, true], ['Odisseya', false, true], ['Reys', true, true]]);
  world.files.set('W-Reys', new Uint8Array([1])); world.files.set('W-Qism', new Uint8Array([1, 2])); world.files.set('P-Reys', new Uint8Array([1, 2, 3]));
  const size = async (p) => { const r = await ask(p, { init: '' }); return r.status === 200 ? (await r.arrayBuffer()).byteLength : r.status; };
  assert.deepEqual([await size(h.fresh[2].wide), await size(h.fresh[0].wide), await size(h.fresh[2].img)], [1, 2, 3]);
  assert.equal(await size(h.fresh[2].wide.replace('/w', '/')), 404); // imzo rasm turiga bogʻlangan
  for (let i = 0; i < 5; i++) assert.equal((await get(`random?type=kino&not=${a}`)).id, b);
  assert.equal((await get(`random?type=serial&not=${ser}`)).id, ser);
  for (const t of ['anime', 'yoq']) assert.equal((await get(`random?type=${t}`)).status, 404);
});

test('mini app: xabar maydoni yonidagi tugma hammaga mini app ochadi', async () => {
  await setAppButton('http://localhost:8787');
  assert.equal(calls.length, 0); // Telegram faqat https ni qabul qiladi
  await setAppButton('https://bot.test');
  assert.deepEqual(calls.map((c) => [c.method, c.params]), [['setChatMenuButton', { menu_button: { type: 'web_app', text: 'Mini ilova', web_app: { url: 'https://bot.test/app' } } }]]);
});

test('mini app: qoʻshimcha boʻlimi botdagi kabinet va donat bilan bir xil', async () => {
  const a = await add('Reys'); const me = { init: sign(USER) };
  await get('watch', { ...me, body: { id: a } }); await get('fav', { ...me, body: { id: a } });
  await db.run('UPDATE users SET ref_by = :u WHERE tg_id = :a', { ':u': USER, ':a': ADMIN });
  const x = await get('extra', me);
  assert.deepEqual([x.id, x.name, x.since, x.seen, x.fav, x.rated, x.invited, x.mute, x.donat], [USER, 'Ali & Vali', '01.01.1970', 1, 1, 0, 1, false, '']);
  assert.equal(x.link, `https://t.me/kinotest_bot?start=r${USER}`);
  assert.match(x.help, /bot oʻzi topadi/);
  await db.run("INSERT INTO settings (key, value) VALUES ('donat', :v)", { ':v': JSON.stringify('Karta: 8600 0000 0000 0000') });
  assert.equal((await get('extra', me)).donat, 'Karta: 8600 0000 0000 0000');
  assert.equal((await get('mute', { ...me, body: { on: true } })).mute, true);
  assert.equal((await get('extra', me)).mute, true);
  assert.equal((await get('extra', { init: sign(ADMIN) })).mute, false); // boshqa odamniki oʻzgarmaydi
  assert.equal((await get('mute', { ...me, body: { on: false } })).mute, false);
  assert.equal((await get('mute', { init: sign(4242), body: { on: true } })).status, 409); // botda yoʻq odam
});

test('mini app: topilmagan nomga soʻrov bot roʻyxatiga tushadi, qoʻshilsa xabar boradi', async () => {
  const me = { init: sign(USER) }; await add('Naruto');
  assert.deepEqual([(await get('search?q=naruto', me)).exact, (await get('search?q=narutto', me)).exact, (await get('search?q=yoqkino', me)).items.length], [true, false, 0]);
  const wish = (q, o = me) => get('request', { ...o, body: { q } });
  assert.equal((await wish('  Yulduzlar   jangi ')).ok, true);
  assert.equal((await wish('yulduzlar jangi')).ok, true); // takrori yozilmaydi
  assert.deepEqual(await db.all('SELECT user_id, text, norm FROM requests'), [{ user_id: USER, text: 'Yulduzlar jangi', norm: 'yulduzlar jangi' }]);
  for (const bad of ['', ' ', '!!!', null]) assert.equal((await wish(bad)).status, 400);
  assert.equal((await wish('Kino', { init: sign(4242) })).status, 409); // botda yoʻq odamga xabar yuborib boʻlmaydi
  const { answerRequests } = await import('../src/bot/lib/notify.js');
  await add('Yulduzlar jangi'); calls.length = 0; await answerRequests();
  assert.ok(calls.some((c) => c.params.chat_id === USER && /Soʻraganingiz qoʻshildi/.test(c.params.text)));
  assert.equal((await db.get('SELECT count(*) AS n FROM requests')).n, 0);
  for (let i = 0; i < 20; i++) assert.equal((await wish(`Film nomi ${i}`)).ok, true);
  assert.equal((await wish('Yana bitta')).status, 429);
  assert.equal((await wish('Film nomi 3')).ok, true);
});

test('mini app: trend belgisi hafta topining hammasida va yana bir nechta koʻp ochilganida', async () => {
  const ids = []; for (let i = 0; i < 130; i++) ids.push(await add(`Film ${i}`));
  const view = (t, people, at = now()) => Promise.all([...Array(people).keys()].map((u) => db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :n)', { ':u': u + 1, ':t': t, ':n': at })));
  for (let i = 0; i < 25; i++) await view(ids[i], 30 - i); // 0..9 top, 10..19 qoʻshimcha, 20..24 sigʻmaydi
  await view(ids[40], 1); await view(ids[41], 50, now() - 8 * 86400);
  const { trending, weekTop } = await import('../src/bot/lib/catalog.js');
  const hot = await trending();
  assert.deepEqual([...hot].sort((a, b) => a - b), ids.slice(0, 20));
  assert.ok((await weekTop(10)).every((r) => hot.has(r.id)));
  assert.ok((await get('home')).top.every((t) => t.hot));
});

test('mini app: kichik katalogda trend belgisi koʻpayib ketmaydi, bitta odam topdan tashqarida trend qila olmaydi', async () => {
  const ids = []; for (let i = 0; i < 20; i++) ids.push(await add(`Film ${i}`));
  for (let i = 0; i < 20; i++) for (let u = 1; u <= 21 - i; u++) await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :n)', { ':u': u, ':t': ids[i], ':n': now() });
  const { trending } = await import('../src/bot/lib/catalog.js');
  assert.equal((await trending()).size, 12);
});

test('mini app: hafta topidagi medialarda ham keng rasm manzili bor', async () => {
  const a = await add('Reys'); const b = await add('Odisseya');
  await db.run("UPDATE titles SET cover = 'W-Reys' WHERE id = :i", { ':i': a });
  for (const [u, t] of [[1, a], [2, a], [1, b]]) await db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :n)', { ':u': u, ':t': t, ':n': now() });
  const h = await get('home');
  assert.deepEqual(h.top.map((t) => [t.name, !!t.wide]), [['Reys', true], ['Odisseya', false]]);
  world.files.set('W-Reys', new Uint8Array([1]));
  assert.equal((await ask(h.top[0].wide, { init: '' })).status, 200);
});

test('mini app: baholash botdagi bilan bitta bazaga yoziladi, ulashish havolasi odamniki', async () => {
  const id = await add('Reys'); const me = { init: sign(USER) };
  let t = await get(`title?id=${id}`, me);
  assert.deepEqual([t.mine, t.rate.n], [0, 0]);
  assert.match(decodeURIComponent(t.share), new RegExp(`^https://t\\.me/share/url\\?url=https://t\\.me/\\w+\\?start=\\w+r${USER.toString(36)}&text=Reys$`));
  assert.deepEqual(await get('rate', { ...me, body: { id, stars: 4 } }), { status: 200, mine: 4, rate: { a: 4, n: 1 } });
  assert.deepEqual((await get('rate', { ...me, body: { id, stars: 2 } })).rate, { a: 2, n: 1 }); // qayta baholasa, almashadi
  assert.equal((await get('rate', { body: { id, stars: 5 } })).rate.a, 3.5);
  t = await get(`title?id=${id}`, me);
  assert.deepEqual([t.mine, t.rate], [2, { a: 3.5, n: 2 }]);
  for (const stars of [0, 6, 2.5, '5', null]) assert.equal((await get('rate', { ...me, body: { id, stars } })).status, 400);
  assert.equal((await get('rate', { ...me, body: { id: 9999, stars: 5 } })).status, 404);
  assert.equal((await get('rate', { ...me, body: { id: await add('Yashirin', { pending: 1 }), stars: 5 } })).status, 404);
  assert.equal((await db.get('SELECT count(*) AS n FROM ratings')).n, 2);
});

const look = (u, t, at = now()) => db.run('INSERT INTO views (user_id, title_id, created_at) VALUES (:u, :t, :n)', { ':u': u, ':t': t, ':n': at });
test('mini app: oxirgi koʻrilganlar faqat odamning oʻziniki, yangisi birinchi, takrorsiz', async () => {
  const me = { init: sign(USER) }; const a = await add('A'); const b = await add('B'); const c = await add('C'); const p = await add('P', { pending: 1 });
  await look(USER, a, now() - 500); await look(USER, b, now() - 400); await look(USER, a, now() - 10); await look(USER, p); await look(ADMIN, c);
  assert.deepEqual((await get('seen', me)).items.map((t) => t.name), ['A', 'B']);
  assert.deepEqual((await get('home', me)).seen.map((t) => t.name), ['A', 'B']);
});

test('mini app: sizga mos odamning didiga qarab tanlaydi, koʻrganini va yoqmaganini taklif qilmaydi', async () => {
  const me = { init: sign(USER) };
  const f = []; for (let i = 0; i < 6; i++) f.push(await add(`Fantastika ${i}`, { genre: 'fantastika' }));
  const d = []; for (let i = 0; i < 6; i++) d.push(await add(`Qoʻrqinch ${i}`, { genre: 'qoʻrqinchli' }));
  await add('Boʻsh serial', { type: 'serial', multi: 1, genre: 'fantastika' }); await add('Yashirin', { pending: 1, genre: 'fantastika' });
  assert.deepEqual((await get('home', me)).you, []); // hali didi nomaʼlum
  await look(USER, f[0]); assert.deepEqual((await get('home', me)).you, []);
  await look(USER, f[1]); await look(USER, d[0]);
  await get('rate', { ...me, body: { id: d[0], stars: 1 } }); await get('rate', { ...me, body: { id: f[0], stars: 5 } });
  const you = (await get('home', me)).you.map((t) => t.name);
  assert.deepEqual(you.slice(0, 4).sort(), ['Fantastika 2', 'Fantastika 3', 'Fantastika 4', 'Fantastika 5']);
  assert.ok(!you.some((n) => ['Fantastika 0', 'Fantastika 1', 'Boʻsh serial', 'Yashirin'].includes(n) || n.startsWith('Qoʻrqinch')));
  assert.deepEqual((await get('home', { init: sign(ADMIN) })).you, []); // boshqa odamga taʼsir qilmaydi
});
