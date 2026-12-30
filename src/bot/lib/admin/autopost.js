import { api, cache, db, kv, tasks } from 'sdk';
import { OWNER_ID, TYPES, TZ_OFFSET_SEC } from '../config.js';
import { cut, esc, fmt, fmtDate, nowSec } from '../util.js';
import { edit, em, send, sendPhoto } from '../tg.js';
import { clearSession, getSetting, setSession, setSetting } from '../store.js';
import { getTitle, soonSections } from '../catalog.js';
import { postText, toChannel } from '../post.js';
import { showInfo } from '../sources.js';
import { autoDescribe, genresOf, genreUz } from './ai.js';
import { fillOne, hasKey } from './imdb.js';
import { CANCEL, HUB } from './panel.js';
import { showManage, showPending } from './media.js';
import { autoPoster, finishReady } from './ready.js';
import { fixPoster } from './poster.js';

// Avtopost: botdagi serial va animelar kanalga tasodifiy oraliqda, yangi qoʻshilganlari esa yuklab boʻlingach chiqadi.
// Sozlama 'autopost': { on, gap, since, lang, main }. since: shundan keyin qoʻshilganlar “yangi” hisoblanadi.
const GAPS = [[30, 90, '30–90 daqiqa'], [60, 180, '1–3 soat'], [180, 360, '3–6 soat'], [360, 720, '6–12 soat']];
const FROM_HOUR = 8; // 08:00–24:00, Toshkent
const SETTLE = 60; // tasdiqlangan media 1 daqiqada chiqadi
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const conf = async () => (await getSetting('autopost')) || {};
const patch = async (p) => setSetting('autopost', { ...(await conf()), ...p });
const gapOf = (c) => GAPS[c.gap ?? 1] || GAPS[1];
const nextIn = async (sec) => kv.set('ap:next', nowSec() + sec);
const planNext = (c) => { const [a, b] = gapOf(c); return nextIn(rand(a * 60, b * 60)); };

const FULL = "(t.multi = 0 OR EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id))";
const READY = `t.pending = 0 AND t.posted_at IS NULL AND t.poster IS NOT NULL AND ${FULL}`;
const OLD = `${READY} AND t.multi = 1 AND t.created_at < :since AND t.ok_at IS NULL`;
const ANY = `${READY} AND (t.ok_at >= :since OR (t.multi = 1 AND t.created_at < :since))`;
async function hidden() { // “tez orada” boʻlimlaridagilar chiqarilmaydi
  const soon = await soonSections();
  const l = Object.keys(TYPES).filter((k) => soon[k]).map((k) => `'${k}'`);
  return l.length ? `AND t.type NOT IN (${l.join(', ')})` : '';
}
const pickOld = async (since, not = 0, where = OLD) => (await db.get(`SELECT t.id FROM titles t WHERE ${where} AND t.id <> :x ${await hidden()} ORDER BY t.imdb IS NULL, random() LIMIT 1`, { ':since': since, ':x': not }))?.id;

// ---------- Watchdog: vaqti keldimi ----------
export async function tickAutopost() {
  const c = await conf();
  if (!c.on || !(await getSetting('post'))) return;
  const now = nowSec();
  if (Math.floor(((now + TZ_OFFSET_SEC) % 86400) / 3600) < FROM_HOUR) return;
  // Yangi media birinchi. Yuklash ketayotgan boʻlsa kutiladi
  const busy = await db.get("SELECT 1 AS x FROM imports WHERE status IN ('match', 'save') LIMIT 1");
  if (!busy) {
    const p = { ':since': c.since || now, ':t': now - SETTLE };
    // Qismlari yuklanayotgan yoki biror admin tahrirlayotgan media kutadi, boshqalari kutmaydi
    const idle = "AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.updated_at > :now - CASE WHEN s.step IN ('add_ep', 'pick_season') THEN 1800 ELSE 600 END AND t.id = coalesce(json_extract(s.data, '$.titleId'), json_extract(s.data, '$.id')))";
    const hide = await hidden();
    if ((await kv.get('ap:last') || 0) < now - 45) {
      const t = await db.get(`SELECT t.id FROM titles t WHERE ${READY} AND t.ok_at >= :since AND t.ok_at < :t ${hide} ${idle} ORDER BY t.ok_at, t.id LIMIT 1`, { ...p, ':now': now });
      if (t) { await kv.set('ap:last', now); await tasks.enqueue('autopost', { id: t.id }); await tasks.enqueue('autopost', { tick: true }, { delay: 62 }); return; } // bir nechtasi kutayotgan boʻlsa, daqiqada bittadan
    }
  }
  if ((await kv.get('ap:next') || 0) > now) return;
  const id = await pickOld(c.since || now);
  if (!id) return;
  await planNext(c);
  await tasks.enqueue('autopost', { id }, { delay: rand(0, 240) }); // har doim 5 daqiqaga karrali vaqtda chiqmasin
}

// ---------- Post ----------
// Boʻsh maydonlar toʻldiriladi: tavsif, janr, yil, IMDb bahosi. Uddalanmasa, post borligicha chiqadi
async function enrich(id) {
  const quiet = async (what, f) => { try { await f(); } catch (e) { console.error('avtopost', what, String(e?.message || e)); } };
  let t = await getTitle(id);
  if (!t.descr) await quiet('tavsif', () => autoDescribe(t));
  const a = await db.get("SELECT original, year FROM ai_items WHERE title_id = :t AND original IS NOT NULL AND (status = 'done' OR ok = 1 OR sure >= 80)", { ':t': id });
  t = await getTitle(id);
  if (!t.imdb) await quiet('imdb', () => fillOne(id));
  if (t.multi && a && (!t.genre || !t.year)) {
    await quiet('janr', async () => {
      const i = await showInfo({ original: a.original, year: a.year });
      if (i) await db.run('UPDATE titles SET genre = coalesce(genre, :g), year = coalesce(year, :y) WHERE id = :t', { ':g': genreUz(i.genres) || null, ':y': i.year ? String(i.year) : null, ':t': id });
    });
  }
  t = await getTitle(id);
  if (!t.genre && t.descr) {
    await quiet('janr', async () => { const g = await genresOf(t, a?.original); if (g) await db.run('UPDATE titles SET genre = :g WHERE id = :t AND genre IS NULL', { ':g': g, ':t': id }); });
    t = await getTitle(id);
  }
  return t;
}

// ---------- Yangi media: toʻldirish va tasdiqlash ----------
export async function prepare(id, chat) {
  if (!(await getTitle(id))?.pending) return;
  await finishReady(id);
  let t = await enrich(id);
  if (!t.poster) { try { await autoPoster(t); } catch (e) { console.error('afisha', String(e?.message || e)); } t = await getTitle(id); }
  if (t.poster) { await fixPoster(id); t = await getTitle(id); }
  // Tasdiqlashdan oldin: kanalga aynan shunday chiqadi
  const ch = await getSetting('post');
  if (chat && t.poster && t.descr && ch) await sendPhoto(chat, t.poster, await postText(t, ch, await conf()), { extra: { disable_notification: true } });
  if (chat) await showManage(chat, id);
}
const FULLY = `t.pending = 1 AND t.poster IS NOT NULL AND coalesce(t.descr, '') <> '' AND ${FULL}`;
async function plan() { // tasdiqlangach post bilan nima boʻlishi
  const c = await conf();
  if (!c.on || !(await getSetting('post'))) return 'Avtopost oʻchiq, kanalga post chiqmaydi.';
  await tasks.enqueue('autopost', { tick: true }, { delay: SETTLE + 2 });
  return Math.floor(((nowSec() + TZ_OFFSET_SEC) % 86400) / 3600) < FROM_HOUR ? 'Posti kanalga ertalab 08:00 dan keyin chiqadi.' : 'Posti 1 daqiqada kanalga chiqadi.';
}
export async function approve(chatId, id, msgId) {
  const r = await db.run(`UPDATE titles AS t SET pending = 0, ok_at = :now WHERE t.id = :i AND ${FULLY}`, { ':now': nowSec(), ':i': id });
  if (!r.rowsAffected) return null;
  await cache.delete('names');
  await tasks.enqueue('notify', { ok: true }, { delay: 20 });
  return showManage(chatId, id, msgId, `✅ <b>Tasdiqlandi va botga joylandi.</b> ${await plan()}\n\n`);
}
export async function approveAll(chatId, msgId) {
  const r = await db.run(`UPDATE titles AS t SET pending = 0, ok_at = :now WHERE ${FULLY}`, { ':now': nowSec() });
  if (!r.rowsAffected) return null;
  await cache.delete('names');
  await tasks.enqueue('notify', { ok: true }, { delay: 20 });
  await send(chatId, `✅ <b>${fmt(r.rowsAffected)} ta media tasdiqlandi va botga joylandi.</b> ${await plan()}${r.rowsAffected > 1 ? ' Postlar bittadan, taxminan bir daqiqa oraliq bilan chiqadi.' : ''}`);
  return showPending(chatId, 1, msgId);
}

export async function runAutopost({ id, force = false, chat = OWNER_ID }) {
  const c = await conf();
  const ch = await getSetting('post');
  if (!ch || (!c.on && !force)) return;
  const old = await db.get('SELECT posted_at, poster, pending FROM titles WHERE id = :t', { ':t': id });
  if (!old || old.pending || (old.posted_at != null && !force) || !old.poster) return;
  const t = await enrich(id);
  const text = await postText(t, ch, c);
  // Avval belgilanadi: takroriy vazifa ikkinchi marta chiqarmaydi
  const own = await db.run('UPDATE titles SET posted_at = :now WHERE id = :t AND posted_at IS :o', { ':now': nowSec(), ':t': id, ':o': old.posted_at });
  if (!own.rowsAffected) return;
  try {
    const m = await toChannel(ch.id, OWNER_ID, (extra) => sendPhoto(OWNER_ID, t.poster, text, { extra }));
    await db.run('UPDATE titles SET post_msg = :m WHERE id = :t', { ':m': m?.message_id ?? null, ':t': id });
    await kv.set('ap:last', nowSec());
    if (force) await send(chat, `${em('ok')} <b>${esc(t.name)}</b> kanalga chiqdi.`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
  } catch (e) {
    console.error('avtopost', e?.description || e);
    if (!e?.code) return; // javob kelmadi: chiqqan boʻlishi mumkin, takrorlanmaydi
    await db.run('UPDATE titles SET posted_at = :o WHERE id = :t', { ':o': old.posted_at, ':t': id });
    await nextIn(e.code === 429 ? 900 : 7200);
    await kv.set('ap:last', nowSec() + 600); // yangi media ham har daqiqa qayta urinilmasin
    if (e.code !== 429 && (force || await kv.add('ap:err', 1, { ttl: 43200 }))) await send(chat, `⚠️ Kanalga post chiqmadi: ${esc(e.description || 'xato')}. Bot kanalda admin va post yozish huquqi borligini tekshiring.`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
  }
}

// ---------- Oyna ----------
export async function showAutopost(chatId, msgId = null) {
  const c = await conf();
  const ch = await getSetting('post');
  const since = c.since || nowSec();
  const wait = (await db.get(`SELECT count(*) AS n FROM titles t WHERE ${READY} AND (t.multi = 1 OR t.ok_at >= :since) ${await hidden()}`, { ':since': since })).n;
  const done = (await db.get('SELECT count(*) AS n FROM titles WHERE posted_at > 0')).n;
  const bare = await db.all(`SELECT t.name FROM titles t WHERE t.pending = 0 AND t.posted_at IS NULL AND t.poster IS NULL AND ${FULL} ORDER BY t.id LIMIT 5`);
  const next = await kv.get('ap:next') || 0;
  const im = await db.get('SELECT count(*) AS n, count(imdb) AS k FROM titles');
  const text = `📢 <b>Avtopost</b>\n\nHolati: ${c.on ? '🔔 yoqilgan' : '🔕 oʻchirilgan'}\nKanal: ${ch ? `<b>${esc(ch.title)}</b>` : 'belgilanmagan'}\n`
    + `Navbatda: <b>${fmt(wait)}</b> ta\nChiqqan: <b>${fmt(done)}</b> ta\nOraliq: tasodifiy, ${gapOf(c)[2]} (08:00–24:00)\n${c.on && wait ? `Keyingisi: taxminan ${fmtDate(Math.max(next, nowSec()))}\n` : ''}`
    + `⭐ IMDb bahosi bor: <b>${fmt(im.k)}</b> / ${fmt(im.n)}${hasKey() ? ' (qolgani oʻzi toʻladi)' : ''}\n\nYangi serial yoki kino tavsifi yozilib <b>tasdiqlangach</b>, posti 1 daqiqada chiqadi.${bare.length ? `\n\n🖼 Afishasi yoʻq, chiqmaydi: ${esc(bare.map((r) => r.name).join(', '))}` : ''}`;
  const kb = [
    !ch ? [] : [c.on ? { t: '🔕 Oʻchirish', d: 'a:apt' } : { t: '🔔 Yoqish', d: 'a:apt', style: 'success' }],
    [{ t: `⏱ Oraliq: ${gapOf(c)[2]}`, d: 'a:apg' }],
    ch && wait ? [{ t: '👁 Namuna koʻrish', d: 'a:apv:0' }, { t: '⚡ Hozir bittasini', d: 'a:apn:0' }] : [],
    im.k < im.n ? [{ t: '⭐ IMDb baholarini yozish', d: 'a:apr' }] : [],
    [{ t: `🗣 Ovoz: ${c.lang ? cut(c.lang, 25) : 'yozilmagan'}`, d: 'a:apl' }],
    [{ t: `🏠 Asosiy kanal: ${c.main ? `@${c.main}` : 'post kanali'}`, d: 'a:apm' }],
    [{ t: ch ? '📢 Kanalni almashtirish' : '📢 Kanalni belgilash', d: 'a:setc:post' }], HUB.k,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function toggleAutopost() {
  const c = await conf();
  await patch({ on: !c.on, since: c.since || nowSec() });
  if (!c.on) await nextIn(rand(60, 600));
}
export const nextGap = async () => { const c = await conf(); await patch({ gap: ((c.gap ?? 1) + 1) % GAPS.length }); return planNext(await conf()); };

export async function askLang(chatId, userId) {
  await setSession(userId, 'ap_lang');
  return send(chatId, '🗣 <b>Ovoz</b>\n\nTarjimasi alohida yozilmagan medialarning postida shu chiqadi. Masalan: <code>Oʻzbek tilida</code>\n\nChiqmasligi uchun <code>-</code> yuboring.', { kb: [CANCEL] });
}
export async function gotLang(chatId, userId, text) {
  await clearSession(userId);
  await patch({ lang: text.trim() === '-' ? null : cut(text.trim(), 60) });
  return showAutopost(chatId);
}

// Post tagidagi “Asosiy kanalimiz” qaysi kanalga olib boradi
export const setMain = async (name) => patch({ main: name });
export async function askMain(chatId, userId) {
  await setSession(userId, 'ap_main');
  return send(chatId, '🏠 <b>Asosiy kanal</b>\n\nPost tagidagi “Asosiy kanalimiz” shu kanalga olib boradi. @username ini yuboring. Post chiqadigan kanalning oʻzi boʻlsin desangiz, <code>-</code> yuboring.', { kb: [CANCEL] });
}
export async function gotMain(chatId, userId, text) {
  const m = /^(?:https:\/\/t\.me\/|@)([a-z]\w{3,31})\/?$/i.exec(text.trim());
  if (!m && text.trim() !== '-') return send(chatId, 'Faqat ochiq kanalning @username ini yuboring.', { kb: [CANCEL] });
  await clearSession(userId);
  await setMain(m ? m[1] : null);
  return showAutopost(chatId);
}

// Namuna: aynan kanalga chiqadigan koʻrinishi
export async function sample(chatId, not = 0) {
  const c = await conf(); const ch = await getSetting('post');
  const id = await pickOld(c.since || nowSec(), not, ANY) || (not && await pickOld(c.since || nowSec(), 0, ANY));
  if (!ch || !id) return null;
  const t = await enrich(id);
  await sendPhoto(chatId, t.poster, await postText(t, ch, c), { kb: [[{ t: '⚡ Shuni hozir chiqarish', d: `a:apn:${id}` }], [{ t: '🎲 Boshqasi', d: `a:apv:${id}` }, { t: '📢 Avtopost', d: 'a:ap' }]] });
  return true;
}
export async function postNow(id, chat = OWNER_ID) {
  const c = await conf();
  const one = id || await pickOld(c.since || nowSec(), 0, ANY);
  if (!one || !(await getSetting('post'))) return null;
  if (!id) await planNext(c);
  await tasks.enqueue('autopost', { id: one, force: true, chat });
  return true;
}

// Bir marta: postlar ochiq asosiy kanalga chiqadi. Yopiq kanalga chiqqan sinov postlari yangi kanal uchun navbatga qaytadi
export async function moveTo(username) {
  const chat = await api.getChat({ chat_id: `@${username}` });
  if (chat.type !== 'channel' || (await getSetting('post'))?.id === chat.id) return;
  await setSetting('post', { id: chat.id, title: chat.title });
  await db.run('UPDATE titles SET posted_at = NULL, post_msg = NULL WHERE posted_at > 0');
}

// Bir marta: CineGo kanali post kanali qilinadi va avtopost yoqiladi. Birinchi post 15 daqiqadan keyin
export async function initAutopost() {
  if (!(await getSetting('post'))) {
    const list = (await db.all("SELECT chat_id, title FROM channels WHERE kind = 'channel' AND active = 1")).filter((r) => /cine\s*go/i.test(r.title));
    if (list.length !== 1) return;
    await setSetting('post', { id: list[0].chat_id, title: list[0].title });
  }
  await patch({ on: true, gap: 1, since: nowSec() });
  await nextIn(900);
  await tasks.enqueue('autopost', { hello: true });
}
export async function hello() {
  await send(OWNER_ID, `📢 <b>Avtopost yoqildi.</b> Birinchi post 15–20 daqiqadan keyin chiqadi, keyingilari tasodifiy oraliqda. Pastda namuna va boshqaruv.`);
  await sample(OWNER_ID);
  return showAutopost(OWNER_ID);
}
