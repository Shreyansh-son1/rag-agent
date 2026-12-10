const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../src/calculator');

test('respects operator precedence and parentheses', () => {
  assert.equal(evaluate('2 + 3 * 4'), 14);
  assert.equal(evaluate('(2 + 3) * 4'), 20);
  assert.equal(evaluate('10 % 4 + 1'), 3);
});

test('power is right-associative and unary minus works', () => {
  assert.equal(evaluate('2 ^ 3 ^ 2'), 512);
  assert.equal(evaluate('-3 + 5'), 2);
  assert.equal(evaluate('-(2 + 3)'), -5);
});

test('accepts decimals and thousands separators', () => {
  assert.equal(evaluate('1,200 * 0.5'), 600);
  assert.equal(evaluate('.5 + .25'), 0.75);
});

test('rejects anything that is not arithmetic (no code execution)', () => {
  assert.throws(() => evaluate('process.exit(1)'), /unexpected character/);
  assert.throws(() => evaluate('2 + abc'), /unexpected character/);
});

test('reports malformed expressions and division by zero', () => {
  assert.throws(() => evaluate('(2 + 3'), /missing '\)'/);
  assert.throws(() => evaluate('2 +'), /unexpected end/);
  assert.throws(() => evaluate('1..2'), /bad number/);
  assert.throws(() => evaluate('5 / 0'), /division by zero/);
  assert.throws(() => evaluate(''), /expression is required/);
  assert.throws(() => evaluate('1+'.repeat(150) + '1'), /longer than/);
});
