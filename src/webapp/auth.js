// Mini app soʻrovi haqiqatan Telegramdan kelganini tekshirish. initData bot tokeni bilan imzolangan:
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
const enc = (s) => new TextEncoder().encode(s);
const hmacKey = (raw, use) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
const mac = async (key, text) => new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(key, 'sign'), enc(text)));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

export const MAX_AGE = 86400; // bir marta ochilgan mini app shuncha soniya ishlaydi

// Imzo toʻgʻri va eskirmagan boʻlsa Telegram foydalanuvchisi, aks holda null
export async function checkInitData(initData, token, now = Math.floor(Date.now() / 1000)) {
  if (!initData || initData.length > 8192) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const text = [...p].filter(([k]) => k !== 'hash').map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = await mac(enc('WebAppData'), token);
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), unhex(hash), enc(text)))) return null;
  const at = Number(p.get('auth_date'));
  if (!(at > now - MAX_AGE)) return null;
  try {
    const user = JSON.parse(p.get('user'));
    return Number.isSafeInteger(user?.id) && user.id > 0 ? user : null;
  } catch (_) { return null; }
}

// Afisha manzilining imzosi: <img> sarlavha yubora olmaydi, shuning uchun ruxsat manzilning oʻzida turadi.
// Afisha almashsa imzo ham almashadi, brauzer keshidagi eski rasm qolib ketmaydi.
export const imageSign = async (token, id, file) => hex(await mac(enc(`img:${token}`), `${id}:${file}`)).slice(0, 32);
