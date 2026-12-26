import { http } from 'sdk';
import { cut, norm } from './util.js';

// Serial va kino maʼlumotlari: TVmaze (seriallar), Vikipediya va Vikidata (kino ham). Hammasi kalitsiz va bepul.
// IMDb sahifasini avtomatik oʻqish taqiqlangan, lekin IMDb raqami (tt...) bu bazalarda ham bor.
const UA = { headers: { 'user-agent': 'kino-bot/1.0 (https://github.com/abdrkhmnv/kino-bot)' } };
async function get(url) {
  const r = await http(url, UA);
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
export const imdbId = (s) => String(s || '').match(/\btt\d{6,9}\b/)?.[0] || null;

// ---------- TVmaze ----------
function fromShow(s) {
  return {
    name: s.name, year: Number(String(s.premiered || '').slice(0, 4)) || null, country: s.network?.country?.name || s.webChannel?.country?.name || null,
    genres: s.genres || [], language: s.language || '', animation: s.type === 'Animation' || (s.genres || []).includes('Anime'),
    imdb: s.externals?.imdb || null,
    text: String(s.summary || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim(), url: s.url,
  };
}
async function tvmaze({ original, year, imdb }) {
  if (imdb) { const s = await get(`https://api.tvmaze.com/lookup/shows?imdb=${imdb}`); return s?.name ? fromShow(s) : null; }
  const list = (await get(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(original)}`)) || [];
  const fit = list.map((x) => x.show).filter((s) => s && same(s.name, original)).map(fromShow);
  if (!year) return fit[0] || null;
  return fit.find((s) => s.year && Math.abs(s.year - year) <= 1) || null;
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
    .find((p) => same(p.title, original) && !/^(?:list of|.*\b(?:season|episode)\b)/i.test(p.title) && about.test(p.extract || '')) || null;
}

// { name, year, country, genres, kind, text, url } yoki null
export async function lookup(q) {
  const imdb = imdbId(q.original);
  const quiet = async (p) => { try { return await p; } catch (e) { console.error('manba', String(e?.message || e)); return undefined; } };
  const [show, page] = await Promise.all([q.film ? null : quiet(tvmaze({ ...q, imdb })), quiet(wikipedia({ ...q, imdb }))]);
  if (!show && !page) {
    if (show === undefined || page === undefined) throw new Error('manbalar javob bermadi'); // vaqtinchalik xato: qayta uriniladi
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

// IMDb bahosi: OMDb orqali (IMDb saytini avtomatik oʻqish taqiqlangan). Avval IMDb raqami topiladi, boʻlmasa nomi boʻyicha.
export async function imdbRating(q, key) {
  let id = imdbId(q.original);
  if (!id && !q.film) id = (await tvmaze(q))?.imdb || null;
  if (!id) {
    const title = /en\.wikipedia\.org\/wiki\/([^?#]+)/.exec(q.source || '')?.[1];
    const j = title && await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&sites=enwiki&normalize=1&props=claims&titles=${encodeURIComponent(decodeURIComponent(title).replace(/_/g, ' '))}`);
    id = imdbId(Object.values(j?.entities || {})[0]?.claims?.P345?.[0]?.mainsnak?.datavalue?.value);
  }
  const ask = async (p) => { const r = await get(`https://www.omdbapi.com/?${new URLSearchParams({ apikey: key, ...p })}`); return r?.Response === 'True' ? r : null; };
  const type = q.film ? 'movie' : 'series';
  const r = id ? await ask({ i: id }) : (q.year && await ask({ t: q.original, type, y: String(q.year) })) || await ask({ t: q.original, type });
  if (!r || (!id && !same(r.Title, q.original))) return null;
  return /^\d+(\.\d+)?$/.test(r.imdbRating || '') ? r.imdbRating : null;
}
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
