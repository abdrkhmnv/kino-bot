import { api, db } from 'sdk';
import { TYPES } from '../bot/lib/config.js';
import { codeOf, cut, norm, nowSec } from '../bot/lib/util.js';
import { getSetting, isAdmin } from '../bot/lib/store.js';
import { deepLink, isGone, loadEmojis } from '../bot/lib/tg.js';
import { yearOf } from '../bot/lib/meta.js';
import { genresOf, getTitle, gkey, openEpisode, openTitle, soonSections, toggleFavorite, trending, weekTop } from '../bot/lib/catalog.js';
import { cabinetData, DEFAULT_HELP, PLAYABLE } from '../bot/lib/extra.js';
import { banned, banOf, banText } from '../bot/lib/guard.js';
import { CLOSED_ALERT, isClosed } from '../bot/lib/closed.js';
import { missingChannels } from '../bot/lib/gate.js';
import { lookup } from '../bot/lib/search.js';
import { checkInitData, imageSign } from './auth.js';
import { PAGE } from './page.js';

// Mini app: /app sahifa, /app/api/* maʼlumot, /app/img/* afishalar.
// Hammaga ochiq. Botdagi tartib shu yerda ham amal qiladi: cheklov, yopiq bot, majburiy obuna. Adminlarga tegishli emas.
// Yoʻl ochiq boʻlsa null, aks holda rad javobi. fresh: “Tekshirish” bosildi, obuna keshsiz tekshiriladi
async function refuse(userId, fresh) {
  if (await isAdmin(userId)) return null;
  const ban = await banOf(userId);
  if (banned(ban)) return { error: banText(ban), code: 'ban' };
  if (await isClosed()) return { error: CLOSED_ALERT, code: 'closed' };
  const missing = await missingChannels(userId, fresh);
  return missing.length ? { error: 'Mini ilovadan foydalanish uchun quyidagilarni bajaring, keyin “Tekshirish” ni bosing.', code: 'gate', links: missing.map((c) => ({ title: c.title, url: c.url, kind: c.kind })) } : null;
}

const PER_PAGE = 24;
const COLS = 't.id, t.name, t.type, t.year, t.info, t.imdb, coalesce(t.poster, t.cover) AS pic';
// Slayd uchun keng (16:9) rasm: video muqovasi, serialda boʻlmasa birinchi muqovali qismniki
const WIDE = 'coalesce(t.cover, (SELECT e.cover FROM episodes e WHERE e.title_id = t.id AND e.cover IS NOT NULL ORDER BY e.season, e.number LIMIT 1))';
const SLIDES = 8;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const CSP = "default-src 'none'; script-src 'unsafe-inline' https://telegram.org; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

// Roʻyxatdagi bitta media
async function tile(t, token, hot) {
  return {
    hot: hot.has(t.id),
    id: t.id, name: t.name, type: TYPES[t.type]?.one || '', year: yearOf(t) || '', imdb: t.imdb || '',
    img: t.pic ? `/app/img/${t.id}/${await imageSign(token, t.id, t.pic)}` : null,
  };
}
async function tiles(rows, token) {
  const hot = await trending();
  return Promise.all(rows.map((t) => tile(t, token, hot)));
}
const one = async (t, token) => (await tiles([t], token))[0];

// Berilgan tartibdagi idlar boʻyicha
async function byIds(ids, token) {
  if (!ids.length) return [];
  const rows = await db.all(`SELECT ${COLS} FROM titles t WHERE t.pending = 0 AND t.id IN (${ids.map(Number).join(', ')})`);
  return tiles(ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean), token);
}

// Keng (16:9) rasm manzili: asosiy sahifadagi ekran uchun
async function wides(items, token) {
  if (!items.length) return items;
  const rows = await db.all(`SELECT t.id, ${WIDE} AS wide FROM titles t WHERE t.id IN (${items.map((x) => x.id).join(', ')})`);
  return Promise.all(items.map(async (x) => {
    const wide = rows.find((r) => r.id === x.id)?.wide;
    return { ...x, wide: wide ? `/app/img/w${x.id}/${await imageSign(token, `w${x.id}`, wide)}` : null };
  }));
}

async function home(userId, token) {
  // Faollik statistikasi va bepul limit ogohlantirishi mini app odamlarini ham sanasin (faqat botda bor odam)
  await db.run('UPDATE users SET last_active_at = :now WHERE tg_id = :u AND last_active_at < :now - 600', { ':now': nowSec(), ':u': userId });
  const soon = await soonSections();
  const open = Object.keys(TYPES).filter((k) => !soon[k]);
  const types = await db.all('SELECT type, count(*) AS n FROM titles WHERE pending = 0 GROUP BY type');
  const fresh = await db.all(`SELECT ${COLS} FROM titles t WHERE t.pending = 0 AND t.type IN (${open.map((k) => `'${k}'`).join(', ') || "''"}) ORDER BY t.id DESC LIMIT ${SLIDES}`);
  const last = await db.get(`SELECT e.id AS ep, e.season, e.number, ${COLS} FROM users u JOIN episodes e ON e.id = u.last_ep JOIN titles t ON t.id = e.title_id AND t.pending = 0 WHERE u.tg_id = :u`, { ':u': userId });
  return {
    sections: Object.entries(TYPES).map(([key, v]) => ({ key, name: v.many, n: soon[key] ? null : types.find((r) => r.type === key)?.n || 0 })),
    top: await wides(await byIds((await weekTop(10)).map((r) => r.id), token), token),
    fresh: await wides(await tiles(fresh, token), token),
    last: last ? { ...await one(last, token), ep: last.ep, season: last.season, number: last.number } : null,
  };
}

async function list(type, genre, page, token) {
  if (!Object.hasOwn(TYPES, type)) return null;
  if ((await soonSections())[type]) return { soon: true, genres: [], items: [], total: 0, more: false };
  const all = await db.all(`SELECT ${COLS}, t.genre FROM titles t WHERE t.type = :t AND t.pending = 0 ORDER BY t.id DESC`, { ':t': type });
  const genres = new Map();
  for (const t of all) for (const g of genresOf(t)) { const k = gkey(g); const x = genres.get(k) || { key: k, name: up(g), n: 0 }; x.n++; genres.set(k, x); }
  const rows = genre ? all.filter((t) => genresOf(t).some((g) => gkey(g) === genre)) : all;
  const from = (page - 1) * PER_PAGE;
  return {
    genres: [...genres.values()].sort((a, b) => b.n - a.n).slice(0, 24),
    items: await tiles(rows.slice(from, from + PER_PAGE), token), total: rows.length, more: rows.length > from + PER_PAGE,
  };
}

async function title(userId, id, token) {
  const t = await getTitle(id);
  if (!t || t.pending) return null;
  const eps = t.multi ? await db.all('SELECT id, season, number FROM episodes WHERE title_id = :t ORDER BY season, number', { ':t': id }) : [];
  const seasons = [];
  for (const e of eps) {
    if (seasons.at(-1)?.n !== e.season) seasons.push({ n: e.season, eps: [] });
    seasons.at(-1).eps.push([e.id, e.number]);
  }
  const fav = await db.get('SELECT 1 AS x FROM favorites WHERE user_id = :u AND title_id = :t', { ':u': userId, ':t': id });
  const last = t.multi ? (await db.get('SELECT last_ep FROM users WHERE tg_id = :u', { ':u': userId }))?.last_ep : null;
  return {
    ...await one({ ...t, pic: t.poster || t.cover }, token), multi: !!t.multi, descr: t.descr || '', country: t.country || '', lang: t.lang || '', quality: t.quality || '',
    genres: genresOf(t).map(up), seasons, last: eps.some((e) => e.id === last) ? last : null, fav: !!fav, code: codeOf(t.id),
  };
}

// Nima koʻrishni bilmaganlarga: shu boʻlimdan tasodifiy media (hozirgina chiqqani takrorlanmaydi)
async function random(type, not) {
  if (!Object.hasOwn(TYPES, type) || (await soonSections())[type]) return null;
  return db.get(`SELECT t.id FROM titles t WHERE t.type = :t AND ${PLAYABLE} ORDER BY t.id = :n, random() LIMIT 1`, { ':t': type, ':n': not });
}

const favorites = async (userId, token) => ({
  items: await tiles(await db.all(`SELECT ${COLS} FROM favorites f JOIN titles t ON t.id = f.title_id AND t.pending = 0 WHERE f.user_id = :u ORDER BY f.created_at DESC, t.id DESC LIMIT 200`, { ':u': userId }), token),
});

// Qoʻshimcha: kabinet, referal, donat va yordam. Matnlari botdagi bilan bitta joydan: /admin → Sozlamalar → Koʻrinish
const extra = async (user) => ({
  name: user.first_name || '', id: user.id, ...await cabinetData(user.id), link: await deepLink(`r${user.id}`),
  donat: await getSetting('donat') || '', help: await getSetting('help') || DEFAULT_HELP,
});
async function mute(userId, on) {
  const r = await db.run('UPDATE users SET mute = :m WHERE tg_id = :u', { ':m': on ? 1 : 0, ':u': userId });
  return r.rowsAffected ? json({ mute: on }) : json({ error: 'Avval botga /start yozing, keyin qayta urinib koʻring.' }, 409);
}

// exact: yozilgan nom aynan topildi, soʻrov taklif qilinmaydi
async function search(q, token) {
  const rows = await lookup(q);
  return { items: await byIds(rows.map((r) => r.id), token), exact: rows.some((r) => r.rank === 3) };
}
// Topilmagan nomga soʻrov: botdagi roʻyxatning oʻziga tushadi (/admin → Soʻrovlar), media qoʻshilsa odamga xabar boradi (notify.js)
const ASK_DAY = 20; // bitta odam bir kunda: roʻyxat keraksiz yozuvlarga toʻlib ketmasin
async function ask(userId, q) {
  const text = cut(String(q ?? '').replace(/\s+/g, ' ').trim(), 80);
  const key = norm(text);
  if (key.length < 2) return json({ error: 'Kino yoki serial nomini yozing.' }, 400);
  if (!(await db.get('SELECT 1 AS x FROM users WHERE tg_id = :u', { ':u': userId }))) return json({ error: 'Avval botga /start yozing, keyin qayta urinib koʻring.' }, 409);
  const { n } = await db.get('SELECT count(*) AS n FROM requests WHERE user_id = :u AND created_at > :d AND norm <> :n', { ':u': userId, ':d': nowSec() - 86400, ':n': key });
  if (n >= ASK_DAY) return json({ error: 'Bugun koʻp soʻrov qoldirdingiz. Ertaga davom eting.' }, 429);
  await db.run('INSERT INTO requests (user_id, text, norm, created_at) VALUES (:u, :t, :n, :now) ON CONFLICT(norm, user_id) DO NOTHING', { ':u': userId, ':t': text, ':n': key, ':now': nowSec() });
  return json({ ok: true });
}

// Video botdagi suhbatga boradi: himoya, sifat tanlovi va statistika botdagi bilan bir xil ishlaydi
async function watch(userId, { id, ep }) {
  const row = ep
    ? await db.get('SELECT e.id FROM episodes e JOIN titles t ON t.id = e.title_id AND t.pending = 0 WHERE e.id = :e', { ':e': Number(ep) || 0 })
    : await db.get('SELECT id FROM titles WHERE id = :i AND pending = 0 AND multi = 0', { ':i': Number(id) || 0 });
  if (!row) return json({ error: 'Bu media topilmadi yoki oʻchirilgan.' }, 404);
  await loadEmojis();
  try { await (ep ? openEpisode : openTitle)(userId, userId, row.id); } catch (e) {
    if (isGone(e)) return json({ error: 'Avval botga /start yozing, keyin qayta urinib koʻring.' }, 409);
    throw e;
  }
  return json({ ok: true });
}

async function image(path, token) {
  const m = /^\/app\/img\/(w?)(\d{1,9})\/([0-9a-f]{32})$/.exec(path);
  const t = m && await db.get(`SELECT ${m[1] ? WIDE : 'coalesce(t.poster, t.cover)'} AS pic FROM titles t WHERE t.id = :i`, { ':i': Number(m[2]) });
  if (!t?.pic || await imageSign(token, m[1] + Number(m[2]), t.pic) !== m[3]) return new Response('Topilmadi', { status: 404 });
  const bytes = await api.getFileContent(t.pic);
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=604800, immutable' } });
}

async function route(request, url, token) {
  const user = await checkInitData(request.headers.get('x-init-data'), token);
  if (!user) return json({ error: 'Mini ilovani botdagi tugmadan qayta oching.', code: 'auth' }, 401);
  const no = await refuse(user.id, url.searchParams.get('check') === '1');
  if (no) return json(no, 403);

  const act = url.pathname.slice('/app/api/'.length);
  const q = (k) => url.searchParams.get(k) || '';
  if (request.method === 'POST') {
    const body = await request.json().catch(() => null) || {};
    if (act === 'watch') return watch(user.id, body);
    if (act === 'request') return ask(user.id, body.q);
    if (act === 'mute') return mute(user.id, body.on === true);
    if (act === 'fav') {
      const t = await getTitle(Number(body.id));
      return t && !t.pending ? json({ on: await toggleFavorite(user.id, t.id) }) : json({ error: 'Bu media oʻchirilgan.' }, 404);
    }
  } else if (request.method === 'GET') {
    let out = null;
    if (act === 'home') out = await home(user.id, token);
    else if (act === 'list') out = await list(q('type'), q('genre'), Math.max(1, Math.floor(Number(q('page'))) || 1), token);
    else if (act === 'search') out = await search(q('q').slice(0, 100), token);
    else if (act === 'title') out = await title(user.id, Number(q('id')), token);
    else if (act === 'random') out = await random(q('type'), Number(q('not')) || 0);
    else if (act === 'favs') out = await favorites(user.id, token);
    else if (act === 'extra') out = await extra(user);
    if (out) return json(out);
  }
  return json({ error: 'Topilmadi.' }, 404);
}

// Mini app manzili boʻlmasa null: soʻrovni index.js oʻzi javoblaydi
export async function webapp(request, url, token) {
  if (url.pathname === '/app' && request.method === 'GET') {
    return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
  }
  try {
    if (url.pathname.startsWith('/app/img/') && request.method === 'GET') return await image(url.pathname, token);
    if (url.pathname.startsWith('/app/api/')) return await route(request, url, token);
  } catch (e) {
    console.error('mini app', url.pathname.split('/').slice(0, 4).join('/'), e?.description || e?.stack || e);
    return json({ error: 'Xatolik yuz berdi. Qayta urinib koʻring.' }, 500);
  }
  return null;
}
