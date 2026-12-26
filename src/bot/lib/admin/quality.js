import { api, db, tasks } from 'sdk';
import { codeOf, chunk, esc, fmt } from '../util.js';
import { edit, mediaOf, remove, send } from '../tg.js';
import { clearSession, setSession } from '../store.js';
import { getTitle } from '../catalog.js';
import { logAdmin } from '../audit.js';
import { qualityOf } from '../names.js';
import { LEVELS, levelName, lv, ORDER, pxFor, writeQuality } from '../quality.js';
import { backup, finishNew, ranges, showManage, startEpisodes } from './media.js';

// Media sifati: “Sifati qaysi?” → “Yana boshqa sifatdagisini yuklaysizmi?” → tugatish.
// where: { id: media, season: fasl (kinoda 0) }
const paint = (chatId, msgId, text, kb) => (msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb }));
const label = (q) => `${levelName(q)} (${LEVELS[q][1]}p)`;
const head = (t, season) => `<b>${esc(t.name)}</b>${t.multi && !t.parts ? `, ${season}-fasl` : ''}`;
const ofSeason = 'title_id = :t AND season = :s';

// ---------- 1: sifati qaysi ----------
// nums: hozir yuklangan qismlar (serialda)
// fix: allaqachon yozilgan sifati toʻgʻrilanadi (season = 0: serialning hamma fasli)
export async function askLevel(chatId, userId, { id, season = 0, nums = null, fix = false }, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return null;
  let { px } = t;
  if (t.multi) {
    px = (await db.get(`SELECT px FROM episodes WHERE title_id = :t AND (season = :s OR :s = 0) ${nums ? 'AND number IN (SELECT value FROM json_each(:j))' : ''} AND px IS NOT NULL GROUP BY px ORDER BY count(*) DESC LIMIT 1`,
      { ':t': id, ':s': season, ...(nums ? { ':j': JSON.stringify(nums) } : {}) }))?.px;
  }
  const now = lv(px);
  await setSession(userId, 'ql', { titleId: id, season, nums, ...(fix ? { fix } : {}) });
  return paint(chatId, msgId, `${prefix}${season || !t.multi || t.parts ? head(t, season) : `<b>${esc(t.name)}</b>, hamma fasllari`}\n\n<b>Sifati qaysi?</b>\n${fix ? `Hozir ${px ? `${px}p` : 'nomaʼlum'} deb yozilgan. Toʻgʻrisini tanlang.` : now ? `Telegram ${px}p deb koʻrsatyapti (◆), lekin bu notoʻgʻri boʻlishi mumkin: 1080p fayl ham koʻpincha 720p deb turadi. Haqiqiy sifatini tanlang.` : 'Video oʻlchami koʻrinmadi, oʻzingiz tanlang.'}`,
    [ORDER.map((q) => ({ t: `${q === now ? '◆ ' : ''}${label(q)}`, d: `a:ql:${q}`, ...(q === now ? { style: 'success' } : {}) })).slice(0, 1),
      ...ORDER.slice(1).map((q) => [{ t: `${q === now ? '◆ ' : ''}${label(q)}`, d: `a:ql:${q}`, ...(q === now ? { style: 'success' } : {}) }])]);
}
export async function setLevel(chatId, userId, q, data, msgId) {
  if (!LEVELS[q]) return null;
  await clearSession(userId);
  const t = await getTitle(data.titleId);
  if (!t) return null;
  if (data.fix) {
    const at = { ':t': t.id, ':p': LEVELS[q][1] };
    if (t.multi) await db.run(`UPDATE episodes SET px = :p WHERE title_id = :t AND (season = :s OR :s = 0) AND NOT EXISTS (SELECT 1 FROM extra_files x WHERE x.title_id = :t AND x.ep_id = episodes.id AND x.q = :q)`, { ...at, ':s': data.season, ':q': q });
    else await db.run('UPDATE titles SET px = :p WHERE id = :t AND NOT EXISTS (SELECT 1 FROM extra_files x WHERE x.title_id = :t AND x.ep_id = 0 AND x.q = :q)', { ...at, ':q': q });
    await writeQuality(t.id);
    const now = await getTitle(t.id);
    return showManage(chatId, t.id, msgId, `Sifati toʻgʻrilandi: ${LEVELS[q][1]}p ✅${now.quality && !now.qauto ? '\nKartadagi “Sifati” yozuvini oʻzingiz yozgansiz, unga tegilmadi.' : ''}\n\n`);
  }
  const args = { ':t': t.id, ':p': LEVELS[q][1] };
  const range = { 3: 'px >= 1080', 2: 'px >= 720 AND px < 1080', 1: 'px < 720' }[q]; // mos kelganida aniq oʻlchami qoladi
  if (t.multi) {
    await db.run(`UPDATE episodes SET px = :p WHERE ${ofSeason} ${data.nums ? 'AND number IN (SELECT value FROM json_each(:j))' : 'AND px IS NULL'} AND NOT coalesce(${range}, 0)
      AND NOT EXISTS (SELECT 1 FROM extra_files x WHERE x.title_id = :t AND x.ep_id = episodes.id AND x.q = :q)`,
    { ...args, ':s': data.season, ':q': q, ...(data.nums ? { ':j': JSON.stringify(data.nums) } : {}) });
  } else await db.run(`UPDATE titles SET px = :p WHERE id = :t AND NOT coalesce(${range}, 0)`, args);
  return askMore(chatId, t.id, data.season, msgId);
}

// ---------- 2: yana boshqa sifati ----------
async function state(t, season) {
  if (!t.multi) {
    const more = await db.all('SELECT q FROM extra_files WHERE title_id = :t AND ep_id = 0', { ':t': t.id });
    const have = Object.fromEntries(ORDER.map((q) => [q, 0]));
    if (lv(t.px)) have[lv(t.px)] = 1;
    for (const r of more) have[r.q] = 1;
    return { total: 1, have, extra: more.map((r) => r.q) };
  }
  const eps = await db.all(`SELECT id, number, px FROM episodes WHERE ${ofSeason} ORDER BY number`, { ':t': t.id, ':s': season });
  const more = await db.all(`SELECT x.ep_id, x.q FROM extra_files x JOIN episodes e ON e.id = x.ep_id WHERE x.title_id = :t AND e.season = :s`, { ':t': t.id, ':s': season });
  const has = Object.fromEntries(ORDER.map((q) => [q, new Set([...eps.filter((e) => lv(e.px) === q).map((e) => e.id), ...more.filter((r) => r.q === q).map((r) => r.ep_id)])]));
  return {
    total: eps.length, have: Object.fromEntries(ORDER.map((q) => [q, has[q].size])), extra: [...new Set(more.map((r) => r.q))],
    lack: (q) => eps.filter((e) => !has[q].has(e.id)).map((e) => e.number),
  };
}
export async function askMore(chatId, id, season = 0, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return null;
  const st = await state(t, season);
  const need = ORDER.filter((q) => st.have[q] < st.total);
  const film = !t.multi || !!t.parts; // kinoning davomi boʻlishi mumkin
  const next = t.multi ? ((await db.get('SELECT max(number) AS n FROM episodes WHERE title_id = :t', { ':t': id })).n || 0) + 1 : 2;
  const lines = ORDER.filter((q) => st.have[q]).map((q) => {
    const lack = t.multi && st.have[q] < st.total ? st.lack(q) : [];
    return `• <b>${label(q)}</b>${t.multi ? `: ${fmt(st.have[q])} ta qism${lack.length ? `, yoʻq: ${ranges(lack)}` : ''}` : ''}`;
  });
  return paint(chatId, msgId, `${prefix}${head(t, season)}\n\nBor sifatlari:\n${lines.join('\n') || 'nomaʼlum'}\n\n${need.length ? `<b>Yana boshqa sifatdagisini ${film ? 'yoki keyingi qismini ' : ''}yuklaysizmi?</b>` : `Uchala sifati ham bor ✅${film ? '\n\n<b>Keyingi qismi bormi?</b>' : ''}`}`, [
    ...need.map((q) => [{ t: `➕ Ha: ${label(q)}`, d: `a:qa:${id}:${season}:${q}` }]),
    film ? [{ t: `➕ Ha: ${next}-qismini qoʻshish`, d: `a:pa:${id}` }] : [],
    ORDER.some((q) => st.have[q]) ? [{ t: '✏️ Sifati notoʻgʻri yozilgan', d: `a:qw:${id}:${season}` }] : [],
    ...chunk(st.extra.map((q) => ({ t: `🗑 ${levelName(q)}`, d: `a:qx:${id}:${season}:${q}` })), 3),
    [{ t: need.length || film ? '✅ Yoʻq, tugatdim' : '✅ Tugatdim', d: `a:qdone:${id}`, style: 'success' }],
  ]);
}

// Eski fayllarning oʻlchami yozilmagan boʻlishi mumkin: video adminning oʻziga ovozsiz yuborilib oʻlchanadi va oʻchiriladi
async function probe(chatId, m) {
  if (m?.kind !== 'video') return null;
  try {
    const x = await api.sendVideo({ chat_id: chatId, video: m.file_id, disable_notification: true });
    await remove(chatId, x.message_id);
    return qualityOf({ w: x.video?.width, h: x.video?.height }) || null;
  } catch (_) { return null; }
}
// Boshqarish → Sifat qoʻshish
export async function open(chatId, userId, id, season, msgId = null) {
  const t = await getTitle(id);
  if (!t) return null;
  if (t.multi && !season) {
    const list = await db.all('SELECT season, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': id });
    if (!list.length) return null;
    if (list.length > 1) {
      return send(chatId, `<b>${esc(t.name)}</b>\n\nQaysi faslga boshqa sifat qoʻshamiz?`, { kb: [...chunk(list.map((r) => ({ t: `${r.season}-fasl (${r.n} qism)`, d: `a:qm:${id}:${r.season}` })), 2), [{ t: '✏️ Hamma faslining sifatini toʻgʻrilash', d: `a:qw:${id}:0` }], [{ t: '⬅️ Orqaga', d: `a:m:${id}` }]] });
    }
    season = list[0].season;
  }
  const blank = t.multi ? await db.get(`SELECT kind, file_id FROM episodes WHERE ${ofSeason} AND px IS NULL ORDER BY number LIMIT 1`, { ':t': id, ':s': season }) : !t.px && t;
  if (blank) {
    const px = await probe(chatId, blank);
    if (!px) return askLevel(chatId, userId, { id, season }, msgId); // fayl koʻrinishida: admin aytadi
    if (t.multi) await db.run(`UPDATE episodes SET px = :p WHERE ${ofSeason} AND px IS NULL`, { ':p': px, ':t': id, ':s': season });
    else await db.run('UPDATE titles SET px = :p WHERE id = :t', { ':p': px, ':t': id });
  }
  return askMore(chatId, id, season || 0, msgId);
}

// ---------- 3: fayl kutish ----------
export async function askFile(chatId, userId, id, season, q) {
  const t = await getTitle(id);
  if (!t || !LEVELS[q]) return null;
  if (t.multi) return startEpisodes(chatId, userId, id, season, true, q);
  await setSession(userId, 'qf', { titleId: id, q });
  return send(chatId, `${head(t, 0)}\n\n<b>${label(q)}</b> sifatdagi videoni yuboring.`, { kb: [[{ t: '⬅️ Orqaga', d: `a:qm:${id}` }]] });
}
export async function saveFile(chatId, userId, message, { titleId, q }) {
  const m = mediaOf(message);
  if (!m) return send(chatId, `${label(q)} sifatdagi videoni yuboring.`, { kb: [[{ t: '⬅️ Orqaga', d: `a:qm:${titleId}` }]] });
  const t = await getTitle(titleId);
  await clearSession(userId);
  if (!t) return send(chatId, 'Media topilmadi.');
  const real = lv(m.px);
  await addFilmFile(chatId, t, { ...m, msg_id: message.message_id }, q);
  await logAdmin(userId, 'Sifat qoʻshdi', `${t.name}: ${levelName(q)}`);
  return askMore(chatId, titleId, 0, null, `Saqlandi ✅${real && real !== q ? `\n⚠️ Bu videoning oʻlchami ${m.px}p, lekin <b>${levelName(q)}</b> deb saqlandi.` : ''}\n\n`);
}
export async function addFilmFile(chatId, t, m, q) {
  const copy = await backup(chatId, m.msg_id, `#${codeOf(t.id)} ${t.name}, ${levelName(q)}`);
  await db.run(`INSERT INTO extra_files (title_id, ep_id, q, px, kind, file_id, storage_msg_id, src_msg_id) VALUES (:t, 0, :q, :p, :k, :f, :c, :m)
    ON CONFLICT(title_id, ep_id, q) DO UPDATE SET px = :p, kind = :k, file_id = :f, storage_msg_id = :c, src_msg_id = :m`,
  { ':t': t.id, ':q': q, ':p': pxFor(q, m.px), ':k': m.kind, ':f': m.file_id, ':c': copy, ':m': m.msg_id });
}
export async function dropLevel(chatId, id, season, q, msgId) {
  const t = await getTitle(id);
  if (!t) return null;
  await db.run(`DELETE FROM extra_files WHERE title_id = :t AND q = :q AND ${t.multi ? 'ep_id IN (SELECT id FROM episodes WHERE title_id = :t AND season = :s)' : 'ep_id = :s'}`, { ':t': id, ':q': q, ':s': t.multi ? season : 0 });
  await writeQuality(id);
  return askMore(chatId, id, season, msgId, `${levelName(q)} sifati olib tashlandi ✅\n\n`);
}
export async function done(chatId, id, msgId) {
  await writeQuality(id);
  return finishNew(chatId, id, msgId);
}
// Sifat savoli ochiq turib yangi video tashlansa: avvalgi media chala qolmaydi, maʼlumotlari fonda toʻldiriladi
export async function leave(data) {
  await writeQuality(data.titleId);
  if ((await getTitle(data.titleId))?.pending) await tasks.enqueue('autopost', { prep: data.titleId, chat: null });
}
