import { api, bind, count, kv, saveUsage, sweep, webhookSecret } from './platform.js';
import message from './bot/handlers/message.js';
import callbackQuery from './bot/handlers/callback_query.js';
import myChatMember from './bot/handlers/my_chat_member.js';
import chatJoinRequest from './bot/handlers/chat_join_request.js';
import { OWNER_ID } from './bot/lib/config.js';
import { startPack } from './bot/lib/admin/brand.js';
import { setAppButton, setMenus } from './bot/lib/commands.js';
import { openLink, saveOrigin } from './bot/lib/links.js';
import channelPost from './bot/handlers/channel_post.js';
import scan from './bot/tasks/scan.js';
import brand from './bot/tasks/brand.js';
import aiRun from './bot/tasks/aiRun.js';
import altRun from './bot/tasks/altRun.js';
import autopost from './bot/tasks/autopost.js';
import { initAutopost, moveTo, setMain } from './bot/lib/admin/autopost.js';
import poster from './bot/tasks/poster.js';
import nameList from './bot/tasks/nameList.js';
import importRun from './bot/tasks/importRun.js';
import broadcast from './bot/tasks/broadcast.js';
import watchdog from './bot/tasks/watchdog.js';
import backup from './bot/tasks/backup.js';
import backupEpisodes from './bot/tasks/backupEpisodes.js';
import epSettle from './bot/tasks/epSettle.js';
import notify from './bot/tasks/notify.js';
import copyOld from './bot/tasks/copyOld.js';
import { webapp } from './webapp/api.js';

const HANDLERS = {
  message, callback_query: callbackQuery, my_chat_member: myChatMember, chat_join_request: chatJoinRequest, channel_post: channelPost,
};
const TASKS = { broadcast, watchdog, backup, backupEpisodes, scan, importRun, nameList, aiRun, altRun, autopost, poster, brand, epSettle, notify, copyOld };

// Cron vaqtlari wrangler.jsonc bilan bir xil boʻlsin
const CRONS = { '*/5 * * * *': 'watchdog', '0 22 * * *': 'backup' };

async function setup(origin) {
  const hook = await api.setWebhook({
    url: `${origin}/tg`,
    secret_token: await webhookSecret(),
    allowed_updates: Object.keys(HANDLERS),
    max_connections: 40,
  });
  await saveOrigin(origin);
  await setMenus();
  await setAppButton(origin);
  // Bir marta: CineGo stikerlari toʻplami yaratiladi
  if (await kv.add('brand:stickers', 1)) await startPack(OWNER_ID, 's');
  if (await kv.add('ap:init', 1)) await initAutopost();
  if (await kv.add('ap:main1', 1)) await setMain('cinegouz'); // bir marta: asosiy kanal
  if (await kv.add('ap:move1', 1)) { try { await moveTo('cinegouz'); } catch (e) { console.error('post kanali', e?.description || e); } }
  const me = await api.getMe();
  return { ok: hook, bot: `@${me.username}`, webhook: `${origin}/tg` };
}

async function serve(request, env) {
  const url = new URL(request.url);
  if (!env.BOT_TOKEN) return new Response('BOT_TOKEN sozlanmagan', { status: 503 });

  if (request.method === 'POST' && url.pathname === '/tg') {
    if (request.headers.get('x-telegram-bot-api-secret-token') !== await webhookSecret()) {
      return new Response('forbidden', { status: 403 });
    }
    const update = await request.json();
    const type = Object.keys(HANDLERS).find((k) => update[k]);
    // Xato boʻlsa ham 200 qaytadi: aks holda Telegram shu xabarni qayta-qayta yuboraveradi
    if (type) {
      try { await HANDLERS[type](update[type], { update }); } catch (e) { console.error(type, e?.description || e?.stack || e); }
    }
    return new Response('ok');
  }

  // Majburiy obunadagi bot va ijtimoiy tarmoq havolalari: bosilgani yoziladi, keyin asl manzil ochiladi
  if (request.method === 'GET' && url.pathname.startsWith('/go/')) {
    const to = await openLink(url.pathname);
    return to ? new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
      : new Response('Havola topilmadi', { status: 404 });
  }

  // Mini app
  if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
    const res = await webapp(request, url, env.BOT_TOKEN);
    if (res) return res;
  }

  // GitHub Actions har yuklashdan keyin shu manzilni chaqirib, webhookni oʻrnatadi
  if (url.pathname === '/setup' && url.searchParams.get('key') === await webhookSecret()) {
    try { return Response.json(await setup(url.origin)); } catch (e) {
      return Response.json({ ok: false, error: e?.description || String(e) }, { status: 500 });
    }
  }
  return new Response('Kino-bot ishlayapti');
}

export default {
  async fetch(request, env, ctx) {
    bind(env);
    count('req', 1);
    try { return await serve(request, env); } finally { ctx.waitUntil(saveUsage()); }
  },

  async scheduled(controller, env) {
    bind(env);
    count('req', 1);
    const name = CRONS[controller.cron];
    if (name === 'watchdog') await sweep();
    try { if (name) await TASKS[name]({}, { task: { name } }); } finally { await saveUsage(); }
  },

  // Platforma vazifani qayta urinmaydi: broadcast oʻzini oʻzi davom ettiradi, uzilsa watchdog tiklaydi
  async queue(batch, env) {
    bind(env);
    count('req', 1);
    for (const msg of batch.messages) {
      const { name, input } = msg.body || {};
      try { if (TASKS[name]) await TASKS[name](input || {}, { task: { name } }); } catch (e) { console.error('task', name, e?.description || e?.stack || e); }
      msg.ack();
    }
    await saveUsage();
  },
};
