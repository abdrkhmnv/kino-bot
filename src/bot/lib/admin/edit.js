import { db } from 'sdk';
import { TYPES } from '../config.js';
import { chunk, cut, esc, fmt, nowSec } from '../util.js';
import { edit, send } from '../tg.js';
import { clearSession, setSession } from '../store.js';
import { getTitle } from '../catalog.js';
import { altList, findTitles } from '../search.js';
import { realSeasons } from '../sources.js';
import { FIELDS, parseMeta } from '../meta.js';
import { writeQuality } from '../quality.js';
import { ranges } from './media.js';
import { BACK, CANCEL } from './panel.js';

// Medialar roʻyxati va bitta mediani tahrirlash oynalari. Hammasi bitta xabarning oʻzida ochiladi:
//   Medialar (md) → media kartasi (m) → Maʼlumotlari (mi) / Video va qismlar (mv) / Afisha (mp)
const paint = (chatId, msgId, text, kb) => (msgId ? edit(chatId, msgId, text, { kb }) : send(chatId, text, { kb }));

// ---------- Medialar roʻyxati ----------
const SIZE = 10;
const GAP = 'EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id GROUP BY e.season HAVING max(e.number) > count(*))';
// Tarjima deyarli hech qaysisida yozilmagan, shuning uchun “toʻliq emas” deb hisoblanmaydi
const LACK = [['poster', 'afisha'], ['descr', 'tavsif'], ['imdb', 'IMDb'], ['genre', 'janr'], ['year', 'yil'], ['country', 'davlat'], ['quality', 'sifat']];
const missOf = (r) => [...(r.multi && !r.eps ? ['qismlari'] : []), ...(r.gap ? ['tushib qolgan qism'] : []), ...LACK.filter(([c]) => !r[c]).map((x) => x[1])];

export async function showList(chatId, userId, type = 'all', page = 1, msgId = null) {
  if (type !== 'all' && type !== 'kam' && !Object.hasOwn(TYPES, type)) type = 'all';
  await setSession(userId, 'find'); // nomini yozsa, shu yerdan topiladi
  const all = await db.all(`SELECT t.id, t.name, t.type, t.multi, t.pending, t.year, ${LACK.map(([c]) => `coalesce(t.${c}, '') <> '' AS ${c === 'year' ? 'has_year' : c}`).join(', ')},
    ${GAP} AS gap, (t.multi = 0 OR EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id)) AS eps FROM titles t ORDER BY t.name COLLATE NOCASE, t.id`);
  const list = all.map((r) => ({ ...r, miss: missOf({ ...r, year: r.has_year }) }));
  const bad = list.filter((r) => r.miss.length);
  const rows = type === 'kam' ? bad : type === 'all' ? list : list.filter((r) => r.type === type);
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const p = Math.min(Math.max(1, page || 1), pages);
  const tab = (k, t, s) => ({ ...(s ? { s } : {}), t: k !== type ? t : t.startsWith('⚠️ ') ? t.replace('⚠️ ', '⚠️ • ') : `• ${t}`, d: `a:md:${k}:1` });
  const text = `🎬 <b>Medialar</b>: ${type === 'kam' ? 'toʻliq emas' : type === 'all' ? 'hammasi' : TYPES[type].many}, ${fmt(rows.length)} ta\n\n${rows.length ? 'Tahrirlash uchun ustiga bosing yoki <b>nomini yozing</b>.' : 'Bu yerda hech narsa yoʻq.'}${type === 'kam' && rows.length ? '\nQavs ichida nima yetishmasligi yozilgan.' : ''}`;
  return paint(chatId, msgId, text, [
    [tab('all', 'Hammasi'), ...(bad.length || type === 'kam' ? [tab('kam', `⚠️ Toʻliq emas (${fmt(bad.length)})`)] : [])],
    ...chunk(Object.entries(TYPES).filter(([k]) => list.some((r) => r.type === k)).map(([k, v]) => tab(k, v.many, v.slot)), 2),
    type === 'kam' || type === 'all' ? [{ t: '🔎 Qaysi qismlarda muammo bor', d: 'a:gp' }] : [],
    ...rows.slice((p - 1) * SIZE, p * SIZE).map((r) => [{ ...(type === 'kam' ? {} : { s: TYPES[r.type].slot }), t: cut(`${r.pending ? '⏳ ' : ''}${r.name}${type === 'kam' ? ` (${r.miss.join(', ')})` : r.year ? ` (${r.year})` : ''}`, 55), d: `a:m:${r.id}` }]),
    pages > 1 ? [{ t: '⬅️', d: `a:md:${type}:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:md:${type}:${p < pages ? p + 1 : 1}` }] : [],
    BACK,
  ]);
}
export async function findList(chatId, text) {
  const rows = await findTitles(text, { limit: 10 });
  const back = [{ t: '⬅️ Medialar', d: 'a:md:all:1' }];
  if (!rows.length) return send(chatId, `<b>${esc(cut(text, 80))}</b> topilmadi. Boshqacha yozib koʻring.`, { kb: [back] });
  return send(chatId, `🔎 Topildi: ${rows.length} ta. Qaysi birini tahrirlaymiz?`, {
    kb: [...rows.map((r) => [{ s: TYPES[r.type].slot, t: cut(`${r.pending ? '⏳ ' : ''}${r.name}${r.year ? ` (${r.year})` : ''}`, 55), d: `a:m:${r.id}` }]), back],
  });
}

// ---------- Maʼlumotlari: har bir maydon alohida tugma ----------
const NAMES = Object.fromEntries(FIELDS.map((f) => [f.col, f.label]));
export async function showInfo(chatId, id, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Media topilmadi.');
  const alt = altList(t.alt);
  const line = (label, v) => `${v ? '' : '⚠️ '}<b>${label}:</b> ${v ? esc(v) : 'yozilmagan'}`;
  const text = `${prefix}✏️ <b>${esc(t.name)}</b>\n\n${FIELDS.map((f) => line(f.label, t[f.col])).join('\n')}\n<b>Boʻlimi:</b> ${TYPES[t.type].many}\n<b>Boshqa nomlari:</b> ${alt.length ? esc(cut(alt.join(', '), 200)) : 'yoʻq'}\n\n${line('Tavsif', t.descr)}\n\nNimani oʻzgartiramiz?`;
  const b = (label, d, empty, s) => ({ ...(s && !empty ? { s } : {}), t: `${empty ? '⚠️ ' : ''}${label}`, d });
  return paint(chatId, msgId, text, [
    [b('Nomi', `a:name:${id}`, false, 'nomi'), b('Tavsif', `a:dsc:${id}`, !t.descr, 'royxat')],
    ...chunk(FIELDS.map((f) => b(f.label, `a:fe:${id}:${f.col}`, !t[f.col], f.slot)), 2),
    t.parts ? [{ t: '📖 Har bir qism tavsifi', d: `a:pd:${id}` }] : [],
    [{ t: '🔎 Boshqa nomlari', d: `a:alt:${id}` }, { t: '🗂 Boʻlimi', d: `a:mt:${id}` }],
    [{ t: '🤖 Oʻzi topib toʻldirsin', d: `a:ain:${id}` }],
    [{ t: '📝 Hammasini bitta xabarda yozish', d: `a:meta:${id}` }],
    [{ t: '⬅️ Orqaga', d: `a:m:${id}` }],
  ]);
}

const HINT = { imdb: '8.5', country: 'AQSH', lang: 'Oʻzbek tilida', year: '2024', quality: '1080p', genre: 'jangari, drama' };
const READY = { country: ['AQSH', 'Janubiy Koreya', 'Yaponiya', 'Turkiya', 'Rossiya', 'Buyuk Britaniya'], lang: ['Oʻzbek tilida', 'Rus tilida'], quality: ['1080p', '720p', '480p'] };
export async function askField(chatId, userId, id, col, msgId) {
  const t = await getTitle(id);
  if (!t || !Object.hasOwn(NAMES, col)) return null;
  // Tayyor javoblar: koʻp ishlatilgan qiymatlar va odatdagilari
  const used = READY[col] ? (await db.all(`SELECT ${col} AS v FROM titles WHERE coalesce(${col}, '') <> '' AND length(${col}) <= 30 GROUP BY ${col} ORDER BY count(*) DESC LIMIT 4`)).map((r) => r.v) : [];
  const opts = [...new Set([...used, ...(READY[col] || [])])].filter((v) => v !== t[col]).slice(0, 8);
  await setSession(userId, 'field', { id, col, opts });
  return paint(chatId, msgId, `✏️ <b>${esc(t.name)}</b>\n\n<b>${NAMES[col]}</b>: ${t[col] ? esc(t[col]) : 'yozilmagan'}\n\nYangisini ${opts.length ? 'tanlang yoki ' : ''}yozib yuboring. Masalan: <code>${HINT[col]}</code>`, [
    ...chunk(opts.map((v, i) => ({ t: v, d: `a:fv:${id}:${i}` })), 2),
    t[col] ? [{ t: '🗑 Tozalash', d: `a:fv:${id}:x` }] : [], CANCEL,
  ]);
}
// null: qiymat mos emas
export async function saveField(chatId, userId, { id, col }, text, msgId = null) {
  if (!Object.hasOwn(NAMES, col)) return null;
  const raw = text.replace(/\s+/g, ' ').trim();
  let v = raw === '-' ? null : parseMeta(`${NAMES[col]}: ${raw}`)[col];
  if (v === undefined) return null;
  if (col === 'imdb' && v) { const n = Number(v); if (!(n >= 1 && n <= 10)) return null; v = String(Math.round(n * 10) / 10); }
  if (col === 'year' && v && !/\b(19|20)\d\d\b/.test(v)) return null;
  await clearSession(userId);
  await db.run(`UPDATE titles SET ${col} = :v${col === 'quality' ? ', qauto = 0' : ''} WHERE id = :i`, { ':v': v, ':i': id });
  return showInfo(chatId, id, msgId, `${NAMES[col]} saqlandi ✅\n\n`);
}
export const FIELD_ERR = { imdb: 'Baho 1 dan 10 gacha son boʻlsin. Masalan: <code>8.5</code>', year: 'Yil toʻrt xonali son boʻlsin. Masalan: <code>2024</code>' };

// ---------- Afisha ----------
export async function showPoster(chatId, userId, id, msgId) {
  const t = await getTitle(id);
  if (!t) return null;
  await setSession(userId, 'poster', { id });
  return paint(chatId, msgId, `🖼 <b>${esc(t.name)}</b>: afisha ${t.poster ? 'bor ✅' : 'yoʻq'}\n\n${t.poster ? 'Almashtirish uchun yangi rasm' : 'Rasm'} yuboring. Keng emas, tik (vertikal) rasm chiroyli chiqadi.`, [
    t.poster ? [{ t: '👁 Hozirgisini koʻrish', d: `a:psv:${id}` }, { t: '🗑 Olib tashlash', d: `a:psx:${id}` }] : [], CANCEL,
  ]);
}

// ---------- Video va qismlar ----------
const seasonsOf = (id) => db.all('SELECT season, count(*) AS n, max(number) AS top, group_concat(number) AS nums FROM episodes WHERE title_id = :t GROUP BY season ORDER BY season', { ':t': id });
const lost = (r) => { const have = new Set(r.nums.split(',').map(Number)); const out = []; for (let n = 1; n <= r.top; n++) if (!have.has(n)) out.push(n); return out; };
export async function showVideos(chatId, id, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t) return send(chatId, 'Media topilmadi.');
  const back = [{ t: '⬅️ Orqaga', d: `a:m:${id}` }];
  if (!t.multi) {
    return paint(chatId, msgId, `${prefix}🎞 <b>${esc(t.name)}</b>\n\nBitta video${t.px ? `, ${t.px}p` : ''}.\n\nDavomi boʻlsa, 2-qism qilib qoʻshasiz: afishasi va maʼlumotlari umumiy qoladi.`, [
      [{ t: '➕ Davomini (2-qism) qoʻshish', d: `a:pa:${id}` }], [{ t: '🎞 Sifatlari', d: `a:qm:${id}` }], back]);
  }
  const rows = await seasonsOf(id);
  const n = rows.reduce((a, r) => a + r.n, 0);
  const twin = (await epProblems(id))[0]?.list.filter((l) => /bitta video|yuklanmagan/.test(l)) || [];
  const lines = rows.slice(0, 40).map((r) => { const no = lost(r); return `• ${t.parts ? 'Qismlari' : `${r.season}-fasl`}: ${r.n} qism (${ranges(r.nums.split(',').map(Number))})${no.length ? `\n   ⚠️ yoʻq: ${no.length > 30 ? `${no.length} ta` : ranges(no)}` : ''}`; });
  return paint(chatId, msgId, cut(`${prefix}🎞 <b>${esc(t.name)}</b>: ${fmt(n)} qism\n\n${lines.join('\n') || 'Qismlari hali yuklanmagan.'}${twin.map((l) => `\n⚠️ ${l}`).join('')}`, 3900), [
    t.parts ? [{ t: '➕ Qism qoʻshish', d: `a:pa:${id}` }] : [{ t: '➕ Qism qoʻshish', d: `a:ser:${id}` }, { t: '➕ Yangi fasl', d: `a:sadd:${id}` }],
    n && t.parts ? [{ t: '📖 Har bir qism tavsifi', d: `a:pd:${id}` }] : [],
    n ? [{ t: '🎞 Sifatlari', d: `a:qm:${id}` }] : [],
    n ? [{ t: '➖ Qism oʻchirish', d: `a:epdel:${id}` }, ...(t.parts ? [] : [{ t: '🗑 Fasl oʻchirish', d: `a:sdl:${id}` }])] : [],
    back,
  ]);
}

// ---------- Qismlar tekshiruvi: qaysi serialning aynan qaysi qismida muammo bor ----------
// Asl qismlar soni haftada bir yangilanadi (watchdog, har safar 4 ta serial)
export async function fillReal() {
  const now = nowSec();
  const rows = await db.all(`SELECT t.id, a.original, coalesce(a.year, CAST(t.year AS INTEGER)) AS year FROM titles t JOIN ai_items a ON a.title_id = t.id AND a.original IS NOT NULL
    WHERE t.multi = 1 AND t.parts = 0 AND coalesce(t.real_at, 0) < :t ORDER BY coalesce(t.real_at, 0), t.id LIMIT 4`, { ':t': now - 604800 });
  for (const r of rows) {
    await db.run('UPDATE titles SET real_at = :n WHERE id = :i', { ':n': now - 518400, ':i': r.id }); // xato boʻlsa, ertaga qayta
    try {
      const real = await realSeasons({ original: r.original, year: r.year || null });
      await db.run('UPDATE titles SET real_eps = :r, real_at = :n WHERE id = :i', { ':r': real ? JSON.stringify(real) : null, ':n': now, ':i': r.id });
    } catch (e) { console.error('asl qismlar', r.id, String(e?.message || e)); }
  }
}
export async function epProblems(only = 0) {
  const w = only ? 'AND e.title_id = :t' : ''; const a = only ? { ':t': only } : {};
  const rows = await db.all(`SELECT e.title_id AS id, t.name, t.parts, t.real_eps, e.season, max(e.number) AS top, count(*) AS n, group_concat(e.number) AS nums FROM episodes e JOIN titles t ON t.id = e.title_id WHERE 1 = 1 ${w} GROUP BY e.title_id, e.season ORDER BY t.name COLLATE NOCASE, e.season`, a);
  const out = new Map();
  const add = (r, text) => { const x = out.get(r.id) || { id: r.id, name: r.name, list: [] }; x.list.push(text); out.set(r.id, x); };
  const last = new Map();
  for (const r of rows) {
    const prev = last.get(r.id) || 0;
    if (r.season > prev + 1) add(r, `${ranges(Array.from({ length: r.season - prev - 1 }, (_, i) => prev + 1 + i))}-fasl yoʻq`);
    last.set(r.id, r.season);
    if (r.top > r.n) { const no = lost(r); add(r, `${r.parts ? '' : `${r.season}-fasl: `}<b>${ranges(no)}-qism${no.length > 1 ? 'lar' : ''}</b> yoʻq`); }
  }
  // Bitta video ikki qismga tushib qolgan: fayli yoki kanal postidagi hajmi baytigacha bir xil
  const twins = await db.all(`SELECT e.title_id AS id, t.name, t.parts, json_group_array(json_array(e.season, e.number)) AS eps FROM episodes e JOIN titles t ON t.id = e.title_id LEFT JOIN src_posts p ON p.chat_id = e.src_chat_id AND p.msg_id = e.src_msg_id
    WHERE 1 = 1 ${w} GROUP BY e.title_id, CASE WHEN p.size > 0 THEN 's' || p.size ELSE e.file_id END HAVING count(*) > 1 ORDER BY t.name COLLATE NOCASE`, a);
  for (const r of twins) add(r, `<b>${JSON.parse(r.eps).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(([s, n]) => `${r.parts ? '' : `${s}-fasl `}${n}-qism`).join(' va ')}</b>: bitta video, biri notoʻgʻri`);
  // Asl soniga yetmagani. Biror fasli aslidan koʻp boʻlsa, raqamlash boshqacha: solishtirilmaydi
  const own = new Map(); for (const r of rows) own.set(r.id, [...(own.get(r.id) || []), r]);
  for (const list of own.values()) {
    const real = JSON.parse(list[0].real_eps || 'null');
    if (!real || list[0].parts || list.some((r) => r.top > (real[r.season] || 0) + 1)) continue;
    for (const r of list) if (r.top < real[r.season]) add(r, `${r.season}-fasl: <b>${ranges(Array.from({ length: real[r.season] - r.top }, (_, i) => r.top + 1 + i))}-qism${real[r.season] - r.top > 1 ? 'lar' : ''}</b> hali yuklanmagan`);
    const later = Object.keys(real).map(Number).filter((s) => s > last.get(list[0].id));
    if (later.length) add(list[0], `${ranges(later)}-fasl hali yuklanmagan`);
  }
  return [...out.values()].sort((x, y) => x.name.localeCompare(y.name));
}
export async function showProblems(chatId, msgId) {
  const list = await epProblems();
  const back = [{ t: '⬅️ Medialar', d: 'a:md:all:1' }];
  if (!list.length) return paint(chatId, msgId, '🔎 <b>Qismlar tekshiruvi</b>\n\nHamma qismlar joyida ✅', [back]);
  let text = `🔎 <b>Qismlar tekshiruvi</b>\n\n${list.length} ta medianing qismlarida muammo bor. Tuzatish uchun nomini bosing.`;
  let n = 0;
  for (const x of list.slice(0, 40)) { const part = `\n\n<b>${esc(cut(x.name, 60))}</b>\n${x.list.map((l) => `• ${l}`).join('\n')}`; if (text.length + part.length > 3700) break; text += part; n++; }
  if (n < list.length) text += `\n\nYana ${list.length - n} ta bor: shularni tuzatsangiz, qolgani chiqadi.`;
  return paint(chatId, msgId, text, [...chunk(list.slice(0, n).map((x) => ({ t: cut(x.name, 28), d: `a:mv:${x.id}` })), 2), back]);
}

// Qism oʻchirish: fasl va qism raqami tugmadan tanlanadi. Yozib yuborsa ham boʻladi (“1-fasl 5-qism”)
const GRID = 40;
export async function askEpDel(chatId, userId, id, season = 0, page = 1, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t?.multi) return null;
  const rows = await seasonsOf(id);
  if (!rows.length) return null;
  await setSession(userId, 'epdel', { id });
  const back = [{ t: '⬅️ Orqaga', d: `a:mv:${id}` }];
  if (!season && rows.length > 1) {
    return paint(chatId, msgId, `${prefix}➖ <b>${esc(t.name)}</b>\n\nQaysi fasldagi qism oʻchirilsin?`, [
      ...chunk(rows.map((r) => ({ t: `${r.season}-fasl (${r.n})`, d: `a:epdel:${id}:${r.season}` })), 3), back]);
  }
  const r = rows.find((x) => x.season === season) || (season ? null : rows[0]);
  if (!r) return showVideos(chatId, id, msgId, prefix); // faslda qism qolmadi
  const eps = await db.all('SELECT id, number FROM episodes WHERE title_id = :t AND season = :s ORDER BY number', { ':t': id, ':s': r.season });
  const pages = Math.ceil(eps.length / GRID);
  const p = Math.min(Math.max(1, page || 1), pages);
  return paint(chatId, msgId, `${prefix}➖ <b>${esc(t.name)}</b>${t.parts ? '' : `, ${r.season}-fasl`}\n\nQaysi qism oʻchirilsin? Raqamini bosing.`, [
    ...chunk(eps.slice((p - 1) * GRID, p * GRID).map((e) => ({ t: String(e.number), d: `a:edq:${e.id}` })), 5),
    pages > 1 ? [{ t: '⬅️', d: `a:epdel:${id}:${r.season}:${p > 1 ? p - 1 : pages}` }, { t: `${p} / ${pages}`, d: 'noop' }, { t: '➡️', d: `a:epdel:${id}:${r.season}:${p < pages ? p + 1 : 1}` }] : [],
    rows.length > 1 ? [{ t: '⬅️ Boshqa fasl', d: `a:epdel:${id}` }] : back,
  ]);
}
const epOf = (epId) => db.get('SELECT e.id, e.title_id, e.season, e.number, t.name, t.parts FROM episodes e JOIN titles t ON t.id = e.title_id WHERE e.id = :i', { ':i': epId });
const epName = (e) => `${e.parts ? '' : `${e.season}-fasl `}${e.number}-qism`;
export async function confirmEpDel(chatId, epId, msgId) {
  const e = await epOf(epId);
  if (!e) return null;
  return paint(chatId, msgId, `🗑 <b>${esc(e.name)}</b>, <b>${epName(e)}</b> oʻchirilsinmi? Qaytarib boʻlmaydi, kerak boʻlsa qaytadan yuklanadi.`, [
    [{ t: '🗑 Ha, oʻchirish', d: `a:edx:${epId}`, style: 'danger' }, { t: 'Yoʻq', d: `a:epdel:${e.title_id}:${e.season}` }]]);
}
export async function dropEpisode(chatId, userId, epId, msgId) {
  const e = await epOf(epId);
  if (!e) return null;
  await db.batch([['DELETE FROM episodes WHERE id = :i', { ':i': epId }], ['DELETE FROM extra_files WHERE ep_id = :i', { ':i': epId }]]);
  await writeQuality(e.title_id);
  return askEpDel(chatId, userId, e.title_id, e.season, 1, msgId, `${epName(e)} oʻchirildi ✅\n\n`).then((r) => r || showVideos(chatId, e.title_id, msgId, `${epName(e)} oʻchirildi ✅\n\n`));
}

// ---------- Qismli kino: har bir qismning oʻz tavsifi (shu qism videosi tagida chiqadi) ----------
const DESCR_MAX = 600;
export async function showPartDescr(chatId, id, msgId = null, prefix = '') {
  const t = await getTitle(id);
  if (!t?.parts) return null;
  const eps = await db.all('SELECT id, number, descr FROM episodes WHERE title_id = :t ORDER BY season, number', { ':t': id });
  if (!eps.length) return null;
  const lines = eps.slice(0, 30).map((e) => `${e.descr ? '✅' : '⚠️'} <b>${e.number}-qism:</b> ${e.descr ? esc(cut(e.descr, 80)) : 'yozilmagan'}`);
  return paint(chatId, msgId, `${prefix}📖 <b>${esc(t.name)}</b>: qismlar tavsifi\n\n${lines.join('\n')}\n\nQaysi qismnikini yozamiz? Tavsif shu qism videosi tagida chiqadi.`, [
    ...chunk(eps.slice(0, 90).map((e) => ({ t: `${e.descr ? '✅' : '⚠️'} ${e.number}-qism`, d: `a:pde:${e.id}` })), 2),
    [{ t: '⬅️ Orqaga', d: `a:mv:${id}` }],
  ]);
}
export async function askPartDescr(chatId, userId, epId, msgId) {
  const e = await db.get('SELECT e.id, e.title_id, e.number, e.descr, t.name FROM episodes e JOIN titles t ON t.id = e.title_id AND t.parts = 1 WHERE e.id = :i', { ':i': epId });
  if (!e) return null;
  await setSession(userId, 'epdescr', { id: e.title_id, ep: epId });
  return paint(chatId, msgId, `📖 <b>${esc(e.name)}</b>, <b>${e.number}-qism</b>\n\nShu qismning tavsifini yozib yuboring (${DESCR_MAX} belgigacha).${e.descr ? `\n\nHozirgisi (nusxalab tahrirlang):\n<pre>${esc(e.descr)}</pre>` : ''}`, [
    e.descr ? [{ t: '🗑 Oʻchirish', d: `a:pdx:${epId}` }] : [], CANCEL,
  ]);
}
// text null boʻlsa, tavsif olib tashlanadi
export async function savePartDescr(chatId, userId, epId, text, msgId = null) {
  const raw = text?.trim() === '-' ? '' : (text || '').trim();
  const e = await db.get('UPDATE episodes SET descr = :d WHERE id = :i RETURNING title_id, number', { ':d': raw ? cut(raw, DESCR_MAX) : null, ':i': epId });
  await clearSession(userId);
  if (!e) return null;
  const done = !raw ? 'tavsifi olib tashlandi ✅' : `tavsifi saqlandi ✅${[...raw].length > DESCR_MAX ? `\n⚠️ Uzun ekan, ${DESCR_MAX} belgigacha qisqartirildi.` : ''}`;
  return showPartDescr(chatId, e.title_id, msgId, `${e.number}-qism ${done}\n\n`);
}
