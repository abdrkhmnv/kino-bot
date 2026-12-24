import { loadEmojis } from '../lib/tg.js';
import { scan } from '../lib/admin/importer.js';

// Kanal postlarini 20 tadan koʻrib chiqadi
export default async function (input) {
  await loadEmojis();
  await scan(input);
}
