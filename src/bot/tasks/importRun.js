import { loadEmojis } from '../lib/tg.js';
import { runImport } from '../lib/admin/importer.js';

// Nomlarni qidirish va tasdiqlangan qismlarni saqlash
export default async function (input) {
  await loadEmojis();
  await runImport(input);
}
