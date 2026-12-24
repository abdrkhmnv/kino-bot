import { loadEmojis } from '../lib/tg.js';
import { buildNames } from '../lib/admin/importer.js';

// Kanal postlaridan serial nomlari roʻyxatini tuzadi
export default async function (input) {
  await loadEmojis();
  await buildNames(input);
}
