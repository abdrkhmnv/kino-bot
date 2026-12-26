import { api, db, kv, tasks } from 'sdk';
import { OWNER_ID, TYPES, TZ_OFFSET_SEC } from '../config.js';
import { cut, esc, fmt, fmtDate, nowSec } from '../util.js';
import { edit, em, remove, send, sendPhoto } from '../tg.js';
import { clearSession, getSetting, setSession, setSetting } from '../store.js';
import { getTitle, soonSections } from '../catalog.js';
import { postText } from '../post.js';
import { showInfo } from '../sources.js';
import { autoDescribe, genresOf, genreUz } from './ai.js';
import { fillOne, hasKey } from './imdb.js';
import { BACK, CANCEL } from './panel.js';

// Avtopost: botdagi serial va animelar kanalga tasodifiy oraliqda, yangi qoʻshilganlari esa yuklab boʻlingach chiqadi.
// Sozlama 'autopost': { on, gap, since, lang, main, way }. since: shundan keyin qoʻshilganlar “yangi” hisoblanadi.
const GAPS = [[30, 90, '30–90 daqiqa'], [60, 180, '1–3 soat'], [180, 360, '3–6 soat'], [360, 720, '6–12 soat']];
const FROM_HOUR = 8; // 08:00–24:00, Toshkent
const SETTLE = 900; // yangi media qoʻshilgach kamida 15 daqiqa kutiladi: qismlari va afishasi joylansin
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const conf = async () => (await getSetting('autopost')) || {};
const patch = async (p) => setSetting('autopost', { ...(await conf()), ...p });
const gapOf = (c) => GAPS[c.gap ?? 1] || GAPS[1];
const nextIn = async (sec) => kv.set('ap:next', nowSec() + sec);
const planNext = (c) => { const [a, b] = gapOf(c); return nextIn(rand(a * 60, b * 60)); };

const FULL = "(t.multi = 0 OR EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id))";
const READY = `t.posted_at IS NULL AND t.poster IS NOT NULL AND ${FULL}`;
const OLD = `${READY} AND t.multi = 1 AND t.created_at < :since`;
async function hidden() { // “tez orada” boʻlimlaridagilar chiqarilmaydi
  const soon = await soonSections();
  const l = Object.keys(TYPES).filter((k) => soon[k]).map((k) => `'${k}'`);
  return l.length ? `AND t.type NOT IN (${l.join(', ')})` : '';
}
const pickOld = async (since, not = 0) => (await db.get(`SELECT t.id FROM titles t WHERE ${OLD} AND t.id <> :x ${await hidden()} ORDER BY t.imdb IS NULL, random() LIMIT 1`, { ':since': since, ':x': not }))?.id;

// ---------- Watchdog: vaqti keldimi ----------
export async function tickAutopost() {
  const c = await conf();
  if (!c.on || !(await getSetting('post'))) return;
  const now = nowSec();
  if (Math.floor(((now + TZ_OFFSET_SEC) % 86400) / 3600) < FROM_HOUR) return;
  // Yangi media birinchi. Yuklash ketayotgan boʻlsa kutiladi
  const busy = await db.get(`SELECT 1 AS x FROM sessions WHERE step IN ('add_ep', 'pick_season') AND updated_at > :t
    UNION ALL SELECT 1 FROM imports WHERE status IN ('match', 'save') LIMIT 1`, { ':t': now - 1800 });
  if (!busy) {
    const p = { ':since': c.since || now, ':t': now - SETTLE };
    const hide = await hidden();
    const bare = await db.get(`SELECT t.id, t.name FROM titles t WHERE t.posted_at IS NULL AND t.poster IS NULL AND ${FULL} AND t.created_at >= :since AND t.created_at < :t ${hide} ORDER BY t.id DESC LIMIT 1`, p);
    if (bare && await kv.add(`ap:bare:${bare.id}`, 1)) await send(OWNER_ID, `🖼 <b>${esc(bare.name)}</b> kanalga chiqmadi: afishasi yoʻq. Afisha qoʻysangiz, oʻzi chiqadi.`, { kb: [[{ t: '🖼 Afisha qoʻshish', d: `a:pst:${bare.id}` }]] });
    if ((await kv.get('ap:last') || 0) < now - 600) {
      const t = await db.get(`SELECT t.id FROM titles t WHERE ${READY} AND t.created_at >= :since AND t.created_at < :t ${hide} ORDER BY t.id LIMIT 1`, p);
      if (t) { await kv.set('ap:last', now); await tasks.enqueue('autopost', { id: t.id }); return; }
    }
  }
  if (wayOf(c) === 'draft' || (await kv.get('ap:next') || 0) > now) return; // tayyorlab berishda eskilari “Hammasini tayyorlash” bilan olinadi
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

// Telegram botning kanaldagi postida premium emojiga ruxsat bermaydi (faqat Fragment dan username olgan botga), nusxalashda ham.
// Shuning uchun uch usul bor:
//   draft   - post admin chatiga tayyor boʻlib keladi, admin (Premium) uni nomini yashirib kanalga uzatadi: premium emoji bor, yozuv yoʻq
//   auto    - bot oʻzi chiqaradi: yozuv yoʻq, emojilar oddiy
//   forward - bot oʻzi uzatadi: premium emoji bor, tepasida “uzatilgan” yozuvi turadi
const WAYS = { draft: 'tayyorlab beradi', auto: 'oʻzi, oddiy emoji', forward: 'oʻzi, “uzatilgan” yozuvi bilan' };
const wayOf = (c) => (Object.hasOwn(WAYS, c.way) ? c.way : 'draft');
const quietly = { extra: { disable_notification: true } };
const HOW = '1. Birinchi postni bosib turing, keyin qolganlarini ham belgilang.\n2. <b>Uzatish</b> (Forward) ni bosib, kanalni tanlang.\n3. Yuborishdan oldin tepadagi “… ta xabar” qatorini bosib, <b>yuboruvchi nomini yashirish</b> (Hide sender’s name) ni tanlang.\n4. Yuboring.';

async function publish(ch, t, text, way) {
  if (way !== 'forward') return sendPhoto(ch.id, t.poster, text);
  const src = await sendPhoto(OWNER_ID, t.poster, text, quietly);
  try { return await api.forwardMessage({ chat_id: ch.id, from_chat_id: OWNER_ID, message_id: src.message_id }); } finally { await remove(OWNER_ID, src.message_id); }
}

// ---------- Hammasini birdaniga tayyorlash: postlar admin chatiga ketma-ket keladi ----------
const ALL = `${READY} AND (t.multi = 1 OR t.created_at >= :since)`;
const countAll = async (c) => (await db.get(`SELECT count(*) AS n FROM titles t WHERE ${ALL} ${await hidden()}`, { ':since': c.since || nowSec() })).n;
export async function startDrafts() {
  const c = await conf();
  const n = await countAll(c);
  if (!n || !(await getSetting('post')) || !(await kv.add('ap:drafts', { n: 0 }, { ttl: 3600 }))) return null;
  await send(OWNER_ID, `📦 <b>${fmt(n)} ta post tayyorlanmoqda.</b> Pastga ketma-ket keladi, tugaguncha botga hech narsa yozmay turing.`);
  await tasks.enqueue('autopost', { drafts: true });
  return n;
}
export async function runDrafts() {
  const st = await kv.get('ap:drafts');
  if (!st) return;
  const c = await conf(); const ch = await getSetting('post');
  const hide = await hidden();
  for (let i = 0; i < 3; i++) {
    const row = ch && await db.get(`SELECT t.id FROM titles t WHERE ${ALL} ${hide} ORDER BY random() LIMIT 1`, { ':since': c.since || nowSec() });
    if (!row) {
      await kv.delete('ap:drafts');
      await send(OWNER_ID, `${em('ok')} <b>${fmt(st.n)} ta post tayyor.</b> Kanalga chiqarish:\n\n${HOW}`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
      return;
    }
    const t = await enrich(row.id);
    const text = await postText(t, ch, c);
    const own = await db.run('UPDATE titles SET posted_at = :now WHERE id = :t AND posted_at IS NULL', { ':now': nowSec(), ':t': row.id });
    if (!own.rowsAffected) continue;
    try { await sendPhoto(OWNER_ID, t.poster, text, quietly); } catch (e) {
      console.error('avtopost tayyorlash', e?.description || e);
      const slow = e?.code === 429;
      if (slow) await db.run('UPDATE titles SET posted_at = NULL WHERE id = :t', { ':t': row.id });
      if (slow) { await kv.set('ap:drafts', st, { ttl: 3600 }); await tasks.enqueue('autopost', { drafts: true }, { delay: (Number(e.parameters?.retry_after) || 30) + 2 }); return; }
      continue; // rasmi yaroqsiz: qolganlari toʻxtab qolmasin
    }
    st.n++;
  }
  await kv.set('ap:drafts', st, { ttl: 3600 });
  await tasks.enqueue('autopost', { drafts: true }, { delay: 2 });
}
// Bot chiqargan eski postlar kanaldan oʻchiriladi va qaytadan tayyorlanadi
const SENT = 'posted_at > 0 AND post_msg IS NOT NULL';
export async function replaceOld() {
  const ch = await getSetting('post');
  const rows = await db.all(`SELECT id, post_msg FROM titles WHERE ${SENT} LIMIT 40`);
  if (!ch || !rows.length) return null;
  for (const r of rows) await remove(ch.id, r.post_msg);
  await db.run(`UPDATE titles SET posted_at = NULL, post_msg = NULL WHERE id IN (SELECT value FROM json_each(:j))`, { ':j': JSON.stringify(rows.map((r) => r.id)) });
  return startDrafts();
}

export async function runAutopost({ id, force = false }) {
  const c = await conf();
  const ch = await getSetting('post');
  if (!ch || (!c.on && !force)) return;
  const old = await db.get('SELECT posted_at, poster FROM titles WHERE id = :t', { ':t': id });
  if (!old || (old.posted_at != null && !force) || !old.poster) return;
  const t = await enrich(id);
  const text = await postText(t, ch, c);
  // Avval belgilanadi: takroriy vazifa ikkinchi marta chiqarmaydi
  const own = await db.run('UPDATE titles SET posted_at = :now WHERE id = :t AND posted_at IS :o', { ':now': nowSec(), ':t': id, ':o': old.posted_at });
  if (!own.rowsAffected) return;
  try {
    const way = wayOf(c);
    if (way === 'draft') {
      await send(OWNER_ID, `📦 <b>${esc(t.name)}</b> uchun post tayyor. Uni yuboruvchi nomini yashirib, kanalga uzating.`);
      await sendPhoto(OWNER_ID, t.poster, text, quietly);
      return;
    }
    const m = await publish(ch, t, text, way);
    await db.run('UPDATE titles SET post_msg = :m WHERE id = :t', { ':m': m?.message_id ?? null, ':t': id });
    await kv.set('ap:last', nowSec());
    if (force) await send(OWNER_ID, `${em('ok')} <b>${esc(t.name)}</b> kanalga chiqdi.`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
  } catch (e) {
    console.error('avtopost', e?.description || e);
    if (!e?.code) return; // javob kelmadi: chiqqan boʻlishi mumkin, takrorlanmaydi
    await db.run('UPDATE titles SET posted_at = :o WHERE id = :t', { ':o': old.posted_at, ':t': id });
    await nextIn(e.code === 429 ? 900 : 7200);
    if (e.code !== 429 && (force || await kv.add('ap:err', 1, { ttl: 43200 }))) await send(OWNER_ID, `⚠️ Kanalga post chiqmadi: ${esc(e.description || 'xato')}. Bot kanalda admin va post yozish huquqi borligini tekshiring.`, { kb: [[{ t: '📢 Avtopost', d: 'a:ap' }]] });
  }
}

// ---------- Oyna ----------
export async function showAutopost(chatId, msgId = null) {
  const c = await conf();
  const ch = await getSetting('post');
  const since = c.since || nowSec();
  const way = wayOf(c);
  const wait = await countAll({ since });
  const sent = (await db.get(`SELECT count(*) AS n FROM titles WHERE ${SENT}`)).n;
  const done = (await db.get('SELECT count(*) AS n FROM titles WHERE posted_at > 0')).n;
  const bare = await db.all(`SELECT t.name FROM titles t WHERE t.posted_at IS NULL AND t.poster IS NULL AND ${FULL} ORDER BY t.id LIMIT 5`);
  const next = await kv.get('ap:next') || 0;
  const im = await db.get('SELECT count(*) AS n, count(imdb) AS k FROM titles');
  const text = `📢 <b>Avtopost</b>\n\nHolati: ${c.on ? '🔔 yoqilgan' : '🔕 oʻchirilgan'}\nKanal: ${ch ? `<b>${esc(ch.title)}</b>` : 'belgilanmagan'}\n`
    + `Usul: <b>${WAYS[way]}</b>\nNavbatda: <b>${fmt(wait)}</b> ta\nChiqqan yoki tayyorlangan: <b>${fmt(done)}</b> ta\n${way === 'draft' ? '' : `Oraliq: tasodifiy, ${gapOf(c)[2]} (08:00–24:00)\n`}${way !== 'draft' && c.on && wait ? `Keyingisi: taxminan ${fmtDate(Math.max(next, nowSec()))}\n` : ''}`
    + `⭐ IMDb bahosi bor: <b>${fmt(im.k)}</b> / ${fmt(im.n)}${hasKey() ? ' (qolgani oʻzi toʻladi)' : ''}\n\nYangi serial yoki kino yuklansa, 15 daqiqadan keyin ${way === 'draft' ? 'posti shu chatga tayyor keladi' : 'navbatsiz chiqadi'}.${bare.length ? `\n\n🖼 Afishasi yoʻq, chiqmaydi: ${esc(bare.map((r) => r.name).join(', '))}` : ''}`;
  const kb = [
    !ch ? [] : [c.on ? { t: '🔕 Oʻchirish', d: 'a:apt' } : { t: '🔔 Yoqish', d: 'a:apt', style: 'success' }],
    [{ t: `⚙️ Usul: ${WAYS[way]}`, d: 'a:apw' }],
    way === 'draft' ? [] : [{ t: `⏱ Oraliq: ${gapOf(c)[2]}`, d: 'a:apg' }],
    ch && wait ? [{ t: `📦 Hammasini tayyorlash (${fmt(wait)})`, d: 'a:apd', style: 'success' }] : [],
    ch && sent && way === 'draft' ? [{ t: `♻️ Kanaldagi eski ${fmt(sent)} tasini almashtirish`, d: 'a:apx' }] : [],
    ch && wait ? [{ t: '👁 Namuna koʻrish', d: 'a:apv:0' }, { t: '⚡ Hozir bittasini', d: 'a:apn:0' }] : [],
    im.k < im.n ? [{ t: '⭐ IMDb baholarini yozish', d: 'a:apr' }] : [],
    [{ t: `🗣 Ovoz: ${c.lang ? cut(c.lang, 25) : 'yozilmagan'}`, d: 'a:apl' }],
    [{ t: `🏠 Asosiy kanal: ${c.main ? `@${c.main}` : 'post kanali'}`, d: 'a:apm' }],
    [{ t: ch ? '📢 Kanalni almashtirish' : '📢 Kanalni belgilash', d: 'a:setc:post' }], BACK,
  ];
  return msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb });
}
export async function toggleAutopost() {
  const c = await conf();
  await patch({ on: !c.on, since: c.since || nowSec() });
  if (!c.on) await nextIn(rand(60, 600));
}
export const nextWay = async () => { const k = Object.keys(WAYS); return patch({ way: k[(k.indexOf(wayOf(await conf())) + 1) % k.length] }); };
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
  const id = await pickOld(c.since || nowSec(), not) || (not && await pickOld(c.since || nowSec()));
  if (!ch || !id) return null;
  const t = await enrich(id);
  await sendPhoto(chatId, t.poster, await postText(t, ch, c), { kb: [[{ t: '⚡ Shuni hozir chiqarish', d: `a:apn:${id}` }], [{ t: '🎲 Boshqasi', d: `a:apv:${id}` }, { t: '📢 Avtopost', d: 'a:ap' }]] });
  return true;
}
export async function postNow(id) {
  const c = await conf();
  const one = id || await pickOld(c.since || nowSec());
  if (!one || !(await getSetting('post'))) return null;
  if (!id) await planNext(c);
  await tasks.enqueue('autopost', { id: one, force: true });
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
