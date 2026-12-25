import { api, db } from 'sdk';
import { OWNER_ID } from './config.js';

// Telegramning pastdagi “Menu” tugmasi buyruqlar roʻyxati boʻlsa chiqadi, shuning uchun roʻyxat hammada boʻshatiladi.
// /start va /admin yozilsa, avvalgidek ishlaydi; adminlarda /start tagida “Admin panel” tugmasi bor.
export async function clearMenus() {
  await api.deleteMyCommands({});
  const rows = await db.all('SELECT tg_id FROM admins LIMIT 20');
  for (const id of new Set([OWNER_ID, ...rows.map((r) => r.tg_id)])) {
    try { await api.deleteMyCommands({ scope: { type: 'chat', chat_id: id } }); } catch (_) { /* odam botni hali ochmagan */ }
  }
}
