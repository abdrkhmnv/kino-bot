import { getSession, isAdmin, setBlocked } from '../lib/store.js';
import { loadEmojis } from '../lib/tg.js';
import { addedToChat } from '../lib/admin/manage.js';

// Foydalanuvchi botni bloklasa yoki blokdan chiqarsa. Kanal/guruhda: admin “Majburiy obuna”ga qoʻshayotgan boʻlsa, davom etadi.
export default async function (update) {
  const status = update?.new_chat_member?.status;
  if (['channel', 'group', 'supergroup'].includes(update?.chat?.type)) {
    const userId = update.from?.id;
    if (status !== 'administrator' || !userId || !(await isAdmin(userId)) || (await getSession(userId))?.step !== 'ch_add') return;
    await loadEmojis();
    await addedToChat(userId, update.chat.id);
    return;
  }
  if (update?.chat?.type !== 'private') return;
  if (status === 'kicked') await setBlocked(update.chat.id, true);
  else if (status === 'member') await setBlocked(update.chat.id, false);
}
