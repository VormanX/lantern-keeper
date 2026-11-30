(() => {
const C = window.CONTENT, P = window.PAGES;
const $ = s => document.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const pageSrc = p => `pages/${p + 1}.webp`;
// сколько времени дать на чтение строки (пролог/эпилог)
const readTime = t => 2600 + t.length * 55;
// сколько держать кадр при автопрокрутке (подписей нет): обычный кадр, кадр с ударом, общий план
const PANEL_MS = 3600, SLASH_MS = 4200, PAGE_MS = 3800;   // по умолчанию, если кадра нет в pacing.js
// ритм по кадрам – pacing.js: [секунды на экране, скорость камеры]
const CAM_SEC = { f: .8, n: 1.3, s: 1.9 };
let camDur = "1.3s";
const pace = (p, k) => (window.PACING || {})[`${p + 1}-${k < 0 ? 0 : k + 1}`];
const slashOf = (p, k) => (window.SLASHES || {})[`${p + 1}-${k + 1}`];

document.querySelectorAll("[data-t]").forEach(el => el.textContent = C[el.dataset.t]);
P.forEach((_, p) => { const i = new Image(); i.src = pageSrc(p); });

/* =================== ШТОРМ: дождь, туман, молнии =================== */
const sky = $("#storm"), g = sky.getContext("2d");
let drops = [], fog = [], dpr = 1;
function resizeSky() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  sky.width = innerWidth * dpr; sky.height = innerHeight * dpr;
  const n = Math.round(innerWidth * innerHeight / 3500);
  drops = Array.from({ length: n }, () => newDrop(true));
  fog = Array.from({ length: 7 }, () => ({
    x: Math.random() * sky.width, y: sky.height * (.35 + Math.random() * .7),
    r: (220 + Math.random() * 320) * dpr, v: (.08 + Math.random() * .18) * dpr, a: .05 + Math.random() * .06
  }));
}
function newDrop(anyY) {
  return { x: Math.random() * sky.width * 1.2, y: anyY ? Math.random() * sky.height : -20,
    l: (10 + Math.random() * 18) * dpr, v: (9 + Math.random() * 9) * dpr, a: .12 + Math.random() * .25 };
}
function drawSky() {
  const W = sky.width, H = sky.height;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0b1216"); bg.addColorStop(.55, "#122027"); bg.addColorStop(1, "#0a1114");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (const f of fog) {
    f.x += f.v; if (f.x - f.r > W) f.x = -f.r;
    const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
    gr.addColorStop(0, `rgba(120,150,160,${f.a})`); gr.addColorStop(1, "rgba(120,150,160,0)");
    g.fillStyle = gr; g.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
  }
  g.lineWidth = 1 * dpr; g.lineCap = "round";
  for (const d of drops) {
    d.y += d.v; d.x -= d.v * .22;
    if (d.y > H) Object.assign(d, newDrop(false));
    g.strokeStyle = `rgba(190,215,225,${d.a})`;
    g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x + d.l * .22, d.y - d.l); g.stroke();
  }
  requestAnimationFrame(drawSky);
}
resizeSky(); drawSky();
function lightning(vol = 1) {
  const f = $("#flash"); f.classList.remove("on"); void f.offsetWidth; f.classList.add("on");
  // гром приходит чуть позже вспышки – как будто молния ударила вдалеке
  setTimeout(() => SFX.play("thunder", vol * (.5 + Math.random() * .5)), 250 + Math.random() * 1200);
}
(function thunderLoop() { setTimeout(() => { if (!document.hidden) lightning(); thunderLoop(); }, 9000 + Math.random() * 14000); })();

/* =================== МУЗЫКА ===================
   Части (content.js → music.parts) – куски одного или разных треков. Если глава длиннее части,
   часть плавно начинается заново; при переходе в другую главу – наложение XF секунд.
   Всё через Web Audio, чтобы громкость и наложения работали и на iPhone. */
let soundOn = true;
const MUSIC_VOL = .8, XF = 3.5;   // 01.12: громче по просьбе пользователя (было .5)
const toSec = t => t == null ? null : typeof t === "number" ? t : t.split(":").reduce((m, x) => m * 60 + +x, 0);
// часть: { file, a – начало, b – конец (null = до конца файла), v – громкость }
// часть: [файл, начало, конец, громкость, повтор с] – «повтор с»: откуда часть начинается заново, когда доиграла
const PARTS = (C.music && C.music.parts || []).map(([file, a, b, v, l]) => ({ file, a: toSec(a), b: toSec(b), v: v ?? 1, l: toSec(l) }));
let actx = null, master = null, players = [], active = 0, curPart = -1, swapAt = 0;

function initMusic() {               // вызывается по первому нажатию – требование браузеров
  if (actx || !C.music) return;
  actx = SFX.init();                 // общий аудиоконтекст со звуками
  master = actx.createGain(); setGain(master.gain, soundOn ? MUSIC_VOL : 0); master.connect(actx.destination);
  players = [0, 1].map(() => {
    const el = new Audio(PARTS[0].file); el.preload = "auto"; el._file = PARTS[0].file;
    const gain = actx.createGain(); setGain(gain.gain, 0);
    actx.createMediaElementSource(el).connect(gain); gain.connect(master);
    el.play().then(() => { if (!el._wanted) el.pause(); }).catch(() => {});
    return { el, gain };
  });
  setInterval(musicTick, 250);
}
// Safari во время плавного изменения отдаёт неверное значение громкости – отслеживаем сами.
const gainState = new WeakMap();
function curGain(param) {
  const s = gainState.get(param); if (!s) return 0;
  const t = actx.currentTime;
  if (t >= s.t1) return s.v1;
  return s.v0 + (s.v1 - s.v0) * Math.max(0, (t - s.t0) / (s.t1 - s.t0));
}
function setGain(param, v) {
  const t = actx.currentTime; param.cancelScheduledValues(t); param.setValueAtTime(v, t);
  gainState.set(param, { v0: v, v1: v, t0: t, t1: t });
}
function ramp(param, to, sec) {
  const t = actx.currentTime, from = curGain(param);
  param.cancelScheduledValues(t); param.setValueAtTime(from, t); param.linearRampToValueAtTime(to, t + sec);
  gainState.set(param, { v0: from, v1: to, t0: t, t1: t + sec });
}
const partEnd = (i, el) => PARTS[i].b ?? (el.duration || 1e9);
let crossToken = 0;
function crossTo(i, again) {
  if (!actx || !PARTS[i]) return;
  const at = again && PARTS[i].l != null ? PARTS[i].l : PARTS[i].a;
  const from = players[active], to = players[1 - active], token = ++crossToken;
  active = 1 - active; swapAt = performance.now();
  let started = false;
  const start = () => {
    if (started || token !== crossToken) return; started = true;
    swapAt = performance.now();
    ramp(to.gain.gain, PARTS[i].v, XF);
    from.el._wanted = false; ramp(from.gain.gain, 0, XF);
    setTimeout(() => {
      if (players[active] === from) return;
      from.el.pause();
      const nxt = PARTS[Math.min(curPart + 1, PARTS.length - 1)];
      if (nxt.file === from.el._file) try { from.el.currentTime = nxt.a; } catch (e) {}
    }, XF * 1000 + 200);
  };
  const go = () => {
    if (token !== crossToken) return;
    if (curGain(to.gain.gain) > .001) setGain(to.gain.gain, 0);
    to.el._wanted = true;
    if (Math.abs(to.el.currentTime - at) > .25) to.el.currentTime = at;
    to.el.addEventListener("playing", start, { once: true });
    to.el.play().then(() => { if (!to.el.seeking && to.el.readyState >= 3) start(); }).catch(() => {});
    setTimeout(start, 4000);
  };
  if (to.el._file !== PARTS[i].file) { to.el._file = PARTS[i].file; to.el.src = PARTS[i].file; }   // другой трек
  to.el.readyState >= 1 ? go() : to.el.addEventListener("loadedmetadata", go, { once: true });
}
function musicTick() {
  if (curPart < 0 || performance.now() - swapAt < XF * 1000 + 500) return;
  const el = players[active].el;
  if (!el.paused && el.currentTime >= partEnd(curPart, el) - XF) crossTo(curPart, true);
}
function setMusic(part) {
  initMusic();
  if (part === curPart) return;
  curPart = part;
  if (part >= 0) return crossTo(part);
  // −1 – тишина: обе дорожки плавно уходят
  if (!actx) return;
  ++crossToken;
  players.forEach(p => { p.el._wanted = false; ramp(p.gain.gain, 0, XF); setTimeout(() => { if (curPart < 0) p.el.pause(); }, XF * 1000 + 200); });
}
const SMAP = window.SOUNDMAP || {};
const chapter = p => C.music ? ((SMAP.music || [])[p] ?? C.music.pages[p] ?? 0) : 0;

$("#soundBtn").onclick = e => {
  e.stopPropagation();
  soundOn = !soundOn; e.currentTarget.classList.toggle("on", soundOn);
  toast(soundOn ? "Звук включён" : "Звук выключен");
  if (master) ramp(master.gain, soundOn ? MUSIC_VOL : 0, .4);
  SFX.setMuted(!soundOn);
};

/* =================== ЭКРАНЫ =================== */
function show(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === id));
}

/* ---------- обложка ---------- */
document.querySelectorAll(".sigil").forEach(s => s.onclick = e => { burst(e.clientX, e.clientY, 18); lightning(); });
$("#openBtn").onclick = () => { SFX.init(); SFX.ambience(.6, 4); setMusic(chapter(0)); lightning(); startPrologue(); };

/* ---------- пролог ---------- */
let prologueReady = false, prologueTimer = 0;
function startPrologue() {
  show("prologue");
  const box = $("#prologueText");
  // "\n" в тексте пролога – новая строка (с небольшим отступом)
  box.innerHTML = C.intro.split("\n").map(line => line.trim().split(" ").map(w => `<span class="w">${w}</span>`).join(" ")).join('<br><span class="gap"></span>');
  const words = [...box.querySelectorAll(".w")];
  prologueReady = false;
  const step = 170, total = 700 + words.length * step;
  words.forEach((w, i) => setTimeout(() => w.classList.add("in"), 700 + i * step));
  setTimeout(() => prologueReady = true, total);
  // при автопрокрутке после вступления легенда начинается сама
  clearTimeout(prologueTimer);
  prologueTimer = setTimeout(() => { if (autoOn && $("#prologue").classList.contains("active")) startReader(0); }, total + 3500);
}
$("#prologue").onclick = () => {
  if (!$("#prologue").classList.contains("active")) return;
  if (!prologueReady) { document.querySelectorAll("#prologueText .w").forEach(w => w.classList.add("in")); prologueReady = true; return; }
  clearTimeout(prologueTimer); startReader(0);
};

/* =================== ЧИТАЛКА =================== */
let zoomOn = true, autoOn = true;
let steps = [], cur = -1, curPage = -1, busy = false, autoTimer = 0;
const stage = $("#stage"), cam = $("#cam"), pageEl = $("#page"), img = $("#pageImg"), coversEl = $("#covers");
let covers = [], pageW = 0, pageH = 0;

function buildSteps() {
  steps = [];
  P.forEach((pg, p) => {
    pg.panels.forEach((_, k) => steps.push({ p, k }));
    // общий план страницы; в pacing.js "стр-0": [0] – без общего плана (сразу следующая страница)
    const ov = pace(p, -1);
    if (zoomOn && !(ov && ov[0] === 0)) steps.push({ p, k: -1 });
  });
}
buildSteps();
$("#progress").innerHTML = P.map(() => "<i></i>").join("");

function layout() {
  const W = stage.clientWidth, H = stage.clientHeight, A = P[curPage].w / P[curPage].h;
  pageW = Math.min(W * .94, H * .94 * A); pageH = pageW / A;
  pageEl.style.width = pageW + "px"; pageEl.style.height = pageH + "px";
}
function camTo(k, instant) {
  const W = stage.clientWidth, H = stage.clientHeight;
  let s, tx, ty;
  if (zoomOn && k >= 0) {
    const [x, y, w, h] = P[curPage].panels[k].map((v, i) => v / 100 * (i % 2 ? pageH : pageW));
    s = Math.max(.5, Math.min(W * .96 / w, H * .94 / h, 3));
    tx = W / 2 - (x + w / 2) * s; ty = H / 2 - (y + h / 2) * s;
  } else {
    s = Math.min(1, W * .94 / pageW, H * .94 / pageH);
    tx = (W - pageW * s) / 2; ty = (H - pageH * s) / 2;
  }
  if (instant) { cam.style.transition = "none"; requestAnimationFrame(() => requestAnimationFrame(() => { cam.style.transition = ""; cam.style.transitionDuration = camDur; })); }
  else { cam.style.transition = ""; cam.style.transitionDuration = camDur; }
  cam.style.transform = `translate(${tx}px,${ty}px) scale(${s})`;
}
addEventListener("resize", () => {
  resizeSky();
  if (cur >= 0 && curPage >= 0) { layout(); camTo(steps[cur].k, true); }
});

function makeCovers(p) {
  coversEl.innerHTML = "";
  covers = P[p].inner.map(([cx, cy, cw, ch]) => {
    const d = document.createElement("div");
    d.className = "cover instant";
    Object.assign(d.style, { left: cx + "%", top: cy + "%", width: cw + "%", height: ch + "%" });
    // «тьма»: заранее размытая и затемнённая копия страницы ровно под кадром (не дрожит при движении камеры)
    const gl = document.createElement("div");
    gl.className = "glass";
    Object.assign(gl.style, {
      backgroundImage: `url(${pageSrc(p)})`,
      width: 1e4 / cw + "%", height: 1e4 / ch + "%",
      left: -cx * 100 / cw + "%", top: -cy * 100 / ch + "%"
    });
    d.appendChild(gl);
    coversEl.appendChild(d);
    return d;
  });
  requestAnimationFrame(() => covers.forEach(c => c.classList.remove("instant")));
}

async function goto(i) {
  if (busy || i < 0) return;
  try { await gotoInner(i); } catch (e) { console.error(e); } finally { busy = false; }
}
async function gotoInner(i) {
  clearTimeout(autoTimer);
  if (i >= steps.length) return startEpilogue();
  busy = true;
  const st = steps[i];
  if (st.p !== curPage) {
    if (curPage >= 0) { pageEl.classList.add("fade"); SFX.play("page", .6); await wait(900); }
    curPage = st.p; img.src = pageSrc(st.p);
    try { await img.decode(); } catch (e) {}
    layout(); makeCovers(st.p);
    const openTo = st.k < 0 ? covers.length - 1 : st.k;
    covers.forEach((c, k) => { if (k < openTo || (i < cur && k <= openTo)) c.classList.add("open", "instant"); });
    camTo(-1, true);
    pageEl.classList.remove("fade");
    document.querySelectorAll("#progress i").forEach((d, k) => d.classList.toggle("done", k <= st.p));
    setMusic(chapter(st.p));
    SFX.ambience((SMAP.ambience || [])[st.p] ?? 1, 4);   // фон по страницам: после боя шторм стихает
    await wait(i < cur ? 200 : 700);
  }
  const forward = i > cur;
  cur = i;
  const pc = pace(st.p, st.k), camSec = CAM_SEC[(pc && pc[1]) || "n"];
  camDur = camSec + "s";
  // удар – когда камера почти подлетела (на быстрой камере – чуть позже её прилёта)
  const strikeMs = Math.max(900, camSec * 1000 - 150);
  covers.forEach((c, k) => {
    const shouldOpen = st.k < 0 || k <= st.k;
    if (shouldOpen && !c.classList.contains("open")) { strike(c, k, forward, strikeMs); }
    if (!shouldOpen) c.classList.remove("open", "instant", "armed");
  });
  camTo(st.k);
  panelSounds(st, forward, strikeMs);
  const isSlash = st.k >= 0 && slashOf(st.p, st.k);
  let hold = pc ? pc[0] * 1000 : st.k < 0 ? PAGE_MS : isSlash ? SLASH_MS : PANEL_MS;
  if (isSlash) hold = Math.max(hold, strikeMs + 2500);   // удар, рассечение и вопль должны успеть
  if (autoOn) autoTimer = setTimeout(() => autoOn && next(), hold);
  busy = false;
}
const next = () => goto(cur + 1);
const prev = () => goto(cur - 1);

// Звуки кадра (soundmap.js → panels). Петли (огонь, шёпот) звучат, пока кадр на экране.
// петли: звучат, пока кадр на экране (громкость). Остальные звуки – разовые.
const LOOP_LEVEL = { fire: .9, whispers: .55, wind: .6, windharsh: .6, drone: .5, drone2: .5, gulls: .5, oars: .7, heartloop: .8, rainmetal: .7 };
// запись звука в soundmap: "имя", "имя@сек" (задержка от начала кадра), "имя@сек:громкость" или "имя:громкость".
// Команды: "music=N" – сменить музыку (−1 – тишина), "storm=x" – громкость шторма, "shake" – тряска кадра,
// "flash" – вспышка молнии (без грома). Тоже можно с задержкой: "music=3@0.5", "shake@1.9".
function parseSnd(s) {
  const m = /^(\w+)(?:=(-?[\d.]+))?(?:@([\d.]+))?(?::([\d.]+))?$/.exec(s) || [, s];
  return { n: m[1], val: m[2] != null ? +m[2] : null, at: m[3] != null ? +m[3] * 1000 : null, v: m[4] != null ? +m[4] : null };
}
const COMMANDS = {
  music: s => setMusic(s.val),
  storm: s => SFX.ambience(s.val, 3),
  shake: () => { stage.classList.remove("shake"); void stage.offsetWidth; stage.classList.add("shake"); },
  flash: () => { const f = $("#flash"); f.classList.remove("on"); void f.offsetWidth; f.classList.add("on"); }
};
let panelLoops = [], lastHowl = -1e9;
function panelSounds(st, fresh, strikeMs = 1100) {
  const raw = st.k >= 0 ? (SMAP.panels || {})[`${st.p + 1}-${st.k + 1}`] || [] : [];
  const all = raw.map(parseSnd);
  // команды выполняются каждый раз (и при листании назад – чтобы музыка и шторм соответствовали кадру)
  all.filter(s => COMMANDS[s.n]).forEach(s => setTimeout(() => { if (steps[cur] === st) COMMANDS[s.n](s); }, s.at ?? 0));
  const names = all.map(s => s.n), list = all.filter(s => !COMMANDS[s.n] && !s.n.startsWith("mute_"));
  panelLoops.filter(n => !names.includes(n)).forEach(n => SFX.loop(n, 0, 1.5));
  const loops = list.filter(s => s.n in LOOP_LEVEL);
  panelLoops = loops.map(s => s.n);
  loops.forEach(s => setTimeout(() => SFX.loop(s.n, s.v ?? LOOP_LEVEL[s.n], 1.2), s.at || 0));
  // на кадре с разрезом крик босса звучит не сразу, а как ответ на удар (вместо вопля мелкой тени – см. strike)
  const hit = st.k >= 0 && slashOf(st.p, st.k);
  if (fresh) list.filter(s => !(s.n in LOOP_LEVEL)).forEach((s, i) => {
    if (s.n === "boss" && hit && s.at == null) return setTimeout(() => SFX.play("boss", s.v ?? 1), strikeMs + 150 + 200);
    setTimeout(() => SFX.play(s.n, s.v ?? .8), s.at ?? 500 + i * 350);
  });
  // «иногда, просто где тени в кадре» – далёкий вой; не чаще раза в 15 с
  if (fresh && names.includes("whispers") && !names.includes("mute_howl") && Math.random() < .35 && performance.now() - lastHowl > 15000) {
    lastHowl = performance.now();
    setTimeout(() => SFX.play("howl", .45), 1500 + Math.random() * 2500);
  }
}

// Открытие кадра.
// Кадр с ударом (slashes.js): росчерк летит по нарисованной линии – от начала к концу,
// тьма рассеивается от места удара, искры сыплются вдоль разреза.
// Остальные кадры: тьма мягко расходится из центра, несколько угольков.
// Звуки, которые звучат сами (удар, звон клинка, рассечение, вопль, рассеивание, хлёст, крик Матвея, случайный вой),
// можно выключить на кадре записью "mute_<имя>" в soundmap.js (в редакторе звуков – блок «Звучит само»).
const SLASH_VOL = 1.8;   // громкость удара меча (остальные звуки – 0,5…1,3)
const muted = (p, k, n) => ((SMAP.panels || {})[`${p + 1}-${k + 1}`] || []).includes("mute_" + n);
function strike(c, k, animate, strikeMs = 1100) {
  if (!animate) { c.classList.add("open"); return; }
  const M = n => muted(curPage, k, n), P_ = (n, v) => { if (!M(n)) SFX.play(n, v); };
  const [x, y, w, h] = P[curPage].inner[k].map((v, i) => v / 100 * (i % 2 ? pageH : pageW));
  const line = slashOf(curPage, k);
  if (!line) {
    c.style.setProperty("--ox", "50%"); c.style.setProperty("--oy", "50%");
    c.classList.add("open");
    P_("dispel", .5);
    embers(x + w / 2, y + h / 2, w * .5, h * .4, 8);
    return;
  }
  // удар врага (5-й элемент "enemy"): тёмный хлёст по линии, удар по герою – и его крик
  if (line[4] === "enemy") {
    c.classList.add("armed");
    if (!M("lash")) SFX.playAt("lash", strikeMs + 380, 1);       // пик – в момент, когда хлёст достаёт героя
    setTimeout(() => P_("hurt", 1), strikeMs + 440);
    setTimeout(() => { if (c.isConnected && c.classList.contains("armed")) { c.classList.remove("armed"); lashCover(c, line, x, y, w, h); } }, strikeMs);
    return;
  }
  // удар – когда камера уже подлетела к кадру (иначе росчерк смазывается движением)
  c.classList.add("armed");
  // удар меча – самый громкий звук легенды (просьба пользователя 01.12)
  if (!M("slash")) SFX.playAt("slash", strikeMs + 150, SLASH_VOL);     // пик удара – в середине росчерка (замах звучит заранее)
  setTimeout(() => P_("swordring", SLASH_VOL * .65), strikeMs);   // «соединять с ударом меча, сочнее будет» – звон клинка
  const bossHere = ((SMAP.panels || {})[`${curPage + 1}-${k + 1}`] || []).some(s => parseSnd(s).n === "boss");
  hewSounds(strikeMs + 150, 1, !bossHere && !M("scream"), !M("cleave"));
  const noDispel = M("dispel");
  setTimeout(() => { if (c.isConnected && c.classList.contains("armed")) { c.classList.remove("armed"); slashCover(c, line, x, y, w, h, noDispel); } }, strikeMs);
}
function slashCover(c, line, x, y, w, h, noDispel) {
  if (!noDispel) setTimeout(() => SFX.play("dispel", .9), 180);
  // линия разреза в пикселях страницы – ровно как нарисована в редакторе
  const [x0, y0, x1, y1] = line.map((v, i) => (i % 2 ? y + v / 100 * h : x + v / 100 * w));
  const dx = x1 - x0, dy = y1 - y0, ax = x0, ay = y0, bx = x1, by = y1;
  const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
  const thick = Math.max(2, Math.min(w, h) * .014);
  for (const cls of ["slash", "slash trail"]) {
    const s = document.createElement("span"); s.className = cls;
    Object.assign(s.style, { left: x0 + "px", top: y0 - thick / 2 + "px", width: len + "px", height: thick + "px",
      transform: `rotate(${ang}rad)` });
    s.style.setProperty("--rot", `rotate(${ang}rad)`);
    if (cls !== "slash") s.style.animationDelay = ".18s";
    coversEl.appendChild(s); setTimeout(() => s.remove(), 1500);
  }
  // тьма уходит от середины удара (в % от кадра)
  const mx = ((ax + bx) / 2 - x) / w * 100, my = ((ay + by) / 2 - y) / h * 100;
  c.style.setProperty("--ox", mx + "%"); c.style.setProperty("--oy", my + "%");
  setTimeout(() => {
    c.classList.add("open");
    for (let i = 0; i < 22; i++) {            // искры вдоль разреза, отлетают поперёк него
      const t = Math.random(), px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
      const side = Math.random() < .5 ? 1 : -1, n = ang + side * Math.PI / 2 + (Math.random() - .5) * .8;
      const d = 20 + Math.random() * Math.min(w, h) * .35;
      spark(px, py, Math.cos(n) * d + dx * .1, Math.sin(n) * d + dy * .1, Math.random() * .25);
    }
  }, 230);
}
// тень рассечена: сразу после пика удара – звук разреза, следом – её вопль
function hewSounds(peakMs, vol = 1, scream = true, cleave = true) {
  if (cleave) setTimeout(() => SFX.play("cleave", .9 * vol), peakMs + 40);
  if (scream) setTimeout(() => SFX.play("scream", .75 * vol), peakMs + 180);
}
// Удар врага: от начала линии к концу летит тёмное щупальце с красным отсветом,
// в точке попадания – вспышка, клочья тьмы, кадр вздрагивает. Тьма с кадра уходит от места попадания.
function lashCover(c, line, x, y, w, h) {
  const [x0, y0, x1, y1] = line.slice(0, 4).map((v, i) => (i % 2 ? y + v / 100 * h : x + v / 100 * w));
  const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
  const thick = Math.max(6, Math.min(w, h) * .05);
  const s = document.createElement("span"); s.className = "lash";
  Object.assign(s.style, { left: x0 + "px", top: y0 - thick / 2 + "px", width: len + "px", height: thick + "px", transform: `rotate(${ang}rad)` });
  coversEl.appendChild(s); setTimeout(() => s.remove(), 1600);
  c.style.setProperty("--ox", (x1 - x) / w * 100 + "%"); c.style.setProperty("--oy", (y1 - y) / h * 100 + "%");
  setTimeout(() => {                         // попадание
    c.classList.add("open");
    const hit = document.createElement("span"); hit.className = "lash-hit";
    Object.assign(hit.style, { left: x1 + "px", top: y1 + "px", width: thick * 6 + "px", height: thick * 6 + "px" });
    coversEl.appendChild(hit); setTimeout(() => hit.remove(), 900);
    for (let i = 0; i < 26; i++) {           // клочья тьмы разлетаются от точки удара
      const a = ang + (Math.random() - .5) * 2.4, d = 20 + Math.random() * Math.min(w, h) * .4;
      const e = document.createElement("span"); e.className = "spark shade-bit";
      e.style.left = x1 + "px"; e.style.top = y1 + "px";
      e.style.setProperty("--dx", Math.cos(a) * d + "px"); e.style.setProperty("--dy", Math.sin(a) * d + "px");
      e.style.animationDelay = Math.random() * .15 + "s";
      coversEl.appendChild(e); setTimeout(() => e.remove(), 1800);
    }
    stage.classList.remove("shake"); void stage.offsetWidth; stage.classList.add("shake");
  }, 380);
}
function spark(px, py, ddx, ddy, delay) {
  const e = document.createElement("span"); e.className = "spark";
  e.style.left = px + "px"; e.style.top = py + "px";
  e.style.setProperty("--dx", ddx + "px"); e.style.setProperty("--dy", ddy + "px");
  e.style.animationDelay = delay + "s";
  coversEl.appendChild(e); setTimeout(() => e.remove(), 2000);
}
function embers(cx, cy, rw, rh, n) {
  for (let i = 0; i < n; i++)
    spark(cx + (Math.random() - .5) * rw, cy + (Math.random() - .5) * rh, (Math.random() - .5) * 40, -30 - Math.random() * 60, Math.random() * .6);
}

function startReader(i) {
  if ($("#reader").classList.contains("active")) return;
  show("reader"); curPage = -1; cur = -1; SFX.init(); SFX.ambience(1);
  requestAnimationFrame(() => goto(i));
  if (!sessionStorage.hinted) { sessionStorage.hinted = 1; toast("Легенда листается сама.\nТап – дальше, слева – назад, пауза – наверху."); }
}

let touchX = null, swiped = false;
const reader = $("#reader");
reader.addEventListener("touchstart", e => { touchX = e.touches[0].clientX; swiped = false; }, { passive: true });
reader.addEventListener("touchend", e => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX; touchX = null;
  if (Math.abs(dx) > 50) { swiped = true; dx < 0 ? next() : prev(); }
});
reader.addEventListener("click", e => {
  if (swiped) { swiped = false; return; }
  if (e.target.closest(".controls")) return;
  e.clientX < innerWidth * .3 ? prev() : next();
});
addEventListener("keydown", e => {
  if (!$("#reader").classList.contains("active")) return;
  if (["ArrowRight", " ", "Enter"].includes(e.key)) { e.preventDefault(); next(); }
  if (e.key === "ArrowLeft") prev();
});

const ICON_PAUSE = '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>', ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
$("#autoBtn").onclick = e => {
  e.stopPropagation(); autoOn = !autoOn;
  e.currentTarget.classList.toggle("on", autoOn); e.currentTarget.innerHTML = autoOn ? ICON_PAUSE : ICON_PLAY;
  toast(autoOn ? "Автопрокрутка: легенда листается сама" : "Автопрокрутка выключена");
  clearTimeout(autoTimer);
  if (autoOn && !busy) next();
};
$("#zoomBtn").onclick = e => {
  e.stopPropagation(); const st = steps[cur];
  if (!st || busy) return;
  zoomOn = !zoomOn; e.currentTarget.classList.toggle("on", zoomOn);
  buildSteps();
  cur = steps.findIndex(s => s.p === st.p && s.k === (st.k < 0 ? P[st.p].panels.length - 1 : st.k));
  camTo(steps[cur].k);
  toast(zoomOn ? "Кадры приближаются" : "Вся страница целиком");
};

/* =================== ЭПИЛОГ =================== */
let epiIdx = -1, epiTimer = 0;
function startEpilogue() {
  clearTimeout(autoTimer); show("epilogue"); SFX.ambience(.45, 4); panelLoops.forEach(n => SFX.loop(n, 0)); panelLoops = []; setMusic(C.music ? C.music.epilogue : 0);
  $("#epilogueLines").innerHTML = C.epilogue.map(t => `<p>${t}</p>`).join("");
  $("#toFinale").classList.add("hidden");
  epiIdx = -1; epiTimer = setTimeout(epiNext, 1200);
}
function epiNext() {
  clearTimeout(epiTimer);
  const lines = document.querySelectorAll("#epilogueLines p");
  epiIdx++;
  if (epiIdx >= lines.length) { $("#toFinale").classList.remove("hidden"); return; }
  lines[epiIdx].classList.add("in");
  epiTimer = setTimeout(epiNext, readTime(C.epilogue[epiIdx]));
}
$("#epilogue").onclick = e => { if (e.target.id !== "toFinale" && epiIdx < C.epilogue.length) epiNext(); };
$("#toFinale").onclick = e => { e.stopPropagation(); startFinale(); };

/* =================== ФИНАЛ =================== */
function startFinale() {
  show("finale"); $("#finale").scrollTop = 0; SFX.ambience(.3, 4);
  if (isGift) { lightning(); burst(innerWidth / 2, innerHeight * .2, 40); }
}

// Две версии одного сайта: по ссылке с ключом ?g=<giftKey> – для Матвея (подзаголовок «ко дню рождения»,
// поздравление, торт, письмо, игра); без ключа – универсальная легенда, после эпилога строгий финал «Конец легенды».
const gr = C.greeting;
const isGift = new URLSearchParams(location.search).get("g") === C.giftKey;
if (isGift) $(".subtitle").textContent = C.subtitleGift;
if (!isGift) { ["#bdayBlock", "#letter", "#gameBlock"].forEach(s => $(s).remove()); $("#endTitle").hidden = false; $("#finale").classList.add("plain"); }
else $("#letter").innerHTML = gr.slice(0, -1).map(t => `<p>${t}</p>`).join("") + `<p class="sign">${gr[gr.length - 1]}</p>`;

// торт
const candles = [...document.querySelectorAll(".candle")];
candles.forEach(c => c.onclick = () => {
  if (c.classList.contains("out")) return;
  c.classList.add("out"); SFX.play("puff", .7);
  const r = c.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, 8);
  if (candles.every(x => x.classList.contains("out"))) {
    $("#cakeHint").textContent = "Желание загадано ⚔️ Оно обязательно сбудется";
    const cr = $("#cake").getBoundingClientRect(); burst(cr.left + cr.width / 2, cr.top + 40, 60);
  }
});

// игра: рассеять тени
const SHADE = `<svg viewBox="0 0 70 90"><defs><radialGradient id="shBody" cx="50%" cy="35%" r="65%">
  <stop offset="0" stop-color="#05080a"/><stop offset=".7" stop-color="#0a1014" stop-opacity=".95"/><stop offset="1" stop-color="#0a1014" stop-opacity="0"/></radialGradient>
  <radialGradient id="shEye"><stop offset="0" stop-color="#fff2c8"/><stop offset=".35" stop-color="#ffab45"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient></defs>
  <path d="M35 4 C16 4 10 22 10 38 C10 56 4 70 2 88 C12 80 16 86 24 80 C30 88 40 88 46 80 C54 86 58 80 68 88 C66 70 60 56 60 38 C60 22 54 4 35 4 Z" fill="url(#shBody)"/>
  <path d="M14 60 C6 66 4 74 0 76 M56 60 C64 66 66 74 70 76" stroke="#0a1014" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
  <g class="eyes"><circle cx="27" cy="30" r="6" fill="url(#shEye)"/><circle cx="43" cy="30" r="6" fill="url(#shEye)"/></g></svg>`;
const arena = $("#arena"); let caught = 0, spawned = 0, gameOn = false;   // всего теней ровно C.gameCount
if ($("#need")) $("#need").textContent = C.gameCount;
function spawnShade() {
  if (spawned >= C.gameCount) return;
  spawned++;
  const b = document.createElement("div"); b.className = "shade"; b.innerHTML = SHADE;
  const move = () => { b.style.left = Math.random() * (arena.clientWidth - 70) + "px"; b.style.top = Math.random() * (arena.clientHeight - 90) + "px"; };
  move(); arena.appendChild(b); SFX.play("whisper", .35);
  const iv = setInterval(move, 2400 + Math.random() * 1600);
  b.onclick = e => {
    if (b.classList.contains("gone")) return;
    clearInterval(iv); b.classList.add("gone"); burst(e.clientX, e.clientY, 14);
    SFX.playAt("slash", 0, 1.2); hewSounds(0, .6); setTimeout(() => SFX.play("dispel", .7), 120);
    setTimeout(() => b.remove(), 800);
    caught++; $("#caught").textContent = caught;
    if (caught >= C.gameCount) { lightning(); setTimeout(() => modal(C.secret), 800); }
    else if (arena.querySelectorAll(".shade:not(.gone)").length < 3) spawnShade();   // новая – только пока не вышли все 7
  };
}
if (arena) new IntersectionObserver(es => {
  if (es[0].isIntersecting && !gameOn) { gameOn = true; for (let i = 0; i < 3; i++) setTimeout(spawnShade, i * 450); }
}).observe(arena);

// для проверки: адрес с #s=<номер шага> сразу открывает читалку с этого шага
const dbg = location.hash.match(/^#s=(\d+)/);
if (dbg) { autoOn = false; $("#autoBtn").classList.remove("on"); setTimeout(() => startReader(+dbg[1])); }

$("#reread").onclick = () => { setMusic(chapter(0)); startReader(0); };

/* =================== МЕЛОЧИ =================== */
function burst(x, y, n) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span"); s.className = "spark";
    const a = Math.random() * 6.28, d = 30 + Math.random() * 90;
    Object.assign(s.style, { position: "fixed", left: x + "px", top: y + "px", zIndex: 30 });
    s.style.setProperty("--dx", Math.cos(a) * d + "px"); s.style.setProperty("--dy", Math.sin(a) * d + "px");
    document.body.appendChild(s); setTimeout(() => s.remove(), 1500);
  }
}
function modal(text) { $("#modalText").textContent = text; $("#modal").classList.remove("hidden"); }
$("#modalClose").onclick = () => $("#modal").classList.add("hidden");
let toastEl;
function toast(t) {
  if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; document.body.appendChild(toastEl); }
  toastEl.textContent = t; toastEl.classList.add("in");
  clearTimeout(toastEl._t); toastEl._t = setTimeout(() => toastEl.classList.remove("in"), 2800);
}
})();
