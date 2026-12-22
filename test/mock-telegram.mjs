// Soxta Telegram Bot API: wrangler dev bilan sinov uchun (npm run e2e)
import http from 'node:http';
import fs from 'node:fs';
let id = 5000; const log = [];
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const method = req.url.split('/').pop();
  let p = {}; try { p = JSON.parse(body); } catch { p = { raw: body.slice(0, 200) }; }
  log.push({ method, p }); fs.writeFileSync(new URL('../.wrangler/calls.json', import.meta.url), JSON.stringify(log));
  const r = { getMe: { id: 1, username: 'kinotest_bot' }, getChatMember: { status: p.user_id === 1 ? 'administrator' : 'member' },
    getChat: { id: -100, type: 'channel', title: 'Test kanal', username: 'testkanal' }, setWebhook: true, setMyCommands: true, answerCallbackQuery: true }[method] ?? { message_id: ++id };
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result: r }));
}).listen(8899);
