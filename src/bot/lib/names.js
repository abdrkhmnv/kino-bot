import { norm } from './util.js';

// Kanal postidan serial nomi, fasl, qism va sifatni aniqlash. Telegram va bazaga bogʻliq emas.

const S = 'fasl|fasil|mavsum|sezon|season|фасл|мавсум|сезон';
const E = 'qism|kism|seriya|episode|қисм|кисм|серия|серии|эпизод';
const GAP = '[ \\t]*[-–—.]?[ \\t]*';
const before = (w) => new RegExp(`(\\d{1,4})${GAP}(?:${w})`, 'iu'); // 5-qism
const after = (w) => new RegExp(`(?:${w})\\p{L}*[ \\t]*[-–—#№:=.]?[ \\t]*(\\d{1,4})`, 'iu'); // Qism: 5
const RX = { S: [before(S), after(S)], E: [before(E), after(E)] };
const FIRST = new RegExp(`(\\d{1,4})${GAP}(?:${S}|${E})|(?:${S}|${E})\\p{L}*[ \\t]*[-–—#№:=.]?[ \\t]*\\d`, 'iu');
const PAIR = new RegExp(`(\\d{1,4})[ \\t]*[-–—,&+][ \\t]*(\\d{1,4})${GAP}(?:${E})`, 'iu'); // 5-6-qism

// { season, num }: topilmagani null
export function parseEpisode(text) {
  const t = String(text ?? '');
  const code = t.match(/(?<![\p{L}\p{N}])s(\d{1,2})[ ._-]*e(\d{1,4})/iu) || t.match(/(?<![\p{L}\p{N}])(\d{1,2})x(\d{2,3})(?![\p{L}\p{N}])/iu);
  if (code) return { season: Number(code[1]) || 1, num: Number(code[2]) || null };
  // Kanal bir xil uslubda yozadi: birinchi uchragan yozuv "5-qism" yoki "Qism: 5" ekanini koʻrsatadi
  const lead = t.match(FIRST);
  const order = lead && lead[1] === undefined ? [1, 0] : [0, 1];
  const pick = (k) => { for (const i of order) { const m = t.match(RX[k][i]); if (m && Number(m[1]) > 0) return Number(m[1]); } return null; };
  let num = pick('E');
  const pair = t.match(PAIR);
  if (pair && Number(pair[2]) === Number(pair[1]) + 1 && num === Number(pair[2])) num = Number(pair[1]);
  return { season: pick('S'), num };
}

// Nom yonida kelsa ham nomning bir qismi hisoblanmaydigan soʻzlar
const OK = new RegExp('^(?:fasl|fasil|mavsum|sezon|season|qism|kism|seri[ayi]|episode|kino|film|anime|drama|dorama|mult|uz|ozb|rus|eng|ingl|til|tarjima|dubl|ozvuch|original|subtitr'
  + '|turk|kore|hind|amerika|xitoy|yapon|hd|full|fhd|sifat|premyera|tre[yi]l|yangi|barcha|hamma|nom|oxirgi|final|online|onlayn|skachat|yuklab|tomosha|s\\d+(?:e\\d+)?$)');
const LABEL = /^(?:fasl|fasil|mavsum|sezon|season|qism|kism|seri[yi]|episode)/;

const tokens = (line) => {
  const out = []; let end = 0;
  for (const m of line.matchAll(/[\p{L}\p{N}ʻʼ'’‘`´]+/gu)) {
    const w = norm(m[0]).replace(/ /g, '');
    if (w) { out.push({ w, sep: line.slice(end, m.index) }); end = m.index + m[0].length; }
  }
  return out;
};
// Faqat boʻsh joy, "_", "." yoki "-" bilan ajralgan soʻzlar bitta ibora hisoblanadi
const joined = (sep) => /^(?:[ \t\u00a0]+|_+|\.|-)$/.test(sep);

function calm(t, i, step) {
  const { w } = t[i];
  if (/^\d+$/.test(w)) {
    if (step < 0) return true;
    // "Pingvin 2 1-fasl": 2 nomning davomi. "Pingvin 2-fasl", "Pingvin 2024" va "Pingvin 5" esa emas
    return i === t.length - 1 || LABEL.test(t[i + 1].w) || /^(?:19|20)\d\d$/.test(w);
  }
  return /^\d/.test(w) || OK.test(w);
}

// null: nom yoʻq. '': aynan shu nom. Aks holda nom yonidagi begona soʻz ("shippuden")
export function matchName(text, name) {
  const want = norm(name).split(' ');
  if (!want[0]) return null;
  let odd = null;
  for (const line of String(text ?? '').split('\n')) {
    const t = tokens(line);
    for (let i = 0; i + want.length <= t.length; i++) {
      if (!want.every((w, k) => t[i + k].w === w)) continue;
      const j = i + want.length;
      const right = j >= t.length || !joined(t[j].sep) || calm(t, j, 1);
      const left = i === 0 || !joined(t[i].sep) || calm(t, i - 1, -1);
      if (left && right) return '';
      odd ??= right ? t[i - 1].w : t[j].w;
    }
  }
  return odd;
}

// 1080 / 720 / 480 / 360, 0: nomaʼlum. Kinoning tepa-pasti kesilgan (1920×800) yoki eski 4:3 (1440×1080) boʻlishi mumkin: ikkala tomoni ham qaraladi
export function qualityOf(p) {
  const side = Math.max(p.w || 0, p.h || 0);
  const low = Math.min(p.w || 0, p.h || 0);
  if (side) return side >= 1800 || low >= 1000 ? 1080 : side >= 1200 || low >= 690 ? 720 : side >= 800 || low >= 460 ? 480 : 360;
  return Number(String(p.search || '').match(/(?<!\d)(1080|720|480|360)p?(?![\p{L}\p{N}])/u)?.[1]) || 0;
}
// Oʻzbekchasi (yoki tili yozilmagani) boshqa tildagisidan ustun
const foreign = (s) => (/(?<!\p{L})(?:rus|ingliz|eng|original|subtitr)/u.test(s) && !/(?<!\p{L})(?:uz|ozb)/u.test(s) ? 0 : 1);

// Bitta qismning nusxalaridan eng yaxshisi: til, oʻlcham, hajm, yangiroq post
export function bestOf(posts) {
  const best = new Map();
  for (const p of posts) {
    const c = { ...p, q: qualityOf(p), rank: [foreign(p.search), qualityOf(p), p.size || 0, p.msg_id] };
    const key = `${p.season || 1}:${p.num}`;
    const old = best.get(key);
    const i = old ? c.rank.findIndex((v, k) => v !== old.rank[k]) : 0;
    if (!old || (i >= 0 && c.rank[i] > old.rank[i])) best.set(key, c);
  }
  return [...best.values()].sort((a, b) => (a.season || 1) - (b.season || 1) || a.num - b.num);
}

// Admin yozgan roʻyxat: har qatorda bitta nom, "Pingvin = Penguin" boshqa yozilishi. "1. " va belgilar tashlanadi
export function parseNames(text, max = 100) {
  const seen = new Set(); const out = [];
  for (const line of String(text ?? '').split('\n')) {
    const names = line.replace(/^\s*\d{1,3}\s*[.)]\s+/, '').split('=')
      .map((n) => n.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 80)).filter((n) => norm(n));
    if (!names.length || seen.has(norm(names[0]))) continue;
    seen.add(norm(names[0])); out.push(names);
    if (out.length === max) break;
  }
  return out;
}

// ---------- Nomni taxmin qilish ----------
const NAME_LINE = /^[^\p{L}\p{N}]*(?:serial(?:\s+nomi)?|nomi?|kino|film|anime|drama|multfilm|multserial|название|сериал|name|title)\s*[:：]\s*(.+)$/iu;
const META_LINE = /^[^\p{L}\p{N}]*[\p{L}ʻʼ'’‘`]+(?:\s+[\p{L}ʻʼ'’‘`]+)?\s*[:：]/u;
const LBL = `(?:\\d{1,4}(?:[ \\t]*[-–—,&+][ \\t]*\\d{1,4})?${GAP}(?:${S}|${E})\\p{L}*|(?:${S}|${E})\\p{L}*[ \\t]*[-–—#№:=.]?[ \\t]*\\d{1,4}|(?<![\\p{L}\\p{N}])s\\d{1,2}[ ._-]*e\\d{1,4}|(?<![\\p{L}\\p{N}])\\d{1,2}x\\d{2,3}(?![\\p{L}\\p{N}]))`;
const HAS = new RegExp(LBL, 'iu');
const LEAD = new RegExp(`^(?:[^\\p{L}\\p{N}]*${LBL})+`, 'iu');
const STOP = new RegExp(`${LBL}|(?<!\\d)(?:1080|720|480|360|2160)\\s*p|(?<![\\p{L}\\p{N}])(?:full\\s*hd|hd|4k)(?![\\p{L}\\p{N}])|[|•(\\[【/]|(?<![\\p{L}\\p{N}])(?:19|20)\\d\\d(?![\\p{L}\\p{N}])`, 'iu');
const EDGE = /^(?:(?:serial|kino|film|anime|drama|dorama|multfilm|multserial)(?:i|si|lar|lari|larni)?|premyera(?:si)?|uz|uzb|(?:uzbek|ozbek)(?:cha|chasi)?|rus|rus(?:cha|tili|tilida)|til(?:i|ida|idagi)|tarjima(?:si|da)?|barcha|hamma|qism(?:lar|lari)?|fasl(?:lar|lari)?|toliq|online|onlayn|nomli|tre[yi]ler\p{L}*)$/u;

function tidy(s) {
  let words = s.replace(LEAD, '').split(STOP)[0].replace(/[_]+/g, ' ').split(/\s+/).filter((w) => norm(w));
  const edge = (w) => EDGE.test(norm(w).replace(/ /g, ''));
  while (words.length && edge(words[words.length - 1])) words = words.slice(0, -1);
  // "Yangi serial X" dagi yangi tashlanadi, "Yangi hayot" dagi esa nomning oʻzi
  while (words.length && (edge(words[0]) || (norm(words[0]) === 'yangi' && words[1] && edge(words[1])))) words = words.slice(1);
  const out = words.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!?)]+$/gu, '');
  return /\p{L}{2}|^\d{3,4}$/u.test(out) && out.length <= 60 ? out : '';
}

// Post matnidan serial nomi. Topilmasa boʻsh matn
export function guessName(cap) {
  const lines = String(cap ?? '').split('\n')
    .map((l) => l.replace(/(?:https?:\/\/|t\.me\/)\S+|@\w+/gi, ' ').replace(/#/g, ' ').trim()).filter(Boolean)
    .map((l) => (/\.(?:mkv|mp4|avi|mov|webm|m4v|ts)$/i.test(l) ? l.replace(/\.\w+$/, '').replace(/[._]+/g, ' ') : l));
  for (const l of lines) { const m = l.match(NAME_LINE); const t = m && tidy(m[1]); if (t) return t; }
  for (const l of lines) { const t = HAS.test(l) && tidy(l); if (t) return t; }
  for (const l of lines) { const t = !META_LINE.test(l) && tidy(l); if (t) return t; }
  return '';
}
