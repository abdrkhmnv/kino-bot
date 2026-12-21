import { setBlocked } from '../lib/store.js';

// Foydalanuvchi botni bloklasa yoki blokdan chiqarsa
export default async function (update) {
  if (update?.chat?.type !== 'private') return;
  const status = update.new_chat_member?.status;
  if (status === 'kicked') await setBlocked(update.chat.id, true);
  else if (status === 'member') await setBlocked(update.chat.id, false);
}
