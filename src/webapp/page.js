// Mini app sahifasi: bitta HTML, tashqi kutubxonasiz. Matnlar DOM orqali qoʻyiladi (innerHTML ishlatilmaydi).
// Bu matn ichida teskari qoʻshtirnoq va dollar-qavs ishlatmang: ular JavaScript shablonini buzadi.
export const PAGE = String.raw`<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>CineGo</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
:root {
  --bg: #070d2b; --card: #111b49; --line: #22306c; --text: #eef4ff; --dim: #a3b4de; --sky: #5ab0ff; --ink: #06102f;
  --pad: 16px; --bottom: max(env(safe-area-inset-bottom), var(--tg-safe-area-inset-bottom, 0px));
  color-scheme: dark;
}
* { box-sizing: border-box; margin: 0; -webkit-tap-highlight-color: transparent; }
[hidden] { display: none !important; }
html, body { background: var(--bg); color: var(--text); }
body { font: 15px/1.45 system-ui, -apple-system, Roboto, "Segoe UI", sans-serif; overflow-x: hidden; }
button, input { font: inherit; color: inherit; }
button { background: none; border: 0; padding: 0; text-align: left; cursor: pointer; }
:focus-visible { outline: 2px solid var(--sky); outline-offset: 2px; }
h1, h2 { line-height: 1.2; text-wrap: balance; }
.view { padding: 16px var(--pad) calc(88px + var(--bottom)); max-width: 720px; margin: 0 auto; }
.view h2 { font-size: 19px; font-weight: 750; margin: 28px 0 12px; }
.view > h2:first-child { margin-top: 4px; font-size: 24px; }

/* Katta "televizor": CineGo belgisi */
.tv { position: relative; isolation: isolate; display: block; width: 100%; margin-top: 34px; padding: 9px; border-radius: 30px; background: linear-gradient(#6fbcff, #3f97f2); }
.tv::before, .tv::after { content: ""; position: absolute; z-index: -1; top: -27px; left: 50%; width: 6px; height: 36px; border-radius: 3px; background: var(--sky); transform-origin: bottom; }
.tv::before { transform: translateX(-3px) rotate(-38deg); }
.tv::after { transform: translateX(-3px) rotate(38deg); }
.screen { position: relative; border-radius: 22px; overflow: hidden; background: var(--ink); }
.slides { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.slides::-webkit-scrollbar { display: none; }
.slide { position: relative; flex: 0 0 100%; min-width: 0; aspect-ratio: 16 / 9; overflow: hidden; scroll-snap-align: start; scroll-snap-stop: always; }
.slide > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.slide > img.back { inset: -24px; width: calc(100% + 48px); height: calc(100% + 48px); filter: blur(18px) brightness(.5); }
.slide .poster { position: absolute; top: 12px; right: 14px; bottom: 26px; }
.slide .say { position: absolute; inset: auto 0 0; padding: 44px 16px 24px; background: linear-gradient(transparent, rgba(6, 16, 47, .92)); }
.slide.tall .say { right: 38%; background: none; }
.say small { display: block; color: #9ed0ff; font-size: 13px; font-weight: 600; }
.say b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 19px; line-height: 1.2; margin: 2px 0; overflow-wrap: anywhere; }
.say span { color: #cfdcf8; font-size: 14px; }
.slide > .hot { top: 10px; left: 12px; font-size: 12px; }
.dots { position: absolute; left: 0; right: 0; bottom: 9px; display: flex; justify-content: center; gap: 6px; pointer-events: none; }
.dots i { width: 6px; height: 6px; border-radius: 3px; background: rgba(238, 244, 255, .4); }
.dots i.on { width: 18px; background: var(--sky); }
.cont { display: flex; align-items: center; gap: 12px; width: 100%; margin-top: 14px; padding: 10px; border-radius: 14px; background: var(--card); }
.cont .poster { flex: 0 0 44px; border-radius: 8px; }
.cont .say { min-width: 0; }
.cont .say b { font-size: 16px; -webkit-line-clamp: 1; }

.poster { position: relative; aspect-ratio: 2 / 3; border-radius: 12px; overflow: hidden; background: var(--card); }
.poster img { position: relative; width: 100%; height: 100%; object-fit: cover; display: block; }
.poster i { position: absolute; inset: 0; display: grid; place-items: center; padding: 8px; text-align: center; font-style: normal; font-size: 13px; color: var(--dim); overflow-wrap: anywhere; }
.hot { position: absolute; top: 6px; left: 6px; padding: 1px 7px 1px 5px; border-radius: 8px; background: #ffd9c2; color: #6b1d00; font: 700 11px/1.7 system-ui, sans-serif; }
.rank { position: absolute; left: 6px; bottom: 0; font: 800 46px/1 system-ui, sans-serif; color: #fff; -webkit-text-stroke: 5px var(--ink); paint-order: stroke fill; }
.poster em { position: absolute; bottom: 6px; right: 6px; padding: 1px 7px; border-radius: 8px; background: rgba(6, 16, 47, .86); font: 700 12px/1.6 system-ui, sans-serif; }
.tile { display: block; width: 100%; min-width: 0; }
.tile b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 7px; font-size: 14px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.tile span { font-size: 13px; color: var(--dim); }
.tile:active .poster, .cont:active { opacity: .8; }
.row { display: flex; align-items: flex-start; gap: 12px; margin: 0 calc(-1 * var(--pad)); padding: 0 var(--pad); overflow-x: auto; scrollbar-width: none; }
.row::-webkit-scrollbar { display: none; }
.row .tile { flex: 0 0 122px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 18px 12px; align-items: start; }

.secs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 22px; }
.sec { padding: 13px 15px; border-radius: 14px; background: var(--card); }
.sec b { display: block; font-size: 16px; }
.sec span { font-size: 13px; color: var(--dim); }
.chips { display: flex; gap: 8px; margin: 0 calc(-1 * var(--pad)) 16px; padding: 2px var(--pad); overflow-x: auto; scrollbar-width: none; }
.chips.wrap { flex-wrap: wrap; overflow: visible; margin-bottom: 0; }
.chip { flex: none; min-height: 40px; padding: 0 15px; border-radius: 20px; background: var(--card); font-size: 14px; font-weight: 600; }
.chip.sm { background: none; box-shadow: inset 0 0 0 1px var(--line); font-weight: 500; }
.chip[aria-pressed=true] { background: var(--sky); color: var(--ink); box-shadow: none; }
.find { width: 100%; height: 48px; padding: 0 16px; margin-bottom: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); font-size: 16px; }
.find::placeholder { color: var(--dim); }

.btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 50px; padding: 10px 18px; border-radius: 14px; background: var(--sky); color: var(--ink); font-weight: 700; font-size: 16px; text-align: center; }
.btn.alt { background: var(--card); color: var(--text); }
.me { padding: 16px; border-radius: 18px; background: var(--card); }
.me > b { display: block; font-size: 20px; line-height: 1.25; overflow-wrap: anywhere; }
.me > span { font-size: 14px; color: var(--dim); }
.nums { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 12px; margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--line); }
.nums b { display: block; font-size: 22px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.nums span { font-size: 13px; color: var(--dim); }
.menu { display: grid; margin-top: 14px; border-radius: 18px; background: var(--card); overflow: hidden; }
.menu button { display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 10px 16px; font-weight: 600; font-size: 16px; }
.menu button + button { border-top: 1px solid var(--line); }
.menu i { font-style: normal; font-size: 20px; width: 26px; text-align: center; }
.menu span { flex: 1; min-width: 0; }
.menu small { display: block; font-size: 13px; font-weight: 400; color: var(--dim); }
.menu button::after { content: "›"; font-size: 24px; line-height: 1; color: var(--dim); }
.menu button[role=switch]::after { content: ""; flex: none; width: 46px; height: 28px; border-radius: 14px; background: radial-gradient(circle at 14px 50%, #fff 10.5px, transparent 11.5px) var(--line); }
.menu button[aria-checked=true]::after { background: radial-gradient(circle at 32px 50%, #fff 10.5px, transparent 11.5px) var(--sky); }
.page { max-width: 720px; margin: 0 auto; padding: 24px var(--pad) calc(32px + var(--bottom)); }
.page h1 { font-size: 24px; margin-bottom: 14px; }
.page p { max-width: 62ch; white-space: pre-line; overflow-wrap: anywhere; }
.page .copy { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; margin-top: 12px; padding: 10px 16px; border-radius: 14px; background: var(--card); }
.page .copy b { flex: 1; min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.page .copy span { color: var(--sky); font-size: 14px; font-weight: 600; }
.page .btn { margin-top: 12px; }
.gate { display: grid; gap: 10px; margin-top: -28px; }
.gate .btn { margin-top: 8px; }
.beta { margin-top: 28px; text-align: center; font-size: 13px; color: var(--dim); }
.lost { margin-top: 32px; padding: 20px 16px; border-radius: 18px; background: var(--card); text-align: center; }
.lost p { color: var(--dim); overflow-wrap: anywhere; }
.lost b { overflow-wrap: anywhere; display: block; margin-bottom: 14px; font-size: 17px; text-wrap: balance; }
.btn:disabled { opacity: .55; }
.note { padding: 56px 12px; text-align: center; color: var(--dim); }
.note svg { width: 84px; margin-bottom: 14px; }
.note b { display: block; color: var(--text); font-size: 18px; margin-bottom: 4px; }
.note .btn { width: auto; margin: 18px auto 0; }
.wait { height: 45vh; display: grid; place-items: center; }
.wait::after { content: ""; width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--line); border-top-color: var(--sky); animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(1turn); } }

.tabs { position: fixed; z-index: 2; inset: auto 0 0; display: flex; padding-bottom: var(--bottom); background: #0b1337; border-top: 1px solid var(--line); }
.tabs button { flex: 1; min-width: 0; height: 60px; display: grid; justify-items: center; align-content: center; gap: 3px; font-size: 11.5px; letter-spacing: -.01em; color: var(--dim); }
.tabs svg { width: 23px; height: 23px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
@media (max-width: 350px) { .tabs button { font-size: 10.5px; } }
.tabs button[aria-current=page] { color: var(--sky); font-weight: 650; }

.sheet { position: fixed; z-index: 3; inset: 0; overflow-y: auto; overscroll-behavior: contain; background: var(--bg); }
.top { position: relative; overflow: hidden; padding: 20px var(--pad) 18px; }
.top .back { position: absolute; inset: -30px; width: calc(100% + 60px); height: calc(100% + 60px); object-fit: cover; filter: blur(24px) brightness(.35); }
.top .hot { position: static; display: inline-block; margin-bottom: 8px; font-size: 13px; }
.top .in { position: relative; display: flex; gap: 16px; align-items: flex-end; max-width: 688px; margin: 0 auto; }
.top .poster { flex: 0 0 132px; }
.top h1 { font-size: 23px; overflow-wrap: anywhere; }
.top p { margin-top: 6px; color: #cfdcf8; font-size: 14px; }
.top .rate { font-weight: 700; color: #fff; }
.body { max-width: 720px; margin: 0 auto; padding: 16px var(--pad) calc(32px + var(--bottom)); }
.acts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.acts .btn:first-child:nth-last-child(1) { grid-column: 1 / -1; }
.body > p { margin-top: 18px; max-width: 62ch; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 18px 0 0; }
.facts dt { color: var(--dim); }
.facts dd { margin: 0; overflow-wrap: anywhere; }
.body h2 { font-size: 18px; margin: 26px 0 12px; }
.eps { display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 8px; }
.eps button { min-height: 46px; border-radius: 11px; background: var(--card); text-align: center; font-weight: 650; font-variant-numeric: tabular-nums; }
.eps button.now { box-shadow: inset 0 0 0 2px var(--sky); }
.eps button:disabled { opacity: .5; }
.x { position: sticky; z-index: 1; top: 0; height: 0; }
.x button { margin: 10px; padding: 0 14px; min-height: 40px; border-radius: 20px; background: rgba(6, 16, 47, .86); font-weight: 600; }
.toast { position: fixed; z-index: 4; left: 16px; right: 16px; bottom: calc(78px + var(--bottom)); max-width: 420px; margin: 0 auto; padding: 13px 16px; border-radius: 14px; background: #eef4ff; color: var(--ink); font-weight: 600; text-align: center; }

/* Qishki bezak (dekabr–fevral): qor, chiroqlar, qalpoq */
.winter body { background: none; }
.winter .view { padding-top: 52px; }
#snow { position: fixed; z-index: -1; inset: 0; width: 100%; height: 100%; pointer-events: none; }
#pile { position: fixed; z-index: 2; left: 0; bottom: 0; width: 100%; pointer-events: none; }
.lights { position: absolute; z-index: 1; top: 0; left: 0; right: 0; height: 46px; display: flex; justify-content: center; overflow: hidden; pointer-events: none; }
.lights svg { flex: none; width: 124px; height: 46px; }
.lights .bulb { animation: blink 2.4s ease-in-out infinite; }
.lights .bulb:nth-of-type(4n+2) { animation-delay: -.6s; }
.lights .bulb:nth-of-type(4n+3) { animation-delay: -1.2s; }
.lights .bulb:nth-of-type(4n+4) { animation-delay: -1.8s; }
@keyframes blink { 0%, 55%, 100% { opacity: 1; } 75% { opacity: .35; } }
.cap { position: absolute; z-index: 1; top: -8px; left: 20px; width: calc(100% - 40px); height: 25px; pointer-events: none; }
.hat { position: absolute; z-index: 2; top: -39px; right: -9px; width: 78px; transform: rotate(17deg); pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .lights .bulb { animation: none; } }
@media (prefers-reduced-motion: reduce) { .wait::after { animation-duration: 3s; } }
</style>
</head>
<body>
<main class="view" id="view"></main>
<nav class="tabs" id="tabs" hidden></nav>
<section class="sheet" id="sheet" role="dialog" aria-modal="true" hidden></section>
<div class="toast" id="toast" role="status" hidden></div>
<script>
(function () {
  'use strict';
  var tg = window.Telegram && window.Telegram.WebApp;
  var initData = tg ? tg.initData : '';
  var view = document.getElementById('view'), tabs = document.getElementById('tabs');
  var sheet = document.getElementById('sheet'), toastBox = document.getElementById('toast');
  var hasBack = !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1'));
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
  function svg(box, paths, fill) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d, i) {
      var p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      if (fill) p.setAttribute('fill', fill[i]);
      s.append(p);
    });
    return s;
  }
  function mascot() {
    return svg('0 0 100 100', ['M34 6 50 26 66 6 72 11 56 32H44L28 11Z', 'M26 26h48a16 16 0 0 1 16 16v34a16 16 0 0 1-16 16H26A16 16 0 0 1 10 76V42a16 16 0 0 1 16-16Z', 'M30 35h40a11 11 0 0 1 11 11v26a11 11 0 0 1-11 11H30a11 11 0 0 1-11-11V46a11 11 0 0 1 11-11Z', 'M35 50h7v11h-7ZM58 50h7v11h-7ZM42 68h16v4H42Z'], ['#5ab0ff', '#5ab0ff', '#06102f', '#fff']);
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
  function note(title, text, button, act) {
    return h('div', { class: 'note' }, mascot(), h('b', {}, title), text, button && h('button', { class: 'btn', onclick: act }, button));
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
      return h('button', { class: 'sec', onclick: function () {
        visit(l.url);
      } }, h('b', {}, l.title), h('span', {}, DO[l.kind] || DO.link));
    }), check);
  }
  function fail(box, e, again) {
    if (STOP[e.code]) {
      run++; opened++; tabs.hidden = true; sheet.hidden = true; document.body.style.overflow = ''; if (hasBack) tg.BackButton.hide();
      window.scrollTo(0, 0);
      put(view, note(STOP[e.code], e.message), e.code === 'gate' && gate(e.links));
    } else put(box, note('Ochilmadi', e.message, 'Qayta urinish', again));
  }

  // Amal bajarilmadi: qisqa xabar, kirish yopilgan boʻlsa esa toʻliq ekran
  function oops(e) { if (STOP[e.code]) fail(view, e); else toast(e.message); }

  function pic(src, cls) {
    var img = h('img', { src: src, alt: '', loading: 'lazy', decoding: 'async', class: cls });
    img.addEventListener('error', function () { img.remove(); });
    return img;
  }
  function hot(t) { return t.hot && h('div', { class: 'hot' }, '🔥 Trendda'); }
  function poster(t, rank) {
    return h('div', { class: 'poster' }, h('i', {}, t.name), t.img && pic(t.img), hot(t), rank && h('div', { class: 'rank', 'aria-label': rank + '-oʻrin' }, String(rank)), t.imdb && h('em', { 'aria-label': 'IMDb ' + t.imdb }, '★ ' + t.imdb));
  }
  function tile(t, rank) {
    return h('button', { class: 'tile', onclick: function () { open(t.id); } }, poster(t, rank), h('b', {}, t.name), h('span', {}, [t.type, t.year].filter(Boolean).join(', ')));
  }
  function row(title, items) {
    return items.length ? [h('h2', {}, title), h('div', { class: 'row' }, items.map(function (t, i) { return tile(t, i + 1); }))] : [];
  }
  function plain(t) { return tile(t); }

  // ---------- Slayd: soʻnggi qoʻshilganlar ----------
  function slide(t) {
    var el = h('button', { class: 'slide', onclick: function () { open(t.id); } });
    var say = h('div', { class: 'say' }, h('small', {}, 'Yangi qoʻshildi'), h('b', {}, t.name), h('span', {}, [t.type, t.year].filter(Boolean).join(', ')));
    // Keng rasmi yoʻq yoki aslida tik boʻlsa: xira fon va yonida tik poster
    function tall() { el.classList.add('tall'); put(el, t.img && pic(t.img, 'back'), h('div', { class: 'poster' }, h('i', {}, t.name), t.img && pic(t.img)), say, hot(t)); }
    if (!t.wide) tall();
    else {
      var img = pic(t.wide);
      img.addEventListener('load', function () { if (img.naturalWidth <= img.naturalHeight) tall(); });
      img.addEventListener('error', tall);
      put(el, img, say, hot(t));
    }
    return el;
  }
  function slider(items) {
    if (!items.length) return null;
    var track = h('div', { class: 'slides' }, items.map(slide)), dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, items.map(function () { return h('i', {}); }));
    var now = 0, rest = 0;
    function mark() {
      now = Math.min(items.length - 1, Math.max(0, Math.round(track.scrollLeft / (track.clientWidth || 1))));
      [].forEach.call(dots.children, function (d, i) { d.className = i === now ? 'on' : ''; });
      var next = track.children[(now + 1) % items.length]; // keyingi slayd rasmi oldindan yuklanadi
      [].forEach.call(next.querySelectorAll('img'), function (m) { m.loading = 'eager'; });
    }
    function hold() { rest = Date.now() + 8000; } // odam oʻzi surayotganda xalaqit bermaydi
    track.addEventListener('scroll', mark, { passive: true });
    ['pointerdown', 'touchstart', 'wheel', 'focusin'].forEach(function (e) { track.addEventListener(e, hold, { passive: true }); });
    mark();
    var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (items.length > 1 && !calm) {
      var timer = setInterval(function () {
        if (!track.isConnected) return clearInterval(timer);
        if (document.hidden || !sheet.hidden || Date.now() < rest) return;
        track.scrollTo({ left: (now + 1) % items.length * track.clientWidth, behavior: 'smooth' });
      }, 4500);
    }
    return h('section', { class: 'tv', 'aria-label': 'Yangi qoʻshilganlar' }, h('div', { class: 'screen' }, track, dots), winter && [drift(), hat()]);
  }
  function resume(t) {
    return t && h('button', { class: 'cont', onclick: function () { open(t.id); } }, h('div', { class: 'poster' }, t.img && pic(t.img)),
      h('div', { class: 'say' }, h('small', {}, 'Davom ettirish'), h('b', {}, t.name), h('span', {}, t.season + '-fasl, ' + t.number + '-qism')));
  }

  // ---------- Sahifalar ----------
  // Har bir yuklash oʻz raqamini oladi: kechikkan javob yangi sahifani bosib ketmaydi
  function load(box, path, draw, again) {
    var me = ++run;
    put(box, h('div', { class: 'wait', role: 'status', 'aria-label': 'Yuklanmoqda' }));
    call(path).then(function (d) { if (me === run) draw(d); }).catch(function (e) { if (me === run) fail(box, e, again); });
  }
  function showHome() {
    load(view, 'home', function (d) {
      sections = d.sections;
      put(view, slider(d.fresh), resume(d.last), h('div', { class: 'secs' }, d.sections.map(function (s) {
        return h('button', { class: 'sec', onclick: function () { cat = { type: s.key, genre: '' }; go('list'); } }, h('b', {}, s.name), h('span', {}, s.n === null ? 'Tez orada' : s.n + ' ta'));
      })), row('Hafta topi', d.top), h('p', { class: 'beta' }, 'Mini app sinov versiyasida'));
    }, showHome);
  }
  // Boʻlim pastida: tasodifiy media kartasi ochiladi
  var LOST = { kino: 'Tasodifiy kino', serial: 'Tasodifiy serial', mult: 'Tasodifiy multfilm', anime: 'Tasodifiy anime' }, lastRandom = 0;
  function lost(type) {
    var btn = h('button', { class: 'btn', onclick: function () {
      btn.disabled = true;
      call('random?type=' + type + '&not=' + lastRandom).then(function (d) { lastRandom = d.id; if (btn.isConnected && sheet.hidden) open(d.id); })
        .catch(oops).then(function () { btn.disabled = false; });
    } }, '🎲 ' + LOST[type]);
    return h('div', { class: 'lost' }, h('b', {}, 'Nima koʻrishni bilmayapsizmi?'), btn);
  }
  function showList() {
    if (!sections.length) return load(view, 'home', function (d) { sections = d.sections; showList(); }, showList);
    if (!cat.type) cat.type = (sections.filter(function (s) { return s.n; })[0] || sections[0]).key;
    var box = h('div', {});
    put(view, h('h2', {}, 'Katalog'), h('div', { class: 'chips' }, sections.map(function (s) {
      return h('button', { class: 'chip', 'aria-pressed': String(s.key === cat.type), onclick: function () { cat = { type: s.key, genre: '' }; showList(); } }, s.name);
    })), box);
    var url = 'list?type=' + cat.type + '&genre=' + encodeURIComponent(cat.genre);
    load(box, url, function (d) {
      if (d.soon) return put(box, note('Tez orada qoʻshiladi', 'Bu boʻlim ustida ishlayapmiz.'));
      if (!d.total) return put(box, note('Hozircha boʻsh', 'Bu boʻlimga hali media qoʻshilmagan.'));
      var grid = h('div', { class: 'grid' }, d.items.map(plain)), page = 1, me = run;
      var more = h('button', { class: 'btn alt', style: 'margin-top:20px', hidden: !d.more, onclick: function () {
        more.disabled = true;
        call(url + '&page=' + (page + 1)).then(function (x) {
          if (me !== run) return;
          page++; add(grid, x.items.map(plain)); more.hidden = !x.more;
        }).catch(oops).then(function () { more.disabled = false; });
      } }, 'Yana koʻrsatish');
      put(box, d.genres.length > 1 && h('div', { class: 'chips' }, [{ key: '', name: 'Hamma janrlar' }].concat(d.genres).map(function (g) {
        return h('button', { class: 'chip sm', 'aria-pressed': String(g.key === cat.genre), onclick: function () { cat.genre = g.key; showList(); } }, g.name);
      })), grid, more, lost(cat.type));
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
    if (!some) box.style.marginTop = '-24px';
    return box;
  }
  function showSearch() {
    run++;
    var box = h('div', {}), timer;
    var input = h('input', { class: 'find', type: 'search', placeholder: 'Kino, serial, anime yoki multfilm nomi', 'aria-label': 'Qidiruv', enterkeyhint: 'search', autocomplete: 'off', maxlength: '100' });
    function find() {
      clearTimeout(timer);
      var q = lastQuery = input.value.trim();
      if (q.length < 2) { run++; return put(box, note('Nima koʻramiz?', 'Nomini yozing. Imlosida xato boʻlsa ham topiladi.')); }
      load(box, 'search?q=' + encodeURIComponent(q), function (d) {
        put(box, d.items.length ? h('div', { class: 'grid' }, d.items.map(plain)) : note('Topilmadi', 'Nomini boshqacha yozib koʻring yoki soʻrov qoldiring.'), !d.exact && wish(q, d.items.length > 0));
      }, find);
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { if (current === 'search' && input.isConnected) find(); }, 350); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { find(); input.blur(); } });
    input.value = lastQuery;
    put(view, h('h2', {}, 'Qidiruv'), input, box);
    find();
    if (!lastQuery) input.focus();
  }
  function showFavs() {
    load(view, 'favs', function (d) {
      put(view, hasBack ? null : h('div', { class: 'x', style: 'height:auto;margin:0 -10px' }, h('button', { onclick: close }, '← Orqaga')), h('h2', {}, 'Saqlanganlar'), d.items.length ? h('div', { class: 'grid' }, d.items.map(plain))
        : note('Hali hech narsa saqlanmagan', 'Kino sahifasidagi “Saqlash” tugmasini bosing, shu yerda turadi.'));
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
    from = document.activeElement;
    sheet.setAttribute('aria-label', title);
    put(sheet, hasBack ? null : h('div', { class: 'x' }, h('button', { onclick: close }, '← Orqaga')), h('div', { class: 'page', style: hasBack ? null : 'padding-top:64px' }, h('h1', {}, title), kids));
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
    load(view, 'extra', function (d) {
      function num(n, text) { return h('div', {}, h('b', {}, String(n)), h('span', {}, text)); }
      function item(icon, text, act) { return h('button', { onclick: act }, h('i', { 'aria-hidden': 'true' }, icon), h('span', {}, text)); }
      var bell = h('button', { role: 'switch', 'aria-checked': String(!d.mute), onclick: function () {
        bell.disabled = true;
        call('mute', { on: !d.mute }).then(function (r) { d.mute = r.mute; bell.setAttribute('aria-checked', String(!d.mute)); }).catch(oops).then(function () { bell.disabled = false; });
      } }, h('i', { 'aria-hidden': 'true' }, '🔔'), h('span', {}, 'Yangi qism xabari', h('small', {}, 'Saqlangan serialga qism qoʻshilsa, bot yozadi')));
      put(view, h('h2', {}, 'Qoʻshimcha'),
        h('section', { class: 'me', 'aria-label': 'Kabinet' }, h('b', {}, d.name || 'Kabinet'), h('span', {}, 'ID: ' + d.id + (d.since ? ', botda ' + d.since + ' dan beri' : '')),
          h('div', { class: 'nums' }, num(d.seen, 'koʻrilgan'), num(d.fav, 'saqlangan'), num(d.rated, 'baholangan'), num(d.invited, 'taklif qilingan'))),
        h('div', { class: 'menu' }, item('🔖', 'Saqlanganlar', function () { go('favs'); }), d.donat && item('💳', 'Donat qilish', function () { donate(d.donat); }), item('👥', 'Doʻstlarni taklif qilish', function () { invite(d); }),
          bell, item('🛟', 'Yordam', function () { page('Yordam', h('p', {}, d.help)); })));
    }, showExtra);
  }
  var TABS = [
    ['home', 'Asosiy', showHome, ['M3 11 12 4l9 7v9h-6v-6H9v6H3Z']],
    ['list', 'Katalog', showList, ['M4 4h6v7H4ZM14 4h6v7h-6ZM4 15h6v5H4ZM14 15h6v5h-6Z']],
    ['search', 'Qidiruv', showSearch, ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'm16.5 16.5 4 4']],
    ['extra', 'Qoʻshimcha', showExtra, ['M4 7h16', 'M4 12h16', 'M4 17h16']]
  ];
  function go(name) {
    toastBox.hidden = true;
    current = name;
    // Saqlanganlar Qoʻshimcha ichida: menyuda oʻsha tugma yonib turadi, orqaga ham oʻsha yerga qaytadi
    var tab = name === 'favs' ? 'extra' : name;
    if (hasBack) tg.BackButton[name === 'favs' ? 'show' : 'hide']();
    put(tabs, TABS.map(function (t) {
      return h('button', { 'aria-current': t[0] === tab ? 'page' : null, onclick: function () { go(t[0]); } }, svg('0 0 24 24', t[3]), t[1]);
    }));
    tabs.hidden = false;
    if (winter) winter.nav(tab);
    window.scrollTo(0, 0);
    if (name === 'favs') showFavs(); else TABS.filter(function (t) { return t[0] === name; })[0][2]();
  }

  // ---------- Kino kartasi ----------
  var favChanged = false, from = null;
  function close() {
    if (sheet.hidden) { if (current === 'favs') go('extra'); return; }
    opened++; sheet.hidden = true; put(sheet); document.body.style.overflow = '';
    if (hasBack && current !== 'favs') tg.BackButton.hide();
    if (favChanged && current === 'favs') showFavs();
    favChanged = false;
    if (from && from.isConnected) from.focus({ preventScroll: true });
  }
  function open(id) {
    var me = ++opened, closer = hasBack ? null : h('div', { class: 'x' }, h('button', { onclick: close }, '← Orqaga'));
    if (sheet.hidden) from = document.activeElement;
    put(sheet, closer, h('div', { class: 'wait', role: 'status', 'aria-label': 'Yuklanmoqda' }));
    sheet.hidden = false; sheet.scrollTop = 0; document.body.style.overflow = 'hidden';
    if (hasBack) tg.BackButton.show();
    call('title?id=' + id).then(function (t) { if (me === opened) card(t, closer); }).catch(function (e) {
      if (me !== opened) return;
      var box = h('div', {}); put(sheet, closer, box); fail(box, e, function () { open(id); });
    });
  }
  function watch(btn, body) {
    if (btn.disabled) return;
    var was = btn.textContent;
    btn.disabled = true; if (btn.classList.contains('btn')) btn.textContent = 'Yuborilmoqda…';
    call('watch', body).then(function () {
      if (tg && tg.HapticFeedback && hasBack) tg.HapticFeedback.notificationOccurred('success');
      toast('Video botga yuborildi');
      setTimeout(function () { if (tg) tg.close(); }, 700);
    }).catch(oops).then(function () { btn.disabled = false; btn.textContent = was; });
  }
  function card(t, closer) {
    sheet.setAttribute('aria-label', t.name);
    var fav = h('button', { class: 'btn alt', 'aria-pressed': String(t.fav), onclick: function () {
      fav.disabled = true;
      call('fav', { id: t.id }).then(function (d) { t.fav = d.on; favChanged = true; paintFav(); }).catch(oops).then(function () { fav.disabled = false; });
    } });
    function paintFav() { fav.textContent = t.fav ? '✓ Saqlangan' : 'Saqlash'; fav.setAttribute('aria-pressed', String(t.fav)); }
    paintFav();

    var play = null, eps = null, season = t.seasons[0];
    if (!t.multi) play = h('button', { class: 'btn', onclick: function () { watch(play, { id: t.id }); } }, 'Koʻrish');
    else if (season) {
      var at = null;
      t.seasons.forEach(function (s) { s.eps.forEach(function (e) { if (e[0] === t.last) { at = { s: s, e: e }; season = s; } }); });
      var target = at || { s: season, e: season.eps[0] };
      play = h('button', { class: 'btn', onclick: function () { watch(play, { ep: target.e[0] }); } }, at ? 'Davom: ' + target.s.n + '-fasl, ' + target.e[1] + '-qism' : target.e[1] + '-qismni koʻrish');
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
    put(sheet, closer,
      h('div', { class: 'top' }, t.img && pic(t.img, 'back'), h('div', { class: 'in' }, h('div', { class: 'poster' }, h('i', {}, t.name), t.img && pic(t.img)),
        h('div', {}, hot(t), h('h1', {}, t.name), h('p', {}, [t.type, t.year].filter(Boolean).join(', ')), t.imdb && h('p', { class: 'rate' }, '★ ' + t.imdb + ' IMDb')))),
      h('div', { class: 'body' }, h('div', { class: 'acts' }, play, fav),
        t.multi && !t.seasons.length && h('p', {}, 'Qismlari hali yuklanmagan.'),
        t.descr && h('p', {}, t.descr),
        facts.length > 0 && h('dl', { class: 'facts' }, facts.map(function (f) { return [h('dt', {}, f[0]), h('dd', {}, f[1])]; })),
        eps));
  }

  // ---------- Qishki bezak ----------
  // Faqat dekabr, yanvar va fevralda chiqadi, keyin oʻzi yoʻqoladi
  function snowCap() { return svg('0 0 340 25', ['M4 14Q0 3 14 5Q40 -1 74 3Q120 -2 170 2Q226 -2 270 3Q306 -1 328 5Q341 4 336 14Q333 21 327 14Q318 9 310 15Q303 24 295 14Q280 9 268 13Q260 20 252 13Q226 9 204 13Q197 25 188 14Q160 9 138 13Q130 19 122 13Q100 9 82 14Q74 23 65 13Q48 9 36 14Q28 21 20 14Q12 10 4 14Z'], ['#f3f8ff']); }
  function drift() { var s = snowCap(); s.setAttribute('class', 'cap'); s.setAttribute('preserveAspectRatio', 'none'); return s; }
  function hat() {
    var s = svg('0 0 100 80', ['M16 58C20 26 42 8 64 10C80 12 90 26 91 44C84 34 76 30 70 32C76 42 79 50 80 58Z', 'M70 32C76 42 79 50 80 58H66C68 48 68 40 62 30Z', 'M14 53H82A9 9 0 0 1 82 71H14A9 9 0 0 1 14 53Z', 'M91 40a9 9 0 1 1-.1 0Z'], ['#e5303f', '#b81f30', '#f3f8ff', '#f3f8ff']);
    s.setAttribute('class', 'hat');
    return s;
  }
  function startWinter() {
    var ns = 'http://www.w3.org/2000/svg', calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.documentElement.classList.add('winter');

    // Osilgan chiroqlar: bir xil boʻlak ekran eniga yetguncha takrorlanadi
    var colors = ['#ff5a5f', '#ffd24a', '#4be08a', '#5ab0ff'];
    function el(tag, a) { var e = document.createElementNS(ns, tag); Object.keys(a).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
    var lights = h('div', { class: 'lights', 'aria-hidden': 'true' });
    for (var n = 0; n < Math.ceil(Math.max(screen.width, window.innerWidth, 360) / 124) + 1; n++) {
      var s = el('svg', { viewBox: '0 0 124 46' });
      s.append(el('path', { d: 'M0 3Q62 35 124 3', fill: 'none', stroke: '#2f6b52', 'stroke-width': 2.5 }));
      [[14, 9.5, 14], [46, 17.6, 5], [78, 17.6, -5], [110, 9.5, -14]].forEach(function (p, i) {
        var g = el('g', { transform: 'translate(' + p[0] + ' ' + p[1] + ') rotate(' + p[2] + ')' }), b = el('g', { class: 'bulb' });
        b.append(el('circle', { cy: 12, r: 12, fill: colors[i], opacity: .2 }), el('path', { d: 'M-3.6 4C-7 10 -5 18 0 20C5 18 7 10 3.6 4Z', fill: colors[i] }), el('ellipse', { cx: -1.6, cy: 10, rx: 1.2, ry: 2.6, fill: '#fff', opacity: .7 }));
        b.style.animationDelay = -(i * .6 + n * .35) + 's';
        g.append(el('rect', { x: -3, y: -1, width: 6, height: 6, rx: 1.5, fill: '#2f6b52' }), b);
        s.append(g);
      });
      lights.append(s);
    }

    var back = h('canvas', { id: 'snow', 'aria-hidden': 'true' }), front = h('canvas', { id: 'pile', 'aria-hidden': 'true' });
    document.body.append(back, lights, front);
    var c = back.getContext('2d'), p = front.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = 0, H = 0, navH = 0, UP = 26, STEP = 4, pile = [], flakes = [], bits = [], last = 0, dirty = true;
    function flake(y) {
      var r = .9 + Math.random() * 2.3;
      return { x: Math.random() * W, y: y, r: r, v: 16 + r * 17, a: .25 + r * .19, w: Math.random() * 6.3 };
    }
    // Qor uyumining shakli tekis boʻlmaydi, shuning uchun har ustunning oʻz chegarasi bor
    function top(i) { return 11 + 4 * Math.sin(i * .13) + 3 * Math.sin(i * .37 + 1); }
    function size() {
      var w = window.innerWidth, k = window.innerHeight, t = tabs.hidden ? 0 : tabs.offsetHeight;
      if (w === W && k === H && t === navH) return;
      if (w !== W) { pile = []; for (var i = 0; i <= Math.ceil(w / STEP); i++) pile.push(top(i) * (calm ? .9 : .3)); }
      W = w; H = k; navH = t; dirty = true;
      back.width = W * dpr; back.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
      front.width = W * dpr; front.height = (navH + UP) * dpr; front.style.height = navH + UP + 'px'; p.setTransform(dpr, 0, 0, dpr, 0, 0);
      var want = Math.min(130, Math.round(W * H / 3000));
      while (flakes.length < want) flakes.push(flake(Math.random() * H));
      flakes.length = want;
    }
    function land(x, r) {
      for (var i = Math.max(0, Math.floor((x - 16) / STEP)); i <= Math.min(pile.length - 1, (x + 16) / STEP); i++) {
        var d = (i * STEP - x) / 9;
        pile[i] = Math.min(top(i), pile[i] + r * .7 * Math.exp(-d * d));
      }
      dirty = true;
    }
    function drawPile() {
      p.clearRect(0, 0, W, navH + UP);
      if (!navH) return;
      p.fillStyle = '#eef5ff';
      p.beginPath(); p.moveTo(0, UP + 2); p.lineTo(0, UP - pile[0]);
      for (var i = 1; i < pile.length; i++) p.quadraticCurveTo((i - 1) * STEP, UP - pile[i - 1], (i - .5) * STEP, UP - (pile[i - 1] + pile[i]) / 2);
      p.lineTo(W, UP + 2); p.fill();
      bits.forEach(function (b) { p.beginPath(); p.arc(b.x, b.y, b.r, 0, 6.3); p.fill(); });
    }
    function frame(now) {
      requestAnimationFrame(frame);
      if (document.hidden || !sheet.hidden) { last = now; return; }
      if (now - last < 30) return; // sekundiga 30 kadr yetadi: telefon qizimaydi
      var dt = Math.min(.1, (now - last) / 1000); last = now;
      size(); step(dt, now / 1000);
    }
    function step(dt, t) {
      c.clearRect(0, 0, W, H); c.fillStyle = '#dcebff';
      flakes.forEach(function (f, i) {
        f.y += f.v * dt; f.x += Math.sin(t * .8 + f.w) * 9 * dt;
        var floor = H - navH - (navH ? pile[Math.max(0, Math.min(pile.length - 1, Math.round(f.x / STEP)))] : -6);
        if (f.y > floor) { if (navH) land(f.x, f.r); f = flakes[i] = flake(-6); }
        c.globalAlpha = f.a; c.beginPath(); c.arc(f.x, f.y, f.r, 0, 6.3); c.fill();
      });
      if (bits.length) {
        bits.forEach(function (b) { b.vy += 520 * dt; b.y += b.vy * dt; b.x += b.vx * dt; });
        bits = bits.filter(function (b) { return b.y < navH + UP + 6; }); dirty = true;
      }
      if (dirty) { drawPile(); dirty = false; }
    }
    size(); step(0, 0);
    if (calm) window.addEventListener('resize', function () { size(); step(0, 0); }); else requestAnimationFrame(frame);

    var before = '';
    return { nav: function (name) {
      size();
      // Menyu bosilsa, shu tugma ustidagi qor toʻkiladi
      var i = TABS.map(function (t) { return t[0]; }).indexOf(name), part = W / TABS.length;
      if (!calm && before && before !== name) {
        for (var k = 0; k < pile.length; k++) {
          var x = k * STEP - (i + .5) * part, keep = Math.min(1, .15 + Math.pow(Math.abs(x) / (part * .55), 4));
          if (keep < .7 && pile[k] > 3) bits.push({ x: k * STEP, y: UP - pile[k] * .6, r: 1.2 + Math.random() * 2.2, vx: (Math.random() - .5) * 50, vy: -30 - Math.random() * 70 });
          pile[k] *= keep;
        }
      }
      before = name; dirty = true; if (calm) step(0, 0);
    } };
  }
  var winter = [11, 0, 1].indexOf(new Date().getMonth()) >= 0 ? startWinter() : null;

  if (tg) {
    tg.ready(); tg.expand();
    if (hasBack) { tg.setHeaderColor('#070d2b'); tg.setBackgroundColor('#070d2b'); tg.BackButton.onClick(close); }
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) close(); });
  if (!initData) fail(view, { code: 'auth', message: 'Mini app faqat Telegram ichida, botdagi tugma orqali ishlaydi.' });
  else go('home');
}());
</script>
</body>
</html>
`;
