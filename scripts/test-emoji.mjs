// Sinov: bot kanalda premium emoji ishlata oladimi. Xabarlar zaxira kanaliga yuboriladi va darhol oʻchiriladi. Hech qanday nom chiqarilmaydi.
import fs from 'node:fs';
const raw = fs.readFileSync(process.argv[2], 'utf8');
const rows = JSON.parse(raw.slice(raw.indexOf('['))).flatMap((r) => r.results);
const storage = JSON.parse(rows.find((r) => r.key === 'storage')?.value || 'null')?.id;
const OWNER = 5375243478;
const tg = async (m, p = {}) => {
  const r = await (await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) })).json();
  return r.ok ? r.result : { error: String(r.description).replace(/@\w+|-?\d{6,}/g, '***') };
};
const me = await tg('getMe');
const set = await tg('getStickerSet', { name: `cinego_jonli_by_${me.username}` });
const id = set.stickers?.[1]?.custom_emoji_id;
console.log('EMOJI', JSON.stringify({ storage: !!storage, set: set.stickers?.length || set.error }));
const text = `<tg-emoji emoji-id="${id}">📺</tg-emoji> sinov <blockquote expandable>matn</blockquote>`;
const kinds = (m) => m.error || JSON.stringify((m.entities || m.caption_entities || []).map((e) => e.type));
const drop = (c, m) => (m?.message_id ? tg('deleteMessage', { chat_id: c, message_id: m.message_id }) : null);
const quiet = { parse_mode: 'HTML', disable_notification: true };
const own = await tg('sendMessage', { chat_id: OWNER, text, ...quiet });
console.log('EMOJI shaxsiy', kinds(own));
if (storage) {
  const direct = await tg('sendMessage', { chat_id: storage, text, ...quiet }); console.log('EMOJI kanal, togʻridan', kinds(direct));
  const button = await tg('sendMessage', { chat_id: storage, text: 'sinov', disable_notification: true, reply_markup: { inline_keyboard: [[{ text: 'x', url: 'https://t.me', icon_custom_emoji_id: id }]] } });
  console.log('EMOJI kanal, tugma', button.error || JSON.stringify(!!button.reply_markup?.inline_keyboard?.[0]?.[0]?.icon_custom_emoji_id));
  const fwd = await tg('forwardMessage', { chat_id: storage, from_chat_id: OWNER, message_id: own.message_id, disable_notification: true }); console.log('EMOJI kanal, uzatish', kinds(fwd), 'manba', fwd.forward_origin?.type);
  await drop(storage, direct); await drop(storage, button); await drop(storage, fwd);
}
await drop(OWNER, own);
