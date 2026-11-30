// ЗВУКОВОЙ ДИЗАЙН (без музыки – она в app.js).
// Если имя звука есть в content.js → soundFiles ({ имя: число вариантов }), играют файлы
// audio/sfx/<имя>-1.mp3 … <имя>-N.mp3 (каждый раз случайный вариант, не повторяя предыдущий),
// иначе – синтезированная заглушка (Web Audio). Файлы готовит tools/prepare_sounds.py.
// Петли: один вариант – крутится по кругу; несколько (шёпот вдалеке) – «россыпь»: случайные куски
// вступают с перекрытием в разных местах стереопанорамы.
//
// Звуки:
//   фон (петли):  rain – дождь, sea – прибой и ветер, fire – треск огня в фонаре,
//                 whispers – тени переговариваются вдалеке (неразборчивый шёпот со всех сторон)
//   события:      thunder – гром, slash – взмах клинка, clang – звон металла после удара,
//                 dispel – тьма рассеивается, step – шаг по мокрому камню, drip – капля,
//                 whisper – шёпот тени совсем рядом, clink – постукивание металла фонаря, grip – рука сжимает рукоять, heart – удар сердца,
//                 page – смена страницы, puff – задуть свечу,
//                 cleave – клинок рассекает тень надвое, scream – вопль изрубленной тени,
//                 rainmetal – капли дождя по металлу (петля), scrape – скрежет когтей по камню,
//                 lash – хлёст тьмы (удар врага), hurt – крик Матвея от удара,
//                 howl – далёкий вой тени (иногда на кадрах с тенями), boss – крик босса
window.SFX = (() => {
  let ctx = null, out = null, muted = false;
  const buffers = {};          // имя → [AudioBuffer, ...] из файлов (пусто – файлов нет, играет синтез)
  const loading = {};          // имя → Promise загрузки
  const lastVar = {};          // имя → последний сыгранный вариант
  const loops = {};            // имя → { gain, stop }

  function init() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain(); out.gain.value = muted ? 0 : 1;
    // общий компрессор, чтобы гром и удары не «рвали» динамики телефона
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    out.connect(comp); comp.connect(ctx.destination);
    Object.entries((window.CONTENT || {}).soundFiles || {}).forEach(([n, k]) => loading[n] = load(n, k));
    return ctx;
  }
  async function load(name, count) {
    const list = await Promise.all(Array.from({ length: count }, async (_, i) => {
      try {
        const r = await fetch(`${window.SFX_BASE || ""}audio/sfx/${name}-${i + 1}.mp3`);
        if (!r.ok) throw 0;
        const data = await r.arrayBuffer();
        // старый Safari умеет decodeAudioData только с колбэками
        return await new Promise((ok, no) => { const p = ctx.decodeAudioData(data, ok, no); if (p && p.then) p.then(ok, no); });
      } catch (e) { return null; }
    }));
    buffers[name] = list.filter(Boolean);
  }
  function pick(name) {                 // случайный вариант, не тот же, что в прошлый раз
    const list = buffers[name]; if (!list || !list.length) return null;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === lastVar[name]) i = (i + 1) % list.length;
    lastVar[name] = i; return list[i];
  }
  function setMuted(m) {
    muted = m;
    if (out) out.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, .15);
  }

  /* ---------- кирпичики синтеза ---------- */
  const noiseBuf = {};
  function noise(kind = "white", sec = 2) {
    const key = kind + sec;
    if (noiseBuf[key]) return noiseBuf[key];
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }
      else if (kind === "pink") { b0 = .997 * b0 + w * .029591; b1 = .985 * b1 + w * .032534; b2 = .95 * b2 + w * .048056; d[i] = (b0 + b1 + b2 + w * .1848) * .5; }
      else d[i] = w;
    }
    return noiseBuf[key] = b;
  }
  function src(buf, loop) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = !!loop; return s; }
  function filt(type, f, q = 1) { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; }
  function amp(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function chain(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; }
  function env(g, t, a, peak, d) {   // атака a, затухание d (экспонента)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  /* ---------- синтезированные заглушки ---------- */
  const SYN = {
    rain(dst) {          // ровный шум ливня + редкие отдельные капли
      const s = src(noise("pink", 4), true);
      chain(s, filt("highpass", 700), filt("lowpass", 7000), amp(.45), dst); s.start();
      const s2 = src(noise("white", 3), true);
      chain(s2, filt("bandpass", 3500, .6), amp(.06), dst); s2.start();
      let alive = true;
      (function tick() { if (!alive) return; SYN.drip(dst, .05 + Math.random() * .05, 2500 + Math.random() * 2500); setTimeout(tick, 60 + Math.random() * 260); })();
      return () => { alive = false; s.stop(); s2.stop(); };
    },
    sea(dst) {           // низкий гул прибоя, накатывает волнами
      const s = src(noise("brown", 6), true), f = filt("lowpass", 420), g = amp(.5);
      const lfo = ctx.createOscillator(), lg = amp(.35); lfo.frequency.value = .09;
      lfo.connect(lg); lg.connect(g.gain);
      chain(s, f, g, dst); s.start(); lfo.start();
      return () => { s.stop(); lfo.stop(); };
    },
    fire(dst) {          // тихое гудение пламени + потрескивания
      const s = src(noise("brown", 3), true);
      chain(s, filt("bandpass", 300, .7), amp(.5), dst); s.start();
      let alive = true;
      (function crack() {
        if (!alive) return;
        const t = ctx.currentTime, c = src(noise("white", 1)), g = amp(0);
        chain(c, filt("bandpass", 1500 + Math.random() * 3000, 2), g, dst);
        env(g, t, .002, .25 + Math.random() * .4, .02 + Math.random() * .05); c.start(t, Math.random()); c.stop(t + .12);
        setTimeout(crack, 40 + Math.random() * (Math.random() < .3 ? 500 : 150));
      })();
      return () => { alive = false; s.stop(); };
    },
    // Шёпот-заглушка: «слоги» из шипящего шума с формантой, разбросанные по стерео.
    // Настоящий шёпот звучит лучше – это только чтобы было слышно, где он будет.
    whisper(dst, vol = .6, pan = (Math.random() - .5) * 1.6) {
      const t0 = ctx.currentTime, p = ctx.createStereoPanner ? ctx.createStereoPanner() : amp(1);
      if (p.pan) p.pan.value = pan;
      p.connect(dst);
      const syl = 3 + Math.floor(Math.random() * 5);
      let t = t0;
      for (let i = 0; i < syl; i++) {
        const len = .08 + Math.random() * .18;
        const s = src(noise("white", 2)), f = filt("bandpass", 1800 + Math.random() * 2600, 3 + Math.random() * 4), g = amp(0);
        f.frequency.setValueAtTime(f.frequency.value, t); f.frequency.linearRampToValueAtTime(f.frequency.value * (.7 + Math.random() * .6), t + len);
        chain(s, f, g, p); env(g, t, len * .35, vol * (.4 + Math.random() * .6), len);
        s.start(t, Math.random()); s.stop(t + len * 1.6 + .05);
        t += len * (.7 + Math.random() * .5) + (Math.random() < .2 ? .15 : 0);
      }
    },
    whispers(dst) {      // далёкий хор шёпота: отдельные фразы то слева, то справа
      let alive = true;
      (function phrase() {
        if (!alive) return;
        SYN.whisper(dst, .25 + Math.random() * .3);
        setTimeout(phrase, 350 + Math.random() * 1400);
      })();
      return () => { alive = false; };
    },
    cleave(dst) {        // разрыв: шум с рваной громкостью + глухой низ
      const t = ctx.currentTime, s = src(noise("white", 1)), f = filt("bandpass", 1400, 1.2), g = amp(0);
      f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(600, t + .35);
      chain(s, f, g, dst);
      g.gain.setValueAtTime(0, t);
      for (let i = 0; i < 14; i++) g.gain.setValueAtTime((1 - i / 14) * (.3 + Math.random() * .7) * .7, t + i * .022);
      g.gain.linearRampToValueAtTime(0, t + .36); s.start(t); s.stop(t + .4);
      const o = ctx.createOscillator(), og = amp(0); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + .2);
      chain(o, og, dst); env(og, t, .005, .5, .25); o.start(t); o.stop(t + .35);
    },
    scream(dst) {        // визг: пила с дрожанием высоты через «гласную»
      const t = ctx.currentTime, d = .7 + Math.random() * .5, f0 = 700 + Math.random() * 500;
      const o = ctx.createOscillator(); o.type = "sawtooth";
      o.frequency.setValueAtTime(f0 * .8, t); o.frequency.linearRampToValueAtTime(f0, t + .08); o.frequency.exponentialRampToValueAtTime(f0 * .45, t + d);
      const vib = ctx.createOscillator(), vg = amp(f0 * .04); vib.frequency.value = 9 + Math.random() * 5; vib.connect(vg); vg.connect(o.frequency);
      const g = amp(0), f1 = filt("bandpass", 1100, 4), f2 = filt("bandpass", 2600, 5), mix = amp(1);
      o.connect(f1); o.connect(f2); f1.connect(mix); f2.connect(mix); chain(mix, g, dst);
      env(g, t, .05, .5, d); o.start(t); vib.start(t); o.stop(t + d + .1); vib.stop(t + d + .1);
      const n = src(noise("white", 2)), ng = amp(0); chain(n, filt("highpass", 3000), ng, dst); env(ng, t, .05, .08, d); n.start(t); n.stop(t + d);
    },
    lash(dst) {          // хлёст тьмы: низкий тяжёлый «вжух» и глухой удар
      const t = ctx.currentTime, s = src(noise("brown", 2)), f = filt("lowpass", 300), g = amp(0);
      f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(1500, t + .3); f.frequency.exponentialRampToValueAtTime(150, t + .7);
      chain(s, f, g, dst); env(g, t, .25, 1.2, .5); s.start(t); s.stop(t + .9);
      setTimeout(() => SYN.step(dst), 300);
    },
    hurt(dst) {          // вскрик-стон: «гласная» из пилы с падением высоты
      const t = ctx.currentTime, o = ctx.createOscillator(); o.type = "sawtooth";
      o.frequency.setValueAtTime(190, t); o.frequency.linearRampToValueAtTime(220, t + .06); o.frequency.exponentialRampToValueAtTime(110, t + .45);
      const g = amp(0), f1 = filt("bandpass", 650, 5), f2 = filt("bandpass", 1150, 6), m = amp(1);
      o.connect(f1); o.connect(f2); f1.connect(m); f2.connect(m); chain(m, g, dst); env(g, t, .02, .9, .45); o.start(t); o.stop(t + .55);
    },
    rainmetal(dst) {     // дождь по металлу фонаря: частые тонкие «тинь» на разной высоте
      let alive = true;
      (function drop() {
        if (!alive) return;
        const tt = ctx.currentTime, f0 = 2200 + Math.random() * 3800, vol = .05 + Math.random() * .12;
        [[1, 1], [2.76, .5], [5.4, .25]].forEach(([m, a]) => {
          const o = ctx.createOscillator(), g = amp(0); o.frequency.value = f0 * m;
          chain(o, g, dst); env(g, tt, .001, vol * a, .05 + Math.random() * .12); o.start(tt); o.stop(tt + .25);
        });
        setTimeout(drop, 40 + Math.random() * 220);
      })();
      return () => { alive = false; };
    },
    scrape(dst) {        // скрежет когтей по камню: рваный шум с «зубцами» и гулом
      const t0 = ctx.currentTime, d = 1.1, s = src(noise("white", 2)), f = filt("bandpass", 900, 3), g = amp(0);
      f.frequency.setValueAtTime(600, t0); f.frequency.linearRampToValueAtTime(1600, t0 + d);
      chain(s, f, g, dst); g.gain.setValueAtTime(0, t0);
      for (let i = 0; i < 40; i++) g.gain.setValueAtTime((.25 + Math.random() * .75) * .8 * Math.sin(Math.PI * i / 40), t0 + i * d / 40);
      g.gain.linearRampToValueAtTime(0, t0 + d + .05); s.start(t0); s.stop(t0 + d + .1);
      const r = src(noise("brown", 2)), rg = amp(0); chain(r, filt("lowpass", 250), rg, dst); env(rg, t0, .1, .9, d); r.start(t0); r.stop(t0 + d + .2);
    },
    clatter(dst) {       // фонарь бьётся о камни: глухой удар + два металлических звяка (пока нет файла)
      SYN.step(dst); SYN.clang(dst, .3); setTimeout(() => SYN.clang(dst, .16), 150); setTimeout(() => SYN.clang(dst, .08), 330);
    },
    howl(dst) { SYN.scream(dst); },   // заглушки: пока файлов нет – тот же синтез-визг
    boss(dst) { SYN.scream(dst); },
    thunder(dst, vol = 1) {   // треск разряда, потом долгий раскат
      const t = ctx.currentTime;
      const c = src(noise("white", 2)), cg = amp(0);
      chain(c, filt("lowpass", 3000), cg, dst); env(cg, t, .01, .5 * vol, .35); c.start(t); c.stop(t + .6);
      const r = src(noise("brown", 6)), f = filt("lowpass", 900), g = amp(0);
      f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(120, t + 4.5);
      chain(r, f, g, dst); env(g, t + .05, .25, 1.4 * vol, 4.5); r.start(t); r.stop(t + 5.5);
    },
    slash(dst) {         // свист клинка: полосовой шум с быстрым подъёмом и спадом частоты
      const t = ctx.currentTime, s = src(noise("white", 1)), f = filt("bandpass", 400, 1.6), g = amp(0);
      f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(3800, t + .16); f.frequency.exponentialRampToValueAtTime(900, t + .42);
      chain(s, f, g, dst); env(g, t, .07, .9, .38); s.start(t); s.stop(t + .6);
    },
    clang(dst, vol = .5) {  // звон стали: несколько негармоничных тонов с долгим затуханием
      const t = ctx.currentTime;
      [[523, 1], [1287, .6], [2374, .45], [3811, .3], [5120, .15]].forEach(([f, a]) => {
        const o = ctx.createOscillator(), g = amp(0); o.frequency.value = f * (1 + (Math.random() - .5) * .01);
        chain(o, g, dst); env(g, t, .003, a * vol * .35, 1.6 * (1.4 - a * .5)); o.start(t); o.stop(t + 2.5);
      });
      const c = src(noise("white", 1)), cg = amp(0); chain(c, filt("highpass", 2500), cg, dst); env(cg, t, .001, .3 * vol, .04); c.start(t); c.stop(t + .1);
    },
    dispel(dst, vol = .35) { // тьма рассеивается: мягкий низкий выдох
      const t = ctx.currentTime, s = src(noise("pink", 2)), f = filt("lowpass", 300), g = amp(0);
      f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(1400, t + .5); f.frequency.exponentialRampToValueAtTime(300, t + 1.2);
      chain(s, f, g, dst); env(g, t, .25, vol, 1); s.start(t); s.stop(t + 1.5);
    },
    step(dst) {          // тяжёлый сапог на мокрый камень: глухой удар + плеск
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), og = amp(0); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
      chain(o, og, dst); env(og, t, .004, .6, .18); o.start(t); o.stop(t + .3);
      const s = src(noise("white", 1)), g = amp(0); chain(s, filt("bandpass", 2200, .8), g, dst); env(g, t + .01, .01, .25, .22); s.start(t); s.stop(t + .4);
    },
    drip(dst, vol = .3, f0 = 1800) {   // капля: короткий тон с падением высоты
      const t = ctx.currentTime, o = ctx.createOscillator(), g = amp(0);
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * .4, t + .07);
      chain(o, g, dst); env(g, t, .002, vol, .09); o.start(t); o.stop(t + .15);
    },
    clink(dst) {         // постукивание металлической ручки фонаря – два лёгких удара
      [0, .23].forEach((d, i) => setTimeout(() => SYN.clang(dst, i ? .12 : .18), d * 1000));
    },
    grip(dst) {          // скрип кожаной перчатки на рукояти + щелчок гарды
      const t = ctx.currentTime, s = src(noise("white", 1)), f = filt("bandpass", 900, 6), g = amp(0);
      f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1300, t + .35);
      chain(s, f, g, dst); env(g, t, .12, .35, .3); s.start(t); s.stop(t + .5);
      setTimeout(() => SYN.clang(dst, .08), 380);
    },
    heart(dst) {         // два низких удара сердца
      [0, .28].forEach((d, i) => {
        const t = ctx.currentTime + d, o = ctx.createOscillator(), g = amp(0);
        o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(40, t + .15);
        chain(o, g, dst); env(g, t, .01, i ? .5 : .8, .22); o.start(t); o.stop(t + .4);
      });
    },
    page(dst) {          // смена страницы: низкий порыв
      const t = ctx.currentTime, s = src(noise("brown", 2)), f = filt("lowpass", 200), g = amp(0);
      f.frequency.setValueAtTime(150, t); f.frequency.exponentialRampToValueAtTime(700, t + .4); f.frequency.exponentialRampToValueAtTime(150, t + 1);
      chain(s, f, g, dst); env(g, t, .3, .7, .8); s.start(t); s.stop(t + 1.3);
    },
    puff(dst) {
      const t = ctx.currentTime, s = src(noise("white", 1)), g = amp(0);
      chain(s, filt("lowpass", 1200), g, dst); env(g, t, .02, .35, .25); s.start(t); s.stop(t + .4);
    }
  };

  /* ---------- управление ---------- */
  // разовый звук: файл, если есть, иначе синтез
  function play(name, vol = 1, skip = 0) {
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume();
    const g = amp(vol); g.connect(out);
    const b = pick(name);
    if (b) { const s = src(b); s.connect(g); s.start(0, Math.min(skip, b.duration - .05)); s.onended = () => g.disconnect(); }
    else if (loading[name] && !buffers[name]) loading[name].then(() => pick(name) && play(name, vol));  // ещё грузится
    else if (SYN[name]) SYN[name](g);
  }
  // У файлов некоторых звуков самый громкий момент стоит не в начале (удар мечом: замах, потом пик).
  // PEAK – где он в файле (секунды; так режет tools/prepare_sounds.py). playAt запускает звук так,
  // чтобы пик пришёлся ровно через ms миллисекунд; если времени на замах нет – начало пропускается.
  const PEAK = { slash: .9, lash: .6 };
  function playAt(name, ms, vol = 1) {
    const pk = (buffers[name] && buffers[name].length && PEAK[name]) || 0;
    const lead = ms / 1000 - pk;
    if (lead >= 0) setTimeout(() => play(name, vol), lead * 1000);
    else play(name, vol, -lead);
  }
  // «россыпь»: варианты вступают по очереди с перекрытием, каждый – в своей точке панорамы
  function scatter(name, dst) {
    let alive = true, timer = 0; const live = new Set();
    (function next() {
      if (!alive) return;
      const b = pick(name), p = ctx.createStereoPanner ? ctx.createStereoPanner() : amp(1), g = amp(.55 + Math.random() * .45);
      if (p.pan) p.pan.value = (Math.random() - .5) * 1.6;
      const s = src(b); chain(s, g, p, dst); s.start(); live.add(s);
      s.onended = () => { live.delete(s); p.disconnect(); };
      timer = setTimeout(next, (b.duration * (.45 + Math.random() * .4)) * 1000);
    })();
    return () => { alive = false; clearTimeout(timer); live.forEach(s => { try { s.stop(); } catch (e) {} }); };
  }
  // петля с плавным входом/выходом; level = 0 – выключить
  function loop(name, level, fade = 2) {
    if (!ctx) return;
    let L = loops[name];
    if (!L && level > 0) {
      const g = amp(0); g.connect(out);
      L = loops[name] = { g, stop: () => {} };
      const start = () => {
        if (loops[name] !== L) return;           // уже выключили, пока грузилось
        const list = buffers[name] || [];
        if (list.length > 1) L.stop = scatter(name, g);
        else if (list.length === 1) { const s = src(list[0], true); s.connect(g); s.start(0, Math.random() * list[0].duration); L.stop = () => s.stop(); }
        else if (SYN[name]) L.stop = SYN[name](g);
      };
      loading[name] && !buffers[name] ? loading[name].then(start) : start();
    }
    if (!L) return;
    const t = ctx.currentTime;
    L.g.gain.cancelScheduledValues(t); L.g.gain.setValueAtTime(L.g.gain.value, t);
    L.g.gain.linearRampToValueAtTime(level, t + fade);
    clearTimeout(L.off);
    if (level <= 0) L.off = setTimeout(() => { L.stop(); L.g.disconnect(); delete loops[name]; }, fade * 1000 + 100);
  }
  // фоновая атмосфера: общая громкость дождя и моря
  function ambience(level, fade = 2.5) { loop("rain", .55 * level, fade); loop("sea", .45 * level, fade); }

  // для проверки: сколько вариантов каждого звука загружено и какие петли играют
  const debug = () => ({ loaded: Object.fromEntries(Object.entries(buffers).map(([k, v]) => [k, v.length])), loops: Object.keys(loops) });
  const names = () => Object.keys(SYN);
  return { init, ctx: () => ctx, play, playAt, loop, ambience, setMuted, debug, names, get muted() { return muted; } };
})();
