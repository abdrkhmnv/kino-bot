import { loadEmojis } from '../lib/tg.js';
import { runBatch } from '../lib/admin/broadcast.js';

export default async function (input) {
  await loadEmojis();
  await runBatch(input);
}
