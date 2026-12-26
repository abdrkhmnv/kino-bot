import { EMOJI_SLOTS } from './config.js';

// Emojilarni almashtirish. emojis jadvalidagi kalit:
//   'kino'  - bitta joy (EMOJI_SLOTS), 'c:🔥' - shu emoji botda uchragan hamma joy (joy sozlanmagan boʻlsa).
// Qiymat: raqam - premium emoji, '=⚡' - oddiy emoji, '=' - emojisiz.
let slots = {};
let chars = {};
let rx = null;
let longest = []; // uzun belgilar oldin: bitta emoji boshqasining boshi boʻlishi mumkin

export const bare = (c) => String(c).replace(/\uFE0F/g, '');
export function setEmojis(rows) {
  slots = {}; chars = {};
  for (const r of rows) if (r.slot.startsWith('c:')) chars[bare(r.slot.slice(2))] = r.custom_id; else if (EMOJI_SLOTS[r.slot]) slots[r.slot] = r.custom_id;
  const keys = Object.keys(chars).sort((a, b) => b.length - a.length);
  longest = keys;
  // \uE000 - joy boʻyicha qoʻyilgan emoji belgisi: u ikkinchi marta almashtirilmaydi
  rx = keys.length ? new RegExp(`\\uE000?(?<!\\u200D)(?:${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\uFE0F?(?!\\u200D)( ?)`, 'gu') : null;
}
export const slotValue = (slot) => slots[slot] || null;
export const charValue = (c) => chars[bare(c)] || null;
export const isPremium = (v) => !!v && !v.startsWith('=');
const tag = (id, plain) => `<tg-emoji emoji-id="${id}">${plain}</tg-emoji>`;

// Matn ichida: ${em('kino')}
export function em(slot) {
  const plain = EMOJI_SLOTS[slot][0];
  const v = slots[slot];
  if (!v) return plain;
  return isPremium(v) ? tag(v, plain) : v.length > 1 ? `\uE000${v.slice(1)}` : '\uE000';
}

// premium: (id, asl) => matn. Belgi (\uE000) olib tashlanadi, emojisiz joyda ortiqcha boʻshliq qolmaydi
const swap = (s, premium) => {
  const out = rx ? s.replace(rx, (m, gap) => {
    if (m.startsWith('\uE000')) return m;
    const c = m.slice(0, m.length - gap.length);
    const v = chars[bare(c)];
    if (isPremium(v)) return premium(v, c) + gap;
    return v.length > 1 ? v.slice(1) + gap : '';
  }) : s;
  return out.replace(/\uE000 (?=\S)/g, '').replace(/\uE000/g, '');
};

// HTML matn: teglar, premium emoji va nusxalanadigan joylar (code, pre) ichiga tegilmaydi
export function mapHtml(html) {
  if (!html || (!rx && !html.includes('\uE000'))) return html;
  let skip = 0;
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<(?:tg-emoji|code|pre)\b/.test(part)) skip++; else if (/^<\/(?:tg-emoji|code|pre)>/.test(part)) skip--;
      return part;
    }
    return skip ? part : swap(part, tag);
  }).join('');
}
// Oddiy matn (qalqib chiquvchi xabar): premium qoʻyib boʻlmaydi
export const mapPlain = (s) => (s ? swap(s, (_, c) => c) : s);

// Faqat emojidan iborat tugmada premium belgi yonida matn boʻlishi shart
const ALONE = { '⬅': 'Orqaga', '➡': 'Oldinga', '🗑': 'Oʻchirish' };
// Tugma: { t: matn, s: emoji joyi }. Premium belgi faqat boshida turishi mumkin (Telegram qoidasi)
export function mapButton(b, plain = false) {
  const v = b.s && slots[b.s];
  if (v && isPremium(v) && !plain) return { text: mapPlain(b.t), icon: v };
  const lead = !b.s ? '' : v && !isPremium(v) ? (v.length > 1 ? `\uE000${v.slice(1)} ` : '') : `${EMOJI_SLOTS[b.s][0]} `;
  const full = lead + b.t;
  if (!rx) return { text: full.replace(/\uE000/g, ''), icon: null };
  const first = !plain && longest.find((k) => isPremium(chars[k]) && full.startsWith(k));
  if (first) {
    const rest = full.slice(first.length).replace(/^\uFE0F?\s*/, '');
    const text = rest ? mapPlain(rest) : ALONE[first];
    if (text && !rest.startsWith('\u200D')) return { text, icon: chars[first] };
  }
  // Oxirida turgan emoji ("Keyingi ▶️") premium boʻlsa, belgi boshiga oʻtadi
  const last = !plain && longest.find((k) => isPremium(chars[k]) && bare(full).endsWith(` ${k}`));
  if (last && !/^\p{Extended_Pictographic}/u.test(full)) return { text: mapPlain(full.replace(/\s+\S+$/u, '')), icon: chars[last] };
  const text = mapPlain(full).trim();
  return { text: text || ALONE[bare(full.trim())] || full, icon: null };
}
