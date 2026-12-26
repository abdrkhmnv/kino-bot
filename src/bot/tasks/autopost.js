import { loadEmojis } from '../lib/tg.js';
import { runReady } from '../lib/admin/ready.js';
import { hello, prepare, runAutopost, tickAutopost } from '../lib/admin/autopost.js';

// Kanalga bitta post. prep: yangi media maʼlumotlarini toʻldirish. tick: media tasdiqlandi, navbat hozir tekshiriladi
export default async function (input) {
  await loadEmojis();
  if (input.hello) await hello(); else if (input.ready) await runReady(); else if (input.prep) await prepare(input.prep, input.chat); else if (input.tick) await tickAutopost(); else if (input.id) await runAutopost(input);
}
