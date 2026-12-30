// Bot kodi shu modul orqali Telegram, baza va navbat bilan ishlaydi ("sdk").
// Cloudflare: D1 baza, Queues navbat. Testlarda test/sdk.js ishlatiladi.

let env = null;
export const bind = (e) => { env = e; };
const D1 = () => env.DB;

// ---------- Bepul limit sarfi ----------
// Har safar bazaga yozilsa, hisoblagichning oʻzi limitni yeydi. Shuning uchun tanlab yoziladi: n ta sarf n/STEP ehtimol bilan
// STEP boʻlib qoʻshiladi. Yigʻindisi oʻrtacha toʻgʻri chiqadi, yozuv esa oʻnlab marta kam boʻladi.
const STEP = { req: 50, read: 3000, write: 100 };
let used = {};
export function count(kind, n) {
  const add = n >= STEP[kind] ? n : Math.random() * STEP[kind] < n ? STEP[kind] : 0;
  if (add) used[kind] = (used[kind] || 0) + add;
}
const spent = (r) => { count('read', r?.meta?.rows_read || 0); count('write', r?.meta?.rows_written || 0); return r; };
// Har chaqiruv oxirida. Xatosi botga taʼsir qilmaydi
export async function saveUsage() {
  const list = Object.entries(used);
  if (!list.length) return;
  used = {};
  const day = Math.floor(Date.now() / 86400000);
  try {
    await D1().batch(list.map(([kind, n]) => D1().prepare('INSERT INTO usage (day, kind, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, kind) DO UPDATE SET n = n + ?3').bind(day, kind, n)));
  } catch (e) { console.error('sarf hisobi', String(e?.message || e)); }
}

// ---------- Baza ----------
// Bot kodi ":nom" koʻrinishidagi parametrlar ishlatadi, D1 esa "?1, ?2" kutadi.
function prepare(sql, params = {}) {
  const order = [];
  const text = sql.replace(/:([A-Za-z_]\w*)/g, (m, name) => {
    const key = `:${name}`;
    if (!(key in params)) return m;
    let i = order.indexOf(key);
    if (i < 0) i = order.push(key) - 1;
    return `?${i + 1}`;
  });
  const values = order.map((k) => {
    const v = params[k];
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
  const st = D1().prepare(text);
  return values.length ? st.bind(...values) : st;
}

export const db = {
  async run(sql, params) {
    const r = spent(await prepare(sql, params).all());
    return { rowsAffected: r.meta?.changes ?? 0, lastInsertRowid: r.meta?.last_row_id ?? 0, rows: r.results || [] };
  },
  async all(sql, params) { return spent(await prepare(sql, params).all()).results || []; },
  async get(sql, params) { return spent(await prepare(sql, params).all()).results?.[0] ?? null; },
  // Koʻp soʻrov bitta chaqiruvda (bepul rejada bitta chaqiruvga 50 ta soʻrov chegarasi bor)
  async batch(list) {
    if (!list.length) return [];
    const out = await D1().batch(list.map(([sql, params]) => prepare(sql, params)));
    out.forEach(spent);
    return out;
  },
};

// ---------- Kalit-qiymat (D1 dagi kv jadvali) ----------
const now = () => Math.floor(Date.now() / 1000);
const exp = (o) => (o?.ttl ? now() + o.ttl : null);
const live = 'AND (expires_at IS NULL OR expires_at > ?2)';

function store(prefix) {
  const k = (key) => `${prefix}${key}`;
  return {
    async get(key) {
      const r = spent(await D1().prepare(`SELECT value FROM kv WHERE key = ?1 ${live}`).bind(k(key), now()).all()).results?.[0];
      return r ? JSON.parse(r.value) : null;
    },
    async set(key, value, o) {
      spent(await D1().prepare('INSERT INTO kv (key, value, expires_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, expires_at = ?3')
        .bind(k(key), JSON.stringify(value), exp(o)).run());
      return true;
    },
    async add(key, value, o) {
      const r = spent(await D1().prepare(`INSERT INTO kv (key, value, expires_at) VALUES (?1, ?2, ?3)
        ON CONFLICT(key) DO UPDATE SET value = ?2, expires_at = ?3 WHERE expires_at IS NOT NULL AND expires_at <= ?4`)
        .bind(k(key), JSON.stringify(value), exp(o), now()).run());
      return (r.meta?.changes ?? 0) > 0;
    },
    async delete(key) {
      const r = spent(await D1().prepare('DELETE FROM kv WHERE key = ?1').bind(k(key)).run());
      return (r.meta?.changes ?? 0) > 0;
    },
  };
}
export const cache = store('c:');
export const kv = store('k:');

// Eskirgan yozuvlarni tozalash (har 5 daqiqada)
export const sweep = async () => spent(await D1().prepare('DELETE FROM kv WHERE expires_at IS NOT NULL AND expires_at <= ?1').bind(now()).run());

// ---------- Fon vazifalari (Cloudflare Queues) ----------
export const tasks = {
  async enqueue(name, input = {}, options = {}) {
    const delay = Math.max(0, Math.min(43200, Math.ceil(Number(options.delay) || 0)));
    await env.TASKS.send({ name, input }, delay ? { delaySeconds: delay } : {});
  },
};

// ---------- Telegram Bot API ----------
export class BotApiError extends Error {
  constructor(code, description, parameters, method) {
    super(description);
    Object.assign(this, { code, description, parameters, method });
  }
}
export class InputFile {
  constructor(bytes, name, opts = {}) { this.bytes = bytes; this.name = name; this.type = opts.type || 'application/octet-stream'; }
}

const base = () => env.TG_API || 'https://api.telegram.org';

async function call(method, params = {}) {
  const hasFile = Object.values(params).some((v) => v instanceof InputFile);
  let body;
  const headers = {};
  if (hasFile) {
    body = new FormData();
    for (const [key, v] of Object.entries(params)) {
      if (v == null) continue;
      if (v instanceof InputFile) body.append(key, new Blob([v.bytes], { type: v.type }), v.name);
      else body.append(key, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  } else {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(params);
  }
  const res = await fetch(`${base()}/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers, body });
  let data;
  try { data = await res.json(); } catch (_) { data = { ok: false, error_code: res.status, description: `HTTP ${res.status}` }; }
  if (!data.ok) throw new BotApiError(data.error_code, data.description, data.parameters, method);
  return data.result;
}

export const api = new Proxy({}, {
  get(_, method) {
    if (method === 'getFileContent') {
      return async (fileId) => {
        const f = await call('getFile', { file_id: typeof fileId === 'object' ? fileId.file_id : fileId });
        const res = await fetch(`${base()}/file/bot${env.BOT_TOKEN}/${f.file_path}`);
        if (!res.ok) throw new BotApiError(res.status, `Fayl yuklanmadi: HTTP ${res.status}`, {}, 'getFileContent');
        return new Uint8Array(await res.arrayBuffer());
      };
    }
    return (params) => call(method, params);
  },
});

// ---------- Cloudflare Workers AI va tashqi sahifalar ----------
export const ai = {
  run(model, input) {
    if (!env.AI) throw new Error('AI ulanmagan');
    return env.AI.run(model, input);
  },
};
export const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
export const http = (url, options) => fetch(url, options);
export const secret = (name) => env[name] || null; // ixtiyoriy kalitlar

// Webhook maxfiy kaliti bot tokenidan olinadi: alohida sozlash shart emas
export async function webhookSecret() {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.BOT_TOKEN));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
