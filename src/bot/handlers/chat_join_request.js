import { cache, kv } from 'sdk';

// Zayavka bilan kiriladigan kanal yoki guruh: soʻrov yuborgan odam obuna boʻlgan hisoblanadi.
// Admin soʻrovni qabul qilishi shart emas. Bot kanalda admin boʻlishi kerak.
export default async function (req) {
  if (!req?.chat?.id || !req.from?.id) return;
  await kv.set(`req:${req.chat.id}:${req.from.id}`, 1); // muddatsiz: kutilayotgan zayavkani odam qayta yubora olmaydi
  await cache.delete(`sub:${req.from.id}`);
}
