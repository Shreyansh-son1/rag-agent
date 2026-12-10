/**
 * Safe arithmetic for the agent's `calculate` tool.
 *
 * LLMs are unreliable at arithmetic, so the agent hands sums to this tool.
 * It is a tiny recursive-descent parser, NOT eval(): only numbers,
 * + - * / % ^ and parentheses are accepted, so model output can never
 * run code on the server.
 *
 * Grammar:
 *   expr   := term (('+' | '-') term)*
 *   term   := power (('*' | '/' | '%') power)*
 *   power  := unary ('^' power)?          (right-associative)
 *   unary  := '-' unary | '+' unary | atom
 *   atom   := number | '(' expr ')'
 */
const MAX_LENGTH = 200;

function tokenize(input) {
  const tokens = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === ' ') { i++; continue; }
    if ('+-*/%^()'.includes(ch)) { tokens.push(ch); i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < input.length && /[0-9.]/.test(input[j])) j++;
      const raw = input.slice(i, j);
      if (!/^(\d+\.?\d*|\.\d+)$/.test(raw)) throw new Error(`bad number '${raw}'`);
      tokens.push(Number(raw));
      i = j;
      continue;
    }
    throw new Error(`unexpected character '${ch}'`);
  }
  return tokens;
}

function evaluate(expression) {
  if (typeof expression !== 'string' || !expression.trim()) throw new Error('expression is required');
  if (expression.length > MAX_LENGTH) throw new Error(`expression longer than ${MAX_LENGTH} characters`);

  const tokens = tokenize(expression.replace(/,/g, '')); // allow 1,200 style numbers
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function expr() {
    let value = term();
    while (peek() === '+' || peek() === '-') value = next() === '+' ? value + term() : value - term();
    return value;
  }
  function term() {
    let value = power();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next();
      const rhs = power();
      if ((op === '/' || op === '%') && rhs === 0) throw new Error('division by zero');
      value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs;
    }
    return value;
  }
  function power() {
    const base = unary();
    if (peek() === '^') { next(); return base ** power(); }
    return base;
  }
  function unary() {
    if (peek() === '-') { next(); return -unary(); }
    if (peek() === '+') { next(); return unary(); }
    return atom();
  }
  function atom() {
    const tok = next();
    if (typeof tok === 'number') return tok;
    if (tok === '(') {
      const value = expr();
      if (next() !== ')') throw new Error("missing ')'");
      return value;
    }
    throw new Error(tok === undefined ? 'unexpected end of expression' : `unexpected '${tok}'`);
  }

  const result = expr();
  if (pos !== tokens.length) throw new Error(`unexpected '${tokens[pos]}'`);
  if (!Number.isFinite(result)) throw new Error('result is not a finite number');
  return result;
}

module.exports = { evaluate };
