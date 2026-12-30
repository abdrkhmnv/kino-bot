import { db } from 'sdk';
import { TYPES } from './config.js';
import { chunk, esc, fmt, fmtDate, startArg } from './util.js';
import { deepLink, em, send } from './tg.js';
import { getSetting } from './store.js';
import { banner, MENU_BTN, openTitle, show, soonSections, swap } from './catalog.js';

// “Qoʻshimcha” boʻlimi: tasodifiy media, yordam, kabinet, taklif havolasi, donat
const BACK = [{ s: 'oldin', t: 'Orqaga', d: 'q:m' }];
export const PLAYABLE = 't.pending = 0 AND (t.multi = 0 OR EXISTS (SELECT 1 FROM episodes e WHERE e.title_id = t.id))';

export const PAGES = { help: 'Yordam matni', donat: 'Donat matni' }; // admin yozadigan matnlar
export const DEFAULT_HELP = 'Kino, serial yoki anime nomini yozing, bot oʻzi topadi. Imlosida ishonchingiz komil boʻlmasa, bir qismini yozish ham kifoya.\n\n'
  + 'Serialda avval faslni, keyin qism raqamini bosing. Video tagidagi “Keyingi qism” navbatdagisini ochadi, start ekranidagi “Davom” esa toʻxtagan joyingizga qaytaradi.\n\n'
  + 'Keyinroq koʻrmoqchi boʻlsangiz, “Saqlash” ni bosing: u Saqlanganlar boʻlimida turadi, serialga yangi qism qoʻshilsa, xabar beramiz.\n\n'
  + 'Izlaganingiz topilmasa, soʻrov qoldiring, adminlar koʻradi.';

// msg: tugma bosilgan xabar. Bor boʻlsa oʻsha oʻzgaradi, boʻlmasa yangi xabar ketadi
const paint = async (chatId, msg, html, kb) => (msg ? swap(chatId, msg, html, kb, await banner('qosh')) : show(chatId, null, html, kb, await banner('qosh')));

export async function showExtra(chatId, msg = null) {
  const soon = await soonSections();
  const have = new Set((await db.all(`SELECT DISTINCT type FROM titles t WHERE ${PLAYABLE}`)).map((r) => r.type));
  const rnd = Object.entries(TYPES).filter(([k]) => have.has(k) && !soon[k]).map(([k, v]) => ({ s: 'random', t: `Tasodifiy ${v.one.toLowerCase()}`, d: `q:rand:${k}` }));
  return paint(chatId, msg, `<blockquote>${em('qosh')} <b>Qoʻshimcha</b></blockquote>`, [
    await getSetting('donat') ? [{ s: 'donat', t: 'Donat qilish', d: 'q:donat' }] : [],
    ...chunk(rnd, 2),
    [{ s: 'yordam', t: 'Yordam', d: 'q:help' }],
    [{ s: 'kabinet', t: 'Kabinet', d: 'q:cab' }, { s: 'referal', t: 'Referal', d: 'q:ref' }],
    [{ ...MENU_BTN, d: 'home:e' }], // e: shu xabarning oʻzi start ekraniga qaytadi
  ]);
}

async function random(chatId, userId, type) {
  if (!Object.hasOwn(TYPES, type)) return null;
  const t = await db.get(`SELECT t.id FROM titles t WHERE t.type = :t AND ${PLAYABLE} ORDER BY random() LIMIT 1`, { ':t': type });
  return t ? openTitle(chatId, userId, t.id) : send(chatId, 'Bu boʻlimda hali media yoʻq.');
}

const refCount = async (id) => (await db.get('SELECT count(*) AS n FROM users WHERE ref_by = :u', { ':u': id })).n;

// Kabinet maʼlumotlari: botda ham, mini app’da ham
export async function cabinetData(id) {
  const u = await db.get('SELECT created_at, mute FROM users WHERE tg_id = :u', { ':u': id });
  const c = await db.get(`SELECT (SELECT count(DISTINCT title_id) FROM views WHERE user_id = :u) AS seen,
    (SELECT count(*) FROM favorites f JOIN titles t ON t.id = f.title_id WHERE f.user_id = :u) AS fav, (SELECT count(*) FROM ratings WHERE user_id = :u) AS rated`, { ':u': id });
  return { ...c, invited: await refCount(id), since: u ? fmtDate(u.created_at).slice(0, 10) : '', mute: !!u?.mute };
}
async function cabinet(chatId, msg, from) {
  const c = await cabinetData(from.id);
  return paint(chatId, msg, `<blockquote>${em('kabinet')} <b>Kabinet</b></blockquote>\n\n<b>Ism:</b> ${esc(from.first_name || '')}\n<b>ID:</b> <code>${from.id}</code>\n<b>Botga qoʻshilgan:</b> ${c.since}\n\n`
    + `<b>Koʻrilgan:</b> ${fmt(c.seen)} ta\n<b>Saqlangan:</b> ${fmt(c.fav)} ta\n<b>Baholangan:</b> ${fmt(c.rated)} ta\n<b>Taklif qilingan:</b> ${fmt(c.invited)} kishi`,
  [[{ s: 'saqla', t: 'Saqlanganlarim', d: 'fav:1' }], [{ t: c.mute ? '🔕 Yangi qism xabari: oʻchiq' : '🔔 Yangi qism xabari: yoqilgan', d: 'q:mute' }], BACK]);
}

async function referral(chatId, msg, from) {
  const link = await deepLink(`r${from.id}`);
  return paint(chatId, msg, `<blockquote>${em('referal')} <b>Doʻstlarni taklif qilish</b></blockquote>\n\nBot sizga yoqsa, doʻstlaringizga ham ulashing. Odam qancha koʻpaysa, shuncha koʻp kino va serial qoʻshamiz.\n\nHavolangiz:\n<code>${link}</code>\n\nShu havola yoki siz ulashgan kinolar orqali qoʻshilganlar: <b>${fmt(await refCount(from.id))}</b> kishi`,
    [[{ s: 'ulash', t: 'Ulashish', url: `https://t.me/share/url?url=${encodeURIComponent(link)}` }], BACK]);
}

export async function extraAction(chatId, msg, from, act, arg) {
  if (act === 'rand') return random(chatId, from.id, arg);
  if (act === 'mute') {
    await db.run(`UPDATE users SET mute = ${arg === 'n' ? '1' : '1 - mute'} WHERE tg_id = :u`, { ':u': from.id });
    return arg === 'n' ? send(chatId, '🔕 Yangi qism xabarlari oʻchirildi. Qayta yoqish: Qoʻshimcha → Kabinet.') : cabinet(chatId, msg, from);
  }
  if (act === 'cab') return cabinet(chatId, msg, from);
  if (act === 'ref') return referral(chatId, msg, from);
  if (act === 'help') return paint(chatId, msg, `<blockquote>${em('yordam')} <b>Yordam</b></blockquote>\n\n${esc(await getSetting('help') || DEFAULT_HELP)}`, [BACK]);
  if (act === 'donat' && await getSetting('donat')) return paint(chatId, msg, `<blockquote>${em('donat')} <b>Donat qilish</b></blockquote>\n\n${esc(await getSetting('donat'))}`, [BACK]);
  return showExtra(chatId, msg);
}

// /start r123 yoki ulashilgan media (145r2n9c): faqat botga birinchi marta kirgan odam hisoblanadi
export async function saveReferral(userId, arg, isNew) {
  const { ref } = startArg(arg);
  if (!isNew || !ref || ref === userId) return;
  await db.run('UPDATE users SET ref_by = :r WHERE tg_id = :u AND ref_by IS NULL AND EXISTS (SELECT 1 FROM users x WHERE x.tg_id = :r)', { ':r': ref, ':u': userId });
}
