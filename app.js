/*
 * app.js — Polydle game logic and UI.
 */
(function () {
  'use strict';
  const P = window.Poly;
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- configuration ---------- */

  const LEVELS = {
    easy: { label: 'Easy', minDeg: 1, maxDeg: 2, coefMax: 5, leadMax: 3, guesses: 8 },
    medium: { label: 'Medium', minDeg: 1, maxDeg: 3, coefMax: 9, leadMax: 4, guesses: 6 },
    hard: { label: 'Hard', minDeg: 2, maxDeg: 5, coefMax: 9, leadMax: 5, guesses: 6 },
  };
  const MODES = { profile: 'Profile', exact: 'Exact', explore: 'Explore' };
  const COLORS = ['#2f7dd1', '#e0662b', '#8a4fd0', '#1a9e77', '#d13f87', '#b8860b', '#0e9bb5', '#7a5c3c', '#5a6b2b', '#c0392b'];
  const EPOCH = new Date(2026, 0, 1);
  const PROFILE_GUESS_MAX_DEG = 8;

  /* ---------- seeded random ---------- */

  function hashString(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return (h >>> 0) || 1;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generateTarget(rng, levelKey) {
    const L = LEVELS[levelKey];
    const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
    const sgn = () => (rng() < 0.5 ? -1 : 1);
    for (let attempt = 0; attempt < 500; attempt++) {
      // favor higher degrees: weight degree d by (d - minDeg + 1)
      const span = L.maxDeg - L.minDeg + 1;
      let pick = rng() * (span * (span + 1)) / 2, d = L.minDeg;
      while (pick >= d - L.minDeg + 1) { pick -= d - L.minDeg + 1; d++; }
      let p;
      if (d >= 2 && rng() < 0.45) {
        // built from factors, so the x-intercepts are nice
        p = [sgn() * (rng() < 0.75 ? 1 : 2)];
        for (let i = 0; i < d; i++) {
          if (i <= d - 2 && rng() < 0.2) { p = P.mul(p, [ri(1, 4), 0, 1]); i++; } // x² + k: no real zeros
          else p = P.mul(p, [-ri(-4, 4), 1]);
        }
      } else {
        p = new Array(d + 1).fill(0);
        p[d] = sgn() * ri(1, L.leadMax);
        for (let i = 0; i < d; i++) if (rng() < 0.65) p[i] = sgn() * ri(1, L.coefMax);
      }
      p = P.clean(p);
      if (P.degree(p) !== d) continue;
      if (Math.abs(p[d]) > L.leadMax) continue;
      if (p.slice(0, d).some((c) => Math.abs(c) > L.coefMax)) continue;
      return p;
    }
    return [1, 0, 1];
  }

  /* ---------- storage ---------- */

  const store = {
    get(k, fb) { try { const v = localStorage.getItem(k); return v == null ? fb : JSON.parse(v); } catch (e) { return fb; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  function dateKey(d) {
    const z = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  }
  function puzzleNumber(d) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((day - EPOCH) / 86400000) + 1;
  }

  /* ---------- teacher links ---------- */

  function encodePuzzle(obj) {
    const b = btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    return b.replace(/=+$/, '').split('').reverse().join('').replace(/\+/g, '-').replace(/\//g, '_');
  }
  function decodePuzzle(code) {
    try {
      let b = code.replace(/-/g, '+').replace(/_/g, '/').split('').reverse().join('');
      while (b.length % 4) b += '=';
      const obj = JSON.parse(decodeURIComponent(escape(atob(b))));
      if (!Array.isArray(obj.c) || !obj.c.every(Number.isFinite) || P.degree(obj.c) < 0) return null;
      return obj;
    } catch (e) { return null; }
  }

  /* ---------- state ---------- */

  const saved = store.get('polydle:prefs', {});
  const state = {
    mode: MODES[saved.mode] ? saved.mode : 'profile',
    level: LEVELS[saved.level] ? saved.level : 'medium',
    puzzle: saved.puzzle === 'practice' ? 'practice' : 'daily',
    custom: null,
    target: null, targetA: null,
    guesses: [],
    maxGuesses: 6, maxDeg: 3,
    over: false, won: false,
    zoom: 1,
    selected: -1,
    explore: [], exploreSel: 0,
    storageKey: null,
    label: '',
  };

  const params = new URLSearchParams(location.search);
  if (params.get('t')) {
    const c = decodePuzzle(params.get('t'));
    if (c) {
      state.custom = c;
      state.mode = c.m === 'exact' ? 'exact' : 'profile';
      state.puzzle = 'custom';
    }
  }

  function savePrefs() {
    store.set('polydle:prefs', { mode: state.mode, level: state.level, puzzle: state.puzzle === 'practice' ? 'practice' : 'daily' });
  }

  /* ---------- feedback ---------- */

  function numTile(key, label, gv, tv, closeWithin, valueText, sub, nouns) {
    const diff = tv - gv;
    const state = Math.abs(diff) < 1e-9 ? 'correct' : Math.abs(diff) <= closeWithin + 1e-9 ? 'near' : 'wrong';
    const arrow = state === 'correct' ? '' : diff > 0 ? '↑' : '↓';
    const hint = state === 'correct'
      ? `Matches the mystery ${nouns} ✓`
      : `The mystery ${nouns} is ${diff > 0 ? 'higher' : 'lower'}${state === 'near' ? ' (close!)' : ''}.`;
    return { key, label, value: valueText, sub, state, arrow, hint };
  }

  function feedback(g, t) {
    const tiles = [];
    tiles.push(numTile('terms', 'Terms', g.terms, t.terms, 1, String(g.terms),
      g.terms <= 3 ? g.termName : 'polynomial', 'number of terms'));
    tiles.push(numTile('degree', 'Degree', g.degree, t.degree, 1, String(g.degree), g.degreeName, 'degree'));

    const lt = numTile('lead', 'Leading coef.', g.lead, t.lead, 0, P.fmtNum(g.lead), g.lead > 0 ? 'positive' : 'negative', 'leading coefficient');
    if (lt.state === 'wrong' && Math.sign(g.lead) === Math.sign(t.lead)) {
      lt.state = 'near';
      lt.hint = `Right sign! The mystery leading coefficient is ${t.lead > g.lead ? 'higher' : 'lower'}.`;
    } else if (lt.state === 'wrong') {
      lt.hint = `Wrong sign. The mystery leading coefficient is ${t.lead > 0 ? 'positive' : 'negative'}.`;
    }
    tiles.push(lt);

    const leftOk = g.end.left === t.end.left, rightOk = g.end.right === t.end.right;
    const sides = [leftOk ? 'left ✓' : 'left ✗', rightOk ? 'right ✓' : 'right ✗'].join(', ');
    tiles.push({
      key: 'end', label: 'End behavior',
      value: `${P.endWord(g.end.left)} · ${P.endWord(g.end.right)}`,
      endIcons: g.end,
      sub: `${P.endWord(g.end.left)} · ${P.endWord(g.end.right)}`,
      state: leftOk && rightOk ? 'correct' : leftOk || rightOk ? 'near' : 'wrong',
      arrow: '',
      hint: leftOk && rightOk ? 'Both ends match the mystery graph ✓' : `End behavior: ${sides}.`,
    });

    tiles.push(numTile('yint', 'y-intercept', g.yInt, t.yInt, 3, P.fmtNum(g.yInt), `(0, ${P.fmtNum(g.yInt)})`, 'y-intercept'));
    tiles.push(numTile('xint', 'x-intercepts', g.roots.length, t.roots.length, 1, String(g.roots.length),
      g.roots.length === 1 ? 'point' : 'points', 'number of x-intercepts'));

    let coefs = null;
    if (state.mode === 'exact') {
      coefs = [];
      for (let i = state.maxDeg; i >= 0; i--) {
        const gv = g.coefs[i] || 0, tv = t.coefs[i] || 0;
        const tile = numTile('c' + i, i === 0 ? 'constant' : i === 1 ? 'x' : 'x' + P.sup(i), gv, tv, 2, P.fmtNum(gv), '', `coefficient of ${i === 0 ? 'the constant' : i === 1 ? 'x' : 'x' + P.sup(i)}`);
        coefs.push(tile);
      }
    }
    const won = state.mode === 'exact' ? P.equal(g.coefs, t.coefs) : tiles.every((x) => x.state === 'correct');
    return { tiles, coefs, won };
  }

  /* ---------- game setup ---------- */

  function newGame(opts) {
    const o = opts || {};
    state.guesses = [];
    state.over = false;
    state.won = false;
    state.zoom = 1;
    state.selected = -1;
    $('#row-detail').classList.add('hidden');
    const today = new Date();

    if (state.puzzle === 'custom' && state.custom) {
      state.target = P.clean(state.custom.c);
      state.maxGuesses = Math.min(12, Math.max(3, state.custom.g | 0 || 6));
      state.maxDeg = Math.max(3, P.degree(state.target));
      state.storageKey = null;
      state.label = 'Teacher puzzle';
    } else {
      const L = LEVELS[state.level];
      state.maxGuesses = L.guesses;
      state.maxDeg = L.maxDeg;
      if (state.puzzle === 'daily') {
        const key = dateKey(today);
        state.target = generateTarget(mulberry32(hashString(`polydle|${key}|${state.mode}|${state.level}`)), state.level);
        state.storageKey = `polydle:daily:${key}:${state.mode}:${state.level}`;
        state.label = `Daily #${puzzleNumber(today)}`;
      } else {
        state.target = generateTarget(mulberry32((Math.random() * 2 ** 32) >>> 0), state.level);
        state.storageKey = null;
        state.label = 'Practice';
      }
    }
    state.targetA = P.analyze(state.target);
    state.gameMode = state.mode;

    if (state.storageKey && !o.fresh) {
      const prev = store.get(state.storageKey, null);
      if (prev && Array.isArray(prev.inputs)) {
        for (const input of prev.inputs) applyGuess(input, true);
        if (prev.gaveUp && !state.over) { state.over = true; state.won = false; }
      }
    }
    render();
  }

  /* ---------- guessing ---------- */

  function validate(input) {
    let coefs;
    try { coefs = P.parse(input); } catch (e) {
      if (e instanceof P.PolyError) return { error: e.message };
      throw e;
    }
    const d = P.degree(coefs);
    if (d < 0) return { error: 'That simplifies to 0, which has no degree. Try another polynomial.' };
    if (state.mode === 'exact' && d > state.maxDeg) return { error: `In this puzzle the degree is at most ${state.maxDeg}.` };
    if (state.mode === 'profile' && d > PROFILE_GUESS_MAX_DEG) return { error: `Keep guesses at degree ${PROFILE_GUESS_MAX_DEG} or less.` };
    return { coefs };
  }

  function applyGuess(input, silent) {
    if (state.over) return false;
    const v = validate(input);
    if (v.error) { if (!silent) toast(v.error, true); return false; }
    if (state.guesses.some((g) => P.equal(g.coefs, v.coefs))) {
      if (!silent) toast('You already guessed that polynomial.', true);
      return false;
    }
    const a = P.analyze(v.coefs);
    const fb = feedback(a, state.targetA);
    state.guesses.push({ input, coefs: v.coefs, a, fb, color: COLORS[state.guesses.length % COLORS.length], fresh: !silent });
    if (fb.won || state.guesses.length >= state.maxGuesses) {
      state.over = true;
      state.won = fb.won;
      if (!silent) recordResult();
    }
    if (state.storageKey && !silent) {
      store.set(state.storageKey, { inputs: state.guesses.map((g) => g.input) });
    }
    return true;
  }

  function submit() {
    const input = $('#guess-input').value;
    if (state.mode === 'explore') return exploreSubmit(input);
    if (state.over) { showEnd(); return; }
    if (applyGuess(input, false)) {
      $('#guess-input').value = '';
      updatePreview();
      render();
      if (state.over) {
        setTimeout(() => {
          toast(state.won ? ['Brilliant!', 'Splendid!', 'Great work!', 'Nice!', 'Got it!', 'Phew!'][Math.min(5, state.guesses.length - 1)] : 'Out of guesses!');
          showEnd();
        }, 1300);
      }
    }
  }

  let giveUpArmed = 0;
  function giveUp(btn) {
    if (state.over) return;
    // two taps instead of confirm(), which some embedded viewers block
    if (Date.now() - giveUpArmed > 4000) {
      giveUpArmed = Date.now();
      if (btn) btn.textContent = 'Tap again to reveal the answer';
      setTimeout(() => { if (!state.over && btn && btn.isConnected) btn.textContent = 'Give up'; }, 4000);
      return;
    }
    giveUpArmed = 0;
    state.over = true;
    state.won = false;
    recordResult();
    if (state.storageKey) store.set(state.storageKey, { inputs: state.guesses.map((g) => g.input), gaveUp: true });
    render();
    showEnd();
  }

  /* ---------- stats ---------- */

  const statsKey = () => `polydle:stats:${state.mode}:${state.level}`;
  function getStats() {
    return store.get(statsKey(), { played: 0, wins: 0, streak: 0, maxStreak: 0, dist: {} });
  }
  function recordResult() {
    if (state.puzzle === 'custom') return;
    const s = getStats();
    s.played++;
    if (state.won) {
      s.wins++;
      s.streak++;
      s.maxStreak = Math.max(s.maxStreak, s.streak);
      s.dist[state.guesses.length] = (s.dist[state.guesses.length] || 0) + 1;
    } else {
      s.streak = 0;
    }
    store.set(statsKey(), s);
  }

  /* ---------- rendering ---------- */

  // arrows showing which way each end of the graph points
  function endIcons(end) {
    const l = end.left > 0 ? '↖' : end.left < 0 ? '↙' : '←';
    const r = end.right > 0 ? '↗' : end.right < 0 ? '↘' : '→';
    return [`<span class="ei" aria-hidden="true">${l}</span>`, `<span class="ei" aria-hidden="true">${r}</span>`];
  }

  function tileHTML(t, i, fresh) {
    const delay = fresh ? ` style="animation-delay:${i * 110}ms"` : '';
    const value = t.endIcons
      ? `<span class="end-val">${endIcons(t.endIcons).join('')}</span>`
      : `<span class="val">${esc(t.value)}${t.arrow ? `<span class="arrow">${t.arrow}</span>` : ''}</span>`;
    return `<div class="tile ${t.state}${fresh ? ' reveal' : ''}"${delay} title="${esc(t.hint)}">
      <span class="lbl">${esc(t.label)}</span>${value}<span class="sub">${esc(t.sub)}</span>
      <span class="sr-only">${esc(t.hint)}</span></div>`;
  }

  function render() {
    document.body.dataset.mode = state.mode;
    for (const [id, val] of [['#seg-mode', state.mode], ['#seg-level', state.level], ['#seg-puzzle', state.puzzle]]) {
      document.querySelectorAll(`${id} button`).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === val)));
    }
    const disableLevel = state.mode === 'explore' || state.puzzle === 'custom';
    document.querySelectorAll('#seg-level button').forEach((b) => (b.disabled = disableLevel));
    document.querySelectorAll('#seg-puzzle button').forEach((b) => (b.disabled = state.mode === 'explore'));
    $('#btn-submit').textContent = state.mode === 'explore' ? 'Analyze' : 'Guess';
    $('#guess-input').placeholder = state.mode === 'explore' ? 'Type any polynomial, e.g. (x-1)(x+2)^2' : 'Type a polynomial, e.g. 2x^3 - x + 4';

    if (state.mode === 'explore') {
      $('#board').classList.add('hidden');
      $('#explore').classList.remove('hidden');
      $('#row-detail').classList.add('hidden');
      renderInfoExplore();
      renderExplore();
    } else {
      $('#board').classList.remove('hidden');
      $('#explore').classList.add('hidden');
      renderInfo();
      renderBoard();
    }
    $('#guess-form').classList.toggle('disabled', state.mode !== 'explore' && state.over);
    $('#guess-input').disabled = state.mode !== 'explore' && state.over;
    drawGraph();
  }

  function renderInfo() {
    const lvl = state.puzzle === 'custom' ? '' : ` · ${LEVELS[state.level].label}`;
    const goal = state.mode === 'exact'
      ? `Find the exact mystery polynomial (degree ≤ ${state.maxDeg}).`
      : 'Match all 6 features of the mystery polynomial.';
    const left = state.maxGuesses - state.guesses.length;
    let status;
    if (state.over) {
      status = state.won ? `<b class="ok">Solved in ${state.guesses.length}/${state.maxGuesses}!</b>` : '<b class="bad">Game over.</b>';
      status += ` <button class="link" data-act="results">See results</button>`;
    } else {
      status = `${left} guess${left === 1 ? '' : 'es'} left. <button class="link" data-act="giveup">Give up</button>`;
    }
    const newBtn = state.puzzle === 'practice' ? ' <button class="small" data-act="new">New puzzle</button>' : '';
    $('#game-info').innerHTML = `
      <div class="gi-top"><span class="pill">${esc(state.label)} · ${MODES[state.mode]}${lvl}</span>${newBtn}</div>
      <div class="gi-goal">${goal} ${status}</div>`;
  }

  function renderInfoExplore() {
    $('#game-info').innerHTML = `<div class="gi-top"><span class="pill">Explore</span></div>
      <div class="gi-goal">Type any polynomial to see its terms, degree, end behavior, intercepts and graph. Compare up to 6 at once.</div>`;
  }

  function renderBoard() {
    const html = [];
    state.guesses.forEach((g, i) => {
      const coefRow = g.fb.coefs
        ? `<div class="coef-row"><span class="coef-cap">Coefficients</span>${g.fb.coefs.map((t, j) => tileHTML(t, j + 6, g.fresh)).join('')}</div>`
        : '';
      html.push(`<div class="row${state.selected === i ? ' selected' : ''}${g.fb.won ? ' won' : ''}" data-row="${i}" tabindex="0" role="button" aria-label="Guess ${i + 1}: ${esc(g.a.standard)}. Show details.">
        <div class="row-head"><span class="dot" style="background:${g.color}"></span><span class="num">${i + 1}</span>
          <span class="expr">${esc(g.a.standard)}</span><span class="more">details ›</span></div>
        <div class="tiles">${g.fb.tiles.map((t, j) => tileHTML(t, j, g.fresh)).join('')}</div>
        ${coefRow}
      </div>`);
      g.fresh = false;
    });
    if (state.over && !state.won) {
      html.push(`<div class="row reveal-target"><div class="row-head"><span class="dot target"></span>
        <span class="expr">Mystery: ${esc(state.targetA.standard)}</span></div></div>`);
    }
    for (let i = state.guesses.length; i < state.maxGuesses && !state.over; i++) {
      html.push(`<div class="row empty${i === state.guesses.length ? ' active' : ''}"><span class="num">${i + 1}</span>${i === state.guesses.length ? 'Your next guess…' : ''}</div>`);
    }
    $('#board').innerHTML = html.join('');
  }

  function analysisHTML(a, opts) {
    const o = opts || {};
    const rootsTxt = a.roots.length
      ? a.roots.map((r) => `${Math.abs(r - Math.round(r)) < 1e-6 ? '' : '≈ '}(${P.fmtApprox(r)}, 0)`).join(', ')
      : 'none: the graph never touches the x-axis';
    const tpTxt = a.turning.length
      ? a.turning.map((t) => `local ${t.type} ${Math.abs(t.x - Math.round(t.x)) < 1e-6 && Math.abs(t.y - Math.round(t.y)) < 1e-6 ? '' : '≈ '}(${P.fmtApprox(t.x)}, ${P.fmtApprox(t.y)})`).join('; ')
      : 'none';
    const endTxt = a.degree <= 0
      ? `f(x) stays at ${P.fmtNum(a.yInt)} on both ends.`
      : `As x → −∞, f(x) → ${P.endInf(a.end.left)}. As x → +∞, f(x) → ${P.endInf(a.end.right)}.`;
    return `<div class="analysis">
      ${o.title ? `<h3>${o.title}</h3>` : ''}
      <div class="std">f(x) = ${esc(a.standard)}</div>
      <dl>
        <dt>Terms</dt><dd><b>${a.terms}</b>: ${esc(a.termName)}</dd>
        <dt>Degree</dt><dd><b>${a.degree}</b>: ${esc(a.degreeName)}</dd>
        <dt>Leading coefficient</dt><dd><b>${P.fmtNum(a.lead)}</b> (${a.lead > 0 ? 'positive' : 'negative'})</dd>
        <dt>End behavior</dt><dd><span class="eb-icons">${endIcons(a.end).join(' ')}</span> ${esc(endTxt)}<br><span class="why">${esc(a.endReason)}</span></dd>
        <dt>y-intercept</dt><dd><b>(0, ${P.fmtNum(a.yInt)})</b>: the constant term</dd>
        <dt>x-intercepts</dt><dd><b>${a.roots.length}</b>: ${esc(rootsTxt)}${a.degree > 0 ? `<br><span class="why">A degree ${a.degree} polynomial has at most ${a.degree} x-intercept${a.degree === 1 ? '' : 's'}.</span>` : ''}</dd>
        <dt>Turning points</dt><dd><b>${a.turning.length}</b>: ${esc(tpTxt)}${a.degree > 1 ? `<br><span class="why">At most ${a.degree - 1} (one less than the degree).</span>` : ''}</dd>
      </dl>
    </div>`;
  }

  function showRowDetail(i) {
    const box = $('#row-detail');
    if (state.selected === i) { state.selected = -1; box.classList.add('hidden'); renderBoard(); drawGraph(); return; }
    state.selected = i;
    const g = state.guesses[i];
    const hints = g.fb.tiles.map((t) => `<li class="${t.state}"><b>${esc(t.label)}:</b> ${esc(t.hint)}</li>`).join('');
    box.innerHTML = `<button class="close" data-act="close-detail" aria-label="Close">×</button>
      ${analysisHTML(g.a, { title: `Guess ${i + 1}` })}
      <h4>Compared with the mystery polynomial</h4><ul class="hints">${hints}</ul>`;
    box.classList.remove('hidden');
    renderBoard();
    drawGraph();
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- explore ---------- */

  function exploreSubmit(input) {
    let coefs;
    try { coefs = P.parse(input); } catch (e) {
      if (e instanceof P.PolyError) { toast(e.message, true); return; }
      throw e;
    }
    if (P.degree(coefs) < 0) { toast('That simplifies to 0. The zero polynomial has no degree.', true); return; }
    const existing = state.explore.findIndex((e) => P.equal(e.coefs, coefs));
    if (existing >= 0) { state.exploreSel = existing; render(); return; }
    const used = new Set(state.explore.map((e) => e.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    state.explore.unshift({ coefs, a: P.analyze(coefs), color });
    if (state.explore.length > 6) state.explore.pop();
    state.exploreSel = 0;
    state.zoom = 1;
    $('#guess-input').value = '';
    updatePreview();
    render();
  }

  function renderExplore() {
    if (!state.explore.length) {
      $('#explore').innerHTML = `<div class="explore-empty">
        <p>Try one of these:</p>
        <div class="examples">${['x^2 - 4', '-2x^3 + 6x', '(x-1)(x+2)^2', 'x^4 - 5x^2 + 4', '-x^5 + 3', '1/2x^2 + x'].map((e) => `<button class="chip" data-ex="${esc(e)}">${esc(P.format(P.parse(e)))}</button>`).join('')}</div>
      </div>`;
      return;
    }
    const sel = state.explore[state.exploreSel] || state.explore[0];
    const chips = state.explore.map((e, i) => `<span class="chip${i === state.exploreSel ? ' on' : ''}" data-sel="${i}" role="button" tabindex="0">
      <span class="dot" style="background:${e.color}"></span>${esc(e.a.standard)}
      <button class="x" data-del="${i}" aria-label="Remove">×</button></span>`).join('');
    $('#explore').innerHTML = `<div class="chips">${chips}</div>${analysisHTML(sel.a)}`;
  }

  /* ---------- graph ---------- */

  function drawGraph() {
    const canvas = $('#graph');
    let series = [], marks = [], legend = [];
    if (state.mode === 'explore') {
      series = state.explore.map((e, i) => ({ poly: e.coefs, color: e.color, width: i === state.exploreSel ? 3.5 : 2 }));
      const sel = state.explore[state.exploreSel];
      if (sel) {
        for (const r of sel.a.roots) marks.push({ x: r, y: 0, color: sel.color, label: `(${P.fmtApprox(r)}, 0)` });
        if (!sel.a.roots.some((r) => Math.abs(r) < 1e-9)) marks.push({ x: 0, y: sel.a.yInt, color: sel.color, label: `(0, ${P.fmtApprox(sel.a.yInt)})` });
        for (const t of sel.a.turning) {
          const same = marks.find((m) => Math.abs(m.x - t.x) < 1e-6 && Math.abs(m.y - t.y) < 1e-6);
          if (same) same.label = `${t.type} ${same.label}`;
          else marks.push({ x: t.x, y: t.y, color: '#444', label: `${t.type} (${P.fmtApprox(t.x)}, ${P.fmtApprox(t.y)})` });
        }
      }
      legend = state.explore.map((e) => ({ color: e.color, text: e.a.standard }));
    } else {
      state.guesses.forEach((g, i) => {
        const dim = state.selected >= 0 && state.selected !== i;
        series.push({ poly: g.coefs, color: dim ? g.color + '44' : g.color, width: state.selected === i ? 3.5 : 2.5 });
        legend.push({ color: g.color, text: `${i + 1}. ${g.a.standard}` });
      });
      if (state.over) {
        const tc = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#111';
        series.push({ poly: state.target, color: tc, dashed: true, width: 3 });
        legend.push({ color: tc, text: `Mystery: ${state.targetA.standard}`, dashed: true });
      }
    }
    const polys = series.map((s) => s.poly);
    const win = Graph.autoWindow(state.over && state.mode !== 'explore' ? [state.target] : polys.length ? polys : []);
    Graph.draw(canvas, series, { zoom: state.zoom, marks, window: polys.length ? win : { xMax: 5, yMax: 6 } });
    $('#legend').innerHTML = legend.length
      ? legend.map((l) => `<span class="lg"><span class="sw${l.dashed ? ' dashed' : ''}" style="--c:${l.color}"></span>${esc(l.text)}</span>`).join('')
      : `<span class="muted">${state.mode === 'explore' ? 'Your graphs will appear here.' : 'Each guess is graphed here. The mystery graph is revealed at the end.'}</span>`;
  }

  /* ---------- end of game / stats ---------- */

  function shareText() {
    const em = { correct: '🟩', near: '🟨', wrong: '⬜' };
    const head = `Polydle ${state.label}${state.puzzle === 'custom' ? '' : ` ${LEVELS[state.level].label}`} ${MODES[state.mode]} ${state.won ? state.guesses.length : 'X'}/${state.maxGuesses}`;
    const rows = state.guesses.map((g) => g.fb.tiles.map((t) => em[t.state]).join('') + (g.fb.coefs ? ' ' + g.fb.coefs.map((t) => em[t.state]).join('') : ''));
    return [head, ...rows].join('\n');
  }

  function showEnd() {
    renderStats(true);
    openDialog('#dlg-stats');
  }

  function renderStats(withEnd) {
    const s = getStats();
    $('#stats-scope').textContent = `(${MODES[state.mode] || ''} · ${LEVELS[state.level].label})`;
    const winPct = s.played ? Math.round((100 * s.wins) / s.played) : 0;
    $('#stats-row').innerHTML = [[s.played, 'Played'], [winPct, 'Win %'], [s.streak, 'Current streak'], [s.maxStreak, 'Max streak']]
      .map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
    const maxG = state.mode === 'explore' ? LEVELS[state.level].guesses : state.maxGuesses;
    const maxCount = Math.max(1, ...Object.values(s.dist));
    let dist = '';
    for (let i = 1; i <= maxG; i++) {
      const n = s.dist[i] || 0;
      const hl = withEnd && state.won && state.guesses.length === i ? ' hl' : '';
      dist += `<div class="bar-row"><span>${i}</span><div class="bar${hl}" style="width:${Math.max(8, (100 * n) / maxCount)}%">${n}</div></div>`;
    }
    $('#dist').innerHTML = dist;

    const showEndSummary = withEnd && state.mode !== 'explore' && state.over;
    $('#end-summary').innerHTML = showEndSummary
      ? `<h2>${state.won ? `🎉 Solved in ${state.guesses.length}/${state.maxGuesses}!` : 'Nice try!'}</h2>
         <p>The mystery polynomial was <b class="mono">${esc(state.targetA.standard)}</b>${state.won && state.mode === 'profile' && !P.equal(state.guesses[state.guesses.length - 1].coefs, state.target) ? '. Your polynomial is different but has the very same profile!' : '.'}</p>
         ${analysisHTML(state.targetA)}`
      : '';
    $('#end-actions').innerHTML = showEndSummary
      ? `<button class="primary" data-act="share">Share result</button>
         <button data-act="explore-target">Explore it</button>
         <button data-act="new-practice">New practice puzzle</button>`
      : '';
  }

  /* ---------- dialogs & toast ---------- */

  function openDialog(sel) {
    const d = $(sel);
    if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); } else d.setAttribute('open', '');
  }
  function closeDialog(d) {
    if (typeof d.close === 'function') d.close(); else d.removeAttribute('open');
  }

  let toastTimer;
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = 'toast'), isError ? 3200 : 2200);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* ---------- input preview & keypad ---------- */

  function updatePreview() {
    const input = $('#guess-input').value;
    const el = $('#preview');
    if (!input.trim()) { el.innerHTML = '&nbsp;'; el.className = 'preview'; return; }
    try {
      const p = P.parse(input);
      el.innerHTML = `Standard form: <b class="mono">${esc(P.format(p))}</b>`;
      el.className = 'preview ok';
    } catch (e) {
      el.textContent = e instanceof P.PolyError ? e.message : 'Hmm, I can’t read that yet.';
      el.className = 'preview err';
    }
  }

  function keypad(k) {
    const inp = $('#guess-input');
    if (inp.disabled) return;
    if (k === 'enter') { submit(); return; }
    const s = inp.selectionStart ?? inp.value.length;
    const e = inp.selectionEnd ?? inp.value.length;
    if (k === 'back') {
      if (s !== e) inp.value = inp.value.slice(0, s) + inp.value.slice(e);
      else if (s > 0) { inp.value = inp.value.slice(0, s - 1) + inp.value.slice(s); inp.setSelectionRange(s - 1, s - 1); updatePreview(); return; }
      inp.setSelectionRange(s, s);
    } else {
      // avoid double spaces when stacking operators
      let ins = k;
      if (ins.startsWith(' ') && (s === 0 || inp.value[s - 1] === '(')) ins = ins.trim(); // a leading sign: "-2x", not "- 2x"
      else if (ins.startsWith(' ') && inp.value[s - 1] === ' ') ins = ins.trimStart();
      inp.value = inp.value.slice(0, s) + ins + inp.value.slice(e);
      inp.setSelectionRange(s + ins.length, s + ins.length);
    }
    updatePreview();
  }

  /* ---------- events ---------- */

  function leaveCustom() {
    if (state.puzzle !== 'custom') return;
    state.custom = null;
    history.replaceState(null, '', location.pathname);
  }

  function setupSeg(id, key) {
    $(id).addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b || b.disabled) return;
      const v = b.dataset.value;
      if (key === 'mode') {
        if (state.mode === v) return;
        state.mode = v;
        if (v !== 'explore') {
          if (state.puzzle === 'custom' && (v !== (state.custom.m === 'exact' ? 'exact' : 'profile'))) { leaveCustom(); state.puzzle = 'daily'; }
          savePrefs();
          // coming back from Explore to the same game: keep it going
          if (state.target && state.gameMode === v) render(); else newGame();
          return;
        }
        savePrefs();
        state.zoom = 1;
        render();
        return;
      }
      if (key === 'puzzle' && state.puzzle === v && v === 'daily') return;
      if (key === 'level' && state.level === v) return;
      leaveCustom();
      if (key === 'puzzle' && state.puzzle === 'custom') state.puzzle = 'daily';
      state[key] = v;
      savePrefs();
      newGame({ fresh: key === 'puzzle' && v === 'practice' });
    });
  }

  function bind() {
    setupSeg('#seg-mode', 'mode');
    setupSeg('#seg-level', 'level');
    setupSeg('#seg-puzzle', 'puzzle');

    $('#guess-form').addEventListener('submit', (ev) => { ev.preventDefault(); submit(); });
    $('#guess-input').addEventListener('input', updatePreview);
    $('#keypad').addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (b) keypad(b.dataset.k);
    });
    // keep the on-screen keypad from stealing focus/caret position
    $('#keypad').addEventListener('mousedown', (ev) => ev.preventDefault());

    $('#board').addEventListener('click', (ev) => {
      const r = ev.target.closest('[data-row]');
      if (r) showRowDetail(+r.dataset.row);
    });
    $('#board').addEventListener('keydown', (ev) => {
      const r = ev.target.closest('[data-row]');
      if (r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); showRowDetail(+r.dataset.row); }
    });

    $('#explore').addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-del]');
      if (del) {
        ev.stopPropagation();
        state.explore.splice(+del.dataset.del, 1);
        state.exploreSel = 0;
        render();
        return;
      }
      const sel = ev.target.closest('[data-sel]');
      if (sel) { state.exploreSel = +sel.dataset.sel; render(); return; }
      const ex = ev.target.closest('[data-ex]');
      if (ex) exploreSubmit(ex.dataset.ex);
    });

    document.addEventListener('click', async (ev) => {
      const a = ev.target.closest('[data-act]');
      if (!a) return;
      const act = a.dataset.act;
      if (act === 'giveup') giveUp(a);
      else if (act === 'results') showEnd();
      else if (act === 'new') newGame({ fresh: true });
      else if (act === 'close-detail') { state.selected = -1; $('#row-detail').classList.add('hidden'); renderBoard(); drawGraph(); }
      else if (act === 'share') toast((await copyText(shareText())) ? 'Result copied. Paste it anywhere!' : 'Could not copy. Try again.');
      else if (act === 'explore-target') {
        closeDialog($('#dlg-stats'));
        const coefs = state.target.slice();
        state.mode = 'explore';
        savePrefs();
        exploreSubmit(P.format(coefs).replace(/−/g, '-'));
        render();
      } else if (act === 'new-practice') {
        closeDialog($('#dlg-stats'));
        leaveCustom();
        state.puzzle = 'practice';
        savePrefs();
        newGame({ fresh: true });
      }
    });

    document.querySelectorAll('dialog').forEach((d) => {
      d.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-close]') || ev.target === d) closeDialog(d);
      });
    });
    $('#btn-help').addEventListener('click', () => openDialog('#dlg-help'));
    $('#btn-stats').addEventListener('click', () => { renderStats(state.over); openDialog('#dlg-stats'); });
    $('#btn-teacher').addEventListener('click', () => openDialog('#dlg-teacher'));

    $('#zoom-in').addEventListener('click', () => { state.zoom /= 1.5; drawGraph(); });
    $('#zoom-out').addEventListener('click', () => { state.zoom *= 1.5; drawGraph(); });
    $('#zoom-reset').addEventListener('click', () => { state.zoom = 1; drawGraph(); });
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawGraph, 100); });

    // teacher tools
    const tPreview = () => {
      const v = $('#t-poly').value, el = $('#t-preview');
      if (!v.trim()) { el.innerHTML = '&nbsp;'; el.className = 'preview'; return null; }
      try {
        const p = P.parse(v);
        if (P.degree(p) < 0) throw new P.PolyError('The mystery polynomial cannot be 0.');
        const a = P.analyze(p);
        el.innerHTML = `<b class="mono">${esc(a.standard)}</b>: ${a.terms} term${a.terms > 1 ? 's' : ''} (${esc(a.termName)}), degree ${a.degree} (${esc(a.degreeName)}), ${a.roots.length} x-intercept${a.roots.length === 1 ? '' : 's'}`;
        el.className = 'preview ok';
        return p;
      } catch (e) {
        el.textContent = e.message; el.className = 'preview err'; return null;
      }
    };
    $('#t-poly').addEventListener('input', tPreview);
    $('#t-make').addEventListener('click', () => {
      const p = tPreview();
      if (!p) { toast('Type a valid mystery polynomial first.', true); return; }
      const code = encodePuzzle({ c: p, m: $('#t-mode').value, g: +$('#t-guesses').value });
      const url = `${location.origin === 'null' ? location.href.split('?')[0] : location.origin + location.pathname}?t=${code}`;
      $('#t-link').value = url;
      $('#t-open').href = url;
      $('#t-out').classList.remove('hidden');
    });
    $('#t-copy').addEventListener('click', async () => toast((await copyText($('#t-link').value)) ? 'Link copied!' : 'Could not copy. Select the link and copy it.'));
  }

  /* ---------- start ---------- */

  bind();
  if (state.mode === 'explore') { render(); } else newGame();
  if (!store.get('polydle:seenHelp', false)) {
    store.set('polydle:seenHelp', true);
    openDialog('#dlg-help');
  }

  // exposed for automated tests
  window.__polydle = { state, generateTarget, mulberry32, LEVELS, encodePuzzle, decodePuzzle, feedback };
})();
