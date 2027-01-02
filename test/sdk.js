// Bot ishlatadigan "sdk" ning test nusxasi: haqiqiy SQLite (node:sqlite), soxta Bot API.
import { DatabaseSync } from 'node:sqlite';

import { readFileSync, readdirSync } from 'node:fs';

let sql;
export async function reset() {
  sql = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) sql.exec(readFileSync(new URL(f, dir), 'utf8'));
  stores.cache.clear(); stores.kv.clear(); queue.length = 0; calls.length = 0; world.members.clear(); world.gone.clear();
  world.fail = null; world.files.clear(); world.posts = {}; world.dims = {}; world.onSleep = null; world.ai = () => ({ response: '{"ids":[]}' });
}
const plain = (r) => (r ? { ...r } : null);
export const db = {
  async run(q, p = {}) {
    const st = sql.prepare(q);
    if (/\bRETURNING\b/.test(q)) { const rows = st.all(p).map(plain); return { rowsAffected: rows.length, rows }; }
    const r = st.run(p);
    return { rowsAffected: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid), rows: [] };
  },
  async all(q, p = {}) { return sql.prepare(q).all(p).map(plain); },
  async get(q, p = {}) { return plain(sql.prepare(q).get(p)); },
  async batch(list) {
    sql.exec('BEGIN');
    try { for (const [q, p] of list) sql.prepare(q).run(p ?? {}); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; }
  },
};

// ---------- cache, kv, tasks ----------
const stores = { cache: new Map(), kv: new Map() };
const store = (m) => ({
  async get(k) { return m.get(k) ?? null; },
  async set(k, v) { m.set(k, v); return true; },
  async add(k, v) { if (m.has(k)) return false; m.set(k, v); return true; },
  async delete(k) { return m.delete(k); },
  async getMany(ks) { return ks.map((k) => m.get(k) ?? null); },
});
export const cache = store(stores.cache);
export const kv = store(stores.kv);
export const queue = [];
export const tasks = { async enqueue(name, input = {}, options = {}) { queue.push({ name, input: JSON.parse(JSON.stringify(input)), options }); } };
export const ai = { run: async (model, input) => world.ai(model, input) };
export const sleep = async () => { await world.onSleep?.(); };
export const http = async (url) => world.http(url);
export const secret = (name) => world.secrets?.[name] || null;
export class InputFile { constructor(bytes, name) { this.bytes = bytes; this.name = name; } }

// ---------- Bot API ----------
export class BotApiError extends Error {
  constructor(code, description, parameters) { super(description); Object.assign(this, { code, description, parameters }); }
}
export const calls = []; // [{ method, params }]
export const world = { members: new Set(), gone: new Set(), fail: null, files: new Map(), chats: {}, dims: {} };
let mid = 1000;
const sent = new Map();
const special = {
  createChatInviteLink: () => ({ invite_link: 'https://t.me/+abc' }),
  getMe: () => ({ id: 1, username: 'kinotest_bot' }),
  getChat: ({ chat_id }) => { const c = world.chats[chat_id]; if (!c) throw new BotApiError(400, 'Bad Request: chat not found'); return c; },
  getChatMember: ({ chat_id, user_id }) => (user_id === 1 ? { status: 'administrator', can_post_messages: true }
    : { status: world.members.has(`${chat_id}:${user_id}`) ? 'member' : 'left' }),
  getFileContent: (id) => world.files.get(id),
  forwardMessage: ({ from_chat_id, message_id }) => {
    const own = sent.get(`${from_chat_id}/${message_id}`);
    if (own) return { ...own, message_id: ++mid };
    const p = world.posts?.[`${from_chat_id}/${message_id}`];
    if (!p) throw new BotApiError(400, 'Bad Request: message to forward not found');
    return { message_id: ++mid, ...p };
  },
  copyMessage: ({ chat_id, from_chat_id, message_id }) => {
    if (world.gone.has(chat_id)) throw new BotApiError(403, 'Forbidden: bot was blocked by the user');
    const m = { message_id: ++mid }; const own = sent.get(`${from_chat_id}/${message_id}`);
    sent.set(`${chat_id}/${mid}`, { ...(world.keepsEmoji === false ? {} : own), message_id: mid }); return m;
  },
  sendMediaGroup: ({ media }) => media.map((m) => ({ message_id: ++mid, photo: [{ file_id: 'kichik' }, { file_id: `tg-${m.media.split('/').pop()}` }] })),
  deleteMessages: () => true,
  uploadStickerFile: () => ({ file_id: `up${++mid}` }),
  createNewStickerSet: ({ name }) => { (world.sets ??= new Set()).add(name); return true; },
  addStickerToSet: ({ sticker }) => { (world.stickers ??= []).push({ custom_emoji_id: `${2000 + world.stickers.length}`, emoji: sticker.emoji_list[0] }); return true; },
  deleteStickerSet: ({ name }) => world.sets.delete(name),
  getStickerSet: ({ name }) => { if (!world.sets?.has(name)) throw new BotApiError(400, 'Bad Request: STICKERSET_INVALID'); return { name, stickers: world.stickers || [] }; }, answerCallbackQuery: () => true, deleteMessage: () => true, setMyCommands: () => true,
};
function validate(method, p) {
  const kb = p.reply_markup?.inline_keyboard;
  for (const b of (kb || []).flat()) {
    if (!b.text) throw new BotApiError(400, 'Bad Request: button text empty');
    if ([b.url, b.callback_data, b.web_app].filter(Boolean).length !== 1) throw new BotApiError(400, `Bad Request: button must have one action: ${b.text}`);
    if (b.callback_data && Buffer.byteLength(b.callback_data) > 64) throw new BotApiError(400, 'Bad Request: BUTTON_DATA_INVALID');
  }
  if (kb && (kb.some((r) => !r.length || r.length > 8) || kb.flat().length > 100)) throw new BotApiError(400, 'Bad Request: bad keyboard');
  const t = p.text ?? p.caption;
  if (method === 'sendMessage' && !t) throw new BotApiError(400, 'Bad Request: message text is empty');
  if (t && t.length > (p.text ? 4096 : 1024) && t.replace(/<[^>]*>/g, '').length > (p.text ? 4096 : 1024)) throw new BotApiError(400, 'Bad Request: message is too long');
  if (t && p.parse_mode === 'HTML') {
    const open = [];
    for (const [, end, tag] of t.matchAll(/<(\/?)([a-z-]+)[^>]*>/g)) {
      if (!end) open.push(tag); else if (open.pop() !== tag) throw new BotApiError(400, `Bad Request: can't parse entities: ${t}`);
    }
    if (open.length || /<(?!\/?(b|i|code|pre|tg-emoji|blockquote|a|pre)\b)/.test(t)) throw new BotApiError(400, `Bad Request: can't parse entities: ${t}`);
  }
}
export const api = new Proxy({}, {
  get: (_, method) => async (p) => {
    calls.push({ method, params: p });
    const err = world.fail?.(method, p);
    if (err) throw err;
    if (special[method]) return special[method](p);
    if (world.gone.has(p.chat_id)) throw new BotApiError(403, 'Forbidden: bot was blocked by the user');
    validate(method, p);
    const rich = /<tg-emoji/.test(p.text ?? p.caption ?? '') && (world.premium?.(p) ?? true); // premium emoji qabul qilindimi
    const m = { message_id: ++mid, ...(typeof p.photo === 'string' ? { photo: [{ file_id: `tg-${p.photo}`, ...(world.dims[p.photo] || {}) }] } : {}), ...(p.video ? { video: { file_id: p.video, file_unique_id: `u-${p.video}`, ...(world.dims[p.video] || {}) } } : {}), ...(rich ? { caption_entities: [{ type: 'custom_emoji' }] } : {}) };
    sent.set(`${p.chat_id}/${m.message_id}`, m);
    return m;
  },
});
