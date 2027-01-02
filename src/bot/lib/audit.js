import { db } from 'sdk';
import { cut, nowSec } from './util.js';

// Admin amallari jurnali. Koʻrish faqat asosiy adminda (Hisobot paneli).
export async function logAdmin(adminId, action, detail = null) {
  try {
    await db.run('INSERT INTO admin_log (admin_id, action, detail, created_at) VALUES (:a, :c, :d, :now)', { ':a': adminId, ':c': action, ':d': detail ? cut(String(detail).replace(/\s+/g, ' ').trim(), 200) : null, ':now': nowSec() });
  } catch (e) { console.error('jurnal', String(e?.message || e)); } // jurnal xatosi amalni toʻxtatmaydi
}
export const trimLog = () => db.batch([
  ['DELETE FROM admin_log WHERE id <= (SELECT max(id) FROM admin_log) - 5000', {}],
  ['DELETE FROM alerts WHERE id <= (SELECT max(id) FROM alerts) - 1000', {}],
]);

const T = 'title'; // tafsilot: media nomi
// Tugmalar: amal kodi => [yozuv, tafsilot turi, id nechanchi argumentda]
const ACTS = {
  okt: ['Tasdiqlab, botga joyladi', T], okall: ['Hamma tayyor mediani tasdiqladi'],
  qx: ['Sifatini olib tashladi', T],
  sdx: ['Faslni oʻchirdi', 'fasl'],
  lockok: ['Botni yopdi'], open: ['Botni ochdi'], delok: ['Mediani oʻchirdi', T], mts: ['Boʻlimini almashtirdi', T], bmm: ['Boʻlimini almashtirdi', T, 1], psx: ['Afishani olib tashladi', T], tpy: ['Tik posterini tasdiqladi', T], tpn: ['Topilgan posterni rad etdi', T], tpu: ['Eski afishani qaytardi', T],
  bsend: ['Broadcast yubordi'], bstop: ['Broadcastni toʻxtatdi'], cht: ['Majburiy obunani yoqdi/oʻchirdi', 'chan'], chdx: ['Majburiy obunadan olib tashladi', 'chan'],
  emx: ['Emojini asliga qaytardi'], emrx: ['Hamma emojini asliga qaytardi'], emn: ['Emojini yashirdi'], bra: ['CineGo emojilarini qoʻydi'], rqd: ['Soʻrovni yopdi'], adx: ['Adminni olib tashladi', 'arg'],
  spx: ['Start rasmini olib tashladi'], stx: ['Start matnini asliga qaytardi'], prot: ['Media himoyasini oʻzgartirdi', 'onoff'], snt: ['“Tez orada” boʻlimini oʻzgartirdi', 'arg'], bnx: ['Boʻlim rasmini olib tashladi', 'arg'],
  bno: ['Start va boʻlim rasmlarini almashtirdi'], bkp: ['Zaxiraladi'], cp: ['Eski videolarni koʻchirishni boshladi'], cps: ['Koʻchirishni toʻxtatdi'], edx: ['Qismni oʻchirdi', 'ep'], fv: ['Maʼlumotini oʻzgartirdi', T], apt: ['Avtopostni yoqdi/oʻchirdi'], apg: ['Avtopost oraligʻini oʻzgartirdi'], apn: ['Kanalga post chiqardi'],
  imz: ['Kanaldan yuklashni tasdiqladi'], imuk: ['Kanaldan yuklashni bekor qildi'], ima: ['Kanal kuzatuvini yoqdi/oʻchirdi'], ais: ['AI takliflarini saqladi'], aiv: ['Asl nomi boʻyicha toʻldirdi', T],
};
// Matn yoki rasm bilan tugaydigan bosqichlar: bosqich => [yozuv, media nomi kerakmi]
const STEPS = {
  name: ['Nomini oʻzgartirdi', T], field: ['Maʼlumotini oʻzgartirdi', T], meta: ['Maʼlumotlarini oʻzgartirdi', T], info: ['Maʼlumotlarini oʻzgartirdi', T], epdel: ['Qismni oʻchirdi', T], alt: ['Boshqa nomlarini yozdi', T], descr: ['Tavsifini yozdi', T], poster: ['Afishasini almashtirdi', T],
  ai_name: ['Asl nomini yozdi', T], ai_names: ['Asl nomlar roʻyxatini yozdi'], imdb: ['IMDb baholarini yozdi'], mv_names: ['Nomlar boʻyicha boʻlimga ajratdi'], banner: ['Boʻlim rasmini almashtirdi'], start_photo: ['Start rasmini almashtirdi'], start_text: ['Start matnini almashtirdi'],
  page_text: ['Yordam yoki donat matnini almashtirdi'], emoji: ['Emojini almashtirdi'], emoji_bulk: ['Emojilarni birdaniga almashtirdi'], admin_add: ['Admin qoʻshdi'], set_channel: ['Kanal sozlamasini oʻzgartirdi'], ap_lang: ['Avtopost ovozini yozdi'], ap_main: ['Asosiy kanalni oʻzgartirdi'], restore: ['Zaxiradan tikladi'],
};
const nameOf = async (id) => (await db.get('SELECT name FROM titles WHERE id = :i', { ':i': Number(id) }))?.name;

const epName = async (id) => { const e = await db.get('SELECT t.name, e.season, e.number FROM episodes e JOIN titles t ON t.id = e.title_id WHERE e.id = :i', { ':i': Number(id) }); return e ? `${e.name}: ${e.season}-fasl ${e.number}-qism` : null; };

// Amaldan OLDIN chaqiriladi (oʻchirilgan media nomi yoʻqolmasin), qaytgan funksiya muvaffaqiyatdan keyin yozadi
export async function trackAct(adminId, act, args) {
  const [action, kind, pos = 0] = ACTS[act] || [];
  if (!action) return null;
  const v = args[pos + 1];
  const detail = kind === T ? await nameOf(v) : kind === 'fasl' ? `${await nameOf(v)}: ${args[2]}-fasl` : kind === 'ep' ? await epName(v) : kind === 'chan' ? (await db.get('SELECT title FROM channels WHERE id = :i', { ':i': Number(v) }))?.title : kind === 'onoff' ? (v === '1' ? 'yoqildi' : 'oʻchirildi') : kind === 'arg' ? v : null;
  return () => logAdmin(adminId, action, detail);
}
export async function trackStep(adminId, session, text) {
  const [action, kind] = STEPS[session?.step] || [];
  if (!action) return null;
  const name = kind === T ? await nameOf(session.data?.id) : null;
  const said = ['ai_names', 'imdb', 'mv_names', 'emoji_bulk', 'restore'].includes(session.step) ? null : text;
  return () => logAdmin(adminId, action, [name, said].filter(Boolean).join(': '));
}
