/* Paint Pot — app UI. Needs engine.js (window.PaintPotEngine). No build step, no dependencies. */
(function () {
  'use strict';

  const E = window.PaintPotEngine;
  const COLORS = ['red', 'yellow', 'blue', 'orange', 'green', 'purple'];
  const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  const DIFF_PIPS = { easy: 1, medium: 2, hard: 3 };
  const COUNT = ['no', 'one', 'two', 'three', 'four'];
  const SHARE_URL = 'https://mattbollington.github.io/paint-pot/'; // where shared results link to
  const MAP_EMOJI = ['🟨', '🟧', '🟥', '🟪'];
  const GIVEN_EMOJI = '⬜';

  const Cap = window.Capacitor;
  const Plugins = (Cap && Cap.Plugins) || {};
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false, addEventListener() {} };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const pad = n => String(n).padStart(2, '0');
  const sizeLabel = (rows, cols) => `${cols}×${rows}`; // width × height

  /* ---------------- storage ---------------- */
  const PREFIX = 'blend:'; // the game's old name; keep it so saved progress and streaks survive
  const Store = {
    get(key, fallback) {
      try { const raw = localStorage.getItem(PREFIX + key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
    },
    set(key, value) {
      const raw = JSON.stringify(value);
      try { localStorage.setItem(PREFIX + key, raw); } catch (e) { /* storage full or blocked */ }
      if (Plugins.Preferences) Plugins.Preferences.set({ key: PREFIX + key, value: raw }).catch(() => {});
    },
    remove(key) {
      try { localStorage.removeItem(PREFIX + key); } catch (e) {}
      if (Plugins.Preferences) Plugins.Preferences.remove({ key: PREFIX + key }).catch(() => {});
    },
    keys() {
      try { return Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).map(k => k.slice(PREFIX.length)); } catch (e) { return []; }
    },
    // iOS can clear WebView storage under pressure; native Preferences survives, so refill from it.
    async hydrate() {
      const P = Plugins.Preferences;
      if (!P) return;
      try {
        const { keys } = await P.keys();
        for (const k of keys) {
          if (!k.startsWith(PREFIX) || localStorage.getItem(k) != null) continue;
          const { value } = await P.get({ key: k });
          if (value != null) localStorage.setItem(k, value);
        }
      } catch (e) {}
    },
  };

  /* ---------------- time ---------------- */
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function keyToDate(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); }
  function msToMidnight() { const now = new Date(); const t = new Date(now); t.setHours(24, 0, 0, 0); return t - now; }
  function fmtCountdown(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }

  /* ---------------- settings ---------------- */
  const settings = Object.assign({ sound: true, haptics: true, symbols: false, theme: 'system' }, Store.get('settings', {}));
  function saveSettings() { Store.set('settings', settings); }
  function isDark() { return settings.theme === 'dark' || (settings.theme === 'system' && darkQuery.matches); }
  function applySettings() {
    const root = document.documentElement;
    if (settings.theme === 'system') delete root.dataset.theme; else root.dataset.theme = settings.theme;
    root.classList.toggle('symbols', !!settings.symbols);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark() ? '#13121B' : '#F1F0F6');
    if (Plugins.StatusBar) Plugins.StatusBar.setStyle({ style: isDark() ? 'DARK' : 'LIGHT' }).catch(() => {});
  }

  /* ---------------- sound: soft marimba notes, red/yellow/blue = C/E/G ---------------- */
  const Sound = {
    ctx: null,
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { this.ctx = new AC(); } catch (e) { return null; }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    },
    note(freq, { dur = 0.32, gain = 0.12, delay = 0, type = 'sine' } = {}) {
      if (!settings.sound) return;
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime + delay + 0.005;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(gain, t + 0.008);
      out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      out.connect(ctx.destination);
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq * 1.01, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.04);
      o.connect(out);
      o.start(t); o.stop(t + dur + 0.05);
      const og = ctx.createGain();
      og.gain.setValueAtTime(gain * 0.35, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      og.connect(ctx.destination);
      const o2 = ctx.createOscillator();
      o2.frequency.setValueAtTime(freq * 4, t);
      o2.connect(og);
      o2.start(t); o2.stop(t + 0.1);
    },
    place(v) { this.note([523.25, 659.25, 783.99][v]); },
    erase() { this.note(392, { dur: 0.12, gain: 0.05, type: 'triangle' }); },
    blend() { this.note(1046.5, { dur: 0.4, gain: 0.05, delay: 0.06 }); this.note(1318.5, { dur: 0.5, gain: 0.04, delay: 0.12 }); },
    error() { this.note(185, { dur: 0.22, gain: 0.09, type: 'triangle' }); },
    win() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.note(f, { dur: 0.7, gain: 0.1, delay: i * 0.085 }));
      [523.25, 783.99, 1046.5].forEach(f => this.note(f, { dur: 1.4, gain: 0.05, delay: 0.5 }));
    },
    star(i) { this.note([783.99, 987.77, 1174.66][i] || 1174.66, { dur: 0.45, gain: 0.09 }); },
    award() { [1046.5, 1318.5, 1567.98].forEach((f, i) => this.note(f, { dur: 0.6, gain: 0.07, delay: i * 0.07 })); },
  };

  /* ---------------- haptics ---------------- */
  function haptic(kind) {
    if (!settings.haptics) return;
    const H = Plugins.Haptics;
    if (H) {
      if (kind === 'success') H.notification({ type: 'SUCCESS' }).catch(() => {});
      else if (kind === 'error') H.notification({ type: 'WARNING' }).catch(() => {});
      else H.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
      return;
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(kind === 'success' ? [18, 50, 28] : kind === 'error' ? [28, 40, 28] : 7); } catch (e) {}
    }
  }

  /* ---------------- stats ---------------- */
  const DIST_LABELS = ['< 1 min', '1–2', '2–3', '3–5', '5+'];
  const stats = Object.assign(
    { played: 0, wins: 0, streak: 0, maxStreak: 0, lastWin: null, dist: [0, 0, 0, 0, 0], best: {}, totalTime: 0, practice: 0, solves: 0, history: [] },
    Store.get('stats', {})
  );
  function saveStats() { Store.set('stats', stats); }
  function currentStreak() {
    if (!stats.lastWin) return 0;
    const today = E.dateKey(new Date());
    const yest = E.dateKey(addDays(new Date(), -1));
    return stats.lastWin === today || stats.lastWin === yest ? stats.streak : 0;
  }
  function distBucket(ms) { const m = ms / 60000; return m < 1 ? 0 : m < 2 ? 1 : m < 3 ? 2 : m < 5 ? 3 : 4; }
  function recordDailyWin(puzzle, ms) {
    if (stats.lastWin === puzzle.key) return;
    const yest = E.dateKey(addDays(keyToDate(puzzle.key), -1));
    stats.streak = stats.lastWin === yest ? stats.streak + 1 : 1;
    stats.maxStreak = Math.max(stats.maxStreak, stats.streak);
    stats.lastWin = puzzle.key;
    stats.wins++;
    stats.dist[distBucket(ms)]++;
    stats.totalTime += ms;
    const prev = stats.best[puzzle.difficulty];
    if (!prev || ms < prev) stats.best[puzzle.difficulty] = ms;
    stats.history = (stats.history || []).concat(puzzle.key).slice(-400);
  }

  /* ---------------- journey: bigger and bigger boards ---------------- */
  const CHAPTERS = [
    { id: 'swatch', name: 'Swatch', rows: 3, cols: 3, levels: 4 },
    { id: 'sketch', name: 'Sketch', rows: 3, cols: 6, levels: 6 },
    { id: 'study', name: 'Study', rows: 6, cols: 6, levels: 10 },
    { id: 'canvas', name: 'Canvas', rows: 9, cols: 6, levels: 10 },
    { id: 'mural', name: 'Mural', rows: 9, cols: 9, levels: 10 },
    { id: 'fresco', name: 'Fresco', rows: 12, cols: 9, levels: 10 },
  ];
  const ENCORE = { id: 'encore', name: 'Encore', rows: 12, cols: 9, levels: Infinity };
  let acc = 1;
  for (const ch of CHAPTERS) { ch.first = acc; ch.last = acc + ch.levels - 1; acc += ch.levels; }
  const JOURNEY_LEVELS = acc - 1; // 50
  const JOURNEY_STARS = JOURNEY_LEVELS * 3;
  ENCORE.first = JOURNEY_LEVELS + 1;
  const SECONDS_PER_SQUARE = { easy: 2.5, medium: 4, hard: 6 };

  function levelInfo(L) {
    const ch = CHAPTERS.find(c => L >= c.first && L <= c.last) || ENCORE;
    const index = L - ch.first;
    let difficulty;
    if (ch === ENCORE) difficulty = L % 3 === 0 ? 'hard' : 'medium';
    else if (ch.id === 'swatch') difficulty = index <= 1 ? 'easy' : 'medium';
    else { const t = index / ch.levels; difficulty = t < 0.3 ? 'easy' : t < 0.7 ? 'medium' : 'hard'; }
    const par = L === 1 ? 45000 : Math.ceil((ch.rows * ch.cols * SECONDS_PER_SQUARE[difficulty]) / 15) * 15000;
    return { level: L, chapter: ch, index, difficulty, par };
  }
  // Level 1 is a hand-made 3×3 warm-up: the first move is the orange/green trick.
  //   R -o- Y -g- B
  //   B -p- R     Y
  //   Y     B     R
  function warmupPuzzle() {
    const dots = new Array(12).fill(-1);
    dots[0] = E.ORANGE; dots[2] = E.GREEN; dots[5] = E.PURPLE;
    return { rows: 3, cols: 3, difficulty: 'easy', seed: 3, solution: [0, 1, 2, 2, 0, 1, 1, 2, 0], givens: new Array(9).fill(-1), dots };
  }
  function levelPuzzle(info) {
    if (info.level === 1) return warmupPuzzle();
    const ch = info.chapter;
    return E.generate({ rows: ch.rows, cols: ch.cols, difficulty: info.difficulty, seed: E.hashString('blend-journey:' + info.level) /* keep: changing it changes every level */ });
  }

  const journey = Object.assign({ next: 1, stars: {}, best: {} }, Store.get('journey', {}));
  function saveJourney() { Store.set('journey', journey); }
  function starsFor(L) { return journey.stars[L] || 0; }
  function totalStars() { let s = 0; for (let L = 1; L <= JOURNEY_LEVELS; L++) s += starsFor(L); return s; }
  function chapterStars(ch) { let s = 0; for (let L = ch.first; L <= ch.last; L++) s += starsFor(L); return s; }
  function chapterDone(ch) { return journey.next > ch.last; }
  function recordJourneyWin() {
    const L = G.level;
    const criteria = [true, G.hints === 0, G.finalTime <= G.par];
    const stars = criteria.filter(Boolean).length;
    const prev = starsFor(L);
    journey.stars[L] = Math.max(prev, stars);
    if (!journey.best[L] || G.finalTime < journey.best[L]) journey.best[L] = G.finalTime;
    let finishedChapter = null;
    if (L === journey.next) {
      journey.next = L + 1;
      const ch = G.info.chapter;
      if (ch !== ENCORE && L === ch.last) finishedChapter = ch;
    }
    saveJourney();
    return { stars, prev, criteria, finishedChapter };
  }

  /* ---------------- achievements ---------------- */
  const ACHIEVEMENTS = [
    { id: 'first', name: 'First stroke', desc: 'Solve your first puzzle', mark: '1', c: [0, 1] },
    { id: 'ch-swatch', name: 'Swatch book', desc: 'Finish the 3×3 Swatch chapter', mark: '3×3', c: [1, 3], ch: 'swatch' },
    { id: 'ch-sketch', name: 'Sketchbook', desc: 'Finish the 6×3 Sketch chapter', mark: '6×3', c: [3, 0], ch: 'sketch' },
    { id: 'ch-study', name: 'Studio', desc: 'Finish the 6×6 Study chapter', mark: '6×6', c: [0, 5], ch: 'study' },
    { id: 'ch-canvas', name: 'Big canvas', desc: 'Finish the 6×9 Canvas chapter', mark: '6×9', c: [5, 2], ch: 'canvas' },
    { id: 'ch-mural', name: 'Muralist', desc: 'Finish the 9×9 Mural chapter', mark: '9×9', c: [2, 4], ch: 'mural' },
    { id: 'ch-fresco', name: 'Old master', desc: 'Finish the 9×12 Fresco chapter', mark: '9×12', c: [4, 1], ch: 'fresco' },
    { id: 'gold-frame', name: 'Gold frame', desc: 'Get 3 stars on every level of one chapter', mark: '★★★', c: [1, 3] },
    { id: 'stars-50', name: 'Star collector', desc: 'Earn 50 Journey stars', mark: '50', c: [3, 1], progress: () => [totalStars(), 50] },
    { id: 'stars-all', name: 'Constellation', desc: `Earn all ${JOURNEY_STARS} Journey stars`, mark: String(JOURNEY_STARS), c: [5, 1], progress: () => [totalStars(), JOURNEY_STARS] },
    { id: 'no-peek', name: 'No peeking', desc: 'Solve a 6×6 or bigger without hints', mark: '0', c: [2, 5] },
    { id: 'steady', name: 'Steady hand', desc: 'Solve a 6×6 or bigger without breaking a rule once', mark: '✓', c: [4, 2] },
    { id: 'quick', name: 'Quick brush', desc: 'Solve a 6×6 in under a minute', mark: '0:59', c: [0, 3] },
    { id: 'deep', name: 'Deep thinker', desc: 'Solve a hard puzzle without hints', mark: 'H', c: [5, 0] },
    { id: 'big-picture', name: 'Big picture', desc: 'Solve a 9×12 without hints', mark: '108', c: [2, 1] },
    { id: 'daily-1', name: 'Daily painter', desc: 'Solve a daily puzzle', mark: 'D', c: [1, 4] },
    { id: 'streak-7', name: 'Week of color', desc: 'Reach a 7-day daily streak', mark: '7', c: [3, 5], progress: () => [stats.maxStreak, 7] },
    { id: 'streak-30', name: 'Month of color', desc: 'Reach a 30-day daily streak', mark: '30', c: [5, 4], progress: () => [stats.maxStreak, 30] },
    { id: 'weekend', name: 'Weekend warrior', desc: 'Solve both hard dailies of one weekend', mark: 'S+S', c: [0, 2] },
    { id: 'practice-25', name: 'Practice makes paint', desc: 'Solve 25 practice puzzles', mark: '25', c: [4, 3], progress: () => [stats.practice, 25] },
    { id: 'night-owl', name: 'Night owl', desc: 'Solve a puzzle between midnight and 4 a.m.', mark: '☾', c: [2, 5] },
  ];
  const earned = Store.get('achievements', {});

  // ctx describes the puzzle just solved (or null when checking on start-up).
  function checkAchievements(ctx) {
    const hist = new Set(stats.history || []);
    const weekend = [...hist].some(k => keyToDate(k).getDay() === 0 && hist.has(E.dateKey(addDays(keyToDate(k), -1))));
    const big = ctx && ctx.rows * ctx.cols >= 36;
    const test = {
      first: () => stats.solves > 0,
      'gold-frame': () => CHAPTERS.some(ch => chapterStars(ch) === ch.levels * 3),
      'stars-50': () => totalStars() >= 50,
      'stars-all': () => totalStars() >= JOURNEY_STARS,
      'no-peek': () => big && ctx.hints === 0,
      steady: () => big && ctx.mistakes === 0,
      quick: () => ctx && ctx.rows === 6 && ctx.cols === 6 && ctx.time < 60000,
      deep: () => ctx && ctx.difficulty === 'hard' && ctx.hints === 0,
      'big-picture': () => ctx && ctx.rows * ctx.cols >= 108 && ctx.hints === 0,
      'daily-1': () => stats.wins > 0,
      'streak-7': () => stats.maxStreak >= 7,
      'streak-30': () => stats.maxStreak >= 30,
      weekend: () => weekend,
      'practice-25': () => stats.practice >= 25,
      'night-owl': () => ctx && new Date().getHours() < 4,
    };
    const fresh = [];
    for (const a of ACHIEVEMENTS) {
      if (earned[a.id]) continue;
      const ok = a.ch ? chapterDone(CHAPTERS.find(c => c.id === a.ch)) : test[a.id] && test[a.id]();
      if (ok) { earned[a.id] = Date.now(); fresh.push(a); }
    }
    if (fresh.length) Store.set('achievements', earned);
    return fresh;
  }

  function badgeHTML(a, small) {
    const got = !!earned[a.id];
    return `<span class="badge${got ? ' got' : ''}${small ? ' small' : ''}" style="--a:var(--${COLORS[a.c[0]]});--b:var(--${COLORS[a.c[1]]})" aria-hidden="true"><b>${esc(a.mark)}</b></span>`;
  }
  function awardRow(a) {
    const got = !!earned[a.id];
    let prog = '';
    if (!got && a.progress) {
      const [cur, goal] = a.progress();
      prog = `<span class="award-bar"><i style="width:${Math.min(100, (cur / goal) * 100)}%"></i></span><span class="award-count">${Math.min(cur, goal)} / ${goal}</span>`;
    } else if (!got && a.ch) {
      const ch = CHAPTERS.find(c => c.id === a.ch);
      const done = Math.max(0, Math.min(ch.levels, journey.next - ch.first));
      prog = `<span class="award-bar"><i style="width:${(done / ch.levels) * 100}%"></i></span><span class="award-count">${done} / ${ch.levels}</span>`;
    }
    return `<li class="award${got ? ' got' : ''}">${badgeHTML(a)}<div><strong>${esc(a.name)}</strong><span>${esc(a.desc)}</span>${prog}</div>${got ? '<span class="award-check" aria-label="Unlocked">✓</span>' : ''}</li>`;
  }
  function openAwards() {
    const n = ACHIEVEMENTS.filter(a => earned[a.id]).length;
    const sorted = ACHIEVEMENTS.slice().sort((x, y) => (earned[y.id] ? 1 : 0) - (earned[x.id] ? 1 : 0));
    Sheet.open(`
      <h2 class="sheet-title">Achievements</h2>
      <p class="sheet-sub">${n} of ${ACHIEVEMENTS.length} unlocked</p>
      <ul class="awards">${sorted.map(awardRow).join('')}</ul>
    `);
  }
  function freshAwardsHTML(list) {
    if (!list.length) return '';
    return `<div class="new-awards"><h3 class="eyebrow">New achievement${list.length > 1 ? 's' : ''}</h3>${list.map(a => `<div class="new-award">${badgeHTML(a)}<div><strong>${esc(a.name)}</strong><span>${esc(a.desc)}</span></div></div>`).join('')}</div>`;
  }

  /* ---------------- little UI helpers ---------------- */
  function pipsHTML(diff) {
    const n = DIFF_PIPS[diff] || 0;
    return `<span class="pips" aria-hidden="true">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
  }
  function diffHTML(diff) { return `${pipsHTML(diff)}<span>${DIFF_LABEL[diff]}</span>`; }
  function colorWord(c, plural) { return `<span class="cw" style="--c:var(--${COLORS[c]})"><i class="s${c}"></i>${COLORS[c]}${plural ? 's' : ''}</span>`; }
  function shapeKey() {
    return `<span class="shape-key">${[0, 1, 2].map(v => `<span><i class="s${v}" style="--c:var(--${COLORS[v]})"></i>${COLORS[v]}</span>`).join('')}</span>`;
  }
  function segHTML(segs) { return segs.map(s => (typeof s === 'string' ? esc(s) : colorWord(s.c, s.plural))).join(''); }
  const STAR_PATH = 'M12 2.6l2.85 5.9 6.45.9-4.7 4.5 1.15 6.4L12 17.3l-5.75 3 1.15-6.4-4.7-4.5 6.45-.9z';
  function starSVG(on, cls) { return `<svg class="star${on ? ' on' : ''}${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`; }
  function starsHTML(n, cls) { return [0, 1, 2].map(i => starSVG(i < n, cls)).join(''); }
  // A tiny picture of a board's shape, so each chapter shows how big it is.
  function miniGridHTML(rows, cols, locked) {
    let cells = '';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells += `<i class="p${(r * 2 + c) % 3}"></i>`;
    return `<span class="mini-grid${locked ? ' locked' : ''}" style="--r:${rows};--c:${cols}" aria-hidden="true">${cells}</span>`;
  }
  function rulesText(p) {
    const kr = p.cols / 3, kc = p.rows / 3;
    return kr === kc ? `${cap(COUNT[kr])} of each color in every row and column.` : `${cap(COUNT[kr])} of each color in every row, ${COUNT[kc]} in every column.`;
  }

  let toastTimer = null;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  const ICON = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  };

  /* ---------------- logo: three paints sliding together ---------------- */
  let logoSeq = 0;
  function logoSVG() {
    const id = 'lg' + (++logoSeq);
    return `<svg viewBox="0 0 120 120" aria-hidden="true">
      <defs><clipPath id="${id}r"><circle class="lc-r" r="27"/></clipPath><clipPath id="${id}y"><circle class="lc-y" r="27"/></clipPath></defs>
      <circle class="lc-r f-red" r="27"/><circle class="lc-y f-yellow" r="27"/><circle class="lc-b f-blue" r="27"/>
      <circle class="lc-y f-orange" r="27" clip-path="url(#${id}r)"/>
      <circle class="lc-b f-purple" r="27" clip-path="url(#${id}r)"/>
      <circle class="lc-b f-green" r="27" clip-path="url(#${id}y)"/>
      <g clip-path="url(#${id}r)"><circle class="lc-b f-mud" r="27" clip-path="url(#${id}y)"/></g>
    </svg>`;
  }
  const LOGO_POS = { r: [45, 47], y: [75, 47], b: [60, 73] };
  function placeLogo(svg, t) {
    const spread = 1 + (1 - t) * 0.85;
    for (const k of ['r', 'y', 'b']) {
      const [x, y] = LOGO_POS[k];
      const cx = 60 + (x - 60) * spread, cy = 56 + (y - 56) * spread;
      svg.querySelectorAll('.lc-' + k).forEach(c => { c.setAttribute('cx', cx.toFixed(2)); c.setAttribute('cy', cy.toFixed(2)); });
    }
  }
  function animateLogo(host) {
    host.innerHTML = logoSVG();
    const svg = host.querySelector('svg');
    if (reduceMotion.matches) { placeLogo(svg, 1); return; }
    const start = performance.now(), dur = 1100;
    const ease = x => 1 - Math.pow(1 - x, 3) * Math.cos(x * Math.PI * 1.5) * (1 - x * 0.2);
    (function frame(now) {
      const x = Math.min(1, (now - start) / dur);
      placeLogo(svg, Math.min(1.04, ease(x)));
      if (x < 1) requestAnimationFrame(frame); else placeLogo(svg, 1);
    })(start);
  }

  /* ---------------- screens ---------------- */
  let screen = 'home';
  function show(name) {
    screen = name;
    for (const s of ['home', 'journey', 'game']) $('#screen-' + s).hidden = s !== name;
  }

  /* ---------------- home ---------------- */
  function dailyState(puzzle) {
    const saved = Store.get('daily:' + puzzle.key, null);
    if (!saved || saved.seed !== puzzle.seed) return { status: 'new' };
    if (saved.done) return { status: 'done', saved };
    const touched = saved.grid && saved.grid.some((v, i) => v >= 0 && puzzle.givens[i] < 0);
    return { status: touched || saved.elapsed > 3000 ? 'progress' : 'new', saved };
  }

  function renderHome() {
    const now = new Date();
    const puzzle = E.dailyPuzzle(now);
    $('#daily-date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    $('#daily-num').textContent = '#' + puzzle.number;
    $('#daily-diff').innerHTML = diffHTML(puzzle.difficulty);

    const st = dailyState(puzzle);
    const status = $('#daily-status');
    const actions = $('#daily-actions');
    if (st.status === 'done') {
      const h = st.saved.hints;
      status.innerHTML = `Solved in <b>${fmtTime(st.saved.finalTime)}</b>${h ? ` with ${h} hint${h > 1 ? 's' : ''}` : ', no hints'}. Next one in <b class="countdown" data-countdown></b>`;
      actions.innerHTML = `<button class="btn btn-primary" data-act="share-daily">${ICON.share}Share</button><button class="btn btn-ghost" data-act="view-daily">View</button>`;
    } else if (st.status === 'progress') {
      status.innerHTML = `In progress, <b>${fmtTime(st.saved.elapsed || 0)}</b> on the clock.`;
      actions.innerHTML = `<button class="btn btn-primary" data-act="play-daily">Continue</button>`;
    } else {
      status.textContent = 'A fresh puzzle, the same for everyone today.';
      actions.innerHTML = `<button class="btn btn-primary" data-act="play-daily">Play</button>`;
    }
    tickCountdowns();

    const streak = currentStreak();
    $('#home-streak').innerHTML = `<span><b>${streak}</b>day streak</span><span><b>${stats.maxStreak}</b>best</span><span><b>${stats.wins}</b>solved</span>`;

    renderJourneyCard();

    for (const btn of $$('[data-practice]')) {
      const d = btn.dataset.practice;
      const saved = Store.get('practice:' + d, null);
      const resume = saved && !saved.done && saved.grid && saved.grid.some(v => v >= 0) ? '<span class="resume" title="In progress"></span>' : '';
      btn.innerHTML = `${pipsHTML(d)}<span>${DIFF_LABEL[d]}</span>${resume}`;
      btn.setAttribute('aria-label', `Practice ${DIFF_LABEL[d]}${resume ? ', in progress' : ''}`);
    }
  }

  function renderJourneyCard() {
    const info = levelInfo(journey.next);
    const ch = info.chapter;
    const encore = ch === ENCORE;
    const done = encore ? 0 : journey.next - ch.first;
    const pct = encore ? 100 : (done / ch.levels) * 100;
    $('#journey-card').innerHTML = `
      <div class="daily-meta"><span>Journey</span><span class="star-count">${starSVG(true, 'tiny')}${totalStars()} / ${JOURNEY_STARS}</span></div>
      <div class="journey-main">
        ${miniGridHTML(ch.rows, ch.cols)}
        <div class="journey-text">
          <h2 class="journey-title">${ch.name} <span>${sizeLabel(ch.rows, ch.cols)}</span></h2>
          <p class="daily-status">${encore ? `Endless big boards. Level ${journey.next}.` : `Level ${journey.next} of ${JOURNEY_LEVELS} · ${done} of ${ch.levels} in this chapter`}</p>
        </div>
      </div>
      <div class="bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <div class="daily-actions">
        <button class="btn btn-primary" data-act="journey-continue">${journey.next === 1 ? 'Start' : 'Play level ' + journey.next}</button>
        <button class="btn btn-ghost" data-act="journey-map">Map</button>
      </div>`;
  }

  function tickCountdowns() {
    const left = msToMidnight();
    for (const n of $$('[data-countdown]')) n.textContent = fmtCountdown(left);
  }

  /* ---------------- journey map ---------------- */
  function showJourney(scrollToCurrent) {
    show('journey');
    syncTimer();
    $('#journey-sub').innerHTML = `${starSVG(true, 'tiny')}${totalStars()} / ${JOURNEY_STARS} stars`;
    const chapters = CHAPTERS.slice();
    if (journey.next > JOURNEY_LEVELS) chapters.push(ENCORE);
    $('#chapters').innerHTML = chapters.map((ch, ci) => {
      const unlocked = journey.next >= ch.first;
      const head = `<header class="ch-head"><span class="ch-art">${miniGridHTML(ch.rows, ch.cols, !unlocked)}</span><div class="ch-name"><h3>${ch.name}</h3><span>${sizeLabel(ch.rows, ch.cols)} board${ch === ENCORE ? ' · endless' : ` · levels ${ch.first}–${ch.last}`}</span></div>${ch === ENCORE ? '' : `<span class="star-count">${starSVG(true, 'tiny')}${chapterStars(ch)}/${ch.levels * 3}</span>`}</header>`;
      if (!unlocked) {
        return `<section class="chapter locked">${head}<p class="ch-locked">${ICON.lock}Finish ${CHAPTERS[ci - 1].name} to unlock</p></section>`;
      }
      if (ch === ENCORE) {
        return `<section class="chapter current">${head}<p class="ch-note">You've finished the Journey. Keep going with fresh 9×12 boards.</p><button class="btn btn-primary btn-block" data-level="${journey.next}">Play level ${journey.next}</button></section>`;
      }
      let tiles = '';
      for (let L = ch.first; L <= ch.last; L++) {
        const state = L < journey.next ? 'done' : L === journey.next ? 'current' : 'locked';
        tiles += `<button class="lvl ${state}" data-level="${L}" ${state === 'locked' ? 'disabled' : ''} aria-label="Level ${L}${state === 'done' ? `, ${starsFor(L)} stars` : state === 'locked' ? ', locked' : ', next'}"><b>${L}</b><span class="lvl-stars">${state === 'done' ? starsHTML(starsFor(L), 'mini') : state === 'current' ? 'Play' : ''}</span></button>`;
      }
      return `<section class="chapter${journey.next >= ch.first && journey.next <= ch.last ? ' current' : ''}">${head}<div class="lvl-grid">${tiles}</div></section>`;
    }).join('');
    if (scrollToCurrent) {
      const cur = $('#chapters .chapter.current');
      if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center', behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' }), 0);
    } else $('#screen-journey').scrollTop = 0;
  }

  /* ---------------- timer ---------------- */
  const Timer = {
    base: 0, since: null,
    start(base) { this.base = base || 0; this.since = performance.now(); },
    pause() { if (this.since != null) { this.base += performance.now() - this.since; this.since = null; } },
    resume() { if (this.since == null) this.since = performance.now(); },
    get() { return this.base + (this.since != null ? performance.now() - this.since : 0); },
  };
  function canRun() { return G && !G.done && screen === 'game' && !Sheet.isOpen && document.visibilityState !== 'hidden'; }
  function syncTimer() { if (canRun()) Timer.resume(); else Timer.pause(); }

  /* ---------------- game ---------------- */
  let G = null;
  let batchSeq = 0;
  const boardEl = $('#board');

  function startDaily() {
    const puzzle = E.dailyPuzzle(new Date());
    loadGame({ mode: 'daily', puzzle, key: 'daily:' + puzzle.key, label: `Daily #${puzzle.number}`, sub: diffHTML(puzzle.difficulty), back: 'home' });
  }
  function startPractice(diff, fresh) {
    const key = 'practice:' + diff;
    let saved = Store.get(key, null);
    if (!saved || saved.done || fresh) {
      saved = { seed: (Math.random() * 4294967295) >>> 0 || 1 };
      Store.set(key, saved);
    }
    const puzzle = E.generate({ size: 6, difficulty: diff, seed: saved.seed });
    loadGame({ mode: 'practice', puzzle, key, label: 'Practice', sub: diffHTML(diff), diff, back: 'home' });
  }
  function startJourney(L, back) {
    L = Math.max(1, Math.min(L, journey.next));
    const info = levelInfo(L);
    const key = 'journey:' + L;
    const saved = Store.get(key, null);
    if (saved && saved.done) Store.remove(key); // replaying a finished level starts fresh, to chase stars
    const puzzle = levelPuzzle(info);
    loadGame({
      mode: 'journey', puzzle, key, level: L, info, par: info.par, back: back || 'journey',
      label: `Level ${L}`, sub: `${pipsHTML(info.difficulty)}<span>${info.chapter.name} · ${sizeLabel(puzzle.rows, puzzle.cols)}</span>`,
    });
  }

  function loadGame(cfg) {
    const p = cfg.puzzle;
    const size = p.rows * p.cols;
    const saved = Store.get(cfg.key, null);
    G = Object.assign({}, cfg, {
      grid: p.givens.slice(),
      editedAt: new Array(size).fill(0),
      undo: [], hints: 0, mistakes: 0, done: false, finalTime: 0, counted: false,
      els: null, cursor: Math.floor(size / 2), hint: null, result: null,
      prevGood: new Set(), prevBadEdges: new Set(), prevBadCells: new Set(),
    });
    let elapsed = 0;
    if (saved && saved.seed === p.seed && Array.isArray(saved.grid) && saved.grid.length === size) {
      saved.grid.forEach((v, i) => { if (p.givens[i] < 0 && v >= -1 && v <= 2) G.grid[i] = v; });
      if (Array.isArray(saved.editedAt)) G.editedAt = saved.editedAt.slice(0, size);
      G.hints = saved.hints || 0;
      G.mistakes = saved.mistakes || 0;
      G.done = !!saved.done;
      G.finalTime = saved.finalTime || 0;
      G.counted = !!saved.counted;
      elapsed = saved.elapsed || 0;
    }
    $('#game-label').textContent = cfg.label;
    $('#game-sub').innerHTML = cfg.sub || '';
    $('#game-back').setAttribute('aria-label', cfg.back === 'journey' ? 'Back to Journey map' : 'Back to home');
    buildBoard();
    show('game');
    Timer.start(elapsed);
    const res = refreshChecks(false);
    if (G.done || res.solved) { G.done = true; boardEl.classList.add('locked'); }
    renderMsg();
    updateControls();
    syncTimer();
    renderTimer();
    save();
  }

  function save() {
    if (!G) return;
    Store.set(G.key, {
      seed: G.puzzle.seed, grid: G.grid, editedAt: G.editedAt.map(Math.round),
      elapsed: Math.round(G.done ? G.finalTime : Timer.get()),
      hints: G.hints, mistakes: G.mistakes, done: G.done, finalTime: G.finalTime, counted: G.counted,
    });
  }

  /* All board geometry is in "width units": 100 = the board's width. CSS turns them into cqw. */
  function buildBoard() {
    const p = G.puzzle, rows = p.rows, cols = p.cols, geo = E.geometry(rows, cols);
    const gap = cols <= 3 ? 6 : cols <= 6 ? 3.2 : 2.6;
    const cell = (100 - gap * (cols - 1)) / cols;
    const step = cell + gap;
    const H = rows * cell + (rows - 1) * gap;
    const dot = cell * (cols <= 3 ? 0.3 : 0.42);
    const u = v => v.toFixed(3);
    G.geom = { gap, step, H };

    boardEl.innerHTML = '';
    boardEl.className = 'board';
    const aspect = (100 / H).toFixed(5);
    boardEl.style.setProperty('--aspect', aspect);
    $('#board-card').style.setProperty('--aspect', aspect);
    const els = { cells: [], dots: {}, bridges: {}, bands: [] };
    const frag = document.createDocumentFragment();

    for (const L of geo.lines) {
      const b = document.createElement('div');
      b.className = 'band';
      const off = L.index * step - gap / 2;
      if (L.kind === 'row') b.style.cssText = `--x:${u(-gap / 2)};--y:${u(off)};--w:${u(100 + gap)};--h:${u(cell + gap)}`;
      else b.style.cssText = `--x:${u(off)};--y:${u(-gap / 2)};--w:${u(cell + gap)};--h:${u(H + gap)}`;
      frag.appendChild(b);
      els.bands[L.id] = b;
    }
    for (const e of geo.edges) {
      if (p.dots[e.id] < 0) continue;
      const br = document.createElement('div');
      br.className = 'bridge';
      if (e.dir === 'h') br.style.cssText = `--x:${u((e.c + 1) * step - gap - cell * 0.3)};--y:${u(e.r * step + cell * 0.12)};--w:${u(gap + cell * 0.6)};--h:${u(cell * 0.76)}`;
      else br.style.cssText = `--x:${u(e.c * step + cell * 0.12)};--y:${u((e.r + 1) * step - gap - cell * 0.3)};--w:${u(cell * 0.76)};--h:${u(gap + cell * 0.6)}`;
      frag.appendChild(br);
      els.bridges[e.id] = br;
    }
    for (let i = 0; i < rows * cols; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      const d = document.createElement('div');
      d.className = 'cell' + (p.givens[i] >= 0 ? ' given' : '');
      d.dataset.i = i;
      d.setAttribute('role', 'gridcell');
      d.style.cssText = `--x:${u(c * step)};--y:${u(r * step)};--s:${u(cell)};--d:${((r + c) * 0.045).toFixed(3)}s`;
      d.innerHTML = '<span class="paint"></span><span class="sym"></span>';
      frag.appendChild(d);
      els.cells[i] = d;
    }
    for (const e of geo.edges) {
      const m = p.dots[e.id];
      if (m < 0) continue;
      const cx = e.dir === 'h' ? (e.c + 1) * step - gap / 2 : e.c * step + cell / 2;
      const cy = e.dir === 'h' ? e.r * step + cell / 2 : (e.r + 1) * step - gap / 2;
      const d = document.createElement('div');
      d.className = `dot m${m} ${e.dir}${m >= 3 ? ' mix' : ''}`;
      d.style.cssText = `--cx:${u(cx)};--cy:${u(cy)};--s:${u(dot)};--d:${((e.r + e.c) * 0.045).toFixed(3)}s`;
      const parts = m < 3 ? [m] : E.MIX_PARTS[m];
      d.innerHTML = `<span class="core">${parts.map(v => `<span class="sym s${v}"></span>`).join('')}</span>`;
      d.setAttribute('aria-hidden', 'true');
      frag.appendChild(d);
      els.dots[e.id] = d;
    }
    boardEl.appendChild(frag);
    G.els = els;
    for (let i = 0; i < rows * cols; i++) paintCell(i, false);
    updateCursor();
  }

  function dotsLabel(i) {
    const p = G.puzzle, geo = E.geometry(p.rows, p.cols);
    const names = geo.edges.filter(e => (e.a === i || e.b === i) && p.dots[e.id] >= 0).map(e => COLORS[p.dots[e.id]]);
    return names.length ? `, touches ${names.join(' and ')} dot${names.length > 1 ? 's' : ''}` : '';
  }
  function paintCell(i, animate) {
    const d = G.els.cells[i];
    const v = G.grid[i];
    const cols = G.puzzle.cols;
    d.dataset.v = v;
    d.querySelector('.sym').className = 'sym s' + v;
    const given = G.puzzle.givens[i] >= 0;
    d.setAttribute('aria-label', `Row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}: ${v < 0 ? 'empty' : COLORS[v]}${given ? ', fixed' : ''}${dotsLabel(i)}`);
    if (animate) { d.classList.remove('pop'); void d.offsetWidth; d.classList.add('pop'); }
  }

  function refreshChecks(live) {
    const p = G.puzzle, geo = E.geometry(p.rows, p.cols);
    const res = E.check(p, G.grid);
    let newGood = false, newBad = false;
    for (const e of geo.edges) {
      const dot = G.els.dots[e.id];
      if (!dot) continue;
      const good = res.goodEdges.has(e.id), bad = res.badEdges.has(e.id);
      if (good && !G.prevGood.has(e.id)) newGood = true;
      if (bad && !G.prevBadEdges.has(e.id)) newBad = true;
      if (good) {
        const a = COLORS[G.grid[e.a]], b = COLORS[G.grid[e.b]];
        dot.style.setProperty('--ring', `conic-gradient(from ${e.dir === 'h' ? 180 : -90}deg, var(--${a}) 0 50%, var(--${b}) 50% 100%)`);
        G.els.bridges[e.id].style.background = `linear-gradient(${e.dir === 'h' ? 90 : 180}deg, var(--${a}), var(--${b}))`;
      }
      if (live && !reduceMotion.matches && dot.animate) {
        if (good && !G.prevGood.has(e.id)) dot.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 450, easing: 'ease-out' });
        if (bad && !G.prevBadEdges.has(e.id)) dot.animate([{ transform: 'none' }, { transform: 'translateX(-14%)' }, { transform: 'translateX(14%)' }, { transform: 'translateX(-14%)' }, { transform: 'none' }], { duration: 360 });
      }
      dot.classList.toggle('good', good);
      dot.classList.toggle('bad', bad);
      G.els.bridges[e.id].classList.toggle('on', good);
    }
    G.els.cells.forEach((c, i) => {
      const bad = res.badCells.has(i);
      if (bad && !G.prevBadCells.has(i)) { newBad = true; if (live) { c.classList.remove('fresh'); void c.offsetWidth; c.classList.add('fresh'); } }
      c.classList.toggle('bad', bad);
    });
    G.prevGood = res.goodEdges; G.prevBadEdges = res.badEdges; G.prevBadCells = res.badCells;
    if (live) {
      if (newBad) { G.mistakes++; Sound.error(); haptic('error'); }
      else if (newGood) Sound.blend();
    }
    return res;
  }

  function setCell(i, v, opts) {
    opts = opts || {};
    if (!G || G.done || G.puzzle.givens[i] >= 0) return false;
    const prev = G.grid[i];
    if (prev === v) return false;
    G.grid[i] = v;
    if (opts.record !== false) G.undo.push({ i, prev, v, batch: opts.batch || ++batchSeq });
    G.editedAt[i] = Timer.get();
    paintCell(i, v >= 0);
    if (v >= 0) Sound.place(v); else Sound.erase();
    haptic('light');
    if (!G.counted && G.mode === 'daily') { G.counted = true; stats.played++; saveStats(); }
    if (G.hint) clearHint();
    const res = refreshChecks(true);
    save();
    updateControls();
    if (res.solved) win();
    return true;
  }

  function cycle(v) { return v >= 2 ? -1 : v + 1; }

  function undo() {
    if (!G || G.done || !G.undo.length) return;
    const batch = G.undo[G.undo.length - 1].batch;
    while (G.undo.length && G.undo[G.undo.length - 1].batch === batch) {
      const u = G.undo.pop();
      G.grid[u.i] = u.prev;
      G.editedAt[u.i] = Timer.get();
      paintCell(u.i, u.prev >= 0);
    }
    Sound.erase();
    haptic('light');
    if (G.hint) clearHint();
    refreshChecks(false);
    save();
    updateControls();
  }

  let clearArmed = null;
  function restart() {
    if (!G || G.done) return;
    const btn = $('#btn-clear');
    if (!clearArmed) {
      btn.classList.add('confirm');
      btn.querySelector('span').textContent = 'Sure?';
      clearArmed = setTimeout(disarmClear, 2600);
      return;
    }
    disarmClear();
    const batch = ++batchSeq;
    G.grid.forEach((v, i) => {
      if (G.puzzle.givens[i] < 0 && v >= 0) { G.undo.push({ i, prev: v, v: -1, batch }); G.grid[i] = -1; paintCell(i, false); }
    });
    if (G.hint) clearHint();
    Sound.erase();
    refreshChecks(false);
    save();
    updateControls();
  }
  function disarmClear() {
    clearTimeout(clearArmed);
    clearArmed = null;
    const btn = $('#btn-clear');
    btn.classList.remove('confirm');
    btn.querySelector('span').textContent = 'Restart';
  }

  function updateControls() {
    const live = G && !G.done;
    $('#btn-undo').disabled = !live || !G.undo.length;
    $('#btn-clear').disabled = !live || !G.grid.some((v, i) => v >= 0 && G.puzzle.givens[i] < 0);
    $('#btn-hint').disabled = !live;
  }

  /* ---------------- hints ---------------- */
  function showHint() {
    if (!G || G.done) return;
    clearHint();
    const h = E.hint(G.puzzle, G.grid);
    if (h.type === 'none') { toast('No hint right now'); return; }
    G.hints++;
    G.hint = h;
    save();
    G.els.cells[h.cell].classList.add('hint');
    for (const r of h.reasons || []) {
      (r.edges || []).forEach(id => G.els.dots[id] && G.els.dots[id].classList.add('hint'));
      if (r.line != null) G.els.bands[r.line].classList.add('on');
    }
    renderMsg();
    haptic('medium');
  }
  function clearHint() {
    if (!G || !G.els) return;
    G.hint = null;
    $$('.hint', boardEl).forEach(n => n.classList.remove('hint'));
    $$('.band.on', boardEl).forEach(n => n.classList.remove('on'));
    renderMsg();
  }
  function hintText(h) {
    if (h.type === 'mistake') return segHTML(["This square doesn't fit the solution. Try another color."]);
    const parts = h.reasons.map(r => segHTML(r.text));
    const selfContained = h.reasons.length === 1 && ['primary', 'neighbor', 'only'].includes(h.reasons[0].kind);
    if (!selfContained) parts.push(segHTML(['So this square is ', { c: h.color }, '.']));
    return parts.join(' ');
  }

  function renderMsg() {
    const msg = $('#msg');
    if (!G) { msg.innerHTML = ''; return; }
    if (G.done) {
      const extra = G.mode === 'journey' && G.result ? `${starsHTML(G.result.stars, 'mini')} <span>Solved in <b>${fmtTime(G.finalTime)}</b>.</span>` : `Solved in <b>${fmtTime(G.finalTime)}</b>.`;
      msg.innerHTML = `<div class="msg-card"><p class="msg-solved">${extra}</p><button class="btn btn-primary" data-act="result">${G.mode === 'journey' ? 'Next' : 'Results'}</button></div>`;
      return;
    }
    if (G.hint) {
      const h = G.hint;
      const btn = h.type === 'mistake' ? 'Clear it' : 'Fill it';
      msg.innerHTML = `<div class="msg-card" role="status"><p>${hintText(h)}</p><button class="btn btn-ghost" data-act="apply-hint">${btn}</button></div>`;
      return;
    }
    if (G.mode === 'journey' && G.level === 1) {
      const started = G.grid.some(v => v >= 0);
      msg.innerHTML = `<p class="msg-rules">${started
        ? 'One of each color in every row and column here. Stuck? Tap Hint.'
        : `Start with the top middle square. Which color is part of both ${colorWord(3)} and ${colorWord(4)}?`}</p>`;
      return;
    }
    const par = G.mode === 'journey' ? `<br>Stars: solve it, no hints, under <b>${fmtTime(G.par)}</b>.` : ' Each dot shows the mix of the squares it touches.';
    msg.innerHTML = `<p class="msg-rules">${rulesText(G.puzzle)}${par}</p>`;
  }

  function applyHint() {
    const h = G && G.hint;
    if (!h) return;
    setCell(h.cell, h.type === 'mistake' ? -1 : h.color);
  }

  /* ---------------- winning ---------------- */
  function win() {
    G.done = true;
    G.finalTime = Math.max(1000, Math.round(Timer.get()));
    Timer.pause();
    stats.solves = (stats.solves || 0) + 1;
    if (G.mode === 'daily') recordDailyWin(G.puzzle, G.finalTime);
    if (G.mode === 'practice') stats.practice++;
    saveStats();
    G.result = G.mode === 'journey' ? recordJourneyWin() : {};
    G.result.awards = checkAchievements({ rows: G.puzzle.rows, cols: G.puzzle.cols, difficulty: G.puzzle.difficulty, time: G.finalTime, hints: G.hints, mistakes: G.mistakes });
    save();
    clearHint();
    disarmClear();
    updateControls();
    boardEl.classList.add('locked');
    if (!reduceMotion.matches) boardEl.classList.add('won');
    Sound.win();
    haptic('success');
    burst();
    renderMsg();
    const cells = G.puzzle.rows * G.puzzle.cols;
    setTimeout(openResult, reduceMotion.matches ? 300 : 1100 + Math.min(600, cells * 4));
  }

  function solveMap(puzzle, editedAt) {
    const size = puzzle.rows * puzzle.cols;
    const free = [];
    for (let i = 0; i < size; i++) if (puzzle.givens[i] < 0) free.push(i);
    free.sort((a, b) => (editedAt[a] || 0) - (editedAt[b] || 0));
    const q = new Array(size).fill(-1);
    free.forEach((i, rank) => { q[i] = Math.min(3, Math.floor((rank * 4) / free.length)); });
    return q;
  }
  function shareText(info) {
    const { mode, puzzle, finalTime, hints, editedAt } = info;
    const cols = puzzle.cols;
    const head = mode === 'daily' ? `Paint Pot #${puzzle.number} · ${DIFF_LABEL[puzzle.difficulty]}`
      : mode === 'journey' ? `Paint Pot Journey · Level ${info.level} (${sizeLabel(puzzle.rows, puzzle.cols)}) ${'★'.repeat(info.stars)}${'☆'.repeat(3 - info.stars)}`
      : `Paint Pot practice · ${DIFF_LABEL[puzzle.difficulty]}`;
    const sub = `⏱️ ${fmtTime(finalTime)} · ${hints ? hints + ' hint' + (hints > 1 ? 's' : '') : 'no hints'}`;
    let grid = '';
    if (puzzle.rows * puzzle.cols <= 36) {
      const q = solveMap(puzzle, editedAt);
      const rows = [];
      for (let r = 0; r < puzzle.rows; r++) rows.push(q.slice(r * cols, r * cols + cols).map(x => (x < 0 ? GIVEN_EMOJI : MAP_EMOJI[x])).join(''));
      grid = rows.join('\n');
    }
    return [head, sub, grid ? '\n' + grid : '', SHARE_URL ? '\n' + SHARE_URL : ''].join('\n').trim();
  }
  function mapHTML(puzzle, editedAt) {
    const q = solveMap(puzzle, editedAt);
    return `<div class="solve-map" style="grid-template-columns:repeat(${puzzle.cols},18px)" aria-hidden="true">${q.map(x => `<i class="${x < 0 ? 'qg' : 'q' + x}"></i>`).join('')}</div>`;
  }

  async function share(text) {
    if (Plugins.Share) {
      try { await Plugins.Share.share({ text }); return; } catch (e) { return; }
    }
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (navigator.share && touch) {
      try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it anywhere.');
      return;
    } catch (e) { /* fall through */ }
    showShareFallback(text);
  }
  function showShareFallback(text) {
    const host = $('#sheet');
    let ta = host.querySelector('.share-fallback');
    if (!ta) {
      ta = document.createElement('textarea');
      ta.className = 'share-fallback';
      ta.readOnly = true;
      ta.id = 'share-text';
      ta.setAttribute('aria-label', 'Result to copy');
      (host.querySelector('.result') || host).appendChild(ta);
    }
    ta.value = text;
    ta.rows = text.split('\n').length + 1;
    ta.focus({ preventScroll: true });
    ta.select();
    ta.scrollTop = 0;
    ta.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    toast('Select and copy your result');
  }

  function praise(ms, hints) {
    if (!hints && ms < 90000) return 'Masterpiece';
    if (!hints && ms < 180000) return 'Beautifully blended';
    if (!hints) return 'Fresh paint';
    return 'Nicely mixed';
  }

  function statTiles() {
    const winPct = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
    const t = (v, l) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`;
    return `<div class="tiles">${t(stats.played, 'Played')}${t(winPct, 'Win %')}${t(currentStreak(), 'Streak')}${t(stats.maxStreak, 'Best streak')}</div>`;
  }

  function openResult() {
    if (!G || !G.done) return;
    const awards = (G.result && G.result.awards) || [];
    if (G.mode === 'journey') { openJourneyResult(awards); return; }
    const info = { mode: G.mode, puzzle: G.puzzle, finalTime: G.finalTime, hints: G.hints, editedAt: G.editedAt };
    const daily = G.mode === 'daily';
    const sub = `${daily ? `Daily #${G.puzzle.number}` : 'Practice'} · ${DIFF_LABEL[G.puzzle.difficulty]} · ${G.hints ? G.hints + ' hint' + (G.hints > 1 ? 's' : '') : 'no hints'}`;
    Sheet.open(`<div class="result">
      <h2 class="sheet-title">${praise(G.finalTime, G.hints)}</h2>
      <p class="result-time">${fmtTime(G.finalTime)}</p>
      <p class="result-sub">${sub}</p>
      ${mapHTML(G.puzzle, G.editedAt)}
      <p class="map-caption">Your solve path, from first squares (yellow) to last (purple)</p>
      ${freshAwardsHTML(awards)}
      ${daily ? statTiles() : ''}
      <div class="sheet-actions">
        <button class="btn btn-primary" data-act="share-current">${ICON.share}Share</button>
        ${daily ? '<button class="btn btn-ghost" data-act="journey-map">Journey</button>' : `<button class="btn btn-ghost" data-act="next-practice">Next puzzle</button>`}
      </div>
      ${daily ? '<p class="next-line">Next daily in <b class="countdown" data-countdown></b></p>' : ''}
    </div>`, { onShare: () => share(shareText(info)) });
    tickCountdowns();
    if (awards.length) { Sound.award(); haptic('success'); }
  }

  function openJourneyResult(awards) {
    const r = G.result || { stars: 1, criteria: [true, false, false] };
    const info = G.info, ch = info.chapter;
    const labels = ['Solved', 'No hints', `Under ${fmtTime(G.par)}`];
    const finished = r.finishedChapter;
    const nextCh = finished ? (CHAPTERS[CHAPTERS.indexOf(finished) + 1] || ENCORE) : null;
    const improved = r.stars > r.prev && r.prev > 0;
    const title = finished ? `${finished.name} complete` : r.stars === 3 ? 'Perfect' : improved ? 'New best' : praise(G.finalTime, G.hints);
    const unlockedHTML = nextCh ? `<div class="unlocked">${miniGridHTML(nextCh.rows, nextCh.cols)}<div><span class="eyebrow">Unlocked</span><strong>${nextCh.name} · ${sizeLabel(nextCh.rows, nextCh.cols)}</strong><span>${nextCh === ENCORE ? 'Endless big boards' : `Levels ${nextCh.first}–${nextCh.last}`}</span></div></div>` : '';
    const shareInfo = { mode: 'journey', puzzle: G.puzzle, finalTime: G.finalTime, hints: G.hints, editedAt: G.editedAt, level: G.level, stars: r.stars };
    Sheet.open(`<div class="result">
      <p class="eyebrow result-eyebrow">Level ${G.level} · ${ch.name} ${sizeLabel(G.puzzle.rows, G.puzzle.cols)}</p>
      <h2 class="sheet-title">${title}</h2>
      <div class="big-stars">${[0, 1, 2].map(i => `<span class="big-star" style="--i:${i}">${starSVG(r.criteria[i], 'big')}</span>`).join('')}</div>
      <ul class="criteria">${labels.map((l, i) => `<li class="${r.criteria[i] ? 'got' : ''}"><span aria-hidden="true">${r.criteria[i] ? '✓' : '–'}</span>${l}</li>`).join('')}</ul>
      <p class="result-time small">${fmtTime(G.finalTime)}</p>
      ${unlockedHTML}
      ${freshAwardsHTML(awards)}
      <div class="sheet-actions">
        <button class="btn btn-primary" data-act="journey-next">Level ${G.level + 1}</button>
        <button class="btn btn-ghost" data-act="journey-map">Map</button>
      </div>
      <div class="sheet-actions secondary">
        ${r.stars < 3 ? '<button class="btn btn-ghost" data-act="journey-replay">Replay for stars</button>' : ''}
        <button class="btn btn-ghost" data-act="share-current">${ICON.share}Share</button>
      </div>
    </div>`, { onShare: () => share(shareText(shareInfo)) });
    if (!reduceMotion.matches) {
      r.criteria.forEach((ok, i) => { if (ok) setTimeout(() => { Sound.star(i); haptic('light'); }, 250 + i * 220); });
    }
    if (awards.length) setTimeout(() => { Sound.award(); haptic('success'); }, 1000);
  }

  /* ---------------- sheets ---------------- */
  const Sheet = {
    isOpen: false,
    ctx: {},
    open(html, ctx) {
      const s = $('#sheet'), b = $('#backdrop');
      this.ctx = ctx || {};
      s.innerHTML = `<div class="sheet-grip" aria-hidden="true"></div><button class="icon-btn sheet-close" data-act="close-sheet" aria-label="Close">${ICON.close}</button>${html}`;
      s.hidden = false; b.hidden = false;
      s.scrollTop = 0;
      this.isOpen = true;
      syncTimer();
      requestAnimationFrame(() => requestAnimationFrame(() => { s.classList.add('open'); b.classList.add('open'); }));
      setTimeout(() => { const f = s.querySelector('.btn-primary') || s.querySelector('.sheet-close'); if (f) f.focus({ preventScroll: true }); }, 350);
    },
    close() {
      if (!this.isOpen) return;
      const s = $('#sheet'), b = $('#backdrop');
      s.classList.remove('open'); b.classList.remove('open');
      this.isOpen = false;
      setTimeout(() => { if (!this.isOpen) { s.hidden = true; b.hidden = true; s.innerHTML = ''; } }, 340);
      if (this.ctx.onClose) this.ctx.onClose();
      this.ctx = {};
      syncTimer();
    },
  };

  const miniCell = v => `<span class="mc" style="--c:var(--${COLORS[v]})"><span class="sym s${v}"></span></span>`;
  const miniDot = m => `<span class="md m${m}${m >= 3 ? ' mix' : ''}" style="--c:var(--${COLORS[m]})">${(m < 3 ? [m] : E.MIX_PARTS[m]).map(v => `<span class="sym s${v}"></span>`).join('')}</span>`;
  function mixExample(a, b, m) {
    return `<div class="mix-ex"><div class="mix-pair">${miniCell(a)}${miniDot(m)}${miniCell(b)}</div><small>${a === b ? `${cap(COLORS[a])} dot: both ${COLORS[a]}` : `${cap(COLORS[a])} + ${COLORS[b]} = ${COLORS[m]}`}</small></div>`;
  }
  function shapesSwitch(id) {
    return `<button class="switch" id="${id}" role="switch" aria-checked="${!!settings.symbols}" data-setting="symbols" aria-label="Shapes for color-blind play"><i></i></button>`;
  }
  function openHelp() {
    Sheet.open(`
      <h2 class="sheet-title">How to play</h2>
      <ol class="rules">
        <li><span class="rule-n">1</span><div><strong>Paint every square</strong> red, yellow or blue. Tap a square to change its color, or drag to paint a few at once.</div></li>
        <li><span class="rule-n">2</span><div><strong>Two of each color</strong> in every row and every column (on a 6×6 board).</div></li>
        <li><span class="rule-n">3</span><div><strong>Dots show the mix</strong> of the two squares they sit between.</div></li>
      </ol>
      <div class="cb-row">
        <div><strong>Color-blind? Turn on shapes</strong>${shapeKey()}</div>
        ${shapesSwitch('help-shapes')}
      </div>
      <div class="mix-grid" style="margin-top:12px">${mixExample(0, 1, 3)}${mixExample(1, 2, 4)}${mixExample(0, 2, 5)}${mixExample(2, 2, 2)}</div>
      <div class="trick">
        <div class="mix-pair"><span class="mc empty">?</span>${miniDot(3)}<span class="mc target" style="--c:var(--yellow)"><span class="sym s1"></span></span>${miniDot(4)}<span class="mc empty">?</span></div>
        <p><strong>The trick:</strong> a square between an orange dot and a green dot must be yellow. It's the only color they share.</p>
      </div>
      <p class="help-note">Every puzzle has exactly one answer, and you never need to guess. A new daily puzzle every day, the same for everyone. The Journey grows from 3×3 boards up to 9×12.</p>
      <div class="sheet-actions"><button class="btn btn-ghost" data-act="tutorial">Try a warm-up</button><button class="btn btn-primary" data-act="close-sheet">Let's play</button></div>
    `);
    Store.set('seenHelp', true);
  }

  function openStats() {
    const max = Math.max(1, ...stats.dist);
    const today = Store.get('daily:' + E.dateKey(new Date()), null);
    const nowBucket = today && today.done ? distBucket(today.finalTime) : -1;
    const dist = stats.dist.map((v, i) => `<div class="dist-row"><span>${DIST_LABELS[i]}</span><div class="dist-bar${i === nowBucket ? ' now' : ''}" style="--w:${Math.max(8, (v / max) * 100)}%">${v}</div></div>`).join('');
    const best = ['easy', 'medium', 'hard'].map(d => `<div class="tile"><b>${stats.best[d] ? fmtTime(stats.best[d]) : '–'}</b><span>${DIFF_LABEL[d]}</span></div>`).join('');
    const jDone = Math.min(JOURNEY_LEVELS, journey.next - 1);
    Sheet.open(`
      <h2 class="sheet-title">Statistics</h2>
      ${statTiles()}
      <h3 class="eyebrow section-label">Daily solve times</h3>
      <div class="dist">${dist}</div>
      <h3 class="eyebrow section-label">Fastest daily</h3>
      <div class="best-row">${best}</div>
      <h3 class="eyebrow section-label">Journey</h3>
      <div class="best-row"><div class="tile"><b>${jDone}</b><span>Levels done</span></div><div class="tile"><b>${totalStars()}</b><span>Stars</span></div><div class="tile"><b>${ACHIEVEMENTS.filter(a => earned[a.id]).length}</b><span>Achievements</span></div></div>
      <p class="fine">${stats.practice} practice puzzle${stats.practice === 1 ? '' : 's'} solved</p>
    `);
  }

  function openSettings() {
    const sw = (name, title, desc) => `<div class="setting"><div><strong>${title}</strong><span>${desc}</span></div><button class="switch" id="set-${name}" role="switch" aria-checked="${!!settings[name]}" data-setting="${name}" aria-label="${title}"><i></i></button></div>`;
    Sheet.open(`
      <h2 class="sheet-title">Settings</h2>
      ${sw('symbols', 'Shapes for color-blind play', shapeKey() + '<br>Mixed dots show both shapes.')}
      ${sw('sound', 'Sound', 'Soft notes as you paint')}
      ${sw('haptics', 'Haptics', 'Light taps on phones that support it')}
      <div class="setting"><div><strong>Theme</strong></div><div class="seg" role="radiogroup" aria-label="Theme">${['system', 'light', 'dark'].map(t => `<button role="radio" aria-checked="${settings.theme === t}" data-theme-opt="${t}">${cap(t)}</button>`).join('')}</div></div>
      <p class="fine">No ads, no accounts, no tracking. Your progress stays on this device.</p>
    `);
  }

  /* ---------------- paint burst ---------------- */
  function burst() {
    if (reduceMotion.matches) return;
    const canvas = $('#fx');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rect = boardEl.getBoundingClientRect();
    const css = getComputedStyle(document.documentElement);
    const palette = COLORS.map(c => css.getPropertyValue('--' + c).trim());
    const parts = [];
    for (let k = 0; k < 110; k++) {
      const edge = Math.random();
      const x = rect.left + rect.width * (0.15 + Math.random() * 0.7);
      const y = rect.top + rect.height * (0.15 + Math.random() * 0.7);
      const a = Math.random() * Math.PI * 2;
      const sp = 4 + Math.random() * 9;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 6 - edge * 4, r: 3 + Math.random() * 7, c: palette[k % 6], life: 1 });
    }
    const start = performance.now();
    (function frame(now) {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, W, H);
      let alive = false;
      for (const p of parts) {
        p.vy += 0.42; p.vx *= 0.985; p.x += p.vx; p.y += p.vy;
        p.life = Math.max(0, 1 - t / 1.7);
        if (p.life <= 0 || p.y > H + 40) continue;
        alive = true;
        const speed = Math.hypot(p.vx, p.vy);
        ctx.save();
        ctx.globalAlpha = Math.min(1, p.life * 1.6);
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * (1 + Math.min(1.2, speed / 14)), p.r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (alive && t < 2) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
    })(start);
  }

  /* ---------------- input ---------------- */
  // Map a touch to the square under it, counting the gaps between squares
  // as part of the nearest square so near-misses on a phone still land.
  function cellAt(x, y) {
    const { rows, cols } = G.puzzle;
    const { gap, step, H } = G.geom;
    const r = boardEl.getBoundingClientRect();
    const px = ((x - r.left) / r.width) * 100, py = ((y - r.top) / r.width) * 100;
    if (px < -gap || px > 100 + gap || py < -gap || py > H + gap) return -1;
    const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
    return clamp(Math.floor((py + gap / 2) / step), rows) * cols + clamp(Math.floor((px + gap / 2) / step), cols);
  }

  let drag = null;
  boardEl.addEventListener('pointerdown', e => {
    if (!G) return;
    const i = cellAt(e.clientX, e.clientY);
    if (i < 0) return;
    const cellEl = G.els.cells[i];
    e.preventDefault();
    Sound.ensure();
    document.documentElement.classList.remove('kbd');
    G.cursor = i;
    if (G.done) return;
    if (G.puzzle.givens[i] >= 0) {
      cellEl.classList.remove('nudge'); void cellEl.offsetWidth; cellEl.classList.add('nudge');
      haptic('light');
      return;
    }
    const v = cycle(G.grid[i]);
    drag = { id: e.pointerId, v, batch: ++batchSeq, last: i, x: e.clientX, y: e.clientY };
    setCell(i, v, { batch: drag.batch });
    try { boardEl.setPointerCapture(e.pointerId); } catch (err) {}
  });
  boardEl.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || !G || G.done) return;
    // Walk from the last point to this one so a fast swipe doesn't skip squares.
    const cellPx = boardEl.getBoundingClientRect().width / G.puzzle.cols;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (cellPx / 3)));
    for (let s = 1; s <= steps; s++) {
      const i = cellAt(drag.x + (dx * s) / steps, drag.y + (dy * s) / steps);
      if (i < 0 || i === drag.last) continue;
      drag.last = i;
      if (G.puzzle.givens[i] < 0) setCell(i, drag.v, { batch: drag.batch });
    }
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const endDrag = e => { if (drag && e.pointerId === drag.id) drag = null; };
  boardEl.addEventListener('pointerup', endDrag);
  boardEl.addEventListener('pointercancel', endDrag);
  boardEl.addEventListener('contextmenu', e => e.preventDefault());

  function updateCursor() {
    if (!G || !G.els) return;
    G.els.cells.forEach((c, i) => c.classList.toggle('cursor', i === G.cursor));
  }

  document.addEventListener('keydown', e => {
    if (Sheet.isOpen) { if (e.key === 'Escape') Sheet.close(); return; }
    if (screen === 'journey' && e.key === 'Escape') { goHome(); return; }
    if (screen !== 'game' || !G) return;
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const { rows, cols } = G.puzzle;
    const r = Math.floor(G.cursor / cols), c = G.cursor % cols;
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    const key = e.key.toLowerCase();
    if (move) {
      e.preventDefault();
      document.documentElement.classList.add('kbd');
      G.cursor = Math.max(0, Math.min(rows - 1, r + move[0])) * cols + Math.max(0, Math.min(cols - 1, c + move[1]));
      updateCursor();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && key === 'z') { e.preventDefault(); undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const setKeys = { '1': 0, r: 0, '2': 1, y: 1, '3': 2, b: 2 };
    if (key in setKeys) { Sound.ensure(); setCell(G.cursor, setKeys[key]); document.documentElement.classList.add('kbd'); updateCursor(); return; }
    if (key === ' ' || key === 'enter') { if (e.target === boardEl || e.target === document.body) { e.preventDefault(); Sound.ensure(); setCell(G.cursor, cycle(G.grid[G.cursor])); } return; }
    if (key === 'backspace' || key === 'delete' || key === '0') { e.preventDefault(); setCell(G.cursor, -1); return; }
    if (key === 'z' || key === 'u') { undo(); return; }
    if (key === 'h') { showHint(); return; }
    if (key === 'escape') { if (G.hint) clearHint(); else goBack(); }
  });

  function leaveGame() {
    if (G) save();
    clearHint();
    disarmClear();
  }
  function goHome() {
    leaveGame();
    show('home');
    syncTimer();
    renderHome();
  }
  function goBack() {
    if (G && G.back === 'journey') { leaveGame(); showJourney(true); }
    else goHome();
  }

  /* One click handler for every data-act button */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-practice],[data-setting],[data-theme-opt],[data-level]');
    if (!t) return;
    Sound.ensure();
    if (t.dataset.practice) { startPractice(t.dataset.practice); return; }
    if (t.dataset.level) { if (!t.disabled) startJourney(+t.dataset.level, 'journey'); return; }
    if (t.dataset.setting) {
      const k = t.dataset.setting;
      settings[k] = !settings[k];
      $$(`[data-setting="${k}"]`).forEach(b => b.setAttribute('aria-checked', String(settings[k])));
      saveSettings(); applySettings();
      if (k === 'sound' && settings.sound) Sound.place(1);
      if (k === 'haptics' && settings.haptics) haptic('medium');
      return;
    }
    if (t.dataset.themeOpt) {
      settings.theme = t.dataset.themeOpt;
      $$('[data-theme-opt]').forEach(b => b.setAttribute('aria-checked', String(b === t)));
      saveSettings(); applySettings();
      return;
    }
    switch (t.dataset.act) {
      case 'close-sheet': Sheet.close(); break;
      case 'play-daily': Sheet.close(); startDaily(); break;
      case 'view-daily': startDaily(); break;
      case 'share-daily': {
        const puzzle = E.dailyPuzzle(new Date());
        const s = Store.get('daily:' + puzzle.key, null);
        if (s && s.done) share(shareText({ mode: 'daily', puzzle, finalTime: s.finalTime, hints: s.hints, editedAt: s.editedAt || [] }));
        break;
      }
      case 'share-current': if (Sheet.ctx.onShare) Sheet.ctx.onShare(); break;
      case 'next-practice': Sheet.close(); startPractice(G.diff, true); break;
      case 'journey-continue': startJourney(journey.next, 'home'); break;
      case 'journey-map': Sheet.close(); leaveGame(); showJourney(true); break;
      case 'journey-next': Sheet.close(); startJourney(G.level + 1, G.back); break;
      case 'journey-replay': Sheet.close(); startJourney(G.level, G.back); break;
      case 'tutorial': Sheet.close(); startJourney(1, screen === 'journey' ? 'journey' : 'home'); break;
      case 'result': openResult(); break;
      case 'apply-hint': applyHint(); break;
    }
  });

  $('#backdrop').addEventListener('click', () => Sheet.close());
  $('#home-help').addEventListener('click', openHelp);
  $('#home-awards').addEventListener('click', openAwards);
  $('#journey-awards').addEventListener('click', openAwards);
  $('#home-stats').addEventListener('click', openStats);
  $('#home-settings').addEventListener('click', openSettings);
  $('#game-back').addEventListener('click', goBack);
  $('#journey-back').addEventListener('click', goHome);
  $('#game-settings').addEventListener('click', openSettings);
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-clear').addEventListener('click', restart);
  $('#btn-hint').addEventListener('click', showHint);

  /* ---------------- clocks ---------------- */
  function renderTimer() {
    if (!G) return;
    $('#timer').textContent = fmtTime(G.done ? G.finalTime : Timer.get());
  }
  let lastDay = E.dateKey(new Date());
  setInterval(() => {
    if (screen === 'game') renderTimer();
    tickCountdowns();
    const today = E.dateKey(new Date());
    if (today !== lastDay) { lastDay = today; if (screen === 'home') renderHome(); }
  }, 250);
  setInterval(() => { if (canRun()) save(); }, 5000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (G) save(); }
    else if (screen === 'home') renderHome();
    syncTimer();
  });
  window.addEventListener('pagehide', () => { if (G) save(); });
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', applySettings);

  /* Android hardware back button */
  if (Plugins.App && Plugins.App.addListener) {
    Plugins.App.addListener('backButton', () => {
      if (Sheet.isOpen) Sheet.close();
      else if (screen === 'game') goBack();
      else if (screen === 'journey') goHome();
      else if (Plugins.App.exitApp) Plugins.App.exitApp();
    });
  }

  /* Keep the last two weeks of daily boards, drop older ones */
  function pruneOld() {
    const cutoff = E.dateKey(addDays(new Date(), -14));
    for (const k of Store.keys()) if (k.startsWith('daily:') && k.slice(6) < cutoff) Store.remove(k);
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    await Store.hydrate();
    Object.assign(settings, Store.get('settings', {}));
    Object.assign(stats, Store.get('stats', {}));
    Object.assign(journey, Store.get('journey', {}));
    Object.assign(earned, Store.get('achievements', {}));
    if (!stats.solves) stats.solves = stats.wins + stats.practice + Math.max(0, journey.next - 1);
    applySettings();
    pruneOld();
    checkAchievements(null); // quietly award anything already earned (e.g. after an update)
    renderHome();
    animateLogo($('#home-logo'));
    if (Plugins.SplashScreen) Plugins.SplashScreen.hide().catch(() => {});
    if (!Store.get('seenHelp', false)) setTimeout(openHelp, reduceMotion.matches ? 100 : 900);
    const devHost = /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.)/.test(location.hostname);
    if ('serviceWorker' in navigator && !isNative && !devHost && !window.PAINTPOT_SINGLE_FILE && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  boot();
})();
