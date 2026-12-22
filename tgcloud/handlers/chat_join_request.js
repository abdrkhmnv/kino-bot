import { cache, kv } from 'sdk';

// Zayavka bilan kiriladigan yopiq kanal: soʻrov yuborgan odam obuna boʻlgan hisoblanadi.
// Admin soʻrovni qabul qilishi shart emas. Bot kanalda admin boʻlishi kerak.
export default async function (req) {
  if (!req?.chat?.id || !req.from?.id) return;
  await kv.set(`req:${req.chat.id}:${req.from.id}`, 1, { ttl: 2592000 });
  await cache.delete(`sub:${req.from.id}`);
}
