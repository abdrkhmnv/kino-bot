import { api, db } from 'sdk';
import { OWNER_ID } from './config.js';

// Telegramdagi “Menu” tugmasi. Oddiy foydalanuvchida faqat /start, adminlarning oʻz chatida /admin ham koʻrinadi
const START = { command: 'start', description: 'Bosh menyu' };
const ADMIN = { command: 'admin', description: 'Admin panel' };

export async function setAdminMenu(id, on = true) {
  const scope = { type: 'chat', chat_id: id };
  try {
    if (on) await api.setMyCommands({ commands: [START, ADMIN], scope }); else await api.deleteMyCommands({ scope });
  } catch (_) { /* odam botni hali ochmagan: /start yoki /admin bosganda qoʻyiladi */ }
}

// Xabar maydoni yonidagi koʻk tugma hammaga mini app’ni ochadi. Buyruqlar “/” yozilganda chiqadi
export async function setAppButton(origin) {
  if (origin.startsWith('https://')) await api.setChatMenuButton({ menu_button: { type: 'web_app', text: 'Mini ilova', web_app: { url: `${origin}/app` } } });
}

export async function setMenus() {
  await api.setMyCommands({ commands: [START] });
  const rows = await db.all('SELECT tg_id FROM admins LIMIT 20');
  for (const id of new Set([OWNER_ID, ...rows.map((r) => r.tg_id)])) await setAdminMenu(id);
}
