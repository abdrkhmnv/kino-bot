import { loadEmojis } from '../lib/tg.js';
import { settleTask } from '../lib/admin/media.js';

// Birdaniga tashlangan qismlar kelib boʻlgach, tartibi bilan joylaydi
export default async function (input) {
  await loadEmojis();
  await settleTask(input);
}
