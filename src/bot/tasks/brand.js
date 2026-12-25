import { loadEmojis } from '../lib/tg.js';
import { runBrand } from '../lib/admin/brand.js';

export default async function (input) {
  await loadEmojis();
  await runBrand(input);
}
