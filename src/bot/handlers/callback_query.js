import { api, db, kv } from 'sdk';
import { EMOJI_SLOTS } from '../lib/config.js';
import { mapPlain } from '../lib/emoji.js';
import { ask, edit, loadEmojis, remove, send, sendPhoto } from '../lib/tg.js';
import { clearSession, getSession, getSetting, isAdmin, isOwner, setSession, setSetting, touchUser } from '../lib/store.js';
import { gateItems, gateView, missingChannels } from '../lib/gate.js';
import { CLOSED_ALERT, isClosed } from '../lib/closed.js';
import { esc, idOf, norm, nowSec } from '../lib/util.js';
import {
  DEFAULT_START, favView, getTitle, home, openEpisode, openSeason, openSection, openTitle, pageEpisodes, rate, restoreCard, switchQuality, showCatalog, showGenre, showGenres, showSimilar, showFavorites, showSeasons, showStars, toggleFavorite,
} from '../lib/catalog.js';
import { DEFAULT_HELP, extraAction, PAGES, showExtra } from '../lib/extra.js';
import * as report from '../lib/admin/report.js';
import { trackAct } from '../lib/audit.js';
import { banned, banOf, banText } from '../lib/guard.js';
import { askImdb } from '../lib/admin/imdb.js';
import * as autopost from '../lib/admin/autopost.js';
import { askAlt } from '../lib/admin/altNames.js';
import { askSure, BACK, CANCEL, closeRequest, showHub, showPanel, showRequests, showStats } from '../lib/admin/panel.js';
import * as media from '../lib/admin/media.js';
import { swapLook } from '../lib/admin/newLook.js';
import * as manage from '../lib/admin/manage.js';
import * as posters from '../lib/admin/poster.js';
import * as ready from '../lib/admin/ready.js';
import * as quality from '../lib/admin/quality.js';
import * as brand from '../lib/admin/brand.js';
import * as ai from '../lib/admin/ai.js';
import * as im from '../lib/admin/importer.js';
import { askBroadcast, startBroadcast, stopBroadcast, askButton, showPreview } from '../lib/admin/broadcast.js';
import { backupAll } from '../lib/backup.js';
import * as editor from '../lib/admin/edit.js';
import * as copy from '../lib/admin/copy.js';
import { metaTemplate } from '../lib/meta.js';

// Faqat hisobot paneli asosiy adminda, qolgan hammasi hamma adminlarda
const OWNER_ONLY = new Set(['rp', 'rpm', 'rpl', 'rps', 'rpu', 'rpn', 'rpq', 'rpc', 'rpb', 'rpi', 'rpa', 'rpg', 'rpf']);
const OLD = 'Bu tugma eskirgan. /admin dan qayta boshlang.';

// Bekor qilish bosilganda panel emas, savol ochilgan oyna qaytadi
const INFO = new Set(['name', 'field', 'meta', 'info', 'alt']);
const CARD = new Set(['descr', 'poster', 'post_photo', 'post_ready', 'ai_name']);
const LOOK = new Set(['start_photo', 'start_text', 'page_text']);
const EDIT_STEPS = new Set([...INFO, ...CARD, ...LOOK, 'epdel', 'find', 'banner', 'emoji', 'emoji_bulk', 'admin_add', 'set_channel', 'restore', 'ch_add', 'ch_name', 'ch_kind']);
async function goBack(chatId, userId, s, msgId) {
  const { step, data } = s || {};
  if (INFO.has(step)) return editor.showInfo(chatId, data.id, msgId);
  if (CARD.has(step) && data.from !== 'ai') return media.showManage(chatId, data.id, msgId);
  if (step === 'epdel') return editor.showVideos(chatId, data.id, msgId);
  if (LOOK.has(step)) return manage.showLook(chatId, msgId);
  if (step === 'banner') return manage.showBanners(chatId, msgId);
  if (step === 'emoji' || step === 'emoji_bulk') return manage.showEmojis(chatId, msgId);
  if (step === 'admin_add') return manage.showAdmins(chatId, msgId);
  if (step === 'restore' || (step === 'set_channel' && data.key === 'storage')) return manage.showStore(chatId, msgId);
  if (['ch_add', 'ch_name', 'ch_kind'].includes(step)) return manage.showChannels(chatId, msgId);
  if (['ap_lang', 'ap_main', 'imdb', 'set_channel'].includes(step)) return autopost.showAutopost(chatId, msgId);
  if (step === 'rd') return (await ready.showReadyCard(chatId, data.card)) || showPanel(chatId, userId);
  if (step === 'bc_msg' || step === 'bc_ready' || step === 'bc_btn') return showHub(chatId, 'k', msgId);
  return showPanel(chatId, userId, msgId);
}

async function adminAction(q, args, answer) {
  const chatId = q.message.chat.id;
  const msgId = q.message.message_id;
  const userId = q.from.id;
  const [act, a] = args;
  const id = Number(a);
  if (OWNER_ONLY.has(act) && !isOwner(userId)) return answer('Bu boʻlim faqat asosiy adminda.', true);

  const s = await getSession(userId);
  const need = (...steps) => (s && steps.includes(s.step) ? s.data : null);

  // Tahrirlash savoli ochiq turib boshqa oynaga oʻtilsa, savol yopiladi
  if (['m', 'mi', 'mv', 'hub', 'set', 'sk', 'sz', 'ad', 'ch', 'em'].includes(act) && EDIT_STEPS.has(s?.step)) await clearSession(userId);
  const card = q.message.photo || q.message.video || q.message.document ? null : msgId; // rasmli xabarni matnga aylantirib boʻlmaydi
  switch (act) {
    case 'home':
      await clearSession(userId);
      if (q.message.photo) { await remove(chatId, msgId); return showPanel(chatId, userId); } // rasmli /start xabari
      return showPanel(chatId, userId, msgId);
    case 'cancel':
      await clearSession(userId);
      await media.clearInbox(userId);
      if (q.message.photo) await remove(chatId, msgId);
      return goBack(chatId, userId, s, q.message.photo ? null : msgId);
    case 'hub': return showHub(chatId, a, msgId);
    case 'lock': return askSure(chatId, msgId, '🔒 <b>Bot yopilsinmi?</b>\n\nAdminlardan boshqa hech kim botdan foydalana olmaydi, “tez orada ochilamiz” xabarini koʻradi.', ['🔒 Ha, yopish', 'a:lockok'], 'a:set');
    case 'lockok': await setSetting('closed', true); await answer('Bot yopildi'); return showPanel(chatId, userId, msgId);
    case 'open': await setSetting('closed', null); await answer('Bot ochildi ✅'); return showPanel(chatId, userId, msgId);
    case 'stat': await answer('Yangilandi'); return showStats(chatId, msgId);

    case 'add': return media.askMedia(chatId, userId, msgId);
    case 'guess': { const d = need('add_name'); return d ? media.gotName(chatId, userId, d.guess, d) : answer(OLD, true); }
    case 'toser': { const d = need('add_name'); return d ? media.askSeries(chatId, userId, d, msgId) : answer(OLD, true); }
    case 'type': { const d = need('add_type'); return d ? media.gotType(chatId, userId, a, d, msgId) : answer(OLD, true); }
    case 'rdy': { const d = need('add_type'); return d ? (await media.gotReadyCard(chatId, userId, id, d, msgId)) || answer('Bu post allaqachon ishlatilgan.', true) : answer(OLD, true); }
    case 'rdno': { const d = need('add_type'); return d ? media.askType(chatId, userId, d.title) : answer(OLD, true); }
    case 'rd': await clearSession(userId); if (q.message.photo) await remove(chatId, msgId); return ready.showReady(chatId, a, Number(args[2]) || 1, q.message.photo ? null : msgId);
    case 'tp': await clearSession(userId); if (q.message.photo) await remove(chatId, msgId); return posters.showPosters(chatId, id, q.message.photo ? null : msgId);
    case 'tpc': return (await posters.showPosterCard(chatId, id)) || answer(OLD, true);
    case 'tpy': case 'tpn': case 'tpu': {
      const ok = await { tpy: posters.acceptPoster, tpn: posters.rejectPoster, tpu: posters.undoPoster }[act](id);
      if (!ok) return answer(OLD, true);
      await answer({ tpy: 'Qoʻyildi ✅', tpn: 'Eskisi qoldi', tpu: 'Eskisi qaytdi ✅' }[act]);
      await remove(chatId, msgId);
      return posters.showPosters(chatId, 1);
    }
    case 'rdc': return (await ready.showReadyCard(chatId, id, q.message)) || answer('Topilmadi.', true);
    case 'rde': return (await ready.askReady(chatId, userId, id, args[2])) || answer('Topilmadi.', true);
    case 'rdr': return answer(await ready.retryReady(id) ? 'Qayta qidirilyapti, bir daqiqadan keyin koʻring.' : 'Hozir ham qidirilyapti.', true);
    case 'ser': return (await media.askSeason(chatId, userId, id, s)) || answer('Serial topilmadi.', true);
    case 'se': return (await media.pickSeason(chatId, userId, id, Number(args[2]), s)) || answer('Serial topilmadi.', true);
    case 'sadd': return (await media.addSeason(chatId, userId, id, s)) || answer('Serial topilmadi.', true);
    case 'season': {
      const d = need('add_ep');
      if (!d) return answer(OLD, true);
      await media.processInbox(chatId, userId, d);
      return media.startEpisodes(chatId, userId, d.titleId, id, true, d.q || 0);
    }
    case 'epdone': {
      const d = need('add_ep');
      if (!d) return answer(OLD, true);
      if (!(await kv.add(`epfin:${userId}`, 1, { ttl: 60 }))) return answer('Qolgan qismlar kelishini kutyapman, bir necha soniya…');
      try { return await media.finishEpisodes(chatId, userId, d); } finally { await kv.delete(`epfin:${userId}`); }
    }
    case 'sdl': return (await media.askSeasonDel(chatId, id, msgId)) || answer('Oʻchiriladigan fasl yoʻq.', true);
    case 'sdq': return (await media.confirmSeasonDel(chatId, id, Number(args[2]), msgId)) || answer('Bu fasl allaqachon oʻchirilgan.', true);
    case 'sdx': return (await media.deleteSeason(chatId, id, Number(args[2]), msgId)) || answer('Bu fasl allaqachon oʻchirilgan.', true);
    case 'm': return media.showManage(chatId, id, card);
    case 'md': return editor.showList(chatId, userId, a, Number(args[2]) || 1, card);
    case 'gp': await clearSession(userId); return editor.showProblems(chatId, msgId);
    case 'mi': return editor.showInfo(chatId, id, msgId);
    case 'mv': return editor.showVideos(chatId, id, msgId);
    case 'mp': return (await editor.showPoster(chatId, userId, id, card, args[2], args[3] === 'n')) || answer('Media topilmadi.', true);
    case 'psv': { const t = await getTitle(id); const pic = args[2] === 'w' ? t?.cover : t?.poster; return pic ? sendPhoto(chatId, pic, `🖼 <b>${esc(t.name)}</b>`, { kb: [[{ s: 'yopish', t: 'Yopish', d: 'x' }]] }) : answer('Afishasi yoʻq.', true); }
    case 'fe': return (await editor.askField(chatId, userId, id, args[2], msgId)) || answer('Media topilmadi.', true);
    case 'fv': { const d = need('field'); const v = args[2] === 'x' ? '-' : d?.opts?.[Number(args[2])]; return d?.id === id && v ? editor.saveField(chatId, userId, d, v, msgId) : answer(OLD, true); }
    case 'name': {
      const t = await getTitle(id);
      if (!t) return answer('Media topilmadi.', true);
      await setSession(userId, 'name', { id });
      return ask(chatId, card, `✏️ Hozirgi nomi (nusxalab tahrirlang):\n<code>${esc(t.name)}</code>\n\nYangi nomini yozing.`, { kb: [CANCEL] });
    }
    case 'info': case 'meta': {
      const t = await getTitle(id);
      if (!t) return answer('Media topilmadi.', true);
      await setSession(userId, 'meta', { id });
      return ask(chatId, card, `📝 <b>${esc(t.name)}</b>: maʼlumotlar\n\nQuyidagi andozani bosib nusxalang, toʻldiring va yuboring. Keraksiz qatorni oʻchirib tashlang, maydonni tozalash uchun <code>-</code> yozing.\n\n<pre>${esc(metaTemplate(t))}</pre>`, { kb: [CANCEL] });
    }
    case 'epdel': return (await editor.askEpDel(chatId, userId, id, Number(args[2]) || 0, Number(args[3]) || 1, msgId)) || answer('Oʻchiriladigan qism yoʻq.', true);
    case 'edq': return (await editor.confirmEpDel(chatId, id, msgId)) || answer('Bu qism allaqachon oʻchirilgan.', true);
    case 'edx': return (await editor.dropEpisode(chatId, userId, id, msgId)) || answer('Bu qism allaqachon oʻchirilgan.', true);
    case 'del': {
      const t = await getTitle(id);
      if (!t) return answer('Allaqachon oʻchirilgan.', true);
      return edit(chatId, msgId, `<b>${esc(t.name)}</b> katalogdan butunlay oʻchirilsinmi?${t.multi ? ' Barcha qismlari ham ketadi.' : ''}`, {
        kb: [[{ t: '🗑 Ha, oʻchirish', d: `a:delok:${id}`, style: 'danger' }, { t: 'Yoʻq', d: `a:m:${id}` }]],
      });
    }
    case 'delok': await media.deleteTitle(id); return edit(chatId, msgId, 'Oʻchirildi ✅', { kb: [[{ t: '⬅️ Medialar', d: 'a:md:all:1' }, ...BACK]] });
    case 'im': await clearSession(userId); return im.showImport(chatId, msgId);
    case 'imc': return im.askSource(chatId, userId, msgId);
    case 'imstop': await im.stopScan(id); await answer('Toʻxtatildi'); return im.showImport(chatId, msgId);
    case 'ima': await im.toggleAuto(id); return im.showImport(chatId, msgId);
    case 'imn': return im.askNames(chatId, userId, msgId);
    case 'br': return brand.showBrand(chatId, msgId);
    case 'bra': return brand.startApply(chatId, msgId);
    case 'bro': await brand.dropOld(); return brand.showBrand(chatId, msgId);
    case 'brg': return brand.startBrand(chatId, a, msgId);
    case 'ai': await clearSession(userId); return ai.showAi(chatId, msgId);
    case 'aig': return ai.startAi(chatId, msgId);
    case 'ail': return ai.showList(chatId, id, msgId);
    case 'aii': return ai.showItem(chatId, id, Number(args[2]), msgId);
    case 'aio': await ai.toggleOk(id); return ai.showItem(chatId, id, Number(args[2]), msgId);
    case 'aik': await ai.setKind(id, args[2]); return ai.showItem(chatId, id, Number(args[3]), msgId);
    case 'aim': await ai.toggleMore(); return ai.showList(chatId, id, msgId);
    case 'ain': return (await ai.askOriginal(chatId, userId, id, card)) || answer('Bu taklif eskirgan.', true);
    case 'aiw': return (await ai.askOriginals(chatId, userId)) || answer('Tekshirilmagani qolmagan.', true);
    case 'aid': return (await ai.askDescr(chatId, userId, id, 'ai', Number(args[2]) || 0)) || answer('Bu taklif eskirgan.', true);
    case 'aiv': return (await ai.saveOne(chatId, id, msgId)) || answer('Bu taklif eskirgan.', true);
    case 'ais': return (await ai.saveAi(chatId, msgId)) || answer('Saqlanadigan taklif yoʻq.', true);
    case 'alt': return (await askAlt(chatId, userId, id, card)) || answer('Media topilmadi.', true);
    case 'dsc': return (await ai.askDescr(chatId, userId, id, 'manage', 0, card)) || answer('Media topilmadi.', true);
    case 'iml': await im.openNames(chatId, userId); return answer('Roʻyxat tayyorlanmoqda…');
    case 'imo': return im.showNames(chatId, id, msgId);
    case 'imp': await im.pickName(id); return im.showNames(chatId, Number(args[2]), msgId);
    case 'imk': await im.pickAll(a === '1'); return im.showNames(chatId, Number(args[2]), msgId);
    case 'img': return (await im.reportPicked(chatId, userId)) || answer('Avval seriallarni belgilang.', true);
    case 'imd': return (await im.showDetail(chatId, id, Number(args[2]))) || answer('Bu hisobot eskirgan.', true);
    case 'imt': if (!(await im.toggleOption(id, args[2]))) return answer('Bu hisobot eskirgan.', true); return edit(chatId, msgId, '🔎 Qayta hisoblanmoqda…');
    case 'ims': return (await im.askQuality(chatId, id, msgId)) || answer('Bu hisobot eskirgan.', true);
    case 'imy': return (await im.showEach(chatId, id, Number(args[2]), msgId)) || answer('Bu hisobot eskirgan.', true);
    case 'imyt': await im.turnQuality(id, Number(args[2])); return (await im.showEach(chatId, id, Number(args[3]), msgId)) || answer('Bu hisobot eskirgan.', true);
    case 'imz': if (!(await im.saveWith(id, Number(args[2])))) return answer('Bu hisobot eskirgan.', true); return edit(chatId, msgId, '💾 Saqlanmoqda. Tugagach xabar beraman.');
    case 'imq': await im.cancelImport(id); return edit(chatId, msgId, 'Bekor qilindi, hech narsa saqlanmadi.', { kb: [BACK] });
    case 'imu': return (await im.askUndo(chatId, id, msgId)) || answer('Bekor qiladigan narsa yoʻq.', true);
    case 'imuk': await im.undoImport(id); return edit(chatId, msgId, 'Yuklash bekor qilindi ✅', { kb: [BACK] });
    case 'bm': return im.showMove(chatId, userId, msgId);
    case 'bmt': return im.showMoveList(chatId, userId, a, Number(args[2]), msgId);
    case 'bmm': await media.setSection(Number(args[2]), a); await answer('Oʻtkazildi ✅'); return im.showMoveList(chatId, userId, a, Number(args[3]), msgId);
    case 'mt': return media.askSection(chatId, id, msgId);
    case 'mts': await media.setSection(id, args[2]); await answer('Oʻtkazildi ✅'); return editor.showInfo(chatId, id, msgId, 'Boʻlimi almashdi ✅\n\n');
    case 'rp': await clearSession(userId); return report.showReport(chatId, msgId);
    case 'rpm': return report.showMedia(chatId, id, args[2] === '1', msgId);
    case 'rpl': return report.showLog(chatId, id, Number(args[2]) || 0, msgId);
    case 'rps': await answer('Hisoblanmoqda…'); return report.showFullStats(chatId, msgId);
    case 'rpu': return report.showUsers(chatId, id, msgId);
    case 'rpn': return report.showUsers(chatId, id, msgId, true);
    case 'rpq': return report.askUser(chatId, userId);
    case 'rpc': return report.showUser(chatId, id);
    case 'rpb': return (await report.banUser(chatId, id, args[2], msgId)) ? answer(args[2] === 'x' ? 'Cheklov olib tashlandi ✅' : 'Cheklandi ⛔') : answer('Bu odamni cheklab boʻlmaydi: u admin yoki topilmadi.', true);
    case 'rpi': await report.ignoreUser(chatId, id, args[2] === 'x', msgId); return answer(args[2] === 'x' ? 'Yana kuzatiladi' : 'Bu odam boʻyicha ogohlantirish kelmaydi');
    case 'rpa': return report.showAlerts(chatId, id, msgId);
    case 'rpg': await report.nextLevel(); return report.showReport(chatId, msgId);
    case 'rpf': await answer('Fayl tayyorlanmoqda…'); return report.sendFile(chatId, a);
    case 'ap': await clearSession(userId); return q.message.photo ? autopost.showAutopost(chatId) : autopost.showAutopost(chatId, msgId);
    case 'apt': await autopost.toggleAutopost(); return autopost.showAutopost(chatId, msgId);
    case 'apg': await autopost.nextGap(); return autopost.showAutopost(chatId, msgId);
    case 'apl': return autopost.askLang(chatId, userId);
    case 'apr': return askImdb(chatId, userId);
    case 'apm': return autopost.askMain(chatId, userId);
    case 'apv': await answer('Tayyorlanmoqda…'); return (await autopost.sample(chatId, id || 0)) || send(chatId, 'Navbatda hech narsa yoʻq.');
    case 'apn': return answer(await autopost.postNow(id || 0, chatId) ? 'Hozir chiqadi, bir necha soniya kuting.' : 'Navbatda hech narsa yoʻq.', true);
    case 'ql': { const d = need('ql'); return d ? quality.setLevel(chatId, userId, id, d, msgId) : answer(OLD, true); }
    case 'qw': return (await quality.askLevel(chatId, userId, { id, season: Number(args[2]) || 0, fix: true }, msgId)) || answer('Media topilmadi.', true);
    case 'qm': return (await quality.open(chatId, userId, id, Number(args[2]) || 0)) || answer('Avval qismlarini yuklang.', true);
    case 'qa': return (await quality.askFile(chatId, userId, id, Number(args[2]), Number(args[3]))) || answer('Media topilmadi.', true);
    case 'qx': return (await quality.dropLevel(chatId, id, Number(args[2]), Number(args[3]), msgId)) || answer('Media topilmadi.', true);
    case 'qdone': await clearSession(userId); return quality.done(chatId, id, msgId);
    case 'okt': return (await autopost.approve(chatId, id, msgId)) || answer('Tasdiqlab boʻlmadi: allaqachon tasdiqlangan yoki tavsifi, afishasi toʻliq emas.', true);
    case 'okall': return (await autopost.approveAll(chatId, msgId)) || answer('Tayyor media yoʻq.', true);
    case 'wt': return media.showPending(chatId, id, msgId);
    case 'post': return media.askPost(chatId, userId, id);
    case 'pst': return (await editor.showPoster(chatId, userId, id, card)) || answer('Media topilmadi.', true); // eski tugma
    case 'psx': await clearSession(userId); await (args[2] === 'w' ? media.dropCover(id) : media.setPoster(id, null)); await answer('Afisha olib tashlandi'); if (args[2]) return editor.showPoster(chatId, userId, id, msgId, args[2]); return media.showManage(chatId, id, msgId);
    case 'pposter': {
      const t = await getTitle(id);
      return need('post_photo') && t?.poster ? media.previewPost(chatId, userId, { id, photo: t.poster }) : answer(OLD, true);
    }
    case 'nophoto': return need('post_photo') ? media.previewPost(chatId, userId, { id }) : answer(OLD, true);
    case 'psend': { const d = need('post_ready'); return d ? media.publishPost(chatId, userId, d) : answer(OLD, true); }

    case 'bc': return askBroadcast(chatId, userId, msgId);
    case 'bsend': { const d = need('bc_ready'); return d ? startBroadcast(chatId, userId, d, msgId) : answer(OLD, true); }
    case 'bbt': { const d = need('bc_ready', 'bc_btn'); return d ? askButton(chatId, userId, d, msgId) : answer(OLD, true); }
    case 'bbk': case 'bbx': { const d = need('bc_ready', 'bc_btn'); return d ? showPreview(chatId, userId, d, act === 'bbk') : answer(OLD, true); }
    case 'bstop': return stopBroadcast(id);

    case 'ch': return manage.showChannels(chatId, msgId);
    case 'cha': return manage.askChannel(chatId, userId, msgId);
    case 'chk': { const d = need('ch_kind'); return d ? manage.pickEntry(chatId, d, id === 1) : answer(OLD, true); }
    case 'chn': { const d = need('ch_name'); return d ? manage.saveLink(chatId, d, d.name) : answer(OLD, true); }
    case 'chi': return manage.showChannel(chatId, id, msgId);
    case 'cht': await manage.toggleChannel(id); return manage.showChannel(chatId, id, msgId);
    case 'chv': { // adminning oʻzi sinab koʻrishi uchun: “Tekshirish” ham haqiqiy ishlaydi
      const list = await gateItems(userId);
      if (!list.length) return answer('Hozir hech narsa yoqilmagan.', true);
      const v = gateView(list);
      return send(chatId, v.text, { kb: v.kb });
    }
    case 'chd': return askSure(chatId, msgId, '🗑 Bu majburiy obunadan olib tashlansinmi?\n\nVaqtincha toʻxtatmoqchi boʻlsangiz, “Oʻchirib turish” kifoya.', ['🗑 Ha, olib tashlash', `a:chdx:${id}`], `a:chi:${id}`);
    case 'chdx': await manage.deleteChannel(id); await answer('Roʻyxatdan olindi'); return manage.showChannels(chatId, msgId);

    case 'em': return manage.showEmojis(chatId, msgId);
    case 'eme': return manage.askEmoji(chatId, userId, a, msgId);
    case 'emx': await clearSession(userId); await manage.resetEmoji(a); return EMOJI_SLOTS[a] ? manage.showEmojis(chatId, msgId) : manage.showEmojiList(chatId, String(a).split('-')[0], msgId);
    case 'emg': return manage.showEmojiList(chatId, a, msgId);
    case 'emn': return manage.hideEmoji(chatId, userId, a);
    case 'emb': return manage.askEmojiBulk(chatId, userId, msgId);
    case 'emr': return askSure(chatId, msgId, '↩️ <b>Hamma emoji asliga qaytarilsinmi?</b>\n\nSiz qoʻygan premium emojilar oʻchib ketadi.', ['↩️ Ha, qaytarish', 'a:emrx'], 'a:em');
    case 'emrx': await manage.resetEmoji(); return manage.showEmojis(chatId, msgId);

    case 'rq': return showRequests(chatId, msgId);
    case 'rqd': await closeRequest(id); return showRequests(chatId, msgId);

    case 'ad': return manage.showAdmins(chatId, msgId);
    case 'ada': return manage.askAdmin(chatId, userId, msgId);
    case 'add_x': return askSure(chatId, msgId, '👥 Bu odam adminlikdan olib tashlansinmi?', ['🗑 Ha, olib tashlash', `a:adx:${id}`], 'a:ad');
    case 'adx': await manage.removeAdmin(id); await answer('Olib tashlandi'); return manage.showAdmins(chatId, msgId);

    case 'set': return manage.showSettings(chatId, msgId);
    case 'sk': return manage.showLook(chatId, msgId);
    case 'sz': await clearSession(userId); return manage.showStore(chatId, msgId);
    case 'cp': return (await copy.startCopy(chatId, msgId)) || answer('Koʻchiriladigan video yoʻq yoki koʻchirish allaqachon ketyapti.', true);
    case 'cps': return copy.stopCopy();
    case 'setc': return manage.askSettingChannel(chatId, userId, a, msgId);
    case 'sp': await setSession(userId, 'start_photo'); return edit(chatId, msgId, '🖼 <b>Start rasmi</b>\n\n/start bosilganda chiqadigan rasmni yuboring. Eng chiroylisi: keng (gorizontal) banner.', { kb: [CANCEL] });
    case 'spx': await manage.setStartLook({ photo: null }); await answer('Rasm olib tashlandi'); return manage.showLook(chatId, msgId);
    case 'pg': if (!Object.hasOwn(PAGES, a)) return null; await setSession(userId, 'page_text', { key: a }); return edit(chatId, msgId, `✏️ <b>${PAGES[a]}</b>\n\nHozir:\n${esc(await getSetting(a) || (a === 'help' ? DEFAULT_HELP : 'yozilmagan, tugmasi koʻrinmaydi'))}\n\nYangi matnni yozing (900 belgigacha). Oʻchirish uchun <code>-</code> yuboring.`, { kb: [CANCEL] });
    case 'st': await setSession(userId, 'start_text'); return edit(chatId, msgId, `✏️ <b>Start matni</b>\n\nSalomlashishdan keyin chiqadigan matnni yozing (400 belgigacha).\n\nHozirgisi:\n<i>${esc((await manage.startLook()).text || DEFAULT_START)}</i>`, { kb: [CANCEL] });
    case 'stx': await manage.setStartLook({ text: null }); await answer('Asl matn qaytarildi'); return manage.showLook(chatId, msgId);
    case 'sv': await clearSession(userId); return home(chatId, q.from);
    case 'prot': await setSetting('protect', a === '1' || null); await answer(a === '1' ? 'Himoya yoqildi 🔒' : 'Himoya oʻchirildi'); return manage.showSettings(chatId, msgId);
    case 'sn': return manage.showSoon(chatId, msgId);
    case 'snt': await manage.toggleSoon(a); return manage.showSoon(chatId, msgId);
    case 'bn': await clearSession(userId); return manage.showBanners(chatId, msgId);
    case 'bns': return manage.askBanner(chatId, userId, a, msgId);
    case 'bnx': await manage.setBanner(a, null); await answer('Olib tashlandi'); return manage.showBanners(chatId, msgId);
    case 'bno': if (!(await swapLook())) return answer('Oldingi rasmlar yoʻq.', true); await answer('Rasmlar almashdi ✅'); return manage.showBanners(chatId, msgId);
    case 'bkp': {
      const n = await backupAll();
      return answer(n == null ? 'Avval zaxira kanalni belgilang.' : 'Zaxira kanalga yuborildi ✅', n == null);
    }
    case 'rst': await setSession(userId, 'restore'); return edit(chatId, msgId, '♻️ <b>Tiklash</b>\n\nZaxira kanaldagi oxirgi .json fayllarni bittadan yuboring: avval katalog, keyin qismlar va odamlar. Bor narsalar oʻchmaydi.', { kb: [CANCEL] });
    default: return null;
  }
}

export default async function (q) {
  const chat = q?.message?.chat;
  if (!q?.from || !chat || chat.type !== 'private') return;
  const chatId = chat.id;
  const userId = q.from.id;
  const msgId = q.message.message_id;
  const [cmd, ...args] = (q.data || '').split(':');

  let answered = false;
  const answer = async (text, alert = false) => {
    if (answered) return;
    answered = true;
    try { await api.answerCallbackQuery({ callback_query_id: q.id, ...(text ? { text: mapPlain(text), show_alert: alert } : {}) }); } catch (_) { /* eskirgan */ }
  };

  try {
    await loadEmojis();
    await touchUser(q.from);
    const admin = await isAdmin(userId);

    if (cmd === 'a') {
      if (!admin) return;
      // Jurnal: ogohlantirish oynasi chiqsa, amal bajarilmagan (apn da u muvaffaqiyat xabari)
      const log = OWNER_ONLY.has(args[0]) && !isOwner(userId) ? null : await trackAct(userId, args[0], args);
      let refused = false;
      const res = await adminAction(q, args, (text, alert = false) => { if (alert && args[0] !== 'apn') refused = true; return answer(text, alert); });
      if (log && !refused && res !== null) await log();
      return;
    }

    if (!admin) { const b = await banOf(userId); if (banned(b)) return void await answer(banText(b), true); }
    if (!admin && await isClosed()) return void await answer(CLOSED_ALERT, true);

    if (!admin || cmd === 'sub') {
      const missing = await missingChannels(userId, cmd === 'sub');
      if (missing.length) {
        const v = gateView(missing);
        if (cmd === 'sub') {
          await answer('Hali hammasi bajarilmadi. Qolganlari xabarda koʻrsatilgan.', true);
          await edit(chatId, msgId, v.text, { kb: v.kb });
        } else await send(chatId, v.text, { kb: v.kb });
        return;
      }
      if (cmd === 'sub') {
        const s = await getSession(userId);
        await answer('Rahmat, obuna tasdiqlandi ✅');
        await remove(chatId, msgId);
        if (s?.step === 'gate') await clearSession(userId);
        const id = s?.step === 'gate' && s.data.code ? idOf(s.data.code) : null;
        if (id && await getTitle(id)) return void await openTitle(chatId, userId, id); // start xabarisiz
        await home(chatId, q.from);
        if (id) await openTitle(chatId, userId, id);
        return;
      }
    }

    const n = args.map(Number);
    if (cmd === 'c') await showCatalog(chatId, args[0], n[1] || 1, msgId);
    else if (cmd === 'fav') await showFavorites(chatId, userId, n[0] || 1, q.message);
    else if (cmd === 't' || cmd === 's') {
      await openTitle(chatId, userId, n[0]);
      if (args[1] !== 'k') await remove(chatId, msgId); // tanlandi: roʻyxat kerak emas (k: Boshqarishdan koʻrish)
    } else if (cmd === 'm') {
      if (args[0] === 'qosh') return void await showExtra(chatId, q.message); // start xabarining oʻzi oʻzgaradi
      if (args[0] === 'drama') await home(chatId, q.from); // olib tashlangan boʻlimning eski tugmasi
      else await openSection(chatId, userId, args[0]);
      await remove(chatId, msgId);
    } else if (cmd === 'so' || cmd === 'ss') await openSeason(chatId, userId, n[0], n[1]); // ss: eski kartalar
    else if (cmd === 'eg') await pageEpisodes(chatId, msgId, userId, n[0], args[1] === undefined ? null : n[1]);
    else if (cmd === 'ef') await showSeasons(chatId, msgId, n[0]);
    else if (cmd === 'qs') await switchQuality(chatId, msgId, userId, args[0], n[1], n[2]);
    else if (cmd === 'g') await showGenres(chatId, args[0], msgId);
    else if (cmd === 'gl') await showGenre(chatId, args[0], args[1], n[2], msgId);
    else if (cmd === 'sm') await showSimilar(chatId, n[0]);
    else if (cmd === 'x') await remove(chatId, msgId);
    else if (cmd === 'home' && args[0] === 'e') await home(chatId, q.from, q.message);
    else if (cmd === 'home') {
      await home(chatId, q.from);
      if (!q.message.video && !q.message.document) await remove(chatId, msgId); // kinoning oʻzi chatda qoladi
    } else if (cmd === 'q') await extraAction(chatId, q.message, q.from, args[0], args[1]);
    else if (cmd === 'r') await showStars(chatId, msgId, userId, n[0]);
    else if (cmd === 'k') await restoreCard(chatId, msgId, userId, n[0]);
    else if (cmd === 'rs') {
      if (!(await rate(userId, n[0], n[1]))) return void await answer('Bu media oʻchirilgan.', true);
      await answer(`Rahmat! Bahoyingiz: ${n[1]} ⭐`);
      await restoreCard(chatId, msgId, userId, n[0]);
    }
    else if (cmd === 'e') await openEpisode(chatId, userId, n[0]); // avvalgi qismlar chatda qoladi
    else if (cmd === 'f') {
      const t = await getTitle(n[0]);
      if (!t) return void await answer('Bu media oʻchirilgan.', true);
      const on = await toggleFavorite(userId, t.id);
      await answer(on ? 'Saqlanganlarga qoʻshildi' : 'Saqlanganlardan olindi');
      await refreshFav(q, userId, t);
    } else if (cmd === 'rq') {
      const s = await getSession(userId);
      if (s?.step !== 'miss') return void await answer('Nomini qaytadan yozing.', true);
      await db.run('INSERT INTO requests (user_id, text, norm, created_at) VALUES (:u, :t, :n, :now) ON CONFLICT(norm, user_id) DO NOTHING',
        { ':u': userId, ':t': s.data.q, ':n': norm(s.data.q) || s.data.q, ':now': nowSec() });
      await clearSession(userId);
      await edit(chatId, msgId, `<b>${esc(s.data.q)}</b> boʻyicha soʻrovingiz yuborildi ✅`);
    }
  } catch (e) {
    console.error('callback', q.data, e?.description || e);
    await answer('Xatolik yuz berdi. Qayta urinib koʻring.', true);
  } finally {
    await answer();
  }
}

// Saqlash tugmasini joyida almashtiradi, qolgan tugmalar oʻzgarmaydi
async function refreshFav(q, userId, t) {
  const kb = q.message.reply_markup?.inline_keyboard;
  if (!kb) return;
  const fresh = await favView(userId, t.id);
  try {
    await api.editMessageReplyMarkup({
      chat_id: q.message.chat.id, message_id: q.message.message_id,
      reply_markup: { inline_keyboard: kb.map((r) => r.map((b) => (b.callback_data === q.data ? fresh : b))) },
    });
  } catch (_) { /* oʻzgarmagan */ }
}
