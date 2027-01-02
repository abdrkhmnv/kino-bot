// Mini app sahifasi: bitta HTML, tashqi kutubxonasiz. Matnlar DOM orqali qoʻyiladi (innerHTML ishlatilmaydi).
// Bu matn ichida teskari qoʻshtirnoq va dollar-qavs ishlatmang: ular JavaScript shablonini buzadi.
import { FONT } from './font.js';

export const PAGE = String.raw`<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>CineGo</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
@font-face { font-family: Unbounded; font-weight: 700; font-display: swap; src: url(data:font/woff2;base64,FONT_DATA) format("woff2"); }
:root {
  --bg: #0f2b57; --mid: #1f5fae; --hi: #7cc0ff; --ink: #0a1020; --text: #fff; --dim: rgba(255, 255, 255, .74); --veil: rgba(255, 255, 255, .1);
  --pad: 18px; --bottom: max(env(safe-area-inset-bottom), var(--tg-safe-area-inset-bottom, 0px));
  --title: Unbounded, system-ui, sans-serif;
  color-scheme: dark; font-kerning: none;
}
* { box-sizing: border-box; margin: 0; min-width: 0; -webkit-tap-highlight-color: transparent; }
[hidden] { display: none !important; }
/* Rang faqat shu yirik yuzalarda silliq almashadi: hamma elementda baravar almashsa, lenta surilishi sekinlashadi */
html { background: var(--bg); color: var(--text); transition: background-color .45s; }
body { font: 16px/1.5 system-ui, -apple-system, Roboto, "Segoe UI", sans-serif; overflow-x: clip; min-height: 100vh; }
button, input { font: inherit; color: inherit; }
button { background: none; border: 0; padding: 0; text-align: left; cursor: pointer; }
:focus-visible { outline: 3px solid var(--hi); outline-offset: 3px; }
h1, h2, h3 { font-family: var(--title); font-weight: 700; line-height: 1.15; letter-spacing: -.02em; text-wrap: balance; overflow-wrap: anywhere; }
svg.ic { width: 24px; height: 24px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.view { padding: 22px var(--pad) calc(116px + var(--bottom)); max-width: 760px; margin: 0 auto; }
.view h2 { font-size: 26px; margin: 0 0 18px; }
.view h3 { font-size: 18px; margin: 40px 0 16px; }

/* Poster va kartochka */
.poster { position: relative; display: block; width: 100%; aspect-ratio: 2 / 3; border-radius: 18px; overflow: hidden; background: var(--mid); }
.poster img { position: relative; width: 100%; height: 100%; object-fit: cover; display: block; }
.poster i { position: absolute; inset: 0; display: grid; place-items: center; padding: 10px; text-align: center; font-style: normal; font-size: 14px; overflow-wrap: anywhere; }
.hot { position: absolute; top: 8px; left: 8px; padding: 2px 9px 2px 6px; border-radius: 12px; background: #fff; color: #a32100; font-size: 12px; font-weight: 750; line-height: 1.6; white-space: nowrap; }
.imdb { position: absolute; right: 8px; bottom: 8px; padding: 2px 9px; border-radius: 12px; background: rgba(8, 10, 20, .8); font-size: 13px; font-weight: 700; line-height: 1.5; }
.tile { display: block; width: 100%; transition: transform .18s; }
.tile:active, .door:active { transform: scale(.96); }
.tile b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 10px; font-size: 15px; line-height: 1.3; overflow-wrap: anywhere; }
.tile small { font-size: 13px; color: var(--dim); }

/* Asosiy: proyektor ekrani va kino lentasi */
.stage { margin: -22px calc(-1 * var(--pad)) 0; }
.beam { position: relative; z-index: 1; display: block; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: var(--mid); border-radius: 0 0 50% 50% / 0 0 11% 11%; }
.beam .lay { position: absolute; inset: 0; animation: in .2s both; }
.beam img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.beam .soft { inset: -8%; width: 116%; height: 116%; filter: blur(22px) brightness(.72); }
.beam .mini { inset: 8% auto auto 50%; width: auto; height: 78%; aspect-ratio: 2 / 3; transform: translateX(-50%); border-radius: 10px; }
@keyframes in { from { opacity: 0; } }
.glow { position: relative; padding: 14px var(--pad) 0; text-align: center; margin-top: -12%; padding-top: calc(12% + 16px); }
.glow > :not(.wash) { position: relative; }
.wash { position: absolute; inset: 0; background: linear-gradient(var(--mid), transparent); animation: in .45s both; }
.say { display: block; width: 100%; text-align: center; }
.say strong { display: grid; align-content: end; min-height: 2.3em; font: 700 25px/1.15 var(--title); letter-spacing: -.02em; text-wrap: balance; overflow-wrap: anywhere; }
.say strong span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.say small { display: block; margin-top: 4px; font-size: 15px; color: var(--dim); }
.swap { display: flex; justify-content: center; gap: 6px; margin: 14px auto 0; }
.swap button { min-height: 44px; padding: 0 16px; border-radius: 22px; font-size: 15px; font-weight: 650; color: var(--dim); }
.swap button[aria-pressed=true] { background: var(--veil); color: #fff; }
.reel { display: flex; align-items: center; height: 236px; padding: 0 calc(50% - 66px); overflow: auto hidden; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: none; }
.reel::-webkit-scrollbar { display: none; }
/* Burilish ichki qatlamda: .slot oʻzi qimirlamaydi, aks holda surish paytida toʻxtash nuqtalari ham siljib, lenta silkinadi */
.slot { flex: 0 0 132px; scroll-snap-align: center; }
.slot > span { position: relative; display: block; will-change: transform; }
@keyframes bend { from { transform: perspective(700px) translateX(-6px) rotateY(-32deg) scale(.82); } 50% { transform: perspective(700px) scale(1.06); } to { transform: perspective(700px) translateX(6px) rotateY(32deg) scale(.82); } }
/* Yangi telefonlarda burilishni brauzerning oʻzi surishga bogʻlaydi, skript qatnashmaydi. Eskilarida stage() → bend() */
@supports (animation-timeline: view()) { .slot > span { animation: bend linear both; animation-timeline: view(inline); animation-range: cover calc(50% - 132px) cover calc(50% + 132px); } }
.slot .poster { box-shadow: 0 14px 30px rgba(0, 0, 0, .35); }
.slot .rank { position: absolute; left: -12px; bottom: -14px; font: 700 66px/1 var(--title); letter-spacing: -.06em; color: var(--hi); -webkit-text-stroke: 8px var(--bg); paint-order: stroke fill; }

.cont { display: flex; align-items: center; gap: 14px; width: 100%; margin-top: 16px; padding: 10px 18px 10px 10px; border-radius: 24px; background: var(--veil); }
.cont .poster { flex: 0 0 52px; border-radius: 15px; }
.cont > span { flex: 1; }
.cont b, .cont small { display: block; }
.cont b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cont small { font-size: 14px; color: var(--dim); }
.ball { display: grid; place-items: center; flex: none; width: 44px; height: 44px; border-radius: 50%; background: var(--hi); color: var(--ink); }
.ball svg { fill: currentColor; stroke: none; }

/* Boʻlimlar: ichidan posterlar chiqib turgan eshiklar */
.doors { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.door { position: relative; display: flex; flex-direction: column; height: 176px; padding: 16px; border-radius: 26px; overflow: hidden; background: var(--c); color: var(--ink); transition: transform .18s; }
.door b { display: block; font: 700 17px/1.2 var(--title); letter-spacing: -.03em; }
.door small { font-size: 14px; font-weight: 600; }
.door .poster { position: absolute; width: 78px; border-radius: 12px; top: 84px; left: 50%; margin-left: -39px; box-shadow: 0 4px 14px rgba(0, 0, 0, .3); }
.door .poster:nth-of-type(1) { transform: translateX(-42px) rotate(-11deg); top: 98px; }
.door .poster:nth-of-type(2) { transform: translateX(42px) rotate(11deg); top: 98px; }
.door .poster i { font-size: 0; }
.door .tv { position: absolute; right: 14px; bottom: -12px; width: 92px; }
@media (max-width: 350px) { .swap { gap: 2px; } .swap button { padding: 0 12px; font-size: 14px; } .door b { font-size: 15px; } .say strong { font-size: 22px; } }

/* Oxirgi koʻrilganlar: kino tasmasi */
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin: 34px 0 10px; }
.view .head h3 { margin: 0 0 8px; }
.head button { flex: none; min-height: 44px; padding: 0 4px; font-size: 15px; font-weight: 700; color: var(--hi); }
.strip { display: flex; gap: 8px; margin: 0 calc(-1 * var(--pad)); padding: 22px var(--pad); overflow-x: auto; scrollbar-width: none; background-color: #0a1020; background-image: radial-gradient(circle 4px, var(--bg) 96%, transparent), radial-gradient(circle 4px, var(--bg) 96%, transparent); background-size: 20px 22px; background-repeat: repeat-x; background-position: 0 0, 0 100%; }
.strip::-webkit-scrollbar { display: none; }
.strip button { flex: 0 0 92px; }
.strip .poster { border-radius: 10px; }

/* Tasodif */
.luck { display: flex; align-items: center; gap: 16px; width: 100%; margin-top: 32px; padding: 20px; border-radius: 28px; background: var(--hi); color: var(--ink); }
.luck .tv { flex: 0 0 72px; }
.luck b { display: block; font: 700 18px/1.2 var(--title); letter-spacing: -.03em; }
.luck small { display: block; margin-top: 4px; font-size: 15px; }

/* CineGo televizori */
.tv { position: relative; display: flow-root; }
.tv::before, .tv::after { content: ""; position: absolute; top: 0; left: 50%; width: 7%; aspect-ratio: 1 / 5; border-radius: 9px; background: var(--tv, #2f8cf0); transform-origin: bottom; }
.tv::before { transform: translateX(-50%) rotate(-36deg); }
.tv::after { transform: translateX(-50%) rotate(36deg); }
.tv .box { position: relative; z-index: 1; display: block; margin-top: 22%; aspect-ratio: 8 / 7; border: solid var(--tv, #2f8cf0); border-width: clamp(6px, 1.9vw, 9px); border-radius: 26%; background: #0a1226; }
.tv .eye { position: absolute; top: 30%; left: 28%; width: 11%; height: 24%; border-radius: 3px; background: #fff; transition: transform .25s, height .25s; animation: wink 5s infinite; }
.tv .eye + .eye { left: 61%; }
.tv .lip { position: absolute; top: 68%; left: 41%; width: 18%; height: 8%; border-radius: 3px; background: #fff; transition: .25s; }
.tv.joy .lip { height: 16%; border-radius: 0 0 50% 50%; }
.tv.sad .lip { border-radius: 50% 50% 0 0; width: 26%; left: 37%; height: 7%; }
.tv.sad .eye { height: 13%; transform: translateY(70%); }
@keyframes wink { 0%, 95%, 100% { scale: 1 1; } 97.5% { scale: 1 .1; } }

/* Katalog devori */
.types { display: flex; gap: 22px; margin: 0 calc(-1 * var(--pad)) 10px; padding: 4px var(--pad) 10px; overflow-x: auto; scrollbar-width: none; }
.types button { flex: none; min-height: 48px; font: 700 27px/1.2 var(--title); letter-spacing: -.04em; color: rgba(255, 255, 255, .5); }
.types button[aria-pressed=true] { color: #fff; }
.chips { display: flex; gap: 8px; margin: 0 calc(-1 * var(--pad)) 22px; padding: 3px var(--pad); overflow-x: auto; scrollbar-width: none; }
.types::-webkit-scrollbar, .chips::-webkit-scrollbar { display: none; }
.chip { flex: none; min-height: 44px; padding: 0 17px; border-radius: 22px; background: var(--veil); font-size: 15px; font-weight: 600; }
.chip[aria-pressed=true] { background: var(--hi); color: var(--ink); }
.wall { display: grid; grid-template-columns: 1fr 1fr; gap: 22px 14px; align-items: start; padding-bottom: 44px; }
.wall .tile:nth-child(even) { transform: translateY(44px); }
.wall .tile:nth-child(even):active { transform: translateY(44px) scale(.96); }
@media (min-width: 620px) { .wall { grid-template-columns: repeat(4, 1fr); } }

/* Qidiruv: televizor ekranida yoziladi */
.ask { max-width: 430px; margin: 0 auto 26px; }
.ask .box { margin-top: 62px; aspect-ratio: auto; height: 216px; border-width: 14px; border-radius: 52px; }
.ask::before, .ask::after { width: 13px; height: 84px; aspect-ratio: auto; top: -2px; }
.ask .eye { top: 34px; width: 26px; height: 42px; left: calc(50% - 62px); border-radius: 7px; }
.ask .eye + .eye { left: calc(50% + 36px); }
.ask .lip { top: 92px; left: calc(50% - 20px); width: 40px; height: 11px; border-radius: 5px; }
.ask.joy .lip { height: 20px; }
.ask.sad .lip { left: calc(50% - 26px); width: 52px; height: 12px; }
.ask.sad .eye { height: 22px; transform: translateY(14px); }
.ask input { position: absolute; left: 12px; right: 12px; bottom: 12px; width: calc(100% - 24px); height: 54px; padding: 0 16px; border: 0; border-radius: 24px; background: #fff; color: var(--ink); font-size: 17px; font-weight: 600; text-align: center; }
.ask input::placeholder { color: #566079; font-weight: 500; }

/* Saqlanganlar: javon */
.shelf { display: grid; align-items: start; grid-template-columns: repeat(3, 1fr); gap: 26px 0; margin: 0 calc(-1 * var(--pad)); padding: 0 calc(var(--pad) - 6px); }
.shelf .tile { padding: 0; }
.shelf .poster { width: auto; margin: 0 7px; border-radius: 12px 12px 4px 4px; }
.shelf .poster + b { margin: 0; padding: 12px 8px 0; border-top: 9px solid var(--hi); font-size: 14px; }
.shelf small { padding: 0 8px; }
@media (min-width: 620px) { .shelf { grid-template-columns: repeat(5, 1fr); } }

/* Qoʻshimcha: kino chiptasi */
.pass { position: relative; border-radius: 28px; background: var(--hi); color: var(--ink); overflow: hidden; }
.pass .who { padding: 22px 22px 20px; }
.pass .who b { display: block; font: 700 25px/1.15 var(--title); letter-spacing: -.03em; overflow-wrap: anywhere; }
.pass .who span { display: block; margin-top: 6px; font-size: 15px; }
.pass .tear { height: 0; border-top: 3px dashed var(--bg); margin: 0 22px; }
.pass .tear::before, .pass .tear::after { content: ""; position: absolute; width: 30px; height: 30px; margin-top: -17px; border-radius: 50%; background: var(--bg); }
.pass .tear::before { left: -15px; }
.pass .tear::after { right: -15px; }
.nums { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 12px; padding: 20px 22px 24px; }
.nums b { display: block; font: 700 30px/1.1 var(--title); letter-spacing: -.04em; }
.nums span { font-size: 15px; }
.menu { margin-top: 18px; }
.menu button { display: flex; align-items: center; gap: 16px; width: 100%; min-height: 68px; padding: 10px 6px; font-size: 17px; font-weight: 650; }
.menu button + button { border-top: 1px solid var(--veil); }
.menu .ic { color: var(--hi); }
.menu span { flex: 1; }
.menu small { display: block; font-size: 14px; font-weight: 400; color: var(--dim); }
.menu u { flex: none; width: 54px; height: 32px; border-radius: 16px; background: var(--veil); transition: background .2s; }
.menu u::after { content: ""; display: block; width: 24px; height: 24px; margin: 4px; border-radius: 50%; background: #fff; transition: transform .2s; }
.menu [aria-checked=true] u { background: var(--hi); }
.menu [aria-checked=true] u::after { transform: translateX(22px); background: var(--ink); }

/* Tugmalar va xabarlar */
.btn { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; min-height: 56px; padding: 12px 20px; border-radius: 28px; background: var(--hi); color: var(--ink); font-size: 17px; font-weight: 750; text-align: center; }
.btn.alt { background: var(--veil); color: #fff; }
.btn:disabled { opacity: .6; }
.lost { margin-top: 32px; padding: 24px 20px; border-radius: 28px; background: var(--veil); text-align: center; }
.lost b { display: block; margin-bottom: 16px; font: 700 18px/1.25 var(--title); letter-spacing: -.03em; overflow-wrap: anywhere; text-wrap: balance; }
.lost p { color: var(--dim); overflow-wrap: anywhere; }
.note { padding: 36px 8px; text-align: center; color: var(--dim); }
.note .tv { width: 116px; margin: 0 auto 22px; }
.note b { display: block; margin-bottom: 8px; color: #fff; font: 700 21px/1.2 var(--title); letter-spacing: -.03em; }
.note .btn { width: auto; margin: 22px auto 0; }
.gate { display: grid; gap: 10px; }
.gate > button:not(.btn) { padding: 14px 20px; border-radius: 24px; background: var(--veil); }
.gate b, .gate span { display: block; }
.gate span { font-size: 14px; color: var(--dim); }
.wait { height: 46vh; display: grid; place-items: center; }
.wait .tv { width: 92px; animation: hop .7s ease-in-out infinite alternate; }
@keyframes hop { to { transform: translateY(-14px) rotate(4deg); } }

/* Pastki menyu */
.tabs { position: fixed; z-index: 2; left: 8px; right: 8px; bottom: calc(10px + var(--bottom)); display: flex; max-width: 480px; margin: 0 auto; padding: 6px; border-radius: 34px; background: #0a1020; box-shadow: 0 10px 30px rgba(0, 0, 0, .4); }
.tabs button { position: relative; z-index: 1; flex: 1; height: 56px; display: grid; justify-items: center; align-content: center; gap: 2px; font-size: 11px; font-weight: 600; letter-spacing: -.01em; color: rgba(255, 255, 255, .78); transition: color .25s; }
.tabs button[aria-current=page] { color: var(--ink); }
.tabs .ic { width: 23px; height: 23px; }
.tabs u { position: absolute; top: 6px; left: 6px; width: calc((100% - 12px) / 5); height: 56px; border-radius: 28px; background: var(--hi); transition: transform .38s cubic-bezier(.3, 1.35, .5, 1), background-color .45s; }
@media (max-width: 350px) { .tabs button { font-size: 9.5px; } }

/* Kino sahifasi */
.sheet { position: fixed; z-index: 3; inset: 0; overflow-y: auto; overscroll-behavior: contain; background: var(--bg); transition: background-color .45s; }
.hero { position: relative; max-width: 760px; margin: 0 auto; }
.hero .poster { border-radius: 0 0 44px 44px; aspect-ratio: 4 / 5; max-height: 68vh; }
.hero .poster img { object-position: 50% 22%; }
.hero .hot { top: auto; bottom: 16px; left: 18px; font-size: 14px; padding: 4px 13px 4px 9px; border-radius: 16px; }
.hero .imdb { right: 18px; bottom: 16px; font-size: 16px; padding: 4px 13px; border-radius: 16px; }
.body { max-width: 760px; margin: 0 auto; padding: 22px var(--pad) calc(40px + var(--bottom)); }
.body h1 { font-size: clamp(25px, 7.6vw, 38px); }
.body h1 + p { margin-top: 8px; color: var(--dim); }
.acts { display: flex; gap: 10px; margin-top: 20px; }
.acts .round { flex: none; width: 56px; height: 56px; border-radius: 28px; display: grid; place-items: center; background: var(--veil); }
.acts .round[aria-pressed=true] { background: #fff; color: var(--ink); }
.acts .round[aria-pressed=true] svg { fill: currentColor; }
.body .descr { margin-top: 24px; max-width: 62ch; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 8px 20px; margin: 24px 0 0; }
.facts dt { color: var(--dim); }
.facts dd { margin: 0; overflow-wrap: anywhere; }
.body h2 { font-size: 21px; margin: 34px 0 14px; }
.eps { display: grid; grid-template-columns: repeat(auto-fill, minmax(58px, 1fr)); gap: 9px; }
.eps button { height: 58px; border-radius: 19px; background: var(--veil); text-align: center; font: 700 17px/1 var(--title); }
.eps .now { background: var(--hi); color: var(--ink); }
.x { position: sticky; z-index: 2; top: 0; height: 0; display: flex; }
.x button { display: grid; place-items: center; flex: none; width: 48px; height: 48px; margin: 12px; border-radius: 24px; background: #0a1020; }
.page { max-width: 760px; margin: 0 auto; padding: 30px var(--pad) calc(40px + var(--bottom)); }
.page h1 { font-size: 27px; margin-bottom: 18px; }
.page p { max-width: 62ch; white-space: pre-line; overflow-wrap: anywhere; }
.page .copy { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 62px; margin-top: 16px; padding: 10px 20px; border-radius: 24px; background: var(--veil); }
.page .copy b { flex: 1; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page .copy span { color: var(--hi); font-size: 15px; font-weight: 700; }
.page .btn { margin-top: 14px; }

/* Baholash */
.vote { display: flex; align-items: center; gap: 18px; margin-top: 30px; padding: 18px; border-radius: 28px; background: var(--veil); }
.vote > .tv { --tv: var(--hi); flex: 0 0 66px; }
.vote > div { flex: 1; }
.vote b { display: block; font-size: 17px; }
.vote small { font-size: 14px; color: var(--dim); }
.stars { display: flex; margin: 2px 0 2px -7px; }
.stars button { display: grid; place-items: center; flex: 0 1 44px; height: 46px; color: var(--hi); }
.stars .ic { width: 30px; height: 30px; stroke-width: 1.7; }
.stars .on .ic { fill: currentColor; }

/* Tasodifiy tanlov */
.spin { min-height: 100%; display: flex; flex-direction: column; justify-content: center; max-width: 480px; margin: 0 auto; padding: 24px var(--pad) calc(28px + var(--bottom)); text-align: center; }
.spin .tv { --tv: var(--hi); width: min(62vw, 31vh, 250px); margin: 0 auto 22px; }
.spin .box { aspect-ratio: 2 / 3; border-width: 13px; border-radius: 42px; overflow: hidden; }
.spin .film { position: absolute; inset: 0; }
.spin .film .poster { height: 100%; aspect-ratio: auto; border-radius: 0; }
.spin strong { display: grid; align-content: center; min-height: 2.4em; font: 700 24px/1.2 var(--title); letter-spacing: -.03em; overflow-wrap: anywhere; text-wrap: balance; }
.spin small { display: block; min-height: 1.5em; margin: 4px 0 20px; font-size: 15px; color: var(--dim); }
.spin .chips { justify-content: safe center; }
.spin .acts { margin-top: 0; }

.toast { position: fixed; z-index: 4; left: 18px; right: 18px; bottom: calc(98px + var(--bottom)); max-width: 420px; margin: 0 auto; padding: 15px 20px; border-radius: 26px; background: #fff; color: var(--ink); font-weight: 650; text-align: center; animation: in .25s; }
::view-transition-group(hero) { animation-duration: .38s; animation-timing-function: cubic-bezier(.2, .9, .3, 1); }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after, ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<main class="view" id="view"></main>
<nav class="tabs" id="tabs" aria-label="Menyu" hidden></nav>
<section class="sheet" id="sheet" role="dialog" aria-modal="true" hidden></section>
<div class="toast" id="toast" role="status" hidden></div>
<script>
(function () {
  'use strict';
  var tg = window.Telegram && window.Telegram.WebApp;
  var initData = tg ? tg.initData : '';
  var root = document.documentElement, view = document.getElementById('view'), tabs = document.getElementById('tabs');
  var sheet = document.getElementById('sheet'), toastBox = document.getElementById('toast');
  var hasBack = !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1'));
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sections = [], cat = { type: '', genre: '' }, current = '', run = 0, opened = 0;

  // Element yasash: h('div', { class: 'x', onclick: f }, bola, 'matn')
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, kid) {
    if (Array.isArray(kid)) kid.forEach(function (x) { add(el, x); });
    else if (kid != null && kid !== false && kid !== '') el.append(kid);
  }
  function put(el) {
    var kids = [].slice.call(arguments, 1);
    el.textContent = '';
    add(el, kids);
  }
  var ICON = {
    play: 'M7 4.5v15l12.5-7.5Z', save: 'M6 4h12v16l-6-4.5L6 20Z', back: 'M15 5l-7 7 7 7', gift: 'M12 20s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.400 12 20 12 20Z',
    people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.300M18 14.500c2.200.8 3.500 2.700 3.500 5.500',
    share: 'M12 15V4M7.5 8 12 3.500 16.500 8M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7.500V12l3 2.500', star: 'M12 3.200l2.700 5.600 6.100.800-4.500 4.200 1.100 6.100L12 16.900l-5.400 3 1.100-6.100-4.500-4.200 6.100-.800Z',
    bell: 'M6 16V10.500a6 6 0 0 1 12 0V16l2 2H4ZM10 21h4', help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.500 9.500A2.500 2.500 0 1 1 12 12.200V13.500M12 16.800v.1'
  };
  function icon(d) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ic');
    p.setAttribute('d', d); s.append(p);
    return s;
  }
  // CineGo televizori: mood — joy, sad yoki boʻsh
  function robot(mood) { return h('span', { class: 'tv ' + (mood || ''), 'aria-hidden': 'true' }, h('span', { class: 'box' }, h('span', { class: 'eye' }), h('span', { class: 'eye' }), h('span', { class: 'lip' }))); }

  // ---------- Rang: ilova ochilgan kino posterining rangiga kiradi ----------
  var tints = {}, BLUE = [212, 72], HUES = { kino: [8, 72], serial: [212, 72], mult: [42, 80], anime: [332, 66] };
  function hex(hue, s, l) {
    s /= 100; l /= 100;
    return '#' + [0, 8, 4].map(function (n) {
      var k = (n + hue / 30) % 12, c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return ('0' + Math.round(c * 255).toString(16)).slice(-2);
    }).join('');
  }
  function paint(el, c) {
    var bg = dye(el, c);
    if (hasBack) try { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); } catch (_) { /* eski Telegram */ }
  }
  function dye(el, c) {
    // Sariq rang toʻqlashganda loyqalanadi: foni qizgʻishroq olinadi
    var deep = c[0] > 25 && c[0] < 80 ? c[0] - Math.min(30, c[0] - 8) : c[0], bg = hex(deep, c[1] * .82, 17);
    el.style.setProperty('--bg', bg);
    el.style.setProperty('--mid', hex(deep, c[1] * .9, 37));
    el.style.setProperty('--hi', hex(c[0], Math.min(96, c[1] * 1.25), 77));
    return bg;
  }
  // Posterdagi eng koʻp va eng toʻyingan rang. Oq-qora rasmda CineGo koʻki
  function tint(src, done) {
    if (!src) return done(BLUE);
    if (tints[src]) return done(tints[src]);
    var img = new Image();
    img.onload = function () {
      var out = BLUE;
      try {
        var c = document.createElement('canvas'), N = 24, sum = [], best = 0; c.width = c.height = N;
        var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, N, N);
        var d = x.getImageData(0, 0, N, N).data;
        for (var b = 0; b < 24; b++) sum.push([0, 0, 0]);
        for (var i = 0; i < d.length; i += 4) {
          var r = d[i] / 255, g = d[i + 1] / 255, u = d[i + 2] / 255, hi = Math.max(r, g, u), lo = Math.min(r, g, u), df = hi - lo;
          if (df < .08) continue;
          var hue = 60 * (hi === r ? (g - u) / df + 6 : hi === g ? (u - r) / df + 2 : (r - g) / df + 4) % 360, w = df * Math.sqrt(hi), k = sum[Math.floor(hue / 15) % 24];
          k[0] += w; k[1] += w * hue; k[2] += w * df / (1 - Math.abs(hi + lo - 1) || 1);
        }
        sum.forEach(function (k, n) { if (k[0] > sum[best][0]) best = n; });
        if (sum[best][0] > 6) out = [Math.round(sum[best][1] / sum[best][0]), Math.max(38, Math.min(76, Math.round(100 * sum[best][2] / sum[best][0])))];
      } catch (_) { out = BLUE; }
      tints[src] = out; done(out);
    };
    img.onerror = function () { done(BLUE); };
    img.src = src;
  }

  function call(path, body) {
    var opt = { headers: { 'x-init-data': initData } };
    if (body) { opt.method = 'POST'; opt.body = JSON.stringify(body); opt.headers['content-type'] = 'application/json'; }
    return fetch('/app/api/' + path, opt).then(function (r) {
      return r.json().then(function (d) {
        if (r.ok) return d;
        var e = new Error(d.error || 'Xatolik yuz berdi.'); e.code = d.code; e.links = d.links; e.known = true; throw e;
      });
    }).catch(function (e) { if (!e.known) e = new Error('Internet bilan aloqa yoʻq. Qayta urinib koʻring.'); throw e; });
  }
  var toastTimer;
  function toast(text) {
    toastBox.textContent = text; toastBox.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastBox.hidden = true; }, 3500);
  }
  function note(title, text, button, act, mood) {
    return h('div', { class: 'note' }, robot(mood), h('b', {}, title), text, button && h('button', { class: 'btn', onclick: act }, button));
  }
  var STOP = { auth: 'Botdan oching', closed: 'Tez orada ochilamiz', ban: 'Kirish cheklangan', gate: 'Avval obuna boʻling' };
  var DO = { channel: 'Kanalga obuna boʻling', group: 'Guruhga qoʻshiling', bot: 'Botga kirib, Start bosing', link: 'Havolani oching' };
  // Majburiy obuna: roʻyxat va qayta tekshirish
  function gate(links) {
    var check = h('button', { class: 'btn', onclick: function () {
      check.disabled = true;
      call('home?check=1').then(function () { go(current || 'home'); }).catch(function (e) {
        if (e.code === 'gate') toast('Hali hammasi bajarilmadi');
        fail(view, e, function () { go(current || 'home'); });
      });
    } }, 'Tekshirish');
    return h('div', { class: 'gate' }, links.map(function (l) {
      return h('button', { onclick: function () {
        visit(l.url);
      } }, h('b', {}, l.title), h('span', {}, DO[l.kind] || DO.link));
    }), check);
  }
  function fail(box, e, again) {
    if (STOP[e.code]) {
      run++; opened++; tabs.hidden = true; sheet.hidden = true; document.body.style.overflow = ''; if (hasBack) tg.BackButton.hide();
      window.scrollTo(0, 0);
      put(view, note(STOP[e.code], e.message), e.code === 'gate' && gate(e.links));
    } else put(box, note('Ochilmadi', e.message, 'Qayta urinish', again, 'sad'));
  }

  // Amal bajarilmadi: qisqa xabar, kirish yopilgan boʻlsa esa toʻliq ekran
  function oops(e) { if (STOP[e.code]) fail(view, e); else toast(e.message); }

  function pic(src, cls) {
    var img = h('img', { src: src, alt: '', loading: 'lazy', decoding: 'async', class: cls });
    img.addEventListener('error', function () { img.remove(); });
    return img;
  }
  function hot(t) { return t.hot && h('span', { class: 'hot' }, '🔥 Trendda'); }
  function imdb(t) { return t.imdb && h('span', { class: 'imdb', 'aria-label': 'IMDb ' + t.imdb }, '★ ' + t.imdb); }
  function about(t) { return [t.type, t.year].filter(Boolean).join(', '); }
  var known = {}; // koʻrilgan kartochkalar: tasodifiy tanlov lentasi va boʻlim eshiklari shulardan, yangi rasm yuklanmaydi
  function poster(t, bare) {
    if (t.img) known[t.id] = t;
    return h('span', { class: 'poster' }, h('i', {}, t.name), t.img && pic(t.img), !bare && hot(t), !bare && imdb(t));
  }
  // back: kino sahifasi yopilganda qaytiladigan roʻyxat (boʻlmasa pastdagi sahifa)
  function tile(t, back) {
    var p = poster(t);
    return h('button', { class: 'tile', onclick: function () { open(t, p); backTo = typeof back === 'function' ? back : null; } }, p, h('b', {}, t.name), h('small', {}, about(t)));
  }
  function plain(t) { return tile(t); }
  function luck(type) {
    return h('button', { class: 'luck', onclick: function () { spin(type); } }, robot('joy'), h('span', {}, h('b', {}, 'Nima koʻrishni bilmayapsizmi?'), h('small', {}, LOST[type] || 'Tasodifiy tanlab beraman')));
  }

  // ---------- Asosiy: yuqorida ekran, pastida posterlar lentasi ----------
  function stage(decks) {
    var names = Object.keys(decks).filter(function (k) { return decks[k].length; });
    if (!names.length) return null;
    var deck = names[0], line = [], now = -1, rest = 0, timer, wait, raf = 0, shown = null, wides = {}, spans = [], SLOT = 132;
    var auto = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: view()'));
    var beam = h('button', { class: 'beam', onclick: function () { pick(); } }), say = h('button', { class: 'say', onclick: function () { pick(); } });
    var reel = h('div', { class: 'reel' }), swap = names.length > 1 && h('div', { class: 'swap' });
    var glow = h('div', { class: 'glow' }, say, swap);
    function pick() { var t = line[now]; if (t) open(t, reel.children[now].querySelector('.poster')); }
    function title(t) {
      beam.setAttribute('aria-label', t.name + ' sahifasini ochish');
      put(say, h('strong', {}, h('span', {}, t.name)), h('small', {}, [about(t), t.imdb && '★ ' + t.imdb].filter(Boolean).join('  ·  ')));
    }
    // Ekran ostidagi yogʻdu: yangisi eskisining ustida asta koʻrinadi
    function wash(c) {
      var w = h('span', { class: 'wash', 'aria-hidden': 'true' }); dye(w, c);
      glow.insertBefore(w, say);
      setTimeout(function () { while (glow.firstChild !== w && glow.firstChild.className === 'wash' && w.parentNode) glow.firstChild.remove(); }, 500);
    }
    // Keng rasm oldindan yuklab, ochib qoʻyiladi (state: 0 kutilmoqda, 1 tayyor, 2 yoʻq yoki aslida tik)
    function ready(t) {
      if (!t || !t.wide) return null;
      if (wides[t.wide]) return wides[t.wide];
      var w = wides[t.wide] = { img: pic(t.wide), state: 0, then: null };
      function end(n) { w.state = n; if (w.then) w.then(); }
      w.img.loading = 'eager'; w.img.decoding = 'sync';
      w.img.addEventListener('load', function () {
        if (w.img.naturalWidth <= w.img.naturalHeight) return end(2);
        if (w.img.decode) w.img.decode().then(function () { end(1); }, function () { end(1); }); else end(1);
      });
      w.img.addEventListener('error', function () { end(2); });
      return w;
    }
    function near(i) { [i, i + 1, i - 1].forEach(function (k) { var t = line[k]; if (t) { ready(t); tint(t.img, function () { /* rangi ham tayyor tursin */ }); } }); }
    // Lentada navbatdagi poster oʻrtaga yaqinlashishi bilan ekran ham almashadi. Keng rasm hali kelmagan boʻlsa, posteri koʻrinib turadi
    function show(t) {
      if (shown === t) return;
      shown = t;
      var w = ready(t);
      function up(kids) {
        var lay = h('span', { class: 'lay' }, kids);
        beam.append(lay);
        setTimeout(function () { while (beam.children.length > 1 && beam.firstChild !== lay) beam.firstChild.remove(); }, 260);
      }
      function draw() {
        if (shown !== t) return;
        up(w && w.state === 1 ? w.img : w && w.state === 0 ? t.img && pic(t.img) : [t.img && pic(t.img, 'soft'), t.img && pic(t.img, 'mini')]);
      }
      draw();
      if (w && w.state === 0) w.then = draw;
      tint(t.img, function (c) { if (beam.isConnected && shown === t && sheet.hidden) { paint(root, c); wash(c); } });
    }
    // Lenta: oʻrtadagi poster katta, chetdagilari burilib uzoqlashadi. Oʻlchamlar oldindan olinadi, surishda sahifa qayta hisoblanmaydi
    function bend() {
      raf = 0;
      var at = reel.scrollLeft / SLOT, best = Math.max(0, Math.min(line.length - 1, Math.round(at)));
      if (!auto && !calm) spans.forEach(function (s, i) {
        var d = Math.max(-1, Math.min(1, i - at));
        if (s.d === d) return;
        s.d = d;
        s.el.style.transform = 'perspective(700px) translateX(' + (-d * 6).toFixed(2) + 'px) rotateY(' + (-d * 32).toFixed(2) + 'deg) scale(' + (1.06 - Math.abs(d) * .24).toFixed(4) + ')';
      });
      if (best !== now) {
        var step = best - now;
        now = best;
        if (line[now]) { title(line[now]); show(line[now]); if (Math.abs(step) === 1) ready(line[now + step]); }
      }
      clearTimeout(wait);
      wait = setTimeout(function () { near(now); }, 140);
    }
    function fill(name) {
      deck = name; now = -1;
      if (swap) put(swap, names.map(function (n) { return h('button', { 'aria-pressed': String(n === name), onclick: function () { rest = Date.now() + 9000; fill(n); } }, n); }));
      // Oxirgisi birinchining chap yoniga qoʻyiladi: lenta ikki tomondan ham toʻla koʻrinadi
      var all = decks[name], n = all.length; line = n > 2 ? [all[n - 1]].concat(all.slice(0, -1)) : all;
      put(reel, line.map(function (t, i) {
        var place = all.indexOf(t) + 1;
        return h('button', { class: 'slot', 'aria-label': (name === 'Hafta topi' ? place + '-oʻrin: ' : '') + t.name, onclick: function () {
          if (i === now) pick(); else slide(i);
        } }, h('span', {}, poster(t, true), name === 'Hafta topi' && h('span', { class: 'rank', 'aria-hidden': 'true' }, String(place))));
      }));
      spans = [].map.call(reel.children, function (s) { return { el: s.firstChild, d: null }; });
      [].forEach.call(reel.querySelectorAll('img'), function (m) { m.loading = 'eager'; }); // surilayotganda rasm kutib qolinmasin
      if (reel.isConnected) start();
    }
    function start() { reel.scrollLeft = line.length > 2 ? SLOT : 0; bend(); }
    function slide(i) { reel.scrollTo({ left: i * SLOT, behavior: calm ? 'auto' : 'smooth' }); }
    reel.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(bend); }, { passive: true });
    ['pointerdown', 'touchstart', 'wheel', 'focusin'].forEach(function (e) { reel.addEventListener(e, function () { rest = Date.now() + 9000; }, { passive: true }); });
    fill(deck);
    if (!calm) timer = setInterval(function () {
      if (!reel.isConnected) return clearInterval(timer);
      if (document.hidden || !sheet.hidden || Date.now() < rest || window.scrollY > 260 || line.length < 2) return;
      slide((now + 1) % line.length);
    }, 5200);
    requestAnimationFrame(start);
    return h('section', { class: 'stage', 'aria-label': 'Yangi va mashhur' }, beam, glow, reel);
  }
  function resume(t) {
    if (!t) return null;
    var p = poster(t, true);
    return h('button', { class: 'cont', onclick: function () { open(t, p); } }, p, h('span', {}, h('small', {}, 'Davom ettirish'), h('b', {}, t.name), h('small', {}, t.season + '-fasl, ' + t.number + '-qism')), h('span', { class: 'ball', style: 'flex:none' }, icon(ICON.play)));
  }
  // Oxirgi koʻrilganlar: kino tasmasi
  function past(items) {
    return items.length > 0 && [h('div', { class: 'head' }, h('h3', {}, 'Oxirgi koʻrilganlar'), items.length > 3 && h('button', { onclick: showSeen }, 'Hammasi')),
      h('div', { class: 'strip' }, items.map(function (t) { var p = poster(t, true); return h('button', { 'aria-label': t.name, onclick: function () { open(t, p); } }, p); }))];
  }
  function showSeen() {
    var box = h('div', {}), me;
    page('Oxirgi koʻrilganlar', box);
    me = opened;
    put(box, h('div', { class: 'wait' }, robot()));
    call('seen').then(function (d) {
      if (me !== opened) return;
      put(box, d.items.length ? h('div', { class: 'shelf' }, d.items.map(function (t) { return tile(t, showSeen); })) : note('Hali hech narsa koʻrilmagan', 'Koʻrgan kino va seriallaringiz shu yerda turadi.'));
    }).catch(function (e) { if (me === opened) fail(box, e, showSeen); });
  }
  var ONE = { kino: 'Kino', serial: 'Serial', mult: 'Multfilm', anime: 'Anime' };
  function door(s, pool) {
    var in3 = pool.filter(function (t) { return t.type === ONE[s.key] && t.img; }).slice(0, 3), c = HUES[s.key] || BLUE;
    return h('button', { class: 'door', style: '--c:' + hex(c[0], 88, 74), onclick: function () { cat = { type: s.key, genre: '' }; go('list'); } },
      h('b', {}, s.name), h('small', {}, s.n === null ? 'Tez orada' : s.n + ' ta'), in3.length ? in3.reverse().map(function (t) { return poster(t, true); }) : robot());
  }

  // ---------- Sahifalar ----------
  // Har bir yuklash oʻz raqamini oladi: kechikkan javob yangi sahifani bosib ketmaydi
  function load(box, path, draw, again) {
    var me = ++run;
    put(box, h('div', { class: 'wait', role: 'status', 'aria-label': 'Yuklanmoqda' }, robot()));
    call(path).then(function (d) { if (me === run) draw(d); }).catch(function (e) { if (me === run) fail(box, e, again); });
  }
  function showHome() {
    load(view, 'home', function (d) {
      sections = d.sections;
      var seen = {}, pool = d.fresh.concat(d.top, d.you).filter(function (t) { return !seen[t.id] && (seen[t.id] = true); });
      put(view, stage({ 'Yangi': d.fresh, 'Sizga mos': d.you, 'Hafta topi': d.top }), resume(d.last), luck(''), past(d.seen),
        h('h3', {}, 'Boʻlimlar'), h('div', { class: 'doors' }, d.sections.map(function (s) { return door(s, pool); })));
      window.dispatchEvent(new Event('resize'));
    }, showHome);
  }
  var LOST = { kino: 'Tasodifiy kino', serial: 'Tasodifiy serial', mult: 'Tasodifiy multfilm', anime: 'Tasodifiy anime' }, lastRandom = 0;
  function showList() {
    if (!sections.length) return load(view, 'home', function (d) { sections = d.sections; showList(); }, showList);
    if (!cat.type) cat.type = (sections.filter(function (s) { return s.n; })[0] || sections[0]).key;
    paint(root, HUES[cat.type] || BLUE);
    var box = h('div', {});
    put(view, h('div', { class: 'types', role: 'group', 'aria-label': 'Boʻlim' }, sections.map(function (s) {
      return h('button', { 'aria-pressed': String(s.key === cat.type), onclick: function () { cat = { type: s.key, genre: '' }; showList(); } }, s.name);
    })), box);
    var on = view.querySelector('.types [aria-pressed=true]'); on.parentNode.scrollLeft = on.offsetLeft - 18;
    var url = 'list?type=' + cat.type + '&genre=' + encodeURIComponent(cat.genre);
    load(box, url, function (d) {
      if (d.soon) return put(box, note('Tez orada qoʻshiladi', 'Bu boʻlim ustida ishlayapmiz.'));
      if (!d.total) return put(box, note('Hozircha boʻsh', 'Bu boʻlimga hali media qoʻshilmagan.'));
      var wall = h('div', { class: 'wall' }, d.items.map(plain)), page = 1, me = run;
      var more = h('button', { class: 'btn alt', style: 'margin-top:24px', hidden: !d.more, onclick: function () {
        more.disabled = true;
        call(url + '&page=' + (page + 1)).then(function (x) {
          if (me !== run) return;
          page++; add(wall, x.items.map(plain)); more.hidden = !x.more;
        }).catch(oops).then(function () { more.disabled = false; });
      } }, 'Yana koʻrsatish');
      put(box, d.genres.length > 1 && h('div', { class: 'chips' }, [{ key: '', name: 'Hamma janrlar' }].concat(d.genres).map(function (g) {
        return h('button', { class: 'chip', 'aria-pressed': String(g.key === cat.genre), onclick: function () { cat.genre = g.key; showList(); } }, g.name);
      })), wall, more, luck(cat.type));
      var chip = box.querySelector('.chip[aria-pressed=true]'); if (chip) chip.parentNode.scrollLeft = chip.offsetLeft - 18;
    }, showList);
  }
  var lastQuery = '';
  // Topilmagan nomga soʻrov
  function wish(q, some) {
    var btn = h('button', { class: 'btn', onclick: function () {
      btn.disabled = true;
      call('request', { q: q }).then(function () { put(box, h('b', {}, 'Soʻrovingiz yuborildi ✓'), h('p', { role: 'status' }, '“' + q + '” qoʻshilsa, bot sizga xabar beradi.')); })
        .catch(function (e) { btn.disabled = false; oops(e); });
    } }, 'Soʻrov qoldirish');
    var box = h('div', { class: 'lost' }, h('b', {}, some ? 'Izlaganingiz shular orasida yoʻqmi?' : '“' + q + '” ni qoʻshishimizni xohlaysizmi?'), btn);
    if (!some) box.style.marginTop = '0';
    return box;
  }
  function showSearch() {
    run++;
    paint(root, BLUE);
    var box = h('div', {}), timer;
    var input = h('input', { id: 'find', type: 'search', placeholder: 'Kino nomini yozing', 'aria-label': 'Kino, serial, anime yoki multfilm nomi', enterkeyhint: 'search', autocomplete: 'off', maxlength: '100' });
    var eyes = [h('span', { class: 'eye' }), h('span', { class: 'eye' })];
    var tv = h('div', { class: 'tv ask' }, h('div', { class: 'box' }, eyes, h('span', { class: 'lip' }), input));
    function mood(name) { tv.className = 'tv ask ' + name; if (name) look(0, 0); }
    function look(x, y) { eyes.forEach(function (e) { e.style.transform = x || y ? 'translate(' + x + 'px,' + y + 'px)' : ''; }); }
    // Koʻzlar yozilayotgan harfga qaraydi
    function follow() { mood(''); look(input.value ? Math.min(16, input.value.length * 1.6 - 14) : 0, input.value ? 12 : 0); }
    function find() {
      clearTimeout(timer);
      var q = lastQuery = input.value.trim();
      if (q.length < 2) { run++; return put(box, h('div', { class: 'note', style: 'padding-top:0' }, 'Imlosida xato boʻlsa ham topaman.'), luck('')); }
      load(box, 'search?q=' + encodeURIComponent(q), function (d) {
        mood(d.items.length ? 'joy' : 'sad');
        put(box, d.items.length ? h('div', { class: 'wall' }, d.items.map(plain)) : h('div', { class: 'note', style: 'padding-top:0' }, h('b', {}, 'Topilmadi'), 'Nomini boshqacha yozib koʻring yoki soʻrov qoldiring.'), !d.exact && wish(q, d.items.length > 0));
      }, find);
    }
    input.addEventListener('input', function () { follow(); clearTimeout(timer); timer = setTimeout(function () { if (current === 'search' && input.isConnected) find(); }, 350); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { find(); input.blur(); } });
    input.value = lastQuery;
    put(view, tv, box);
    find();
    if (!lastQuery) input.focus({ preventScroll: true });
  }
  function showFavs() {
    paint(root, BLUE);
    load(view, 'favs', function (d) {
      put(view, h('h2', {}, 'Saqlanganlar'), d.items.length ? h('div', { class: 'shelf' }, d.items.map(plain))
        : note('Javon hali boʻsh', 'Kino sahifasidagi belgi tugmasini bosing, shu yerda turadi.'));
      if (d.items.length) tint(d.items[0].img, function (c) { if (current === 'favs' && sheet.hidden) paint(root, c); });
    }, showFavs);
  }
  // ---------- Qoʻshimcha: kabinet, donat, referal, yordam ----------
  function visit(url) { if (/^https:\/\/t\.me\//i.test(url)) tg.openTelegramLink(url); else tg.openLink(url); }
  function copy(text) {
    function old() { // eski ilovalarda clipboard yoʻq
      var a = h('textarea', { style: 'position:fixed;opacity:0', readonly: true }); a.value = text;
      document.body.append(a); a.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      a.remove(); toast(ok ? 'Nusxalandi' : 'Nusxalab boʻlmadi, qoʻlda belgilab oling');
    }
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Nusxalandi'); }, old); else old();
  }
  function copyRow(shown, text) { return h('button', { class: 'copy', onclick: function () { copy(text); } }, h('b', {}, shown), h('span', {}, 'Nusxalash')); }
  function page(title) {
    var kids = [].slice.call(arguments, 1);
    opened++;
    if (sheet.hidden) from = document.activeElement;
    sheet.setAttribute('aria-label', title);
    paint(sheet, BLUE);
    put(sheet, closer(), h('div', { class: 'page', style: hasBack ? null : 'padding-top:76px' }, h('h1', {}, title), kids));
    sheet.hidden = false; sheet.scrollTop = 0; document.body.style.overflow = 'hidden';
    if (hasBack) tg.BackButton.show();
  }
  // Donat matnidagi karta raqamlari va havolalar bosiladigan boʻladi
  function donate(text) {
    var cards = (text.match(/\b\d{4}(?:[ -]?\d{4}){3}\b/g) || []).filter(function (c, i, a) { return a.indexOf(c) === i; });
    var urls = (text.match(/https:\/\/[^\s<>"]+/g) || []).map(function (u) { return u.replace(/[.,;:!?)]+$/, ''); }).filter(function (u, i, a) { return a.indexOf(u) === i; });
    page('Donat qilish', h('p', {}, text), cards.map(function (c) { var d = c.replace(/\D/g, ''); return copyRow(d.replace(/(\d{4})(?=\d)/g, '$1 '), d); }),
      urls.map(function (u) { return h('button', { class: 'btn', onclick: function () { visit(u); } }, u.replace(/^https:\/\/(www\.)?/, '').split(/[/?#]/)[0] + ' ni ochish'); }));
  }
  function invite(d) {
    page('Doʻstlarni taklif qilish', h('p', {}, 'Bot sizga yoqsa, doʻstlaringizga ham ulashing. Odam qancha koʻpaysa, shuncha koʻp kino va serial qoʻshamiz.\n\nSiz orqali qoʻshilganlar: ' + d.invited + ' kishi'),
      copyRow(d.link.replace('https://', ''), d.link), h('button', { class: 'btn', onclick: function () { visit('https://t.me/share/url?url=' + encodeURIComponent(d.link)); } }, 'Ulashish'));
  }
  function showExtra() {
    paint(root, BLUE);
    load(view, 'extra', function (d) {
      function num(n, text) { return h('div', {}, h('b', {}, String(n)), h('span', {}, text)); }
      function item(name, text, act) { return h('button', { onclick: act }, icon(ICON[name]), h('span', {}, text)); }
      var bell = h('button', { role: 'switch', 'aria-checked': String(!d.mute), onclick: function () {
        bell.disabled = true;
        call('mute', { on: !d.mute }).then(function (r) { d.mute = r.mute; bell.setAttribute('aria-checked', String(!d.mute)); }).catch(oops).then(function () { bell.disabled = false; });
      } }, icon(ICON.bell), h('span', {}, 'Yangi qism xabari', h('small', {}, 'Saqlangan serialga qism qoʻshilsa, bot yozadi')), h('u', {}));
      put(view, h('h2', {}, 'Qoʻshimcha'),
        h('section', { class: 'pass', 'aria-label': 'Kabinet' }, h('div', { class: 'who' }, h('b', {}, d.name || 'Kabinet'), h('span', {}, 'ID: ' + d.id + (d.since ? ', botda ' + d.since + ' dan beri' : ''))), h('div', { class: 'tear' }),
          h('div', { class: 'nums' }, num(d.seen, 'koʻrilgan'), num(d.fav, 'saqlangan'), num(d.rated, 'baholangan'), num(d.invited, 'taklif qilingan'))),
        h('div', { class: 'menu' }, d.donat && item('gift', 'Donat qilish', function () { donate(d.donat); }), item('clock', 'Oxirgi koʻrilganlar', showSeen), item('people', 'Doʻstlarni taklif qilish', function () { invite(d); }),
          bell, item('help', 'Yordam', function () { page('Yordam', h('p', {}, d.help)); })));
    }, showExtra);
  }
  var TABS = [
    ['home', 'Asosiy', showHome, 'M3 11 12 4l9 7v9h-6v-6H9v6H3Z'],
    ['list', 'Katalog', showList, 'M4 4h7v9H4ZM13 8h7v12h-7ZM4 15h7v5H4ZM13 4h7v2h-7Z'],
    ['search', 'Qidiruv', showSearch, 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16.500 16.500l4 4'],
    ['favs', 'Saqlangan', showFavs, ICON.save],
    ['extra', 'Qoʻshimcha', showExtra, 'M4 7h16M4 12h16M4 17h16']
  ];
  var blob = h('u', { 'aria-hidden': 'true' });
  put(tabs, blob, TABS.map(function (t) { return h('button', { onclick: function () { go(t[0]); } }, icon(t[3]), t[1]); }));
  function go(name) {
    toastBox.hidden = true;
    current = name;
    var at = TABS.map(function (t) { return t[0]; }).indexOf(name);
    TABS.forEach(function (t, i) { if (i === at) tabs.children[i + 1].setAttribute('aria-current', 'page'); else tabs.children[i + 1].removeAttribute('aria-current'); });
    blob.style.transform = 'translateX(' + at * 100 + '%)';
    tabs.hidden = false;
    window.scrollTo(0, 0);
    TABS[at][2]();
  }

  // ---------- Kino sahifasi ----------
  var favChanged = false, from = null, backTo = null;
  function closer() { return hasBack ? null : h('div', { class: 'x' }, h('button', { 'aria-label': 'Orqaga', onclick: close }, icon(ICON.back))); }
  function close() {
    if (backTo) { var again = backTo; backTo = null; return again(); }
    opened++; sheet.hidden = true; put(sheet); document.body.style.overflow = '';
    if (hasBack) { tg.BackButton.hide(); try { tg.setHeaderColor(root.style.getPropertyValue('--bg')); } catch (_) { /* eski Telegram */ } }
    if (favChanged && current === 'favs') showFavs();
    favChanged = false;
    if (from && from.isConnected) from.focus({ preventScroll: true });
  }
  function lift() { sheet.hidden = false; sheet.scrollTop = 0; document.body.style.overflow = 'hidden'; if (hasBack) tg.BackButton.show(); }
  // Poster roʻyxatdan sahifa tepasiga oʻsib chiqadi, qolgan maʼlumot yuklanguncha nomi va rasmi koʻrinib turadi
  function open(t, source) {
    backTo = null;
    var me = ++opened, rest = h('div', { class: 'wait', style: 'height:24vh', role: 'status', 'aria-label': 'Yuklanmoqda' }, robot());
    if (sheet.hidden) from = document.activeElement;
    var face = poster(t), body = h('div', { class: 'body' });
    function draw() {
      if (source) source.style.viewTransitionName = '';
      sheet.setAttribute('aria-label', t.name);
      put(body, h('h1', {}, t.name), h('p', {}, about(t)), rest);
      put(sheet, closer(), h('div', { class: 'hero' }, face), body);
      face.style.viewTransitionName = 'hero';
      paint(sheet, tints[t.img] || BLUE);
      lift();
    }
    if (document.startViewTransition && source && !calm) {
      source.style.viewTransitionName = 'hero';
      var vt = document.startViewTransition(draw);
      vt.finished.then(function () { face.style.viewTransitionName = ''; }, function () { face.style.viewTransitionName = ''; });
      vt.ready.catch(function () { /* oʻtish oʻtkazib yuborildi */ });
    } else draw();
    tint(t.img, function (c) { if (me === opened) paint(sheet, c); });
    call('title?id=' + t.id).then(function (full) { if (me === opened) details(full, body); }).catch(function (e) { if (me === opened) fail(rest, e, function () { open(t); }); });
  }
  function watch(btn, body) {
    if (btn.disabled) return;
    var was = btn.lastChild.textContent;
    btn.disabled = true; if (btn.classList.contains('btn')) btn.lastChild.textContent = 'Yuborilmoqda…';
    call('watch', body).then(function () {
      if (tg && tg.HapticFeedback && hasBack) tg.HapticFeedback.notificationOccurred('success');
      toast('Video botga yuborildi');
      setTimeout(function () { if (tg) tg.close(); }, 700);
    }).catch(oops).then(function () { btn.disabled = false; btn.lastChild.textContent = was; });
  }
  function details(t, body) {
    var fav = h('button', { class: 'round', onclick: function () {
      fav.disabled = true;
      call('fav', { id: t.id }).then(function (d) { t.fav = d.on; favChanged = true; paintFav(); toast(t.fav ? 'Saqlandi' : 'Saqlanganlardan olindi'); }).catch(oops).then(function () { fav.disabled = false; });
    } }, icon(ICON.save));
    function paintFav() { fav.setAttribute('aria-label', 'Saqlash'); fav.setAttribute('aria-pressed', String(t.fav)); }
    paintFav();
    var send = h('button', { class: 'round', 'aria-label': 'Doʻstga ulashish', onclick: function () { visit(t.share); } }, icon(ICON.share));
    // Baholash: televizor yuzi bahoga qarab oʻzgaradi
    var vote = h('section', { class: 'vote', 'aria-label': 'Baholash' });
    function paintVote() {
      var busy = false;
      put(vote, robot(t.mine >= 4 ? 'joy' : t.mine && t.mine < 3 ? 'sad' : ''), h('div', {}, h('b', {}, t.mine ? 'Sizning bahoingiz: ' + t.mine : 'Sizga yoqdimi?'),
        h('div', { class: 'stars' }, [1, 2, 3, 4, 5].map(function (n) {
          return h('button', { class: n <= t.mine ? 'on' : null, 'aria-label': n + ' baho', 'aria-pressed': String(n === t.mine), onclick: function () {
            if (busy) return;
            busy = true;
            call('rate', { id: t.id, stars: n }).then(function (d) { t.mine = d.mine; t.rate = d.rate; paintVote(); var b = vote.querySelectorAll('.stars button')[n - 1]; if (b) b.focus({ preventScroll: true }); if (hasBack && tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); })
              .catch(function (e) { busy = false; oops(e); });
          } }, icon(ICON.star));
        })), h('small', {}, t.rate.n ? 'Oʻrtacha ' + t.rate.a.toFixed(1) + ', ' + t.rate.n + ' kishi baholagan' : 'Birinchi boʻlib baholang')));
    }
    paintVote();
    function starter(text, what) { var b = h('button', { class: 'btn', onclick: function () { watch(b, what); } }, icon(ICON.play), h('span', {}, text)); b.firstChild.style.fill = 'currentColor'; return b; }
    var play = null, eps = null, season = t.seasons[0];
    if (!t.multi) play = starter('Koʻrish', { id: t.id });
    else if (season) {
      var at = null;
      t.seasons.forEach(function (s) { s.eps.forEach(function (e) { if (e[0] === t.last) { at = { s: s, e: e }; season = s; } }); });
      var target = at || { s: season, e: season.eps[0] };
      play = starter(at ? target.s.n + '-fasl, ' + target.e[1] + '-qism' : target.e[1] + '-qismni koʻrish', { ep: target.e[0] });
      eps = h('div', {}); paintEps();
    }
    function paintEps() {
      put(eps, h('h2', {}, 'Qismlar'), t.seasons.length > 1 && h('div', { class: 'chips' }, t.seasons.map(function (s) {
        return h('button', { class: 'chip', 'aria-pressed': String(s === season), onclick: function () { season = s; paintEps(); } }, s.n + '-fasl');
      })), h('div', { class: 'eps' }, season.eps.map(function (e) {
        var b = h('button', { class: e[0] === t.last ? 'now' : null, 'aria-label': season.n + '-fasl, ' + e[1] + '-qism', onclick: function () { watch(b, { ep: e[0] }); } }, String(e[1]));
        return b;
      })));
    }
    var facts = [['Davlati', t.country], ['Tarjima', t.lang], ['Sifati', t.quality], ['Janri', t.genres.join(', ')]].filter(function (f) { return f[1]; });
    put(body, h('h1', {}, t.name), h('p', {}, about(t)), h('div', { class: 'acts' }, play, fav, send),
      t.multi && !t.seasons.length && h('p', { class: 'descr' }, 'Qismlari hali yuklanmagan.'),
      eps, vote, t.descr && h('p', { class: 'descr' }, t.descr),
      facts.length > 0 && h('dl', { class: 'facts' }, facts.map(function (f) { return [h('dt', {}, f[0]), h('dd', {}, f[1])]; })));
  }

  // ---------- Tasodifiy tanlov: televizorda posterlar aylanib, bittasida toʻxtaydi ----------
  function spin(type) {
    var live = sections.filter(function (s) { return s.n; }), busy = false, got = null;
    if (sheet.hidden) from = document.activeElement;
    opened++;
    var film = h('div', { class: 'film' }), name = h('strong', { role: 'status' }), info = h('small', {});
    var chips = h('div', { class: 'chips' });
    var look = h('button', { class: 'btn', onclick: function () { if (got) open(got, film.lastChild); } }, 'Ochish');
    var again = h('button', { class: 'btn alt', onclick: roll }, 'Yana');
    function paintChips() {
      put(chips, [{ key: '', name: 'Hammasi' }].concat(live).map(function (s) { return h('button', { class: 'chip', 'aria-pressed': String(s.key === type), onclick: function () { if (busy) return; type = s.key; paintChips(); roll(); } }, s.name); }));
      var on = chips.querySelector('[aria-pressed=true]'); if (on && chips.isConnected) chips.scrollLeft = on.offsetLeft - 18;
    }
    // “Hammasi”: boʻlim oʻzidagi media soniga qarab tanlanadi
    function any() { var sum = live.reduce(function (a, s) { return a + s.n; }, 0), r = Math.random() * sum; for (var i = 0; i < live.length; i++) { r -= live[i].n; if (r < 0) return live[i].key; } return 'kino'; }
    function stop(on) { busy = on; look.disabled = again.disabled = on; }
    function roll() {
      stop(true); name.textContent = 'Tanlayapman…'; info.textContent = '';
      var me = opened;
      call('random?type=' + (type || any()) + '&not=' + lastRandom).then(function (r) { return call('title?id=' + r.id); }).then(function (t) {
        if (me !== opened) return;
        lastRandom = t.id;
        var pool = Object.keys(known).map(function (k) { return known[k]; }).filter(function (x) { return x.id !== t.id; }).sort(function () { return Math.random() - .5; }).slice(0, 11);
        put(film, pool.map(function (x) { return poster(x, true); }), poster(t, true));
        var n = film.children.length - 1;
        function done() {
          if (me !== opened) return;
          got = t; name.textContent = t.name; info.textContent = [about(t), t.imdb && '★ ' + t.imdb].filter(Boolean).join('  ·  '); stop(false);
          tint(t.img, function (c) { if (me === opened) paint(sheet, c); });
          if (hasBack && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('medium');
        }
        film.style.transform = 'translateY(' + -n * 100 + '%)';
        if (calm || !film.animate || !n) return done();
        film.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(' + (-n * 100 - 7) + '%)', offset: .88 }, { transform: 'translateY(' + -n * 100 + '%)' }], { duration: 1700, easing: 'cubic-bezier(.3, .4, .35, 1)' }).onfinish = done;
      }).catch(function (e) { if (me !== opened) return; stop(false); look.disabled = !got; name.textContent = got ? got.name : 'Tanlab boʻlmadi'; oops(e); });
    }
    paintChips();
    sheet.setAttribute('aria-label', 'Tasodifiy tanlov');
    paint(sheet, HUES[type] || BLUE);
    put(sheet, closer(), h('div', { class: 'spin' }, h('div', { class: 'tv' }, h('div', { class: 'box' }, film)), name, info, live.length > 1 && chips, h('div', { class: 'acts' }, look, again)));
    lift(); paintChips();
    if (live.length) roll(); else load1();
    function load1() { call('home').then(function (d) { sections = d.sections; spin(type); }).catch(oops); }
  }

  if (tg) {
    tg.ready(); tg.expand();
    if (hasBack) tg.BackButton.onClick(close);
  }
  paint(root, BLUE);
  window.addEventListener('resize', function () { var r = view.querySelector('.reel'); if (r) r.dispatchEvent(new Event('scroll')); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) close(); });
  if (!initData) fail(view, { code: 'auth', message: 'Mini ilova faqat Telegram ichida, botdagi tugma orqali ishlaydi.' });
  else go('home');
}());
</script>
</body>
</html>
`.replace('FONT_DATA', FONT);
