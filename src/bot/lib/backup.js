import { api, db, InputFile, tasks } from 'sdk';
import { nowSec, fmtDate } from './util.js';
import { getSetting } from './store.js';

const TABLES = {
  titles: ['id', 'type', 'multi', 'name', 'search', 'info', 'kind', 'file_id', 'storage_msg_id', 'views', 'created_at', 'poster', 'country', 'lang', 'year', 'quality', 'genre', 'cover', 'descr', 'alt', 'alt_by', 'posted_at', 'post_msg', 'imdb', 'pending', 'ok_at', 'px', 'qauto', 'parts'],
  episodes: ['id', 'title_id', 'season', 'number', 'kind', 'file_id', 'storage_msg_id', 'cover', 'src_chat_id', 'src_msg_id', 'px', 'descr'],
  extra_files: ['id', 'title_id', 'ep_id', 'q', 'px', 'kind', 'file_id', 'storage_msg_id', 'src_msg_id'],
  ready: ['id', 'type', 'orig', 'okey', 'year', 'name', 'search', 'descr', 'genre', 'country', 'imdb', 'imdb_id', 'poster', 'st', 'title_id'],
  channels: ['chat_id', 'title', 'url', 'active', 'created_at', 'kind', 'req'],
  emojis: ['slot', 'custom_id'],
  settings: ['key', 'value'],
  users: ['tg_id', 'first_name', 'username', 'created_at', 'last_active_at', 'bot_blocked', 'blocked_at', 'ref_by', 'ban_until', 'trust', 'quality', 'mute'],
  favorites: ['user_id', 'title_id', 'created_at'],
  ratings: ['title_id', 'user_id', 'stars', 'created_at'],
  requests: ['user_id', 'text', 'norm', 'created_at'],
  admins: ['tg_id', 'name', 'created_at'],
};
// Uchta alohida fayl: bitta chaqiruvda protsessor vaqti kam (bepul rejada 10 ms)
const PARTS = {
  katalog: ['titles', 'ready', 'channels', 'emojis', 'settings'],
  qismlar: ['episodes', 'extra_files'],
  odamlar: ['users', 'favorites', 'ratings', 'requests', 'admins'],
};
const NAMES = { titles: 'Media', episodes: 'qismlar', users: 'foydalanuvchilar' };
const USERS_MAX = 3000; // bitta fayldagi foydalanuvchilar
const PEOPLE = new Set(PARTS.odamlar); // tiklashda bor yozuvlar ustidan yozilmaydi
// Eski zaxirada yoʻq ustunlar
const OLD_ROW = { 'episodes.src_msg_id': 0, 'channels.kind': 'channel', 'channels.req': 0, 'titles.alt_by': 0, 'titles.pending': 0, 'titles.qauto': 0, 'titles.parts': 0 };
const KEYS = { titles: 'id', episodes: 'id', extra_files: 'id', ready: 'id', channels: 'chat_id', emojis: 'slot', settings: 'key', users: 'tg_id', favorites: 'user_id, title_id', ratings: 'title_id, user_id', requests: 'user_id, norm', admins: 'tg_id' };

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

const summary = (data) => Object.entries(NAMES).filter(([t]) => data[t]?.length).map(([t, n]) => `${n}: ${data[t].length}`).join(', ');

// Zaxira kanalga fayl qilib tashlaydi. part: qaysi fayl, from: shu foydalanuvchidan keyingilari
export async function makeBackup(part = 'katalog', from = null) {
  const st = await getSetting('storage');
  if (!st) return null;
  const data = { app: 'kino-bot', version: 2, part, at: nowSec() };
  for (const t of from == null ? PARTS[part] : ['users']) {
    data[t] = [];
    const cols = TABLES[t].join(', '); const key = KEYS[t];
    for (let last = t === 'users' ? from : null, off = 0; ;) {
      const rows = key.includes(',') ? await db.all(`SELECT ${cols} FROM ${t} ORDER BY ${key} LIMIT 500 OFFSET :o`, { ':o': off })
        : await db.all(`SELECT ${cols} FROM ${t} ${last == null ? '' : `WHERE ${key} > :last`} ORDER BY ${key} LIMIT 500`, last == null ? {} : { ':last': last });
      data[t].push(...rows);
      off += rows.length;
      if (rows.length < 500 || (t === 'users' && data[t].length >= USERS_MAX)) break;
      last = rows[rows.length - 1][key];
    }
  }
  const more = data.users?.length >= USERS_MAX ? data.users.at(-1).tg_id : null;
  const name = `kino-bot-${part}-${new Date(data.at * 1000).toISOString().slice(0, 10)}${from == null ? '' : `-${from}`}.json`;
  await api.sendDocument({
    chat_id: st.id, document: new InputFile(toBytes(data), name, { type: 'application/json' }), disable_notification: true,
    caption: `Zaxira: ${part}, ${fmtDate(data.at)}\n${summary(data)}`,
  });
  if (more) await tasks.enqueue('backup', { part, from: more });
  return true;
}
export async function backupAll() {
  if (!(await makeBackup())) return null;
  await tasks.enqueue('backup', { part: 'qismlar' }); await tasks.enqueue('backup', { part: 'odamlar' });
  return true;
}

// Fayldan tiklash: bor yozuvlar yangilanadi, yoʻqlari qoʻshiladi, hech narsa oʻchmaydi.
export async function restoreBackup(fileId) {
  const data = fromBytes(await api.getFileContent(fileId));
  if (data?.app !== 'kino-bot' || !Object.keys(TABLES).some((t) => Array.isArray(data[t]))) throw new Error('Bu kino-bot zaxira fayli emas');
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
      if (PEOPLE.has(t)) { list.push([`INSERT INTO ${t} (${has.join(', ')}) VALUES (${has.map((c) => `:${c}`).join(', ')}) ON CONFLICT DO NOTHING`, args]); continue; }
      list.push([`INSERT INTO ${t} (${has.join(', ')}) VALUES (${has.map((c) => `:${c}`).join(', ')})
        ON CONFLICT(${key}) DO UPDATE SET ${has.filter((c) => c !== key).map((c) => `${c} = :${c}`).join(', ')}`, args]);
    }
  }
  // 500 tadan: har biri bitta soʻrov hisoblanadi
  for (let i = 0; i < list.length; i += 500) await db.batch(list.slice(i, i + 500));
  return summary(data) || 'hech narsa yoʻq';
}
