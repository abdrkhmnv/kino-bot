import { loadEmojis } from '../lib/tg.js';
import { onChannelPost } from '../lib/admin/importer.js';

// Kuzatiladigan kanalda yangi post chiqdi
export default async function (message) {
  if (message?.chat?.type !== 'channel') return;
  await loadEmojis();
  await onChannelPost(message);
}
