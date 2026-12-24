import { em, isGone, send, sendPhoto } from './tg.js';
import { getSetting } from './store.js';
import { cut, esc } from './util.js';

// Bot yopiq boʻlsa, adminlardan boshqa hamma faqat shu xabarni koʻradi
export const isClosed = async () => !!(await getSetting('closed'));

export const CLOSED_ALERT = 'Bot vaqtincha yopiq. Tez orada ochilamiz!';

export async function closedScreen(chatId, from) {
  const name = esc(cut(from?.first_name || 'doʻstim', 40));
  const text = `<blockquote>${em('salom')} Assalomu alaykum, <b>${name}</b>!</blockquote>\n`
    + `${em('kino')} <b>Tez orada ochilamiz</b>\n\n`
    + '<blockquote>Ayni paytda botga serial, drama, anime va multfilmlar joylanmoqda. Ishlar yakunlangach, bot toʻliq ishga tushadi.</blockquote>\n'
    + 'Sabringiz uchun rahmat! 🤍';
  const photo = (await getSetting('start'))?.photo;
  if (photo) {
    try { return await sendPhoto(chatId, photo, text); } catch (e) { if (isGone(e)) throw e; }
  }
  return send(chatId, text);
}
