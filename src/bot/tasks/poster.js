import { loadEmojis } from '../lib/tg.js';
import { runPosters } from '../lib/admin/poster.js';

// Keng afishalarni tik posterga almashtirish: bir chaqiruvda bitta media
export default async function () {
  await loadEmojis();
  await runPosters();
}
