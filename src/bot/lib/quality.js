import { db } from 'sdk';

// Uch xil sifat: 3 yuqori, 2 standart, 1 past. Asosiy fayl titles/episodes da, qolganlari extra_files da turadi
export const LEVELS = { 3: ['Yuqori', 1080], 2: ['Standart', 720], 1: ['Past', 480] };
export const ORDER = [3, 2, 1];
export const lv = (px) => (!px ? 0 : px >= 1080 ? 3 : px >= 720 ? 2 : 1);
export const levelName = (q) => LEVELS[q]?.[0] || '';
// Admin tanlagan sifat videoning haqiqiy oʻlchamiga mos kelsa, aniq oʻlchami qoladi
export const pxFor = (q, px) => (lv(px) === q ? px : LEVELS[q][1]);

// Bitta media yoki qismning hamma sifatlari, yuqorisidan. main: titles yoki episodes qatori
export async function variants(titleId, epId, main) {
  const rows = await db.all('SELECT * FROM extra_files WHERE title_id = :t AND ep_id = :e', { ':t': titleId, ':e': epId || 0 });
  const base = { ...main, q: lv(main.px), main: true };
  if (!rows.length) return [base];
  return [base, ...rows.filter((r) => r.q !== base.q).map((r) => ({ ...r, cover: main.cover, main: false }))].sort((a, b) => b.q - a.q);
}
// Soʻralgani boʻlmasa, eng yaqini (teng boʻlsa yuqorirogʻi)
export const pick = (list, want) => [...list].sort((a, b) => Math.abs(a.q - want) - Math.abs(b.q - want) || b.q - a.q)[0];
export async function choose(userId, list) {
  if (list.length < 2) return list[0];
  return pick(list, (await db.get('SELECT quality FROM users WHERE tg_id = :u', { ':u': userId }))?.quality || 2);
}
export const remember = (userId, q) => db.run('UPDATE users SET quality = :q WHERE tg_id = :u', { ':q': q, ':u': userId });

// Tugmalar faqat kamida ikki xil sifat boʻlganda chiqadi. key: t:<media> yoki e:<qism>
export const levelRow = (list, now, key) => (list.length < 2 ? [] : list.map((v) => ({ t: `${v === now ? '◆ ' : ''}${levelName(v.q) || 'Asl'}`, d: `qs:${key}:${v.q}` })));

const top = (rows) => rows.filter((r) => r.px).sort((a, b) => b.n - a.n || b.px - a.px)[0]?.px;
// “Sifati” yozuvi: admin yozgan boʻlsa tegilmaydi
export async function writeQuality(titleId) {
  const t = await db.get('SELECT multi, px, quality, qauto FROM titles WHERE id = :t', { ':t': titleId });
  if (!t || (t.quality && !t.qauto)) return;
  const main = t.multi ? await db.all('SELECT px, count(*) AS n FROM episodes WHERE title_id = :t GROUP BY px', { ':t': titleId }) : [{ px: t.px, n: 1 }];
  const more = await db.all('SELECT q, px, count(*) AS n FROM extra_files WHERE title_id = :t GROUP BY q, px', { ':t': titleId });
  const all = [...new Set([top(main), ...ORDER.map((q) => top(more.filter((r) => r.q === q)))].filter(Boolean))].sort((a, b) => b - a);
  if (all.length) await db.run('UPDATE titles SET quality = :q, qauto = 1 WHERE id = :t', { ':q': all.map((p) => `${p}p`).join(', '), ':t': titleId });
}
