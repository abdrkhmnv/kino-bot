import { loadEmojis } from '../lib/tg.js';
import { runCopy } from '../lib/admin/copy.js';

// Eski videolarni zaxira kanalga 10 tadan koʻchiradi
export default async function (input) {
  await loadEmojis();
  await runCopy(input);
}
