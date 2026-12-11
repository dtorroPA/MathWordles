/*
 * poly.js — polynomial engine for Polydle.
 * Parses student input, simplifies it to standard form, and classifies it
 * (terms, degree, end behavior, intercepts, turning points).
 * Polynomials are arrays of coefficients: p[i] is the coefficient of x^i.
 * Works in the browser (window.Poly) and in Node (module.exports) for tests.
 */
(function (global) {
  'use strict';

  const MAX_DEGREE = 12;

  class PolyError extends Error {}
  const fail = (msg) => { throw new PolyError(msg); };

  /* ---------- basic arithmetic ---------- */

  function trim(p) {
    const q = p.slice();
    while (q.length > 1 && q[q.length - 1] === 0) q.pop();
    return q.length ? q : [0];
  }

  function clean(p) {
    return trim(p.map((c) => {
      const r = Math.round(c * 1e9) / 1e9;
      return Math.abs(r) < 1e-9 ? 0 : r + 0; // + 0 turns -0 into 0
    }));
  }

  function degree(p) {
    const q = trim(p);
    return q.length === 1 && q[0] === 0 ? -1 : q.length - 1;
  }

  function add(a, b) {
    const n = Math.max(a.length, b.length);
    const r = new Array(n).fill(0);
    for (let i = 0; i < n; i++) r[i] = (a[i] || 0) + (b[i] || 0);
    return r;
  }
  const scale = (a, k) => a.map((c) => c * k);
  const sub = (a, b) => add(a, scale(b, -1));

  function mul(a, b) {
    const r = new Array(a.length + b.length - 1).fill(0);
    for (let i = 0; i < a.length; i++) {
      if (!a[i]) continue;
      for (let j = 0; j < b.length; j++) r[i + j] += a[i] * b[j];
    }
    return r;
  }

  function evaluate(p, x) {
    let y = 0;
    for (let i = p.length - 1; i >= 0; i--) y = y * x + p[i];
    return y;
  }

  function derivative(p) {
    if (p.length <= 1) return [0];
    return p.slice(1).map((c, i) => c * (i + 1));
  }

  function equal(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) if (Math.abs((a[i] || 0) - (b[i] || 0)) > 1e-9) return false;
    return true;
  }

  /* ---------- parsing ---------- */

  const SUP_TO_DIGIT = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };

  function normalize(str) {
    let s = String(str);
    s = s.replace(/[−–—]/g, '-').replace(/[×·•]/g, '*').replace(/÷/g, '/').replace(/\*\*/g, '^');
    s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => '^' + [...m].map((c) => SUP_TO_DIGIT[c]).join(''));
    // allow "f(x) =" or "y =" in front
    s = s.replace(/^\s*(?:[a-wA-WzZ]\s*\(\s*x\s*\)|y|Y)\s*=/, '');
    return s;
  }

  function tokenize(s) {
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        let j = i;
        while (j < s.length && /[0-9.]/.test(s[j])) j++;
        const text = s.slice(i, j);
        if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) fail(`"${text}" isn't a valid number.`);
        tokens.push({ type: 'num', value: parseFloat(text), text });
        i = j;
        continue;
      }
      if (c === 'x' || c === 'X') { tokens.push({ type: 'x', text: 'x' }); i++; continue; }
      if ('+-*/^()'.includes(c)) { tokens.push({ type: c, text: c }); i++; continue; }
      if ('[{'.includes(c)) { tokens.push({ type: '(', text: c }); i++; continue; }
      if (']}'.includes(c)) { tokens.push({ type: ')', text: c }); i++; continue; }
      if (c === '=') fail('Just type the polynomial (no "=" needed).');
      if (/[a-zA-Z]/.test(c)) fail(`Use x as the variable (found "${c}").`);
      fail(`I don't recognize the character "${c}".`);
    }
    return tokens;
  }

  /**
   * Parse a string into a simplified coefficient array.
   * Supports + - * / ^, parentheses, implicit multiplication (2x, 3(x+1), (x-1)(x+2)),
   * superscripts (x²), and decimals/fractions as coefficients.
   */
  function parse(str) {
    const s = normalize(str);
    if (!s.trim()) fail('Type a polynomial, like 2x^3 - x + 4.');
    const toks = tokenize(s);
    let k = 0;
    const peek = () => toks[k];
    const next = () => toks[k++];

    function checkDegree(p) {
      if (degree(p) > MAX_DEGREE) fail(`Keep the degree at ${MAX_DEGREE} or less.`);
      return p;
    }

    function parseExpr() {
      let left = parseTerm();
      while (peek() && (peek().type === '+' || peek().type === '-')) {
        const op = next().type;
        if (!peek()) fail(`Something is missing after "${op}".`);
        const right = parseTerm();
        left = op === '+' ? add(left, right) : sub(left, right);
      }
      return left;
    }

    function parseTerm() {
      let left = parseUnary();
      for (;;) {
        const t = peek();
        if (!t) break;
        if (t.type === '*' || t.type === '/') {
          next();
          if (!peek()) fail(`Something is missing after "${t.type}".`);
          const right = parseUnary();
          if (t.type === '*') {
            left = checkDegree(mul(left, right));
          } else {
            if (degree(right) > 0) fail("Dividing by x doesn't make a polynomial. Polynomials only multiply by x.");
            if (Math.abs(right[0] || 0) < 1e-15) fail("You can't divide by zero.");
            left = scale(left, 1 / right[0]);
          }
        } else if (t.type === 'x' || t.type === '(') {
          left = checkDegree(mul(left, parsePower())); // implicit multiplication: 2x, 3(x+1)
        } else {
          break;
        }
      }
      return left;
    }

    function parseUnary() {
      const t = peek();
      if (t && t.type === '-') { next(); return scale(parseUnary(), -1); }
      if (t && t.type === '+') { next(); return parseUnary(); }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (!peek() || peek().type !== '^') return base;
      next();
      if (!peek()) fail('Put an exponent after "^".');
      if (peek().type === '-') fail('Negative exponents are not allowed in a polynomial.');
      const ex = parsePower();
      if (degree(ex) > 0) fail('An exponent cannot contain x in a polynomial.');
      const e = ex[0] || 0;
      if (!Number.isInteger(e) || e < 0) fail('Exponents in a polynomial must be whole numbers (0, 1, 2, …).');
      if (Math.max(degree(base), 0) * e > MAX_DEGREE) fail(`Keep the degree at ${MAX_DEGREE} or less.`);
      if (degree(base) <= 0 && Math.abs(base[0] || 0) ** e > 1e9) fail('That number is too big.');
      let r = [1];
      for (let i = 0; i < e; i++) r = mul(r, base);
      return r;
    }

    function parsePrimary() {
      const t = next();
      if (!t) fail('Your polynomial ends too early.');
      if (t.type === 'num') return [t.value];
      if (t.type === 'x') return [0, 1];
      if (t.type === '(') {
        if (peek() && peek().type === ')') fail('Empty parentheses "()".');
        const inner = parseExpr();
        const close = next();
        if (!close || close.type !== ')') fail('Missing a closing parenthesis ")".');
        return inner;
      }
      if (t.type === ')') fail('There is an extra ")".');
      fail(`"${t.text}" is in an unexpected spot.`);
    }

    const result = parseExpr();
    if (k < toks.length) {
      const t = toks[k];
      const prev = toks[k - 1];
      if (t.type === ')') fail('There is an extra ")".');
      if (t.type === 'num' && prev && prev.type === 'x') fail(`Write the number before x (like ${t.text}x, not x${t.text}).`);
      fail(`"${t.text}" is in an unexpected spot.`);
    }
    const p = clean(result);
    if (p.some((c) => !Number.isFinite(c) || Math.abs(c) > 1e9)) fail('Those numbers are too big.');
    return p;
  }

  /* ---------- formatting ---------- */

  const DIGIT_TO_SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const sup = (n) => String(n).split('').map((d) => DIGIT_TO_SUP[d]).join('');

  function fmtNum(n) {
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n)).replace('-', '−');
    for (let d = 2; d <= 12; d++) {
      const m = n * d;
      if (Math.abs(m - Math.round(m)) < 1e-9) return `${Math.round(m)}/${d}`.replace('-', '−');
    }
    return String(+n.toFixed(3)).replace('-', '−');
  }

  /** Round a value for display (roots, turning points). */
  function fmtApprox(n) {
    if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n)).replace('-', '−');
    return (Math.round(n * 100) / 100).toString().replace('-', '−');
  }

  function format(p) {
    const q = trim(p);
    const d = degree(q);
    if (d < 0) return '0';
    const parts = [];
    for (let i = d; i >= 0; i--) {
      const c = q[i];
      if (!c) continue;
      const neg = c < 0;
      const a = Math.abs(c);
      let coef = fmtNum(a);
      const xPart = i === 0 ? '' : i === 1 ? 'x' : 'x' + sup(i);
      if (i > 0 && Math.abs(a - 1) < 1e-12) coef = '';
      else if (i > 0 && coef.includes('/')) coef = `(${coef})`;
      const body = coef + xPart;
      if (!parts.length) parts.push((neg ? '−' : '') + body);
      else parts.push((neg ? ' − ' : ' + ') + body);
    }
    return parts.join('');
  }

  /* ---------- classification ---------- */

  function termCount(p) {
    return trim(p).filter((c) => c !== 0).length;
  }

  function termName(n) {
    if (n === 1) return 'monomial';
    if (n === 2) return 'binomial';
    if (n === 3) return 'trinomial';
    return `polynomial of ${n} terms`;
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function degreeName(d) {
    const names = ['constant', 'linear', 'quadratic', 'cubic', 'quartic', 'quintic'];
    if (d < 0) return 'zero polynomial';
    return names[d] || `${ordinal(d)} degree`;
  }

  /** End behavior: +1 = rises (→ +∞), -1 = falls (→ −∞), 0 = stays constant. */
  function endBehavior(p) {
    const q = trim(p);
    const d = degree(q);
    if (d <= 0) return { left: 0, right: 0 };
    const right = Math.sign(q[d]);
    const left = d % 2 === 0 ? right : -right;
    return { left, right };
  }

  const endWord = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
  const endInf = (v) => (v > 0 ? '+∞' : v < 0 ? '−∞' : 'a constant');

  function endBehaviorReason(p) {
    const q = trim(p);
    const d = degree(q);
    if (d <= 0) return 'A constant function is a horizontal line, so both ends stay flat.';
    const parity = d % 2 === 0 ? 'even' : 'odd';
    const sign = q[d] > 0 ? 'positive' : 'negative';
    const { left, right } = endBehavior(q);
    const shape = d % 2 === 0
      ? `both ends point ${endWord(right)}`
      : `the ends point opposite ways (left ${endWord(left)}, right ${endWord(right)})`;
    return `The degree is ${d} (${parity}) and the leading coefficient is ${fmtNum(q[d])} (${sign}), so ${shape}.`;
  }

  /* ---------- real roots & turning points ---------- */

  function scaleOf(p) {
    return Math.max(1, ...p.map(Math.abs));
  }

  /**
   * Distinct real roots, found by splitting the line at the derivative's roots
   * (where p is monotonic) and bisecting. Touching (repeated) roots are caught
   * at the critical points themselves.
   */
  function realRoots(p) {
    const q = trim(p);
    const d = degree(q);
    if (d <= 0) return [];
    if (d === 1) return [-q[0] / q[1]];
    const tol = 1e-9 * scaleOf(q);
    const bound = 1 + Math.max(...q.slice(0, d).map((c) => Math.abs(c / q[d])));
    const crit = realRoots(derivative(q)).filter((c) => Math.abs(c) < bound);
    const pts = [-bound, ...crit, bound];
    const roots = [];
    const vals = pts.map((x) => evaluate(q, x));
    for (let i = 0; i < pts.length; i++) {
      if (i > 0 && i < pts.length - 1 && Math.abs(vals[i]) < tol) roots.push(pts[i]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const fa = vals[i], fb = vals[i + 1];
      if (Math.abs(fa) < tol || Math.abs(fb) < tol) continue;
      if (Math.sign(fa) === Math.sign(fb)) continue;
      let a = pts[i], b = pts[i + 1], sa = Math.sign(fa);
      for (let it = 0; it < 200 && b - a > 1e-14 * (1 + Math.abs(a)); it++) {
        const m = (a + b) / 2;
        const fm = evaluate(q, m);
        if (fm === 0) { a = b = m; break; }
        if (Math.sign(fm) === sa) a = m; else b = m;
      }
      roots.push((a + b) / 2);
    }
    roots.sort((a, b) => a - b);
    const out = [];
    for (const r of roots) {
      const v = Math.abs(r - Math.round(r)) < 1e-7 ? Math.round(r) : r;
      if (!out.length || Math.abs(v - out[out.length - 1]) > 1e-6 * (1 + Math.abs(v))) out.push(v + 0);
    }
    return out;
  }

  /** Local maxima/minima (points where the graph changes direction). */
  function turningPoints(p) {
    const q = trim(p);
    if (degree(q) < 2) return [];
    const dq = derivative(q);
    const crit = realRoots(dq);
    const out = [];
    for (let i = 0; i < crit.length; i++) {
      const c = crit[i];
      const lo = i > 0 ? (crit[i - 1] + c) / 2 : c - 1;
      const hi = i < crit.length - 1 ? (crit[i + 1] + c) / 2 : c + 1;
      const sl = Math.sign(evaluate(dq, lo));
      const sr = Math.sign(evaluate(dq, hi));
      if (sl > 0 && sr < 0) out.push({ x: c, y: evaluate(q, c), type: 'max' });
      else if (sl < 0 && sr > 0) out.push({ x: c, y: evaluate(q, c), type: 'min' });
    }
    return out;
  }

  function analyze(p) {
    const q = clean(p);
    const d = degree(q);
    const terms = termCount(q);
    return {
      coefs: q,
      standard: format(q),
      degree: d,
      degreeName: degreeName(d),
      terms,
      termName: termName(terms),
      lead: d >= 0 ? q[d] : 0,
      yInt: q[0] || 0,
      end: endBehavior(q),
      endReason: endBehaviorReason(q),
      roots: realRoots(q),
      turning: turningPoints(q),
    };
  }

  const api = {
    PolyError, parse, normalize, clean, trim, degree, add, sub, mul, scale, evaluate, derivative, equal,
    format, fmtNum, fmtApprox, sup, termCount, termName, degreeName, ordinal, endBehavior, endWord, endInf,
    endBehaviorReason, realRoots, turningPoints, analyze,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Poly = api;
})(typeof window !== 'undefined' ? window : globalThis);
