import { loadEmojis } from '../lib/tg.js';
import { hello, runAutopost, tickAutopost } from '../lib/admin/autopost.js';

// Kanalga bitta post. tick: yangi media yuklab boʻlindi, navbat hozir tekshiriladi
export default async function (input) {
  await loadEmojis();
  if (input.hello) await hello(); else if (input.tick) await tickAutopost(); else if (input.id) await runAutopost(input);
}
