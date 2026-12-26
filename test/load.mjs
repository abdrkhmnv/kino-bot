// Yuk oʻlchovi: bitta foydalanuvchining odatdagi yurishi D1 da nechta qator oʻqishi va yozishi. Ishga tushirish: npm run load
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { getPlatformProxy } from 'wrangler';
registerHooks({ resolve: (s, c, next) => (s === 'sdk' ? { url: new URL('../src/platform.js', import.meta.url).href, shortCircuit: true } : next(s, c)) });
const mf = await getPlatformProxy({ configPath: 'test/load.jsonc', persist: false });
const raw = mf.env.DB;
const stat = { read: 0, write: 0, q: 0 }; let by = {};
const add = (m, sql) => { stat.read += m?.rows_read || 0; stat.write += m?.rows_written || 0; stat.q++; const k = sql.replace(/\s+/g, ' ').slice(0, 90); const b = (by[k] ??= [0, 0, 0]); b[0]++; b[1] += m?.rows_read || 0; b[2] += m?.rows_written || 0; };
const wrap = (st, sql) => ({ raw: st, sql, bind: (...a) => wrap(st.bind(...a), sql),
  async all() { const r = await st.all(); add(r.meta, sql); return r; }, async run() { const r = await st.run(); add(r.meta, sql); return r; }, async first() { const r = await st.all(); add(r.meta, sql); return r.results[0] ?? null; } });
const DB = { prepare: (sql) => wrap(raw.prepare(sql), sql), batch: async (l) => { const rs = await raw.batch(l.map((x) => x.raw)); rs.forEach((r, i) => add(r.meta, l[i].sql)); return rs; } };
const http = await import('node:http'); let mid = 0; let sends = 0;
const srv = http.createServer((q, r) => { q.resume(); q.on('end', () => { sends++; const m = q.url.split('/').pop(); r.setHeader('content-type', 'application/json');
  r.end(JSON.stringify({ ok: true, result: m === 'getMe' ? { id: 1, username: 'b_bot' } : m === 'getChatMember' ? { status: 'member' } : { message_id: ++mid } })); }); }).listen(0);
await new Promise((r) => srv.once('listening', r));
const P = await import('../src/platform.js'); const jobs = [];
P.bind({ DB, TG_API: `http://127.0.0.1:${srv.address().port}`, BOT_TOKEN: '1:T', TASKS: { send: async (x) => { jobs.push(x); } } });
for (const f of fs.readdirSync('migrations').sort()) for (const s of fs.readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '').split(';')) if (s.trim()) await raw.prepare(s).run();
const now = Math.floor(Date.now() / 1000); const USERS = Number(process.env.USERS || 3000);
const bulk = async (list) => { for (let i = 0; i < list.length; i += 200) await raw.batch(list.slice(i, i + 200)); };
const ins = (sql, rows) => bulk(Array.from({ length: Math.ceil(rows.length / 10) }, (_, i) => rows.slice(i * 10, i * 10 + 10)).map((p) => raw.prepare(`${sql} VALUES ${p.map((r) => `(${r.map(() => '?').join(',')})`).join(',')}`).bind(...p.flat())));
await ins('INSERT INTO titles (type, multi, name, search, created_at, kind, file_id)', Array.from({ length: 41 }, (_, i) => [i < 34 ? 'serial' : i < 40 ? 'anime' : 'kino', i < 40 ? 1 : 0, `Nom ${i}`, `nom ${i}`, now, 'video', 'F']));
await ins('INSERT INTO episodes (title_id, season, number, kind, file_id)', Array.from({ length: 1250 }, (_, i) => [1 + (i % 40), 1 + Math.floor(i / 400), 1 + Math.floor(i / 40), 'video', `E${i}`]));
await ins('INSERT INTO users (tg_id, first_name, created_at, last_active_at)', Array.from({ length: USERS }, (_, i) => [1000 + i, 'U', now - i * 60, now - 4000 - i * 60]));
await ins('INSERT INTO views (user_id, title_id, created_at)', Array.from({ length: USERS * 10 }, (_, i) => [1000 + (i % USERS), 1 + ((i * 7) % 41), now - i * 15]));
await ins('INSERT INTO ratings (user_id, title_id, stars, created_at)', Array.from({ length: USERS }, (_, i) => [1000 + i, 1 + (i % 41), 5, now]));
await ins('INSERT INTO emojis (slot, custom_id)', Array.from({ length: 93 }, (_, i) => [`c:x${i}`, '5']));
await ins('INSERT INTO kv (key, value, expires_at)', Array.from({ length: USERS * 3 }, (_, i) => [`k:x${i}`, '1', i % 3 ? null : now + 99999]));
await ins('INSERT INTO channels (chat_id, title, url, created_at)', [[-1, 'A', 'https://t.me/a', now], [-2, 'B', 'https://t.me/b', now], [-3, 'C', 'https://t.me/c', now]]);
await raw.prepare("DELETE FROM settings WHERE key = 'closed'").run();
const onMsg = (await import('../src/bot/handlers/message.js')).default; const onCb = (await import('../src/bot/handlers/callback_query.js')).default; const wd = (await import('../src/bot/tasks/watchdog.js')).default;
const say = (id, text) => onMsg({ message_id: ++mid, chat: { id, type: 'private' }, from: { id, first_name: 'U' }, text });
const tap = (id, data) => onCb({ id: 'q', from: { id, first_name: 'U' }, data, message: { message_id: ++mid, chat: { id, type: 'private' } } });
const eps = async (t) => (await raw.prepare('SELECT id FROM episodes WHERE title_id = ? AND season = 1 ORDER BY number').bind(t).all()).results.map((r) => r.id);
const N = 40; let updates = 0; const t0 = Date.now(); const cpu0 = process.cpuUsage(); by = {}; Object.assign(stat, { read: 0, write: 0, q: 0 }); sends = 0;
for (let u = 0; u < N; u++) {
  const id = 1500 + u; const t = 1 + (u % 34); const e = await eps(t);
  const steps = [['s', '/start'], ['t', 'm:serial'], ['t', 'c:serial:2'], ['t', `t:${t}`], ['t', `so:${t}:1`], ...e.slice(1, 6).map((x) => ['t', `e:${x}`]), ['t', 'home'], ['t', 'm:top'], ['t', 'm:anime'], ['t', 't:36'], ['s', 'nom 5'], ['t', 't:6'], ['t', 'f:6'], ['t', 'home'], ['t', 'm:qosh'], ['t', 'home:e']];
  for (const [k, x] of steps) { if (k === 's') await say(id, x); else await tap(id, x); updates++; }
}
console.log(`bitta odam (${updates / N} ta bosish): oʻqish ${Math.round(stat.read / N)}, yozish ${(stat.write / N).toFixed(1)}, baza soʻrovi ${Math.round(stat.q / N)}`);
const cpu = process.cpuUsage(cpu0); console.log(`har bosishga: protsessor ~${((cpu.user + cpu.system) / 1000 / updates).toFixed(1)} ms (test qobigʻi bilan), Telegram soʻrovi ${(sends / updates).toFixed(1)}`);
console.log(`kunlik bepul limit yetadi: oʻqish boʻyicha ${Math.floor(5e6 / (stat.read / N))} kishi, yozish boʻyicha ${Math.floor(1e5 / (stat.write / N))} kishi, Worker boʻyicha ${Math.floor(1e5 / (updates / N))} kishi`);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).slice(0, 9)) console.log('  oʻqish', String(Math.round(v[1] / N)).padStart(6), k);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1][2] - a[1][2]).slice(0, 7)) console.log('  yozish', (v[2] / N).toFixed(1).padStart(6), k);
const top = Object.entries(by).find(([k]) => k.includes('sum(v.n) OVER'))?.[1][1] || 0; const each = (stat.read - top) / N;
console.log(`Top alohida (kuniga 8 marta): ${top * 8}. Usiz bitta odam: ${Math.round(each)} qator, yetadi: ${Math.floor((5e6 - top * 8) / each)} kishi/kun`);
Object.assign(stat, { read: 0, write: 0, q: 0 }); await P.sweep(); await wd(); console.log(`watchdog: kuniga oʻqish ${stat.read * 288}, yozish ${stat.write * 288}`);
// Broadcast
const { startBroadcast } = await import('../src/bot/lib/admin/broadcast.js'); const bc = (await import('../src/bot/tasks/broadcast.js')).default;
await raw.prepare("INSERT INTO sessions (user_id, step, data, updated_at) VALUES (5375243478, 'bc_ready', '{}', 0)").run(); Object.assign(stat, { read: 0, write: 0, q: 0 });
await startBroadcast(5375243478, 5375243478, { msg: 1 }, 2); let n = 0; let wait = 0; while (jobs.length) { const j = jobs.shift(); if (j.name !== 'broadcast') continue; await bc(j.input); n++; wait += 1; }
console.log(`broadcast ${USERS} kishi: ${n} navbat vazifasi (~${n * 3} amal), oʻqish ${stat.read}, yozish ${stat.write}, eng kamida ${Math.round(wait / 60 * 10) / 10} daqiqa`, JSON.stringify((await raw.prepare('SELECT status, sent FROM broadcasts').all()).results));
srv.close(); await mf.dispose(); process.exit(0);
