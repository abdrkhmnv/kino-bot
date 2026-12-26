import { api, db, InputFile } from 'sdk';
import { nowSec, fmtDate } from './util.js';
import { getSetting } from './store.js';

const TABLES = {
  titles: ['id', 'type', 'multi', 'name', 'search', 'info', 'kind', 'file_id', 'storage_msg_id', 'views', 'created_at', 'poster', 'country', 'lang', 'year', 'quality', 'genre', 'cover', 'descr', 'alt', 'alt_by', 'posted_at', 'post_msg', 'imdb', 'pending', 'ok_at', 'px', 'qauto', 'parts'],
  episodes: ['id', 'title_id', 'season', 'number', 'kind', 'file_id', 'storage_msg_id', 'cover', 'src_chat_id', 'src_msg_id', 'px'],
  extra_files: ['id', 'title_id', 'ep_id', 'q', 'px', 'kind', 'file_id', 'storage_msg_id', 'src_msg_id'],
  ready: ['id', 'type', 'orig', 'okey', 'year', 'name', 'search', 'descr', 'genre', 'country', 'imdb', 'imdb_id', 'poster', 'st', 'title_id'],
  channels: ['chat_id', 'title', 'url', 'active', 'created_at', 'kind', 'req'],
  emojis: ['slot', 'custom_id'],
  settings: ['key', 'value'],
};
// Eski zaxirada yoʻq ustunlar
const OLD_ROW = { 'episodes.src_msg_id': 0, 'channels.kind': 'channel', 'channels.req': 0, 'titles.alt_by': 0, 'titles.pending': 0, 'titles.qauto': 0, 'titles.parts': 0 };
const KEYS = { titles: 'id', episodes: 'id', extra_files: 'id', ready: 'id', channels: 'chat_id', emojis: 'slot', settings: 'key' };

// Faqat ASCII: baytga aylantirish uchun qoʻshimcha kodlovchi kerak emas
const toBytes = (obj) => {
  const s = JSON.stringify(obj).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
const fromBytes = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return JSON.parse(s);
};

// Katalog roʻyxatini zaxira kanalga fayl qilib tashlaydi. Foydalanuvchilar maʼlumoti kirmaydi.
export async function makeBackup() {
  const st = await getSetting('storage');
  if (!st) return null;
  const data = { app: 'kino-bot', version: 1, at: nowSec() };
  for (const [t, cols] of Object.entries(TABLES)) {
    data[t] = [];
    const key = KEYS[t];
    let last = null;
    for (;;) {
      const rows = await db.all(`SELECT ${cols.join(', ')} FROM ${t} ${last == null ? '' : `WHERE ${key} > :last`} ORDER BY ${key} LIMIT 500`,
        last == null ? {} : { ':last': last });
      data[t].push(...rows);
      if (rows.length < 500) break;
      last = rows[rows.length - 1][key];
    }
  }
  const name = `kino-bot-${new Date(data.at * 1000).toISOString().slice(0, 10)}.json`;
  await api.sendDocument({
    chat_id: st.id, document: new InputFile(toBytes(data), name, { type: 'application/json' }),
    caption: `Katalog zaxirasi, ${fmtDate(data.at)}\nMedia: ${data.titles.length}, qismlar: ${data.episodes.length}`,
  });
  return data.titles.length;
}

// Fayldan tiklash: bor yozuvlar yangilanadi, yoʻqlari qoʻshiladi, hech narsa oʻchmaydi.
export async function restoreBackup(fileId) {
  const data = fromBytes(await api.getFileContent(fileId));
  if (data?.app !== 'kino-bot' || !Array.isArray(data.titles)) throw new Error('Bu kino-bot zaxira fayli emas');
  const list = [];
  for (const [t, cols] of Object.entries(TABLES)) {
    const key = KEYS[t];
    for (const row of data[t] || []) {
      const has = cols.filter((c) => row[c] !== undefined || `${t}.${c}` in OLD_ROW); // eski zaxirada yoʻq ustunlar (masalan, posted_at) tegilmaydi
      const args = Object.fromEntries(has.map((c) => [`:${c}`, row[c] ?? OLD_ROW[`${t}.${c}`] ?? null]));
      if (t === 'titles' && row.type === 'drama') args[':type'] = 'serial'; // eski zaxira: Dramalar boʻlimi olib tashlangan
      if (t === 'episodes') { // boshqa id bilan yozilgan shu qism toʻqnashmasin
        list.push(['DELETE FROM episodes WHERE title_id = :t AND season = :s AND number = :n AND id <> :i',
          { ':t': row.title_id, ':s': row.season, ':n': row.number, ':i': row.id }]);
      }
      if (t === 'extra_files') list.push(['DELETE FROM extra_files WHERE title_id = :t AND ep_id = :e AND q = :q AND id <> :i', { ':t': row.title_id, ':e': row.ep_id, ':q': row.q, ':i': row.id }]);
      list.push([`INSERT INTO ${t} (${has.join(', ')}) VALUES (${has.map((c) => `:${c}`).join(', ')})
        ON CONFLICT(${key}) DO UPDATE SET ${has.filter((c) => c !== key).map((c) => `${c} = :${c}`).join(', ')}`, args]);
    }
  }
  // 500 tadan: har biri bitta soʻrov hisoblanadi
  for (let i = 0; i < list.length; i += 500) await db.batch(list.slice(i, i + 500));
  return { titles: data.titles.length, episodes: (data.episodes || []).length };
}
