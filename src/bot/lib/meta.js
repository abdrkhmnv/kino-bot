import { cut, esc } from './util.js';
import { em } from './tg.js';

// Kartadagi maydonlar: ustun nomi, koʻrinadigan nomi, emoji joyi, tanib olinadigan kalit soʻzlar
export const FIELDS = [
  { col: 'imdb', label: 'IMDb', slot: 'baho', keys: ['imdb', 'reyting', 'reytingi', 'рейтинг', 'rating'] },
  { col: 'country', label: 'Davlati', slot: 'davlat', keys: ['davlati', 'davlat', 'mamlakat', 'mamlakati', 'страна', 'country'] },
  { col: 'lang', label: 'Tarjima', slot: 'til', keys: ['tarjima', 'tarjimasi', 'til', 'tili', 'ovoz', 'ovozi', 'перевод', 'язык', 'озвучка', 'language'] },
  { col: 'year', label: 'Yili', slot: 'yil', keys: ['yili', 'yil', 'год', 'year'] },
  { col: 'quality', label: 'Sifati', slot: 'yil', keys: ['sifati', 'sifat', 'качество', 'quality'] },
  { col: 'genre', label: 'Janri', slot: 'janr', keys: ['janri', 'janr', 'жанр', 'жанры', 'genre'] },
];
const NAME_KEYS = ['nomi', 'nom', 'название', 'name'];
const KEY = new Map([...FIELDS.flatMap((f) => f.keys.map((k) => [k, f.col])), ...NAME_KEYS.map((k) => [k, 'name'])]);

// "📅 Yili: 2024 | 1080p" kabi qatorlardan maydonlarni oladi. "-" yozilsa, maydon tozalanadi.
export function parseMeta(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^[^\p{L}]*([\p{L}ʻʼ']+)\s*[:：\-–—]\s*(.+?)\s*$/u);
    if (!m) continue;
    const col = KEY.get(m[1].toLowerCase().replace(/[ʻʼ']/g, ''));
    if (!col) continue;
    let value = m[2].replace(/[\u200d\uFE0F]/g, '').trim();
    if (col === 'year') {
      const q = value.match(/(\d{3,4}p|4k|hd|full\s*hd)/i);
      if (q && !out.quality) out.quality = q[1].toUpperCase().replace('P', 'p');
      value = value.replace(/\s*[|/,]\s*(\d{3,4}p|4k|hd|full\s*hd).*$/i, '').trim();
    }
    if (col === 'imdb') value = value.replace(/\s*\/\s*10\b.*$/, '').replace(',', '.');
    if (!value) continue; // andozada toʻldirilmay qolgan maydonga tegilmaydi
    out[col] = value === '-' ? null : cut(value, col === 'genre' ? 120 : 60);
  }
  return out;
}

export const hasMeta = (t) => FIELDS.some((f) => t[f.col]);

// Roʻyxatlarda: "Pingvin (2024)"
export const yearOf = (t) => t.year || (t.info ? t.info.split(',')[0].trim() : '');

// Maʼlumot kartasi (blockquote ichida)
export function metaCard(t) {
  const rows = [`${em('nomi')} <b>Nomi:</b> ${esc(t.name)}`];
  for (const f of FIELDS) {
    if (f.col === 'quality') continue;
    let v = t[f.col];
    if (f.col === 'year') v = [t.year, t.quality].filter(Boolean).join(' | ');
    if (v) rows.push(`${em(f.slot)} <b>${f.col === 'year' && !t.year ? 'Sifati' : f.label}:</b> ${esc(v)}`);
  }
  if (!hasMeta(t) && t.info) rows.push(`${em('yil')} ${esc(t.info)}`);
  return `<blockquote>${rows.join('\n')}</blockquote>${t.descr ? `\n<i>${esc(t.descr)}</i>` : ''}`;
}

// Admin toʻldiradigan andoza
export const metaTemplate = (t) => FIELDS.map((f) => `${f.label}: ${t[f.col] || ''}`).join('\n');
