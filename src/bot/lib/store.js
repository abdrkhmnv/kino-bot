import { db } from 'sdk';
import { OWNER_ID } from './config.js';
import { nowSec } from './util.js';

// ---------- Foydalanuvchilar ----------
export async function touchUser(from) {
  const now = nowSec();
  await db.run(
    `INSERT INTO users (tg_id, first_name, username, created_at, last_active_at, bot_blocked)
     VALUES (:id, :n, :u, :now, :now, 0)
     ON CONFLICT(tg_id) DO UPDATE SET first_name = :n, username = :u,
       last_active_at = :now, bot_blocked = 0, blocked_at = NULL
     WHERE last_active_at < :now - 600 OR bot_blocked = 1 OR first_name IS NOT :n OR username IS NOT :u`, // har bosishda yozmaydi
    { ':id': from.id, ':n': from.first_name || '', ':u': from.username || null, ':now': now },
  );
}

export async function setBlocked(id, blocked) {
  await db.run(
    `UPDATE users SET bot_blocked = :b, blocked_at = :at WHERE tg_id = :id AND bot_blocked <> :b`,
    { ':id': id, ':b': blocked ? 1 : 0, ':at': blocked ? nowSec() : null },
  );
}

// ---------- Adminlar ----------
export const isOwner = (id) => Number(id) === OWNER_ID;
export async function isAdmin(id) {
  if (isOwner(id)) return true;
  return !!(await db.get('SELECT tg_id FROM admins WHERE tg_id = :id', { ':id': id }));
}

// ---------- Bosqichlar ----------
export async function getSession(userId) {
  const r = await db.get('SELECT step, data FROM sessions WHERE user_id = :id', { ':id': userId });
  return r ? { step: r.step, data: JSON.parse(r.data) } : null;
}
export async function setSession(userId, step, data = {}) {
  await db.run(
    `INSERT INTO sessions (user_id, step, data, updated_at) VALUES (:id, :s, :d, :now)
     ON CONFLICT(user_id) DO UPDATE SET step = :s, data = :d, updated_at = :now`,
    { ':id': userId, ':s': step, ':d': JSON.stringify(data), ':now': nowSec() },
  );
}
export const clearSession = (userId) => db.run('DELETE FROM sessions WHERE user_id = :id', { ':id': userId });

// ---------- Sozlamalar ----------
export async function getSetting(key) {
  const r = await db.get('SELECT value FROM settings WHERE key = :k', { ':k': key });
  return r ? JSON.parse(r.value) : null;
}
export async function setSetting(key, value) {
  if (value == null) return db.run('DELETE FROM settings WHERE key = :k', { ':k': key });
  return db.run(
    'INSERT INTO settings (key, value) VALUES (:k, :v) ON CONFLICT(key) DO UPDATE SET value = :v',
    { ':k': key, ':v': JSON.stringify(value) },
  );
}
export const storageId = async () => (await getSetting('storage'))?.id ?? null;
