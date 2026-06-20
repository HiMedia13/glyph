// synth.js — regex synthesis from labelled examples.
//
// Given positive strings (must match) and negative strings (must NOT match),
// search the small regex grammar for the SHORTEST pattern consistent with all
// of them. Uniform-cost search over a bucket queue keyed by AST cost, so the
// first consistent candidate popped is minimal-cost.
//
// Candidates are de-duplicated by LANGUAGE (canonical minimal-DFA signature),
// not by syntax. Regular operations are congruences w.r.t. language equality,
// so keeping only the cheapest representative of each language preserves both
// minimality and completeness — and collapses the thousands of syntactic
// variants of the same language (a*a* ≡ a*, .|a ≡ ., …) into one node.

import { astToString, cost, toNFA, toDFA, minimizeDFA, run } from './automata.js';

const flatten = (type, a, b) => {
  const parts = [];
  for (const x of [a, b]) (x.type === type ? parts.push(...(type === 'alt' ? x.opts : x.parts)) : parts.push(x));
  return parts;
};

// Cheap syntactic canonical key — collapses commutative/associative re-orderings
// so the same expression reached many ways is rejected before the costly DFA build.
function canon(ast) {
  switch (ast.type) {
    case 'alt': return '(' + [...new Set(ast.opts.map(canon))].sort().join('|') + ')';
    case 'concat': return '{' + ast.parts.map(canon).join('') + '}';
    case 'star': return canon(ast.node) + '*';
    case 'plus': return canon(ast.node) + '+';
    case 'opt': return canon(ast.node) + '?';
    case 'char': return 'c' + ast.c;
    case 'any': return '.';
    case 'class': return '[' + [...ast.set].sort().join('') + ']';
    default: return 'E';
  }
}

// Canonical signature of a regular language: relabel the minimized DFA by BFS
// from the start state (visiting symbols in alphabet order), then serialize.
function langKey(min, alphabet) {
  const idmap = new Map([[min.start, 0]]);
  const queue = [min.start];
  while (queue.length) {
    const s = queue.shift();
    for (const sym of alphabet) {
      const t = min.states[s].trans[sym];
      if (t !== undefined && !idmap.has(t)) { idmap.set(t, idmap.size); queue.push(t); }
    }
  }
  let key = '';
  for (const s of idmap.keys()) {
    const st = min.states[s];
    key += st.accept ? 'A' : '.';
    for (const sym of alphabet) key += ',' + (idmap.has(st.trans[sym]) ? idmap.get(st.trans[sym]) : 'x');
    key += ';';
  }
  return key;
}

export function synthesize(positives, negatives, opts = {}) {
  const t0 = Date.now();
  const now = opts.now || (() => Date.now());
  const alphabet = opts.alphabet ||
    [...new Set([...positives, ...negatives].join('').split(''))].sort();
  const maxCost = opts.maxCost ?? 13;
  const maxPopped = opts.maxPopped ?? 300000;
  const timeBudgetMs = opts.timeBudgetMs ?? 12000;
  const onProgress = opts.onProgress;

  const seenSyntax = new Set();
  const seenLang = new Set();
  const buckets = []; // cost -> candidate[]
  let size = 0;

  const cand = (ast) => {
    const c = cost(ast);
    if (c > maxCost) return null;
    const skey = canon(ast);
    if (seenSyntax.has(skey)) return null;
    seenSyntax.add(skey);
    let min;
    try { min = minimizeDFA(toDFA(toNFA(ast, alphabet))); } catch { return null; }
    const lkey = langKey(min, alphabet);
    if (seenLang.has(lkey)) return null;
    seenLang.add(lkey);
    return { ast, min, cost: c };
  };
  const push = (ast) => {
    const c = cand(ast);
    if (!c) return;
    (buckets[c.cost] ||= []).push(c);
    size++;
  };
  const consistent = (c) => {
    for (const p of positives) if (!run(c.min, p).accept) return false;
    for (const n of negatives) if (run(c.min, n).accept) return false;
    return true;
  };

  // seed: literal atoms + wildcard
  const atoms = alphabet.map((ch) => ({ type: 'char', c: ch }));
  atoms.push({ type: 'any' });
  for (const a of atoms) push(a);
  // building blocks for combination: atoms plus their starred/plussed forms,
  // so concats of two compound pieces (e.g. `.*ab.*`) are reachable.
  const blocks = [...atoms];
  for (const a of atoms) { blocks.push({ type: 'star', node: a }); blocks.push({ type: 'plus', node: a }); }

  let popped = 0;
  for (let c = 0; c <= maxCost && size > 0; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (let bi = 0; bi < bucket.length; bi++) {
      const e = bucket[bi];
      popped++;
      if (consistent(e)) {
        return { regex: astToString(e.ast), ast: e.ast, alphabet, cost: e.cost, popped, ms: now() - t0 };
      }
      if (popped >= maxPopped || now() - t0 > timeBudgetMs) {
        return { regex: null, alphabet, popped, ms: now() - t0, exhausted: 'budget' };
      }
      if (onProgress && popped % 2000 === 0) onProgress(popped, now() - t0);
      if (e.ast.type !== 'star' && e.ast.type !== 'plus') { push({ type: 'star', node: e.ast }); push({ type: 'plus', node: e.ast }); }
      if (e.ast.type !== 'opt' && e.ast.type !== 'star') push({ type: 'opt', node: e.ast });
      for (const a of blocks) {
        push({ type: 'concat', parts: flatten('concat', e.ast, a) });
        push({ type: 'concat', parts: flatten('concat', a, e.ast) });
      }
      for (const a of atoms) push({ type: 'alt', opts: flatten('alt', e.ast, a) });
    }
  }
  return { regex: null, alphabet, popped, ms: now() - t0, exhausted: 'space' };
}

// Cosmetic: turn a single-char alternation (a|b|c) into a class [abc].
export function prettify(regex) {
  return regex.replace(/\(((?:[A-Za-z0-9]\|){1,}[A-Za-z0-9])\)/g, (m, body) => {
    const chars = body.split('|');
    return chars.every((ch) => ch.length === 1) ? '[' + chars.join('') + ']' : m;
  });
}
