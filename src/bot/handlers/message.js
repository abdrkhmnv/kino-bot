import { db } from 'sdk';
import { loadEmojis, mediaOf, send } from '../lib/tg.js';
import { clearSession, getSession, isAdmin, isOwner, setSession, setSetting, touchUser } from '../lib/store.js';
import { gateView, missingChannels } from '../lib/gate.js';
import { closedScreen, isClosed } from '../lib/closed.js';
import { cut, esc, idOf, startArg } from '../lib/util.js';
import { dropOldMenu, getTitle, home, menuKey, openSection, openTitle } from '../lib/catalog.js';
import { search } from '../lib/search.js';
import * as report from '../lib/admin/report.js';
import { trackStep } from '../lib/audit.js';
import { banned, banOf, banText, checkLeak } from '../lib/guard.js';
import { gotImdb } from '../lib/admin/imdb.js';
import * as autopost from '../lib/admin/autopost.js';
import { gotAlt } from '../lib/admin/altNames.js';
import { CANCEL, showPanel } from '../lib/admin/panel.js';
import { setAdminMenu } from '../lib/commands.js';
import { saveReferral, showExtra } from '../lib/extra.js';
import * as media from '../lib/admin/media.js';
import * as editor from '../lib/admin/edit.js';
import * as ai from '../lib/admin/ai.js';
import { gotReady } from '../lib/admin/ready.js';
import * as quality from '../lib/admin/quality.js';
import * as im from '../lib/admin/importer.js';
import * as manage from '../lib/admin/manage.js';
import { confirmBroadcast, gotButtons } from '../lib/admin/broadcast.js';
import { restoreBackup } from '../lib/backup.js';

const bestPhoto = (m) => m.photo[m.photo.length - 1].file_id;

const MEDIA_STEPS = new Set(['add_media', 'add_name', 'add_type', 'pick_series', 'pick_season', 'add_ep', 'qf', 'bc_msg', 'bc_ready', 'im_ch', 'ch_add']);
const OWNER_STEPS = new Set(['rp_user']);

// Admin boshlagan amalning navbatdagi javobi. true: xabar ishlatildi.
async function adminStep(message, text, session) {
  const chatId = message.chat.id;
  const userId = message.from.id;
  const { step, data } = session || {};
  if (OWNER_STEPS.has(step) && !isOwner(userId)) return false;

  if (await media.gotLate(userId, message, step)) return true;
  // Boshqa bosqichda turib video yuborilsa, bu yangi yuklash
  if (mediaOf(message) && step && !MEDIA_STEPS.has(step)) {
    if (step === 'ql') await quality.leave(data);
    await clearSession(userId);
    await media.gotMedia(chatId, userId, message, null);
    return true;
  }
  const needText = async (fn) => { if (text) await fn(); else await send(chatId, 'Matn yozing.', { kb: [CANCEL] }); };
  switch (step) {
    case 'add_media': case 'add_ep': await media.gotMedia(chatId, userId, message, session); return true;
    case 'add_name':
      if (mediaOf(message)) await media.gotMedia(chatId, userId, message, session);
      else await needText(() => media.gotName(chatId, userId, text, data));
      return true;
    case 'add_type':
      if (mediaOf(message)) await media.gotMedia(chatId, userId, message, session);
      else await send(chatId, 'Avval yuqoridagi tugmalardan turini tanlang.', { kb: [CANCEL] });
      return true;
    case 'pick_series':
      if (mediaOf(message)) await media.gotMedia(chatId, userId, message, session);
      else await needText(() => media.filterSeries(chatId, text));
      return true;
    case 'pick_season':
      if (mediaOf(message)) await media.gotMedia(chatId, userId, message, session);
      else if (!/^\d{1,2}(\s*-?\s*fasl)?$/i.test(text) || !(await media.pickSeason(chatId, userId, data.titleId, parseInt(text, 10), session))) {
        await send(chatId, 'Faslni tugmadan tanlang yoki raqamini yozing. Masalan: <code>2</code>', { kb: [CANCEL] });
      }
      return true;
    case 'rd': await gotReady(chatId, userId, message, text, data); return true;
    case 'ql': if (message.photo) break; await send(chatId, 'Sifatini yuqoridagi tugmalardan tanlang.'); return true;
    case 'qf': await quality.saveFile(chatId, userId, message, data); return true;
    case 'ai_name': await needText(() => ai.gotOriginal(chatId, userId, data.id, text)); return true;
    case 'ai_names': await needText(() => ai.gotOriginals(chatId, userId, text)); return true;
    case 'rp_user': await needText(() => report.findUser(chatId, userId, text)); return true;
    case 'imdb': await needText(() => gotImdb(chatId, userId, text)); return true;
    case 'ap_main': await needText(() => autopost.gotMain(chatId, userId, text)); return true;
    case 'ap_lang': await needText(() => autopost.gotLang(chatId, userId, text)); return true;
    case 'find': if (!text || text.startsWith('/')) break; await editor.findList(chatId, text); return true;
    case 'field': await needText(async () => (await editor.saveField(chatId, userId, data, text)) || send(chatId, editor.FIELD_ERR[data.col] || 'Tushunmadim, boshqacha yozib koʻring.', { kb: [CANCEL] })); return true;
    case 'alt': await needText(async () => { await gotAlt(userId, data.id, text); await editor.showInfo(chatId, data.id, null, 'Boshqa nomlari saqlandi ✅\n\n'); }); return true;
    case 'descr': await needText(async () => {
      await ai.gotDescr(chatId, userId, data, text);
      if (data.from !== 'ai') await ((await getTitle(data.id))?.pending ? media.showManage : editor.showInfo)(chatId, data.id, null, 'Saqlandi ✅\n\n');
    }); return true;
    case 'im_ch': await im.gotSource(chatId, userId, message); return true;
    case 'im_names': await needText(() => im.gotNames(chatId, userId, text)); return true;
    case 'mv_names': await needText(() => im.moveByNames(chatId, userId, text, data.type)); return true;
    case 'name': await needText(async () => {
      if (await media.renameTitle(chatId, data.id, text)) await clearSession(userId);
      else await send(chatId, 'Nomda kamida bitta harf yoki raqam boʻlsin.', { kb: [CANCEL] });
    }); return true;
    case 'info': case 'meta': await needText(async () => {
      const done = await media.setMeta(data.id, text);
      if (!done) return send(chatId, 'Hech bir maydon topilmadi. Har bir qator <code>Davlati: AQSH</code> koʻrinishida boʻlsin.', { kb: [CANCEL] });
      await clearSession(userId);
      return editor.showInfo(chatId, data.id, null, 'Saqlandi ✅\n\n');
    }); return true;
    case 'epdel': await needText(async () => {
      const only = /^\s*(\d+)\s*-?\s*(?:fasl|mavsum|sezon)\s*$/i.exec(text); // faqat fasl yozilsa, butun fasl soʻraladi
      if (only && await media.confirmSeasonDel(chatId, data.id, Number(only[1]))) { await clearSession(userId); return null; }
      const done = await media.deleteEpisode(data.id, text);
      if (!done) return send(chatId, 'Bunday qism topilmadi. Masalan: 1-fasl 5-qism', { kb: [CANCEL] });
      await clearSession(userId);
      return editor.showVideos(chatId, data.id, null, `${done}\n\n`);
    }); return true;
    case 'post_photo':
      if (message.photo) await media.previewPost(chatId, userId, { id: data.id, photo: message.photo[message.photo.length - 1].file_id, text: cut(message.caption || '', 900) });
      else await send(chatId, 'Rasm yuboring yoki “Rasmsiz davom etish” ni bosing.', { kb: [[{ t: 'Rasmsiz davom etish', d: `a:nophoto:${data.id}` }], CANCEL] });
      return true;
    case 'bc_msg': await confirmBroadcast(chatId, userId, message); return true;
    case 'bc_btn': await needText(() => gotButtons(chatId, userId, data, text)); return true;
    case 'bc_ready': if (message.media_group_id) return true; break; // albomning qolgan qismi
    case 'ch_add': await manage.gotChannel(chatId, userId, message); return true;
    case 'ch_name': await needText(() => manage.saveLink(chatId, data, text)); return true;
    case 'ch_kind': await send(chatId, 'Yuqoridagi tugmalardan birini tanlang.', { kb: [CANCEL] }); return true;
    case 'emoji_bulk': await manage.gotEmojiBulk(chatId, userId, message); return true;
    case 'emoji': await manage.gotEmoji(chatId, userId, message, data.slot); return true;
    case 'admin_add': await needText(() => manage.gotAdmin(chatId, userId, text)); return true;
    case 'set_channel': await manage.gotSettingChannel(chatId, userId, message, data.key); return true;
    case 'poster':
      if (!message.photo) { await send(chatId, 'Afisha uchun rasm yuboring (fayl emas, oddiy rasm).', { kb: [CANCEL] }); return true; }
      {
        const r = await media.saveArt(data.id, message.photo.at(-1), data.kind);
        if (r.err) { await send(chatId, r.err, { kb: [CANCEL] }); return true; }
        await clearSession(userId);
        await media.showManage(chatId, data.id, null, r.text);
      }
      return true;
    case 'banner':
      if (!message.photo) { await send(chatId, 'Rasm yuboring (fayl emas, oddiy rasm).', { kb: [CANCEL] }); return true; }
      await manage.setBanner(data.slot, bestPhoto(message));
      await clearSession(userId);
      await manage.showBanners(chatId, null, 'Saqlandi ✅\n\n');
      return true;
    case 'start_photo':
      if (!message.photo) { await send(chatId, 'Rasm yuboring (fayl emas, oddiy rasm).', { kb: [CANCEL] }); return true; }
      await manage.setStartLook({ photo: bestPhoto(message) });
      await clearSession(userId);
      await send(chatId, 'Start rasmi saqlandi ✅ Foydalanuvchilar shunday koʻradi:');
      await home(chatId, message.from);
      return true;
    case 'page_text': await needText(async () => {
      await setSetting(data.key, text === '-' ? null : cut(text, 900));
      await clearSession(userId);
      await send(chatId, 'Saqlandi ✅');
      await manage.showLook(chatId);
    }); return true;
    case 'start_text':
      if (!text) { await send(chatId, 'Matn yozing.', { kb: [CANCEL] }); return true; }
      await manage.setStartLook({ text: cut(text, 400) });
      await clearSession(userId);
      await send(chatId, 'Start matni saqlandi ✅ Foydalanuvchilar shunday koʻradi:');
      await home(chatId, message.from);
      return true;
    case 'restore': {
      if (!message.document) { await send(chatId, 'Zaxira kanaldagi .json fayllardan birini yuboring.', { kb: [CANCEL] }); return true; }
      try {
        const r = await restoreBackup(message.document.file_id);
        await loadEmojis(true);
        await send(chatId, `Tiklandi ✅\n${r}\n\nYana zaxira fayli boʻlsa (katalog, qismlar, odamlar), shu yerga yuboring.`, { kb: [[{ t: '✅ Tugatdim', d: 'a:sz' }]] });
      } catch (e) { await send(chatId, `Tiklanmadi: ${esc(e?.description || e?.message)}`, { kb: [CANCEL] }); }
      return true;
    }
    default:
  }
  // Rasm ostiga media kodi yozilgan boʻlsa, oʻsha mediaga afisha boʻladi
  if (message.photo && /^\d{1,7}$/.test((message.caption || '').trim())) {
    const id = idOf(message.caption.trim());
    const r = await media.saveArt(id, message.photo.at(-1));
    if (r.ok) await media.showManage(chatId, id, null, r.text);
    else await send(chatId, 'Bunday kodli media yoʻq.');
    return true;
  }
  if (!mediaOf(message)) return false;
  await media.gotMedia(chatId, userId, message, session);
  return true;
}

// Jurnal: bosqich tugagan boʻlsa (sessiya yopilgan), amal bajarilgan
async function loggedStep(message, text, session) {
  const log = mediaOf(message) || (OWNER_STEPS.has(session?.step) && !isOwner(message.from.id)) ? null : await trackStep(message.from.id, session, text);
  const used = await adminStep(message, text, session);
  if (log && used && !(await getSession(message.from.id))) await log();
  return used;
}

export default async function (message) {
  // Guruhda faqat bitta narsa tekshiriladi: himoyalangan videomiz tarqatilmadimi
  if (/group$/.test(message?.chat?.type || '') && (message.video || message.document)) { await loadEmojis(); await checkLeak(message, `“${cut(message.chat.title || 'guruh', 60)}” guruhi`); return; }
  if (message?.chat?.type !== 'private' || !message.from) return;
  const chatId = message.chat.id;
  const userId = message.from.id;
  const text = (message.text || '').trim();

  try {
    await loadEmojis();
    const [cmd, arg] = text.split(/\s+/);
    const isNew = cmd === '/start' && !(await db.get('SELECT 1 AS x FROM users WHERE tg_id = :u', { ':u': userId }));
    await touchUser(message.from);
    if (isNew) await saveReferral(userId, arg, true);
    const admin = await isAdmin(userId);
    const key = menuKey(text);
    const session = await getSession(userId);

    if (admin) {
      if (cmd === '/admin' || cmd === '/start') await setAdminMenu(userId);
      if (cmd === '/admin') { await clearSession(userId); await media.clearInbox(userId); return await showPanel(chatId, userId); }
      if (cmd === '/cancel') { await clearSession(userId); await media.clearInbox(userId); return await send(chatId, 'Bekor qilindi.'); }
      // Menyu tugmasi va /start boshlangan amalni toʻxtatadi
      if (!key && cmd !== '/start' && await loggedStep(message, text, session)) return;
    } else {
      const ban = await banOf(userId);
      if (banned(ban)) return await send(chatId, banText(ban));
      if (message.video || message.document) await checkLeak(message, 'botning oʻziga yubordi');
      if (await isClosed()) return await closedScreen(chatId, message.from);
      const missing = await missingChannels(userId);
      if (missing.length) {
        // Havola bilan kelgan boʻlsa, obunadan keyin aynan oʻsha media ochiladi
        if (cmd === '/start') await setSession(userId, 'gate', { code: startArg(arg).id ? /^\d+/.exec(arg)[0] : null });
        const v = gateView(missing);
        return await send(chatId, v.text, { kb: v.kb });
      }
    }
    if (session) await clearSession(userId);

    if (cmd === '/start') {
      // Havola bilan kelgan boʻlsa, start xabarisiz toʻgʻridan-toʻgʻri oʻsha serial yoki kino ochiladi
      const direct = startArg(arg).id;
      if (direct && await getTitle(direct)) return void await openTitle(chatId, userId, direct);
      if (!isNew) await dropOldMenu(chatId);
      await home(chatId, message.from);
      if (direct) await openTitle(chatId, userId, direct); // oʻchirilgan media: “topilmadi”
      return;
    }
    // Pastki menyudan qolgan eski tugma bosilgan boʻlishi mumkin
    if (key) await dropOldMenu(chatId);
    if (key === 'qosh') return await showExtra(chatId);
    if (key) return await openSection(chatId, userId, key);
    if (!text || text.startsWith('/')) return await home(chatId, message.from);

    if (await search(chatId, userId, text)) return;
    const q = cut(text.replace(/\s+/g, ' '), 80);
    await setSession(userId, 'miss', { q });
    await send(chatId, `<b>${esc(q)}</b> hali botda yoʻq. Asl nomini yozib koʻring yoki soʻrov qoldiring: qoʻshilsa, xabar beramiz.`, { kb: [[{ t: '🙋 Soʻrov qoldirish', d: 'rq' }]] });
  } catch (e) {
    console.error('message', e?.description || e);
    try { await send(chatId, 'Xatolik yuz berdi. Birozdan keyin qayta urinib koʻring.'); } catch (_) { /* yozib boʻlmadi */ }
  }
}
