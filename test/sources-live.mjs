// Haqiqiy TVmaze, Vikipediya va Vikidata javobini tekshiradi (internet kerak): npm run sources
import { world } from './sdk.js';
import { lookup } from '../src/bot/lib/sources.js';

world.http = (u, o) => fetch(u, o);
for (const q of [
  { original: 'https://www.imdb.com/title/tt10919420/' }, { original: 'tt1375666', film: true }, { original: 'tt0388629' },
  { original: 'The Penguin', year: 2024 }, { original: 'Demon Slayer: Kimetsu no Yaiba', kind: 'anime' }, { original: 'Interstellar', year: 2014, film: true }, { original: 'Magnificent Century' }, { original: 'Zzqx Nomaʼlum' },
]) {
  const r = await lookup(q).catch((e) => ({ name: `XATO ${e.message}` }));
  console.log('MANBA', JSON.stringify(q), '=>', r ? [r.name, r.year, r.country, r.kind, r.genres?.join('/'), `${r.text?.length} belgi`, r.url].join(' | ') : null);
}
