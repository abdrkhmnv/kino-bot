import { norm } from './util.js';

// Imlo xatosiga chidamli solishtirish. Avval talaffuzi bir xil harflar birlashtiriladi, keyin farq (Damerau–Levenshtein) sanaladi.
const SOUND = [
  [/kh/g, 'x'], [/ph/g, 'f'], [/zh|dj/g, 'j'], [/sh/g, 'S'], [/ch/g, 'C'], [/ts/g, 's'], [/ck/g, 'k'], [/th/g, 't'], [/oo/g, 'u'], [/ee/g, 'i'],
  [/c(?=[eiy])/g, 's'], [/[cq]/g, 'k'], [/x/g, 'h'], [/w/g, 'v'], [/y/g, 'i'], [/(.)\1+/g, '$1'],
];
const sound = (w) => SOUND.reduce((s, [rx, to]) => s.replace(rx, to), w);

// Qidiruvda maʼnosi yoʻq soʻzlar: "Kalmar oʻyini 1-fasl 3-qism uzbek tilida"
const NOISE = new Set(('va serial seriali seriallar kino kinosi film filmi multfilm multfilmi multserial anime animesi drama dorama uzbek ozbek uzbekcha ozbekcha tilida tili tilda tarjima tarjimasi '
  + 'fasl fasil mavsum sezon season qism qismi qismlari barcha hamma toliq hd full online onlayn tomosha skachat korish yuklab olish bormi kerak the a an and of').split(' '));
const COUNTED = /(\d+)\s*(?:chi\s*)?(?:fasl|fasil|mavsum|sezon|season|qism|kism|seriya|episode)\p{L}*|(?:season|episode|sezon)\s*\d+/gu;
export function clean(q) {
  const s = norm(q).replace(COUNTED, ' ').split(' ').filter((w) => w && !NOISE.has(w)).join(' ');
  return s || norm(q);
}

// Farqlar soni; max dan oshsa, hisob toʻxtaydi
export function distance(a, b, max = Infinity) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = []; let p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1); // oʻrni almashgan harflar
      row[j] = v; if (v < low) low = v;
    }
    if (low > max) return max + 1;
    p2 = p1; p1 = row;
  }
  return p1[b.length];
}
// Tez saralash: a dagi harflarning koʻpi b da umuman boʻlmasa, farqni sanash shart emas
function close(a, b, max) {
  let miss = 0;
  for (let i = 0; i < a.length; i++) if (!b.includes(a[i]) && ++miss > max) return false;
  return true;
}
const LIMIT = 0.74; // 5-7 harfda 1 ta, 8-11 harfda 2 ta xato
function sim(a, b) {
  const n = Math.max(a.length, b.length);
  const max = Math.floor(n * (1 - LIMIT) + 1e-9);
  if (a !== b && (!max || Math.abs(a.length - b.length) > max || !close(a, b, max))) return 0;
  const d = a === b ? 0 : distance(a, b, max);
  return d > max ? 0 : 1 - d / n;
}
// Oxirigacha yozilmagan soʻz ham mos: "kalma" ~ "kalmar"
const part = (q, k) => Math.max(sim(q, k), q.length >= 4 && k.length > q.length ? sim(q, k.slice(0, q.length)) * 0.95 : 0);

// Tayyorlangan nomlar xotirada turadi: har qidiruvda qaytadan hisoblanmaydi
const memo = new Map();
export function prepare(key) {
  let r = memo.get(key);
  if (!r) {
    if (memo.size > 20000) memo.clear();
    memo.set(key, r = build(key));
  }
  return r;
}
function build(key) {
  const w = norm(key).split(' ').filter(Boolean);
  const main = w.filter((x) => !NOISE.has(x));
  const t = (main.length ? main : w).map(sound);
  return { t, all: t.join('') };
}
// 0..1. q va k: prepare() natijasi
export function score(q, k) {
  if (q.all.length < 4 || !k.all) return 0;
  const whole = part(q.all, k.all);
  let sum = 0; let len = 0;
  for (const w of q.t) {
    let best = 0;
    for (const x of k.t) best = Math.max(best, part(w, x));
    sum += best * w.length; len += w.length;
  }
  const words = len ? (sum / len) * 0.97 : 0;
  // Uzun nomning bitta qisqa soʻzi tasodifan mos kelmasin
  return Math.max(whole, q.all.length >= 5 ? words : 0);
}
export const FUZZY_LIMIT = LIMIT;
