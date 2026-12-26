import { backupAll, makeBackup } from '../lib/backup.js';
import { trimLog } from '../lib/audit.js';

// Har kecha 03:00 da (Toshkent): katalog, qismlar va foydalanuvchilar zaxirasi. part: qolgan fayllari navbatdan
export default async function (input = {}) {
  if (input.part) { await makeBackup(input.part, input.from ?? null); return; }
  try { await backupAll(); } finally { await trimLog(); }
}
