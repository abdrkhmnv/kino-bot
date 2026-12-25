import { loadEmojis } from '../lib/tg.js';
import { runAi } from '../lib/admin/ai.js';

// AI: nomlarni aniqlash va tavsif yozish
export default async function (input) {
  await loadEmojis();
  await runAi(input);
}
