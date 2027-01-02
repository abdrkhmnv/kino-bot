import { db, kv } from 'sdk';
import { nowSec } from './util.js';

// Bot va ijtimoiy tarmoq havolalari. Telegram tugma bosilganini botga aytmaydi, shuning uchun havola
// Worker orqali ochiladi: /go/<id>/<odam>/<imzo>. U bosilganini yozadi va asl manzilga oʻtkazadi.
export const saveOrigin = (origin) => kv.set('origin', origin);

// Mini app tugmasi. Telegram faqat https manzilni qabul qiladi.
export async function appRow() {
  const origin = await kv.get('origin');
  return origin?.startsWith('https://') ? [{ t: '📱 Mini ilova', app: `${origin}/app` }] : [];
}

async function sign(id, userId) {
  if (!(await kv.get('gokey'))) await kv.add('gokey', crypto.randomUUID());
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${await kv.get('gokey')}:${id}:${userId}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
}

// Bot manzili hali maʼlum boʻlmasa, null
export async function goUrl(id, userId) {
  const origin = await kv.get('origin');
  return origin ? `${origin}/go/${id}/${userId}/${await sign(id, userId)}` : null;
}

// Asl manzil yoki null. Imzo notoʻgʻri boʻlsa, havola ochiladi, lekin hisoblanmaydi.
export async function openLink(path) {
  const m = /^\/go\/(\d{1,12})\/(\d{1,16})\/([0-9a-f]{20})$/.exec(path);
  const c = m && await db.get("SELECT chat_id, url FROM channels WHERE id = :id AND kind IN ('bot', 'link')", { ':id': Number(m[1]) });
  if (!c) return null;
  if (m[3] === await sign(m[1], m[2])) {
    await db.run(`INSERT INTO channel_joins (chat_id, user_id, seen_at, joined_at) VALUES (:c, :u, :now, :now)
      ON CONFLICT(chat_id, user_id) DO UPDATE SET joined_at = coalesce(joined_at, :now)`, { ':c': c.chat_id, ':u': Number(m[2]), ':now': nowSec() });
  }
  return c.url;
}

// ---------- Admin yuborgan matnni tushunish ----------
const SITES = [
  [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(facebook\.com|fb\.com)$/, 'Facebook'], [/(^|\.)(x\.com|twitter\.com)$/, 'X'], [/(^|\.)threads\.(net|com)$/, 'Threads'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'], [/(^|\.)(discord\.gg|discord\.com)$/, 'Discord'], [/(^|\.)vk\.(com|ru)$/, 'VK'], [/(^|\.)twitch\.tv$/, 'Twitch'],
];
const TG_PAGES = new Set(['addlist', 'share', 'boost', 'proxy', 'socks', 'addstickers', 'addemoji', 'joinchat', 's']);

// Tugma uchun havola: @nom, t.me/... yoki istalgan sayt. Tushunarsiz boʻlsa null
export function buttonUrl(text) {
  const s = String(text || '').trim();
  if (/^@[a-z]\w{3,31}$/i.test(s)) return { url: `https://t.me/${s.slice(1)}`, name: s };
  if (!s || /\s/.test(s) || s.length > 500 || !/^https?:\/\/|^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|\?|$)/i.test(s)) return null;
  let u;
  try { u = new URL(/^https?:/i.test(s) ? s : `https://${s}`); } catch (_) { return null; }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/i.test(u.hostname) || u.username || u.password) return null;
  const site = SITES.find(([rx]) => rx.test(u.hostname.toLowerCase()))?.[1];
  if (site === 'Instagram') u.search = ''; // ulashgan odamning kuzatuv belgisi kerak emas
  return { url: u.href, name: site || (/^(www\.)?t\.me$/i.test(u.hostname) ? 'Telegram' : u.hostname.replace(/^www\./, '')) };
}

// { chat } - kanal/guruh, { kind: 'bot'|'link', url, name } - tekshirilmaydigan havola, { error: 'invite' } - yopiq taklif havolasi, null - tushunarsiz
export function parseRef(text) {
  const s = String(text || '').trim();
  if (!s || /\s/.test(s) || s.length > 500) return null;
  const at = /^@([a-z]\w{3,31})$/i.exec(s);
  if (at) return /bot$/i.test(at[1]) ? { kind: 'bot', url: `https://t.me/${at[1]}`, name: `@${at[1]}` } : { chat: `@${at[1]}` };
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); } catch (_) { return null; }
  if (!/^https?:$/.test(u.protocol) || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/i.test(u.hostname) || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (/^(www\.)?(t\.me|telegram\.me|telegram\.dog)$/.test(host)) {
    const [first = '', second = ''] = u.pathname.split('/').filter(Boolean);
    if (first.startsWith('+') || first === 'joinchat') return { error: 'invite' };
    if (first === 'c' && /^\d+$/.test(second)) return { chat: Number(`-100${second}`) };
    if (!TG_PAGES.has(first.toLowerCase())) {
      if (!/^[a-z]\w{3,31}$/i.test(first)) return null;
      if (/bot$/i.test(first) || u.searchParams.has('start') || u.searchParams.has('startapp')) return { kind: 'bot', url: `https://t.me${u.pathname}${u.search}`, name: `@${first}` };
      return { chat: `@${first}` };
    }
  }
  return { kind: 'link', url: u.href, name: SITES.find(([rx]) => rx.test(host))?.[1] || host.replace(/^www\./, '') };
}
