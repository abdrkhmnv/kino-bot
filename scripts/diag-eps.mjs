// Qismlar tekshiruvi. Repo ochiq: logga faqat raqamlar (media raqami, fasl, qism) chiqadi, nom va kalitlar emas.
import fs from 'node:fs';
const rows = (f) => { const s = fs.readFileSync(f, 'utf8'); return JSON.parse(s.slice(s.indexOf('[')))[0].results; };
const eps = rows('/tmp/eps.json'); const items = new Map(rows('/tmp/items.json').map((x) => [x.id, x]));
const by = new Map(); for (const e of eps) { const k = `${e.t}:${e.s}`; by.set(k, [...(by.get(k) || []), e]); }
const seasons = new Map(); for (const k of by.keys()) { const [t, s] = k.split(':').map(Number); seasons.set(t, [...(seasons.get(t) || []), s]); }
for (const [k, l] of by) { const have = new Set(l.map((e) => e.n)); const no = []; for (let n = 1; n < Math.max(...have); n++) if (!have.has(n)) no.push(n); if (no.length) console.log('GAP', k, no.join(',')); }
for (const [t, l] of seasons) { const no = []; for (let n = 1; n < Math.max(...l); n++) if (!l.includes(n)) no.push(n); if (no.length) console.log('NOSEASON', t, no.join(',')); }
const files = new Map(); for (const e of eps) files.set(e.f, [...(files.get(e.f) || []), `${e.t}:${e.s}:${e.n}`]);
for (const l of files.values()) if (l.length > 1) console.log('DUP', l.join(' '));
for (const e of eps) if ((e.pn != null && e.pn !== e.n) || (e.ps != null && e.ps !== e.s)) console.log('CAP', `${e.t}:${e.s}:${e.n}`, `izohda ${e.ps ?? '-'}:${e.pn ?? '-'}`);
const same = new Map(); for (const e of eps) if (e.size) { const k = `${e.t}:${e.size}`; same.set(k, [...(same.get(k) || []), `${e.s}:${e.n}`]); }
for (const [k, l] of same) if (l.length > 1) console.log('SIZE', k.split(':')[0], l.join(' '));
// TVmaze dagi haqiqiy qismlar soni bilan solishtirish
const get = async (u) => { for (let a = 0; a < 4; a++) { const r = await fetch(u).catch(() => ({ status: 429 })); if (r.status === 429) { await new Promise((ok) => { setTimeout(ok, 5000); }); continue; } return r.ok ? r.json() : null; } return null; };
for (const [t, l] of seasons) {
  const it = items.get(t); if (!it?.original || it.parts) { console.log('REAL', t, 'asl nomi yoʻq'); continue; }
  const list = (await get(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(it.original)}`) || []).map((x) => x.show);
  const show = list.sort((a, b) => Math.abs((parseInt(a.premiered, 10) || 0) - (it.year || 0)) - Math.abs((parseInt(b.premiered, 10) || 0) - (it.year || 0)))[0];
  if (!show) { console.log('REAL', t, 'topilmadi'); continue; }
  const real = {}; for (const e of await get(`https://api.tvmaze.com/shows/${show.id}/episodes`) || []) if (!e.airstamp || Date.parse(e.airstamp) < Date.now()) real[e.season] = Math.max(real[e.season] || 0, e.number || 0);
  console.log('REAL', t, `yil ${show.premiered?.slice(0, 4)}/${it.year ?? '-'}`, 'bizda', l.sort((a, b) => a - b).map((s) => `${s}:${Math.max(...by.get(`${t}:${s}`).map((e) => e.n))}`).join(' '), '| asli', Object.entries(real).map((x) => x.join(':')).join(' '));
}
// Fayl ochiladimi: katta video “too big” deydi (yaroqli), buzilgani boshqa xato beradi
const bad = {}; let i = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (i < eps.length) { const e = eps[i++]; for (let a = 0; a < 4; a++) { const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(e.f)}`).then((x) => x.json()).catch(() => ({ error_code: 429 })); if (r.error_code === 429) { await new Promise((ok) => { setTimeout(ok, ((r.parameters?.retry_after || 3) + 1) * 1000); }); continue; } if (!r.ok && !/too big/i.test(r.description)) (bad[`${e.t}:${e.s}`] ??= []).push(`${e.n}(${r.description.slice(0, 40)})`); break; } } }));
console.log('FILES', eps.length, 'yaroqsiz', JSON.stringify(bad));
