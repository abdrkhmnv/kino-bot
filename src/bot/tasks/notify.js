import { loadEmojis } from '../lib/tg.js';
import { answerRequests, runNews } from '../lib/notify.js';

// news: saqlangan serialga yangi qism. ok: soʻralgan media qoʻshildi
export default async function (input) {
  await loadEmojis();
  if (input.news) await runNews(input); else await answerRequests();
}
