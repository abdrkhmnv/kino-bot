import { TZ_OFFSET_SEC, CODE_BASE } from './config.js';

export const nowSec = () => Math.floor(Date.now() / 1000);
export const codeOf = (id) => Number(id) + CODE_BASE;
export const idOf = (code) => Number(code) - CODE_BASE;

export const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const cut = (s, n) => {
  const a = [...String(s ?? '')];
  return a.length > n ? `${a.slice(0, n - 1).join('')}…` : a.join('');
};

// 1234567 -> "1 234 567"
export const fmt = (n) => String(Number(n) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

// Toshkent boʻyicha bugungi kun boshi (unix soniya)
export const todayStart = () =>
  Math.floor((nowSec() + TZ_OFFSET_SEC) / 86400) * 86400 - TZ_OFFSET_SEC;

export function fmtDate(sec) {
  const d = new Date((Number(sec) + TZ_OFFSET_SEC) * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

// Qidiruv uchun: kichik harf, kirill -> lotin, apostrof va belgilar olib tashlanadi.
// "Oʻzbek", "O'zbek" va "Ўзбек" bir xil topiladi.
export function norm(s) {
  return String(s ?? '').toLowerCase()
    .replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c)
    .replace(/[ʻʼ'`’‘´]/g, '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Izoh yoki fayl nomidan qism raqami: "12-qism", "5 серия", "S01E07"
export function episodeNumber(s) {
  const t = String(s ?? '');
  const m = t.match(/(\d{1,4})\s*[-–.]?\s*(?:qism|seriya|серия|қисм|кисм)/i)
    || t.match(/s\d{1,2}\s*e(\d{1,4})/i)
    || t.match(/(?:qism|seriya|серия|қисм|episode)\s*[-–#№:]?\s*(\d{1,4})/i);
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

// /start havolasi: "145" media, "r123" taklif, "145r2n9c" media va uni ulashgan odam (36 lik sanoqda)
export function startArg(arg) {
  const m = /^(\d{1,9})(?:r([0-9a-z]{1,11}))?$/.exec(arg || '');
  if (m) return { id: idOf(m[1]), ref: m[2] ? parseInt(m[2], 36) : 0 };
  return { id: null, ref: Number(/^r(\d{1,15})$/.exec(arg || '')?.[1]) || 0 };
}
