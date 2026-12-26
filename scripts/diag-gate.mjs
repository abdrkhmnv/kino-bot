// Majburiy obuna diagnostikasi. Repo ochiq: nom, havola va raqamlar chiqarilmaydi, faqat holat.
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const rows = JSON.parse(raw.slice(raw.indexOf('['))).flatMap((r) => r.results);
const tg = async (m, p = {}) => {
  const r = await (await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) })).json();
  return r.ok ? r.result : { error: String(r.description).replace(/@\w+|-?\d{6,}/g, '***') };
};
const me = await tg('getMe');
const wh = await tg('getWebhookInfo');
console.log('GATE', JSON.stringify({ groups: me.can_join_groups, pending: wh.pending_update_count, lastErr: wh.last_error_message, errAgo: wh.last_error_date && Math.round(Date.now() / 1000 - wh.last_error_date), updates: wh.allowed_updates }));
const OWNER = 5375243478;
for (const c of rows) {
  const out = { id: c.id, kind: c.kind, req: c.req, active: c.active, seen: c.seen, joined: c.joined, steps: c.steps, closed: c.closed, invite: /t\.me\/\+/.test(c.url), telegramUrl: /^https:\/\/t\.me\//.test(c.url), nameEndsBot: /bot\/?(\?.*)?$/i.test(c.url) };
  if (c.kind === 'channel' || c.kind === 'group') {
    const chat = await tg('getChat', { chat_id: c.chat_id });
    const mine = await tg('getChatMember', { chat_id: c.chat_id, user_id: me.id });
    const own = await tg('getChatMember', { chat_id: c.chat_id, user_id: OWNER });
    Object.assign(out, { type: chat.type, error: chat.error, public: !!chat.username, urlOk: chat.username ? c.url === `https://t.me/${chat.username}` : undefined, byReq: chat.join_by_request, bot: mine.status || mine.error, can_post: mine.can_post_messages, brandName: /cine\s*go/i.test(chat.title || '') || /cine_?go/i.test(chat.username || ''), invite_right: mine.can_invite_users, owner: own.status || own.error });
  } else if (c.kind !== '-') {
    const m = /^https:\/\/t\.me\/([A-Za-z]\w{3,31})/.exec(c.url);
    if (m) { const chat = await tg('getChat', { chat_id: `@${m[1]}` }); out.really = chat.type || chat.error; }
  }
  console.log('GATE', JSON.stringify(out));
}
const main = await tg('getChat', { chat_id: '@cinegouz' });
const mm = main.id ? await tg('getChatMember', { chat_id: main.id, user_id: me.id }) : {};
console.log('GATE asosiy', JSON.stringify({ type: main.type || main.error, brand: /cine\s*go/i.test(main.title || ''), sameAsGate: rows.find((r) => r.chat_id === main.id)?.id ?? null, bot: mm.status || mm.error, can_post: mm.can_post_messages }));
