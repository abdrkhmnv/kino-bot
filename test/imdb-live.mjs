// IMDb qidiruvini haqiqiy bazalarda eski usul bilan solishtiradi (OMDB_KEY kerak): node --import ./test/setup.js test/imdb-live.mjs
import { world } from './sdk.js';
import * as fresh from '../src/bot/lib/sources.js';
const old = await import(process.env.OLD);
const key = process.env.OMDB_KEY; let n = 0; let all = 0;
world.http = (u, o) => { all++; if (/omdbapi/.test(u)) n++; return fetch(u, o); };
const S = (original, year = null, source = null) => ({ original, year, source, film: false, kind: 'serial' });
const F = (original, year = null, source = null) => ({ original, year, source, film: true });
const list = [
  F('tt38190257'), F('Your heart will be broken', 2026), S('Berserk', 2016), S('Money Heist'), F('Interstelar'), F('Shawshank Redemtion'), F('Harry Potter and the Philosophers Stone', 2001), F('Fast and Furious 7'), F('Твоё сердце будет разбито', 2026), F('Брат 2'),
  S('The Mentalist', 2008), F('Ramayana', 2026), F('Avatr'), S('Stranger Thing'), S('Chukur'), S('Zzqx Nomaʼlum'),
];
const out = [];
for (const q of list) {
  const run = async (f) => { const b = [n, all]; try { return [await f(), n - b[0], all - b[1]]; } catch (e) { return [`XATO ${e.message}`, n - b[0], all - b[1]]; } };
  const a = [''];
  const b = await run(async () => { const r = await fresh.findImdb(q, key); return r ? `${r.imdbRating} ${r.Title} (${r.Year}) ${r.imdbID} ${r.Type}` : null; });
  const c = [''];
  const d = await run(() => fresh.lookup(q, key).then((r) => r && `${r.name} (${r.year}) ${r.url}`));
  await new Promise((ok) => setTimeout(ok, 8000)); // manbalarni bosib qoʻymaslik uchun
  out.push({ q: `${q.film ? 'F' : 'S'} ${q.original} ${q.year || ''}`, old: a, now: b, oldL: c[0], nowL: d[0] });
}
(await import('node:fs')).writeFileSync('/tmp/r.json', JSON.stringify([{ results: out }]));
