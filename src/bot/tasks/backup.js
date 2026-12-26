import { makeBackup } from '../lib/backup.js';
import { trimLog } from '../lib/audit.js';

// Har kecha 03:00 da (Toshkent): katalog zaxirasi
export default async function () {
  await makeBackup();
  await trimLog();
}
