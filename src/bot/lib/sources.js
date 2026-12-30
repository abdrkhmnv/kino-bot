import { http } from 'sdk';
import { cut, norm } from './util.js';
import { prepare, score } from './fuzzy.js';

// Serial va kino maʼlumotlari: TVmaze (seriallar), Vikipediya va Vikidata (kino ham). Hammasi kalitsiz va bepul.
// IMDb sahifasini avtomatik oʻqish taqiqlangan, lekin IMDb raqami (tt...) bu bazalarda ham bor.
const UA = { headers: { 'user-agent': 'kino-bot/1.0 (https://github.com/abdrkhmnv/kino-bot)' } };
async function get(url) {
  let r = await http(url, UA);
  if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 1500)); r = await http(url, UA); } // manba band: bir marta kutib qayta
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${new URL(url).hostname}`);
  return r.json();
}
const words = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !['the', 'and', 'series', 'season', 'film'].includes(w));
function same(title, original) {
  const want = words(original);
  if (!want.length) return norm(title).startsWith(norm(original));
  const have = new Set(words(title));
  return want.filter((w) => have.has(w)).length / want.length >= 0.6;
}
// Ikki tomonlama oʻxshashlik: bitta-ikkita imlo xatosi mumkin, lekin "You" ~ "Are You Afraid of the Dark?" emas
const bare = (s) => String(s || '').replace(/\s*\([^)]*\)\s*$/, '');
function alike(title, original) {
  const [a, b] = [bare(title), bare(original)];
  if (norm(a) === norm(b)) return 1;
  if (norm(b).length >= 4 && norm(a.split(/[:.–—]|\s-\s/)[0]) === norm(b)) return 0.82; // "Money Heist: Korea" ham mos, lekin aynan nomi boʻlsa, oʻsha afzal
  const [x, y] = [prepare(a), prepare(b)];
  const n = Math.min(x.all.length, y.all.length) / Math.max(x.all.length, y.all.length, 1);
  return n < 0.5 ? 0 : Math.min(score(x, y), score(y, x));
}
const NEAR = 0.8;
const nearYear = (y, year) => { const n = Number(String(y || '').slice(0, 4)); return !year || !n || Math.abs(n - year) <= 1; };
export const imdbId = (s) => String(s || '').match(/\btt\d{6,9}\b/)?.[0] || null;

// ---------- TVmaze ----------
function fromShow(s) {
  return {
    id: s.id, name: s.name, year: Number(String(s.premiered || '').slice(0, 4)) || null, country: s.network?.country?.name || s.webChannel?.country?.name || null,
    genres: s.genres || [], language: s.language || '', animation: s.type === 'Animation' || (s.genres || []).includes('Anime'),
    imdb: s.externals?.imdb || null,
    text: String(s.summary || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim(), url: s.url, image: s.image?.original || null,
  };
}
async function tvmaze({ original, year, imdb }) {
  if (imdb) { const s = await get(`https://api.tvmaze.com/lookup/shows?imdb=${imdb}`); return s?.name ? fromShow(s) : null; }
  const list = (await get(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(original)}`)) || [];
  return list.map((x) => x.show).filter((s) => s && (alike(s.name, original) >= NEAR || (words(original).length > 1 && same(s.name, original) && same(original, s.name))))
    .map((s) => ({ ...fromShow(s), fit: alike(s.name, original) })).sort((a, b) => b.fit - a.fit)
    .find((s) => !year || (s.year && Math.abs(s.year - year) <= 1)) || null;
}

// Shu kungacha chiqqan qismlar: { fasl: oxirgi qism raqami }. Topilmasa null
export async function realSeasons(q) {
  const s = await tvmaze({ ...q, imdb: imdbId(q.original) });
  if (!s?.id) return null;
  const out = {};
  for (const e of (await get(`https://api.tvmaze.com/shows/${s.id}/episodes`)) || []) if (e.number && (!e.airstamp || Date.parse(e.airstamp) < Date.now())) out[e.season] = Math.max(out[e.season] || 0, e.number);
  return Object.keys(out).length ? out : null;
}

// ---------- Vikipediya ----------
const API = 'https://en.wikipedia.org/w/api.php?action=query&format=json&prop=extracts%7Cinfo&inprop=url&exintro=1&explaintext=1';
const pagesOf = (j) => Object.values(j?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
async function wikipedia({ original, year, kind, film, imdb }) {
  if (imdb) {
    const hit = (await get(`https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srsearch=${encodeURIComponent(`haswbstatement:P345=${imdb}`)}`))?.query?.search?.[0]?.title;
    const title = hit && (await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&sitefilter=enwiki&ids=${hit}`))?.entities?.[hit]?.sitelinks?.enwiki?.title;
    return title ? pagesOf(await get(`${API}&redirects=1&titles=${encodeURIComponent(title)}`)).find((p) => p.extract) || null : null;
  }
  const q = `${original} ${film ? 'film' : kind === 'anime' ? 'anime' : 'television series'} ${year || ''}`.trim();
  const about = film ? /\b(?:film|movie|anime)\b/i : /\b(?:series|anime|drama|manga|sitcom|show|cartoon)\b/i;
  return pagesOf(await get(`${API}&generator=search&gsrlimit=4&exlimit=4&gsrsearch=${encodeURIComponent(q)}`))
    .find((p) => same(p.title, original) && same(original, bare(p.title)) && (norm(original).match(/\b\d+\b/g) || []).every((n) => norm(p.title).split(' ').includes(n)) && !/^(?:list of|.*\b(?:season|episode)\b)/i.test(p.title) && about.test(p.extract || '')) || null;
}

// { name, year, country, genres, kind, text, url } yoki null
export async function lookup(q, key = null) {
  const imdb = imdbId(q.original);
  const quiet = async (p) => { try { return await p; } catch (e) { console.error('manba', String(e?.message || e)); return undefined; } };
  let [show, page] = await Promise.all([q.film ? null : quiet(tvmaze({ ...q, imdb })), quiet(wikipedia({ ...q, imdb }))]);
  if (key && !imdb && show && show.fit < 1) { // "Money Heist" uchun "Money Heist: Korea" chiqmasin
    const r = await quiet(findImdb(q, key));
    if (r && r.imdbID !== show.imdb) { const s = await quiet(tvmaze({ imdb: r.imdbID })); show = s || null; if (!page) page = await quiet(wikipedia({ ...q, imdb: r.imdbID })); }
  }
  if (!show && !page) {
    const r = key ? await quiet(findImdb(q, key)) : null;
    if (r?.Plot && r.Plot !== 'N/A') {
      const g = String(r.Genre || '').split(', ').filter((x) => x && x !== 'N/A');
      return { name: r.Title, year: Number(String(r.Year).slice(0, 4)) || null, country: /^N\/A$/.test(r.Country || 'N/A') ? null : r.Country.split(', ')[0], genres: g,
        kind: !g.includes('Animation') ? 'serial' : /Japan/.test(r.Country || '') ? 'anime' : 'mult', text: r.Plot, url: `https://www.imdb.com/title/${r.imdbID}/` };
    }
    if (show === undefined || page === undefined || r === undefined) throw new Error('manbalar javob bermadi'); // vaqtinchalik xato: qayta uriniladi
    return null;
  }
  const intro = page?.extract || '';
  const anime = show?.genres.includes('Anime') || (show ? show.animation && show.language === 'Japanese' : /\banime\b/i.test(intro.slice(0, 300)));
  return {
    name: show?.name || page.title.replace(/\s*\([^)]*\)\s*$/, ''),
    year: show?.year || Number(intro.slice(0, 400).match(/\b(?:19|20)\d\d\b/)?.[0]) || null,
    country: show?.country || null, genres: show?.genres || [],
    kind: anime ? 'anime' : show?.animation ? 'mult' : 'serial',
    // Syujet TVmaze matnida toʻliqroq boʻladi, shuning uchun birinchi
    text: [show?.text, intro && cut(intro, 1500)].filter(Boolean).join('\n\n'),
    url: page?.fullurl || show?.url || null,
  };
}

// ---------- Boshqa nomlar (qidiruv uchun) ----------
// Vikidata: inglizcha, ruscha, oʻzbekcha, turkcha nomi va taxalluslari, asl nomi (P1476). Topilmasa, TVmaze dagi boshqa nomlar.
export async function otherNames(q) {
  const imdb = imdbId(q.original);
  let title = /en\.wikipedia\.org\/wiki\/([^?#]+)/.exec(q.source || '')?.[1];
  title = title ? decodeURIComponent(title).replace(/_/g, ' ') : (await wikipedia({ ...q, imdb }))?.title;
  if (title) {
    const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&sites=enwiki&normalize=1&props=labels%7Caliases%7Cclaims&languages=en%7Cru%7Cuz%7Ctr&titles=${encodeURIComponent(title)}`);
    const e = Object.values(j?.entities || {}).find((x) => x.labels);
    if (e) {
      const own = (e.claims?.P1476 || []).map((c) => c.mainsnak?.datavalue?.value?.text);
      const lab = ['en', 'ru', 'uz', 'tr'].map((l) => e.labels[l]?.value);
      const ali = ['en', 'ru', 'uz', 'tr'].flatMap((l) => (e.aliases?.[l] || []).slice(0, 4).map((a) => a.value));
      return [title, ...lab, ...own, ...ali].filter(Boolean);
    }
  }
  if (q.film) return title ? [title] : [];
  const show = imdb ? await get(`https://api.tvmaze.com/lookup/shows?imdb=${imdb}`)
    : ((await get(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q.original)}`)) || []).map((x) => x.show).find((x) => x && same(x.name, q.original));
  if (!show) return title ? [title] : [];
  return [show.name, ...((await get(`https://api.tvmaze.com/shows/${show.id}/akas`)) || []).map((a) => a.name)];
}

// ---------- IMDb ----------
const omdb = async (p, key) => { const r = await get(`https://www.omdbapi.com/?${new URLSearchParams({ apikey: key, ...p })}`); return r?.Response === 'True' ? r : null; };
// Vikidata: istalgan tildagi nomi boʻyicha (ruscha, turkcha, taxallusi ham). Faqat IMDb raqami bor yozuvlar.
async function wikidata(text, year) {
  const found = (await get(`https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srlimit=10&srsearch=${encodeURIComponent(`${text} haswbstatement:P345`)}`))?.query?.search || [];
  if (!found.length) return [];
  const all = (await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Caliases%7Cclaims&languages=en%7Cru%7Cuz%7Ctr%7Cmul&ids=${found.map((x) => x.title).join('%7C')}`))?.entities || {};
  return found.map(({ title }) => {
    const e = all[title] || {};
    const names = [...Object.values(e.labels || {}).map((x) => x.value), ...Object.values(e.aliases || {}).flat().map((x) => x.value), ...(e.claims?.P1476 || []).map((c) => c.mainsnak?.datavalue?.value?.text)].filter(Boolean);
    const years = ['P577', 'P580', 'P571'].flatMap((k) => (e.claims?.[k] || []).map((c) => Number(String(c.mainsnak?.datavalue?.value?.time || '').slice(1, 5)))).filter(Boolean);
    return { id: imdbId(e.claims?.P345?.[0]?.mainsnak?.datavalue?.value), name: names[0], fit: Math.max(0, ...names.map((n) => alike(n, text))), ok: !year || !years.length || years.some((y) => Math.abs(y - year) <= 1) };
  }).filter((x) => x.id && x.ok && x.fit >= NEAR).sort((a, b) => b.fit - a.fit);
}
// Nomi boʻyicha IMDb dagi toʻliq yozuv. Manbalar ketma-ket soʻraladi; aynan mos va taniqlisi topilsa, darhol olinadi,
// aks holda hammasidan nomi, yili va ovozlar soni boʻyicha eng mosi tanlanadi (bir xil nomli nomaʼlum film oʻrniga kutilgani chiqsin).
const memo = new Map(); // bir media ketma-ket bir necha joyda soʻraladi (tavsif, baho, afisha)
export function findImdb(q, key) {
  const k = `${q.original}|${q.year || ''}|${!!q.film}`; const now = Date.now();
  for (const [x, v] of memo) if (v.at < now - 60000) memo.delete(x);
  if (!memo.has(k)) { const p = search(q, key); memo.set(k, { p, at: now }); p.catch(() => memo.delete(k)); }
  return memo.get(k).p;
}
async function search(q, key) {
  const film = !!q.film; const type = film ? 'movie' : 'series';
  const id = imdbId(q.original);
  if (id) return omdb({ i: id, plot: 'full' }, key);
  const pool = new Map(); let down = 0;
  const votes = (r) => Number(String(r.imdbVotes || '').replace(/\D/g, '')) || 0;
  const add = (r, fit) => {
    if (!r || (r.Type && (r.Type === 'episode' || (r.Type === 'movie') !== film)) || !nearYear(r.Year, q.year)) return;
    const gap = q.year ? Math.abs((Number(String(r.Year || '').slice(0, 4)) || q.year) - q.year) : 0;
    const top = Math.max(fit, alike(r.Title, q.original));
    if (top < NEAR) return;
    const rank = top * 4 + Math.min(6, Math.log10(votes(r) + 1)) / 2 + (q.year && !gap && top === 1 ? 1.5 : 0) - gap * 0.3;
    if (!(pool.get(r.imdbID)?.rank >= rank)) pool.set(r.imdbID, { r, rank, sure: top === 1 && votes(r) >= 5000 });
  };
  const known = () => [...pool.values()].some((x) => votes(x.r) >= 1000);
  const seen = new Set();
  const byId = async (x, fit) => { if (x && !seen.has(x)) { seen.add(x); add(await omdb({ i: x, plot: 'full' }, key), fit); } };
  const steps = [
    async () => { if (!film) { const s = await tvmaze(q); if (s) await byId(s.imdb, s.fit); } },
    async () => { for (const y of q.year ? [q.year, q.year - 1, q.year + 1] : [null]) { const r = await omdb({ t: q.original, type, plot: 'full', ...(y ? { y: String(y) } : {}) }, key); if (r) { seen.add(r.imdbID); add(r, 0); } if ([...pool.values()].some((x) => x.sure)) return; } },
    async () => { // nomida shu soʻzlar borlari
      const list = (await omdb({ s: q.original, type }, key))?.Search || [];
      for (const x of list.filter((c) => nearYear(c.Year, q.year)).map((c) => ({ id: c.imdbID, fit: alike(c.Title, q.original) })).filter((c) => c.fit >= NEAR).sort((a, b) => b.fit - a.fit).slice(0, 2)) await byId(x.id, x.fit);
    },
    async () => { for (const x of (await wikidata(q.original, q.year)).slice(0, 3)) await byId(x.id, x.fit); },
    async () => { // imlo xatosi: eng uzun soʻzi (bitta soʻz boʻlsa, boshi) bilan qidirib, oʻxshashi olinadi
      if (known()) return;
      const w = norm(bare(q.original)).split(' ').filter((x) => /^[a-z0-9]{5,}$/.test(x)).sort((a, b) => b.length - a.length);
      for (const s of w.length > 1 ? w.slice(0, 2) : w.map((x) => `${x.slice(0, Math.max(4, x.length - 4))}*`)) {
        const list = (await omdb({ s, type, ...(q.year ? { y: String(q.year) } : {}) }, key))?.Search || [];
        const c = list.map((x) => ({ id: x.imdbID, fit: alike(x.Title, q.original) })).filter((x) => x.fit >= NEAR).sort((a, b) => b.fit - a.fit)[0];
        if (c) { await byId(c.id, c.fit); if (known()) return; }
      }
    },
    async () => { // imlo xatosi: Vikipediya oʻzi toʻgʻrilaydi
      if (known()) return;
      const p = pagesOf(await get(`${API}%7Cpageprops&ppprop=wikibase_item&generator=search&gsrlimit=3&gsrenablerewrites=1&gsrsearch=${encodeURIComponent(q.original)}`)).map((x) => ({ item: x.pageprops?.wikibase_item, fit: alike(x.title, q.original) })).filter((x) => x.item && x.fit >= NEAR).sort((a, b) => b.fit - a.fit)[0];
      const e = p && (await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${p.item}`))?.entities?.[p.item];
      await byId(imdbId(e?.claims?.P345?.[0]?.mainsnak?.datavalue?.value), p?.fit);
    },
  ];
  for (const step of steps) {
    try { await step(); } catch (e) { if (/HTTP 401/.test(e?.message)) throw e; down++; console.error('imdb', String(e?.message || e)); } // 401: OMDb kunlik chegarasi
    if ([...pool.values()].some((x) => x.sure)) break;
  }
  const best = [...pool.values()].sort((a, b) => b.rank - a.rank)[0]?.r;
  if (best) return best;
  if (down) throw new Error('manbalar javob bermadi'); // vaqtinchalik xato: keyinroq qayta uriniladi
  return null;
}
const rate = (r) => (/^\d+(\.\d+)?$/.test(r?.imdbRating || '') ? r.imdbRating : null);
export const imdbRating = async (q, key) => rate(await findImdb(q, key));
// Janr va yil (faqat seriallar)
export const showInfo = (q) => tvmaze({ ...q, imdb: imdbId(q.original) });

// OMDb dan film: afisha, baho, janr, davlat, qisqa syujet. Nomi va yili (±1) mos kelmasa, olinmaydi.
// animation: true multfilm, false jonli film, null farqi yoʻq
export async function omdbFind({ id = null, original = '', year = null, film = true, animation = null }, key) {
  const ask = async (p) => { const r = await get(`https://www.omdbapi.com/?${new URLSearchParams({ apikey: key, plot: 'full', ...p })}`); return r?.Response === 'True' ? r : null; };
  const type = film ? 'movie' : 'series';
  const near = (y) => !year || Math.abs((Number(String(y).slice(0, 4)) || 0) - year) <= 1;
  const fit = (r) => r && near(r.Year) && (norm(r.Title) === norm(original) || (same(r.Title, original) && same(original, r.Title)))
    && (animation === null || (animation ? /Animation|Family/.test(r.Genre || '') : !/Animation/.test(r.Genre || '')));
  let r = null;
  if (id || imdbId(original)) r = await ask({ i: id || imdbId(original) });
  else {
    for (const y of year ? [year, year - 1, year + 1] : [null]) { const x = await ask({ t: original, type, ...(y ? { y: String(y) } : {}) }); if (fit(x)) { r = x; break; } }
    if (!r) {
      const list = (await ask({ s: original, type, ...(year ? { y: String(year) } : {}) }))?.Search || [];
      for (const c of list.filter((x) => norm(x.Title) === norm(original) && near(x.Year)).slice(0, 3)) { const x = await ask({ i: c.imdbID }); if (fit(x)) { r = x; break; } }
    }
  }
  if (!r) return null;
  const val = (v) => (v && v !== 'N/A' ? v : null);
  return {
    id: r.imdbID, poster: /^https:/.test(r.Poster || '') ? r.Poster : null, rating: /^\d+(\.\d+)?$/.test(r.imdbRating || '') ? r.imdbRating : null,
    genres: (val(r.Genre) || '').split(', ').filter(Boolean), country: (val(r.Country) || '').split(', ')[0] || null, plot: val(r.Plot),
  };
}
