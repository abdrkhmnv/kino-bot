import { loadEmojis } from '../lib/tg.js';
import { hello, runAutopost } from '../lib/admin/autopost.js';

// Kanalga bitta post
export default async function (input) {
  await loadEmojis();
  if (input.hello) await hello(); else await runAutopost(input);
}
