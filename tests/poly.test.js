// Run with: node tests/poly.test.js
const assert = require('assert');
const P = require('../poly.js');

let passed = 0;
function t(name, fn) { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } }
const close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

t('basic standard form', () => assert.deepStrictEqual(P.parse('3x^3 - 2x + 5'), [5, -2, 0, 3]));
t('superscripts and unicode minus', () => assert.deepStrictEqual(P.parse('x² − 4'), [-4, 0, 1]));
t('f(x)= prefix', () => assert.deepStrictEqual(P.parse('f(x) = 2x + 1'), [1, 2]));
t('y= prefix', () => assert.deepStrictEqual(P.parse('y=x'), [0, 1]));
t('factored form', () => assert.deepStrictEqual(P.parse('(x-1)(x+2)'), [-2, 1, 1]));
t('power of binomial', () => assert.deepStrictEqual(P.parse('(x+1)^3'), [1, 3, 3, 1]));
t('implicit coefficient', () => assert.deepStrictEqual(P.parse('2(x+1)x'), [0, 2, 2]));
t('unary minus with power', () => assert.deepStrictEqual(P.parse('-x^2'), [0, 0, -1]));
t('combine like terms', () => assert.deepStrictEqual(P.parse('x^2 + 3x - 3x + 1'), [1, 0, 1]));
t('fraction coefficient', () => assert.deepStrictEqual(P.parse('1/2x^2'), [0, 0, 0.5]));
t('decimal', () => assert.deepStrictEqual(P.parse('0.5x + .25'), [0.25, 0.5]));
t('constant', () => assert.deepStrictEqual(P.parse('7'), [7]));
t('zero', () => assert.strictEqual(P.degree(P.parse('x - x')), -1));
for (const [bad, frag] of [['x^-2', 'Negative'], ['1/x', 'Dividing'], ['x^1.5', 'whole'], ['2y', 'variable'], ['(x+1', 'closing'], ['x+', 'missing'], ['x2', 'before x'], ['x)', 'extra'], ['', 'Type'], ['x^20', 'degree']]) {
  t('error ' + bad, () => assert.throws(() => P.parse(bad), (e) => e instanceof P.PolyError && e.message.includes(frag)));
}

t('format', () => assert.strictEqual(P.format([5, -2, 0, 3]), '3x³ − 2x + 5'));
t('format leading negative one', () => assert.strictEqual(P.format([0, 1, -1]), '−x² + x'));
t('format fraction', () => assert.strictEqual(P.format([0.5, 0, 1.5]), '(3/2)x² + 1/2'));

t('names', () => {
  assert.strictEqual(P.termName(3), 'trinomial');
  assert.strictEqual(P.degreeName(4), 'quartic');
  assert.strictEqual(P.degreeName(6), '6th degree');
  assert.strictEqual(P.degreeName(0), 'constant');
});

t('end behavior', () => {
  assert.deepStrictEqual(P.endBehavior([0, 0, 1]), { left: 1, right: 1 });
  assert.deepStrictEqual(P.endBehavior([0, 0, -2]), { left: -1, right: -1 });
  assert.deepStrictEqual(P.endBehavior([0, 0, 0, 1]), { left: -1, right: 1 });
  assert.deepStrictEqual(P.endBehavior([0, 0, 0, -1]), { left: 1, right: -1 });
  assert.deepStrictEqual(P.endBehavior([4]), { left: 0, right: 0 });
});

t('roots simple', () => assert.ok(close(P.realRoots(P.parse('(x-1)(x+2)(x-3)')), [-2, 1, 3])));
t('roots double', () => assert.ok(close(P.realRoots(P.parse('(x-2)^2(x+1)')), [-1, 2])));
t('roots triple', () => assert.ok(close(P.realRoots(P.parse('(x-1)^3')), [1])));
t('roots none', () => assert.deepStrictEqual(P.realRoots(P.parse('x^2+1')), []));
t('roots quartic touching', () => assert.ok(close(P.realRoots(P.parse('x^2(x-1)^2')), [0, 1])));
t('roots irrational', () => assert.ok(close(P.realRoots(P.parse('x^2-2')), [-Math.SQRT2, Math.SQRT2])));
t('roots quintic', () => assert.ok(close(P.realRoots(P.parse('x(x-1)(x+1)(x-2)(x+2)')), [-2, -1, 0, 1, 2])));
t('roots mixed', () => assert.ok(close(P.realRoots(P.parse('(x^2+3)(x-4)')), [4])));
t('roots big coef', () => assert.ok(close(P.realRoots(P.parse('5x^3 - 9x^2 + 9')), P.realRoots([9, 0, -9, 5]))));

t('turning points', () => {
  const tp = P.turningPoints(P.parse('x^3 - 3x'));
  assert.strictEqual(tp.length, 2);
  assert.strictEqual(tp[0].type, 'max'); assert.ok(Math.abs(tp[0].x + 1) < 1e-6 && Math.abs(tp[0].y - 2) < 1e-6);
  assert.strictEqual(tp[1].type, 'min');
  assert.strictEqual(P.turningPoints(P.parse('x^3')).length, 0);
  assert.strictEqual(P.turningPoints(P.parse('x^4')).length, 1);
});

// fuzz: roots from factored form with random integer roots are found exactly
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
t('fuzz roots', () => {
  for (let n = 0; n < 2000; n++) {
    const d = 1 + Math.floor(rnd() * 5);
    let p = [rnd() < 0.5 ? -1 : 2];
    const rs = new Set();
    for (let i = 0; i < d; i++) { const r = Math.floor(rnd() * 9) - 4; rs.add(r); p = P.mul(p, [-r, 1]); }
    const want = [...rs].sort((a, b) => a - b);
    const got = P.realRoots(p);
    assert.ok(close(got, want), `p=${P.format(p)} want ${want} got ${got}`);
  }
});

console.log(`${passed} tests passed`);
