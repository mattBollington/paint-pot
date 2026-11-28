/*
 * Paint Pot — puzzle engine.
 * Pure logic, no DOM. Runs in the browser (window.PaintPotEngine) and in Node (require).
 *
 * Colors: 0 red, 1 yellow, 2 blue. Mixes: 3 orange (R+Y), 4 green (Y+B), 5 purple (R+B).
 * A dot of a primary color (0-2) means both squares are that color.
 * Boards are rows × cols, both multiples of 3. Every row holds cols/3 of each color,
 * every column holds rows/3 of each color.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PaintPotEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RED = 0, YELLOW = 1, BLUE = 2, ORANGE = 3, GREEN = 4, PURPLE = 5;
  const COLOR_NAMES = ['red', 'yellow', 'blue', 'orange', 'green', 'purple'];
  const BIT = [1, 2, 4];
  const FULL = 7;
  const MIX_MASK = [1, 2, 4, 3, 6, 5];
  const MIX_PARTS = [[0, 0], [1, 1], [2, 2], [0, 1], [1, 2], [0, 2]];

  function mix(a, b) {
    if (a === b) return a;
    const s = BIT[a] | BIT[b];
    return s === 3 ? ORANGE : s === 6 ? GREEN : PURPLE;
  }
  function only(m) { return m === 1 ? 0 : m === 2 ? 1 : m === 4 ? 2 : -1; }

  /* ---------- seeded randomness ---------- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function range(n) { return Array.from({ length: n }, (_, i) => i); }

  /* ---------- board geometry ---------- */
  const geoCache = {};
  function geometry(rows, cols) {
    if (cols === undefined) cols = rows;
    const key = rows + 'x' + cols;
    if (geoCache[key]) return geoCache[key];
    const edges = [];
    const edgeAt = {};
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c < cols - 1) { edgeAt[i + ',' + (i + 1)] = edges.length; edges.push({ id: edges.length, a: i, b: i + 1, dir: 'h', r, c }); }
        if (r < rows - 1) { edgeAt[i + ',' + (i + cols)] = edges.length; edges.push({ id: edges.length, a: i, b: i + cols, dir: 'v', r, c }); }
      }
    }
    const lines = [];
    for (let r = 0; r < rows; r++) lines.push({ id: lines.length, kind: 'row', index: r, k: cols / 3, cells: range(cols).map(c => r * cols + c) });
    for (let c = 0; c < cols; c++) lines.push({ id: lines.length, kind: 'column', index: c, k: rows / 3, cells: range(rows).map(r => r * cols + c) });
    for (const L of lines) {
      L.edges = [];
      for (let p = 0; p < L.cells.length - 1; p++) L.edges.push(edgeAt[L.cells[p] + ',' + L.cells[p + 1]]);
    }
    return (geoCache[key] = { rows, cols, size: rows * cols, edges, lines });
  }
  function geoOf(p) { return geometry(p.rows, p.cols); }

  /* ---------- solutions ---------- */
  function randomSolution(rows, cols, rng) {
    const kr = cols / 3, kc = rows / 3;
    const g = new Array(rows * cols).fill(-1);
    const rc = range(rows).map(() => [0, 0, 0]);
    const cc = range(cols).map(() => [0, 0, 0]);
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    let budget = 400000;
    function bt(i) {
      if (i === rows * cols) return true;
      if (--budget < 0) return false;
      const r = (i / cols) | 0, c = i % cols;
      for (const v of orders[(rng() * 6) | 0]) {
        if (rc[r][v] < kr && cc[c][v] < kc) {
          g[i] = v; rc[r][v]++; cc[c][v]++;
          if (bt(i + 1)) return true;
          rc[r][v]--; cc[c][v]--; g[i] = -1;
        }
      }
      return false;
    }
    return bt(0) ? g : null;
  }

  /*
   * Whole-line reasoning: which colors can each square of a row/column still take,
   * given the line's counts and the dots inside it? Dynamic programming over
   * (reds so far, yellows so far, last color), so a 12-long line costs microseconds
   * instead of trying all 34,650 fillings. Returns per-square bitmasks, or null if impossible.
   */
  function lineOptions(L, dom, dots) {
    const n = L.cells.length, k = L.k, K = k + 1, S = K * K * 3;
    const bwd = new Array(n + 1);
    bwd[n] = new Uint8Array(S);
    for (let last = 0; last < 3; last++) bwd[n][(k * K + k) * 3 + last] = 1;
    for (let p = n - 1; p >= 0; p--) {
      const b = new Uint8Array(S), nb = bwd[p + 1];
      const d = dom[L.cells[p]], m = p > 0 ? dots[L.edges[p - 1]] : -1;
      for (let cR = 0; cR <= k; cR++) {
        for (let cY = 0; cY <= k; cY++) {
          const cB = p - cR - cY;
          if (cB < 0 || cB > k) continue;
          for (let last = 0; last < 3; last++) {
            if (p === 0 && last) continue;
            for (let v = 0; v < 3; v++) {
              if (!(d & BIT[v]) || (m >= 0 && mix(last, v) !== m)) continue;
              const nR = cR + (v === 0), nY = cY + (v === 1), nB = cB + (v === 2);
              if (nR > k || nY > k || nB > k) continue;
              if (nb[(nR * K + nY) * 3 + v]) { b[(cR * K + cY) * 3 + last] = 1; break; }
            }
          }
        }
      }
      bwd[p] = b;
    }
    if (!bwd[0][0]) return null;
    const union = new Array(n).fill(0);
    let cur = new Uint8Array(S);
    cur[0] = 1;
    for (let p = 0; p < n; p++) {
      const nxt = new Uint8Array(S), nb = bwd[p + 1];
      const d = dom[L.cells[p]], m = p > 0 ? dots[L.edges[p - 1]] : -1;
      for (let s = 0; s < S; s++) {
        if (!cur[s] || !bwd[p][s]) continue;
        const last = s % 3, cY = ((s / 3) | 0) % K, cR = (s / (3 * K)) | 0, cB = p - cR - cY;
        for (let v = 0; v < 3; v++) {
          if (!(d & BIT[v]) || (m >= 0 && mix(last, v) !== m)) continue;
          const nR = cR + (v === 0), nY = cY + (v === 1), nB = cB + (v === 2);
          if (nR > k || nY > k || nB > k) continue;
          const t = (nR * K + nY) * 3 + v;
          if (nb[t]) { nxt[t] = 1; union[p] |= BIT[v]; }
        }
      }
      cur = nxt;
    }
    return union;
  }

  /* ---------- logical solver (no guessing) ----------
   * level 1: dot rules + row/column counting
   * level 2: + whole-line reasoning
   * Returns 1 solved, 0 stuck, -1 contradiction. Mutates dom.
   */
  function initDomains(geo, givens) {
    const d = new Uint8Array(geo.size);
    for (let i = 0; i < geo.size; i++) d[i] = givens[i] >= 0 ? BIT[givens[i]] : FULL;
    return d;
  }

  function propagate(geo, dom, dots, level) {
    const { edges, lines } = geo;
    let changed = true;
    while (changed) {
      changed = false;
      for (let e = 0; e < edges.length; e++) {
        const m = dots[e];
        if (m < 0) continue;
        const a = edges[e].a, b = edges[e].b;
        let da = dom[a] & MIX_MASK[m], db = dom[b] & MIX_MASK[m];
        if (m >= 3) {
          if (only(da) >= 0) db &= ~da;
          if (only(db) >= 0) da &= ~db;
        }
        if (!da || !db) return -1;
        if (da !== dom[a]) { dom[a] = da; changed = true; }
        if (db !== dom[b]) { dom[b] = db; changed = true; }
      }
      for (const L of lines) {
        const k = L.k;
        for (let v = 0; v < 3; v++) {
          const bit = BIT[v];
          let fixed = 0, possible = 0;
          for (const i of L.cells) { const d = dom[i]; if (d === bit) fixed++; if (d & bit) possible++; }
          if (fixed > k || possible < k) return -1;
          if (fixed === k && possible > k) {
            for (const i of L.cells) if (dom[i] !== bit && (dom[i] & bit)) { dom[i] &= ~bit; changed = true; }
          } else if (possible === k && fixed < k) {
            for (const i of L.cells) if ((dom[i] & bit) && dom[i] !== bit) { dom[i] = bit; changed = true; }
          }
        }
      }
      if (!changed && level >= 2) {
        for (const L of lines) {
          const u = lineOptions(L, dom, dots);
          if (!u) return -1;
          for (let p = 0; p < L.cells.length; p++) {
            const i = L.cells[p];
            const nd = dom[i] & u[p];
            if (nd !== dom[i]) { dom[i] = nd; changed = true; }
          }
        }
      }
    }
    for (let i = 0; i < geo.size; i++) if (only(dom[i]) < 0) return 0;
    return 1;
  }

  function solves(geo, givens, dots, level) {
    return propagate(geo, initDomains(geo, givens), dots, level) === 1;
  }

  /* Brute-force solution counter (for tests). */
  function countSolutions(puzzle, limit) {
    limit = limit || 2;
    const geo = geoOf(puzzle);
    let count = 0;
    (function rec(dom) {
      const res = propagate(geo, dom, puzzle.dots, 1);
      if (res < 0) return;
      if (res === 1) { count++; return; }
      let best = -1, bestN = 9;
      for (let i = 0; i < geo.size; i++) {
        const d = dom[i];
        const c = (d & 1) + ((d >> 1) & 1) + ((d >> 2) & 1);
        if (c > 1 && c < bestN) { best = i; bestN = c; }
      }
      for (let v = 0; v < 3 && count < limit; v++) {
        if (dom[best] & BIT[v]) { const d2 = dom.slice(); d2[best] = BIT[v]; rec(d2); }
      }
    })(initDomains(geo, puzzle.givens));
    return count;
  }

  /* ---------- generator ---------- */
  const DIFFICULTY = {
    easy: { level: 1, extraDots: 0.35, extraGivens: 2 },
    medium: { level: 1, extraDots: 0.12, extraGivens: 0 },
    hard: { level: 2, extraDots: 0, extraGivens: 0 },
  };

  // opts: { rows, cols } or { size } for square boards; difficulty; seed
  function generate(opts) {
    const rows = opts.rows || opts.size || 6;
    const cols = opts.cols || opts.size || rows;
    const difficulty = DIFFICULTY[opts.difficulty] ? opts.difficulty : 'medium';
    const cfg = DIFFICULTY[difficulty];
    const geo = geometry(rows, cols);
    const baseSeed = (opts.seed >>> 0) || 1;
    const attempts = opts.attempts || 40;
    let fallback = null;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const rng = mulberry32((baseSeed + Math.imul(attempt, 0x9E3779B1)) >>> 0);
      const solution = randomSolution(rows, cols, rng);
      if (!solution) continue;
      const dots = geo.edges.map(e => mix(solution[e.a], solution[e.b]));
      const givens = solution.slice();

      // Strip clues while the puzzle stays solvable by pure logic at this level.
      // Order: given squares first, then same-color dots, then mixed dots, so the
      // finished puzzle leans on the mixing dots, which carry the best deductions.
      const cellOrder = shuffle(range(geo.size), rng);
      const primaryOrder = shuffle(geo.edges.map(e => e.id).filter(id => dots[id] < 3), rng);
      const mixedOrder = shuffle(geo.edges.map(e => e.id).filter(id => dots[id] >= 3), rng);
      for (const i of cellOrder) {
        const g = givens[i]; givens[i] = -1;
        if (!solves(geo, givens, dots, cfg.level)) givens[i] = g;
      }
      for (const id of primaryOrder.concat(mixedOrder)) {
        const m = dots[id]; dots[id] = -1;
        if (!solves(geo, givens, dots, cfg.level)) dots[id] = m;
      }

      // Easier puzzles get some clues back.
      if (cfg.extraDots > 0) {
        const removed = shuffle(geo.edges.map(e => e.id).filter(id => dots[id] < 0), rng);
        const addBack = Math.round(removed.length * cfg.extraDots);
        for (let i = 0; i < addBack; i++) {
          const e = geo.edges[removed[i]];
          dots[removed[i]] = mix(solution[e.a], solution[e.b]);
        }
      }
      if (cfg.extraGivens > 0) {
        const empties = shuffle(range(geo.size).filter(i => givens[i] < 0), rng);
        for (let i = 0; i < cfg.extraGivens && i < empties.length; i++) givens[empties[i]] = solution[empties[i]];
      }

      const puzzle = { rows, cols, difficulty, seed: baseSeed, solution, givens, dots };
      if (!fallback) fallback = puzzle;
      // Hard puzzles must actually need line reasoning.
      if (difficulty === 'hard' && solves(geo, givens, dots, 1)) continue;
      return puzzle;
    }
    return fallback;
  }

  /* ---------- hints: the next human-sized deduction ---------- */
  const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four'];

  function hintContext(puzzle, grid) {
    const geo = geoOf(puzzle);
    const dom = new Uint8Array(geo.size);
    const known = [];
    for (let i = 0; i < geo.size; i++) {
      const v = puzzle.givens[i] >= 0 ? puzzle.givens[i] : grid[i];
      dom[i] = v >= 0 ? BIT[v] : FULL;
      known[i] = v >= 0;
    }
    return { geo, dom, known, dots: puzzle.dots };
  }

  const HINT_RULES = [
    function primaryDot(ctx) {
      const out = [];
      ctx.geo.edges.forEach((e, id) => {
        const m = ctx.dots[id];
        if (m < 0 || m > 2) return;
        for (const cell of [e.a, e.b]) {
          if (ctx.dom[cell] !== BIT[m]) out.push({ cell, dom: BIT[m], reason: { kind: 'primary', edges: [id], text: ['The ', { c: m }, ' dot means both squares are ', { c: m }, '.'] } });
        }
      });
      return out;
    },
    function dotNeighbor(ctx) {
      const out = [];
      ctx.geo.edges.forEach((e, id) => {
        const m = ctx.dots[id];
        if (m < 3) return;
        const [p, q] = MIX_PARTS[m];
        for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) {
          const sx = only(ctx.dom[x]);
          if (sx < 0 || !(MIX_MASK[m] & BIT[sx])) continue;
          const other = only(MIX_MASK[m] & ~BIT[sx]);
          const nd = ctx.dom[y] & BIT[other];
          if (nd && nd !== ctx.dom[y]) {
            out.push({ cell: y, dom: nd, reason: { kind: 'neighbor', edges: [id], cells: [x], text: [{ c: m }, ' = ', { c: p }, ' + ', { c: q }, '. Its partner is ', { c: sx }, ', so this one is ', { c: other }, '.'] } });
          }
        }
      });
      return out;
    },
    function lineFull(ctx) {
      const out = [];
      for (const L of ctx.geo.lines) {
        for (let v = 0; v < 3; v++) {
          const bit = BIT[v];
          const fixed = L.cells.filter(i => ctx.dom[i] === bit).length;
          if (fixed !== L.k) continue;
          for (const i of L.cells) {
            if (ctx.dom[i] !== bit && (ctx.dom[i] & bit)) {
              out.push({ cell: i, dom: ctx.dom[i] & ~bit, reason: { kind: 'full', line: L.id, text: ['This ' + L.kind + ' already has ' + COUNT_WORDS[L.k] + ' ', { c: v, plural: L.k > 1 }, '.'] } });
            }
          }
        }
      }
      return out;
    },
    function lineOnly(ctx) {
      const out = [];
      for (const L of ctx.geo.lines) {
        for (let v = 0; v < 3; v++) {
          const bit = BIT[v];
          const fixed = L.cells.filter(i => ctx.dom[i] === bit).length;
          const cand = L.cells.filter(i => ctx.dom[i] !== bit && (ctx.dom[i] & bit));
          const need = L.k - fixed;
          if (need <= 0 || cand.length !== need) continue;
          for (const i of cand) {
            out.push({ cell: i, dom: bit, reason: { kind: 'only', line: L.id, text: ['This ' + L.kind + ' needs ' + COUNT_WORDS[need] + ' more ', { c: v, plural: need > 1 }, ', and only ' + (need === 1 ? 'this square' : 'these squares') + ' can still be ', { c: v }, '.'] } });
          }
        }
      }
      return out;
    },
    function dotPair(ctx) {
      const out = [];
      ctx.geo.edges.forEach((e, id) => {
        const m = ctx.dots[id];
        if (m < 3) return;
        const [p, q] = MIX_PARTS[m];
        for (const cell of [e.a, e.b]) {
          const nd = ctx.dom[cell] & MIX_MASK[m];
          if (nd && nd !== ctx.dom[cell]) {
            out.push({ cell, dom: nd, reason: { kind: 'pair', edges: [id], text: [{ c: m }, ' = ', { c: p }, ' + ', { c: q }, '.'] } });
          }
        }
      });
      return out;
    },
    function lineCombo(ctx) {
      const out = [];
      for (const L of ctx.geo.lines) {
        const u = lineOptions(L, ctx.dom, ctx.dots);
        if (!u) continue;
        for (let p = 0; p < L.cells.length; p++) {
          const i = L.cells[p];
          const nd = ctx.dom[i] & u[p];
          if (nd && nd !== ctx.dom[i]) {
            out.push({ cell: i, dom: nd, reason: { kind: 'combo', line: L.id, edges: L.edges.filter(id => ctx.dots[id] >= 0), text: ['Count the ways to fill this ' + L.kind + ' with ' + COUNT_WORDS[L.k] + ' of each color that fit its dots.'] } });
          }
        }
      }
      return out;
    },
  ];

  /*
   * hint(puzzle, grid) where grid[i] is -1 (empty) or 0..2.
   * Returns { type: 'mistake', cell } | { type: 'deduce', cell, color, reasons } | { type: 'none' }
   */
  function hint(puzzle, grid) {
    for (let i = 0; i < puzzle.solution.length; i++) {
      if (puzzle.givens[i] < 0 && grid[i] >= 0 && grid[i] !== puzzle.solution[i]) return { type: 'mistake', cell: i };
    }
    const ctx = hintContext(puzzle, grid);
    const reasons = Array.from({ length: ctx.geo.size }, () => []);
    for (let iter = 0; iter < 600; iter++) {
      let applied = false;
      for (const rule of HINT_RULES) {
        const changes = rule(ctx);
        if (!changes.length) continue;
        for (const ch of changes) {
          const nd = ctx.dom[ch.cell] & ch.dom;
          if (nd && nd !== ctx.dom[ch.cell]) { ctx.dom[ch.cell] = nd; reasons[ch.cell].push(ch.reason); }
        }
        applied = true;
        break;
      }
      if (!applied) return { type: 'none' };
      let best = -1;
      for (let i = 0; i < ctx.geo.size; i++) {
        if (!ctx.known[i] && only(ctx.dom[i]) >= 0 && (best < 0 || reasons[i].length < reasons[best].length)) best = i;
      }
      if (best >= 0) {
        const seen = new Set();
        const rs = reasons[best].filter(r => { const key = JSON.stringify(r.text) + r.line; if (seen.has(key)) return false; seen.add(key); return true; });
        return { type: 'deduce', cell: best, color: only(ctx.dom[best]), reasons: rs };
      }
    }
    return { type: 'none' };
  }

  /* Rate a puzzle by replaying the hint engine from the start. */
  function rate(puzzle) {
    const grid = puzzle.givens.slice();
    let steps = 0, total = 0, maxReasons = 0, combos = 0;
    for (;;) {
      const h = hint(puzzle, grid);
      if (h.type !== 'deduce') break;
      grid[h.cell] = h.color;
      steps++;
      total += h.reasons.length;
      maxReasons = Math.max(maxReasons, h.reasons.length);
      if (h.reasons.some(r => r.kind === 'combo')) combos++;
    }
    const solved = grid.every((v, i) => v === puzzle.solution[i]);
    return { solved, steps, avgReasons: steps ? total / steps : 0, maxReasons, combos };
  }

  /* ---------- live rule checking for the UI ---------- */
  function check(puzzle, grid) {
    const geo = geoOf(puzzle);
    const badEdges = new Set(), goodEdges = new Set(), badCells = new Set();
    geo.edges.forEach((e, id) => {
      const m = puzzle.dots[id];
      if (m < 0) return;
      const va = grid[e.a], vb = grid[e.b];
      if ((va >= 0 && !(MIX_MASK[m] & BIT[va])) || (vb >= 0 && !(MIX_MASK[m] & BIT[vb]))) badEdges.add(id);
      else if (va >= 0 && vb >= 0) (mix(va, vb) === m ? goodEdges : badEdges).add(id);
    });
    for (const L of geo.lines) {
      for (let v = 0; v < 3; v++) {
        const cells = L.cells.filter(i => grid[i] === v);
        if (cells.length > L.k) cells.forEach(i => badCells.add(i));
      }
    }
    const filled = grid.every(v => v >= 0);
    const solved = filled && grid.every((v, i) => v === puzzle.solution[i]);
    return { badEdges, goodEdges, badCells, filled, solved };
  }

  /* ---------- compact level format (for shipped level packs) ---------- */
  function encode(p) {
    const s = a => a.map(v => (v < 0 ? '.' : v)).join('');
    return { r: p.rows, c: p.cols, d: p.difficulty, s: s(p.solution), g: s(p.givens), e: s(p.dots) };
  }
  function decode(o, seed) {
    const a = str => Array.from(str, ch => (ch === '.' ? -1 : +ch));
    return { rows: o.r, cols: o.c, difficulty: o.d, seed: seed || 1, solution: a(o.s), givens: a(o.g), dots: a(o.e) };
  }

  /* ---------- daily puzzles ---------- */
  const EPOCH_UTC = Date.UTC(2026, 10, 26); // Paint Pot #1
  const WEEKDAY_DIFFICULTY = ['hard', 'easy', 'easy', 'medium', 'medium', 'medium', 'hard']; // Sun..Sat

  function dateKey(d) {
    const p = x => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function dailyNumber(d) {
    return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH_UTC) / 86400000) + 1;
  }
  function dailyDifficulty(d) { return WEEKDAY_DIFFICULTY[d.getDay()]; }
  function dailyPuzzle(d) {
    const key = dateKey(d);
    const p = generate({ size: 6, difficulty: dailyDifficulty(d), seed: hashString('blend-daily:' + key) /* keep 'blend-' (the game's old name): changing it changes every daily */ });
    p.key = key;
    p.number = dailyNumber(d);
    return p;
  }

  return {
    RED, YELLOW, BLUE, ORANGE, GREEN, PURPLE, COLOR_NAMES, MIX_PARTS, MIX_MASK,
    mix, geometry, generate, solves, countSolutions, hint, rate, check, lineOptions,
    encode, decode,
    dateKey, dailyNumber, dailyDifficulty, dailyPuzzle, hashString, mulberry32,
  };
});
