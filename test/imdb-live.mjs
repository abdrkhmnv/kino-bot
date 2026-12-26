// IMDb qidiruvini haqiqiy bazalarda eski usul bilan solishtiradi (OMDB_KEY kerak): node --import ./test/setup.js test/imdb-live.mjs
import { world } from './sdk.js';
import * as fresh from '../src/bot/lib/sources.js';
const old = await import(process.env.OLD);
const key = process.env.OMDB_KEY; let n = 0; let all = 0;
world.http = (u, o) => { all++; if (/omdbapi/.test(u)) n++; return fetch(u, o); };
const S = (original, year = null, source = null) => ({ original, year, source, film: false, kind: 'serial' });
const F = (original, year = null, source = null) => ({ original, year, source, film: true });
const list = [
  F('Your heart will be broken', 2026), S('The Mentalist', 2008, 'https://en.wikipedia.org/wiki/The_Mentalist'), F('Ramayana', 2026, 'https://en.wikipedia.org/wiki/Ramayana_(2026_film)'),
  S('You', 2018, 'https://en.wikipedia.org/wiki/Are_You_Afraid_of_the_Dark%3F'), S('Berserk', 2016, 'https://en.wikipedia.org/wiki/Berserk_(manga)'), S('Game of Thrones', 2011), S('One piece'), S('One piece', 2023), S('Chernobyl', 2019), S('S line', 2025),
  F('Spider-man brand new day', 2026), F('Interstelar'), F('Shawshank Redemtion'), F('Inception', 2011), F('Побег из Шоушенка'), F('Брат 2'), F('Harry Potter and the Philosophers Stone', 2001), F('Avengers Endgame'), F('Fast and Furious 7'), F('Parasite', 2019),
  F('3 Idiots'), F('Dangal'), F('Recep Ivedik'), F('Твоё сердце будет разбито', 2026), F('Home Alone', 1990), F('Titanic'), F('The Fast and the Furious', 2001),
  S('Muhteşem Yüzyıl'), S('Magnificent Century'), S('Kuruluş Osman'), S('Diriliş Ertuğrul'), S('La Casa de Papel'), S('Money Heist'), S('Prizon Break'), S('Breking Bad'), S('Attack on Titan'), S('Naruto Shippuden'), S('Demon Slayer'), S('Слово пацана'), S('Zzqx Nomaʼlum'),
];
const out = [];
for (const q of list) {
  const run = async (f) => { const b = [n, all]; try { return [await f(), n - b[0], all - b[1]]; } catch (e) { return [`XATO ${e.message}`, n - b[0], all - b[1]]; } };
  const a = await run(() => old.imdbRating(q, key));
  const b = await run(async () => { const r = await fresh.findImdb(q, key); return r ? `${r.imdbRating} ${r.Title} (${r.Year}) ${r.imdbID} ${r.Type}` : null; });
  const c = await run(() => old.lookup(q).then((r) => r && `${r.name} (${r.year})`));
  const d = await run(() => fresh.lookup(q, key).then((r) => r && `${r.name} (${r.year}) ${r.url}`));
  out.push({ q: `${q.film ? 'F' : 'S'} ${q.original} ${q.year || ''}`, old: a, now: b, oldL: c[0], nowL: d[0] });
}
(await import('node:fs')).writeFileSync('/tmp/r.json', JSON.stringify([{ results: out }]));
