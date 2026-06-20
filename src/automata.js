// automata.js — subset-of-regex engine.
// parse -> Thompson NFA -> subset-construction DFA -> Moore-minimized DFA, plus a stepping runner.
// Pure, dependency-free, runs identically in the browser (type=module) and in Node.

export const EPS = Symbol('eps');

// ---------------------------------------------------------------------------
// Parser  (grammar)
//   alt    := concat ('|' concat)*
//   concat := rep*
//   rep    := atom ('*' | '+' | '?')*
//   atom   := '(' alt ')' | class | '.' | '\' char | literal
//   class  := '[' (char | char '-' char)+ ']'
// ---------------------------------------------------------------------------
export function parse(src) {
  let i = 0;
  const eat = (c) => { if (src[i] !== c) throw new Error(`expected '${c}' at ${i}`); i++; };

  function parseAlt() {
    const opts = [parseConcat()];
    while (src[i] === '|') { i++; opts.push(parseConcat()); }
    return opts.length === 1 ? opts[0] : { type: 'alt', opts };
  }
  function parseConcat() {
    const parts = [];
    while (i < src.length && src[i] !== '|' && src[i] !== ')') parts.push(parseRep());
    if (parts.length === 0) return { type: 'empty' };
    return parts.length === 1 ? parts[0] : { type: 'concat', parts };
  }
  function parseRep() {
    let node = parseAtom();
    while (i < src.length && '*+?'.includes(src[i])) {
      const op = src[i++];
      node = { type: op === '*' ? 'star' : op === '+' ? 'plus' : 'opt', node };
    }
    return node;
  }
  function parseAtom() {
    const c = src[i];
    if (c === '(') { i++; const n = parseAlt(); eat(')'); return n; }
    if (c === '[') return parseClass();
    if (c === '.') { i++; return { type: 'any' }; }
    if (c === '\\') { i++; const e = src[i++]; return { type: 'char', c: e }; }
    if (c === undefined) throw new Error('unexpected end of pattern');
    i++; return { type: 'char', c };
  }
  function parseClass() {
    eat('[');
    const set = new Set();
    while (src[i] !== ']') {
      if (src[i] === undefined) throw new Error('unterminated class');
      const a = src[i++];
      if (src[i] === '-' && src[i + 1] !== ']') {
        i++; const b = src[i++];
        for (let k = a.charCodeAt(0); k <= b.charCodeAt(0); k++) set.add(String.fromCharCode(k));
      } else set.add(a);
    }
    eat(']');
    return { type: 'class', set };
  }

  const ast = parseAlt();
  if (i !== src.length) throw new Error(`unexpected '${src[i]}' at ${i}`);
  return ast;
}

// ---------------------------------------------------------------------------
// AST helpers: cost (for synthesis ordering) and pretty printing.
// ---------------------------------------------------------------------------
export function cost(ast) {
  switch (ast.type) {
    case 'empty': case 'char': case 'any': case 'class': return 1;
    case 'star': case 'plus': case 'opt': return 1 + cost(ast.node);
    case 'concat': return ast.parts.reduce((s, p) => s + cost(p), 0) + (ast.parts.length - 1);
    case 'alt': return ast.opts.reduce((s, p) => s + cost(p), 0) + (ast.opts.length - 1);
  }
  throw new Error('cost: bad node ' + ast.type);
}

// precedence: alt=1 < concat=2 < rep=3 < atom=4
function prec(ast) {
  switch (ast.type) {
    case 'alt': return 1;
    case 'concat': return 2;
    case 'star': case 'plus': case 'opt': return 3;
    default: return 4;
  }
}
export function astToString(ast) {
  const wrap = (child, min) => {
    const s = astToString(child);
    return prec(child) < min ? `(${s})` : s;
  };
  switch (ast.type) {
    case 'empty': return '';
    case 'char': return /[.*+?()[\]|\\]/.test(ast.c) ? '\\' + ast.c : ast.c;
    case 'any': return '.';
    case 'class': return '[' + [...ast.set].join('') + ']';
    case 'star': return wrap(ast.node, 3) + '*';
    case 'plus': return wrap(ast.node, 3) + '+';
    case 'opt': return wrap(ast.node, 3) + '?';
    case 'concat': return ast.parts.map((p) => wrap(p, 2)).join('');
    case 'alt': return ast.opts.map((p) => wrap(p, 1)).join('|');
  }
  throw new Error('astToString: bad node ' + ast.type);
}

// ---------------------------------------------------------------------------
// Thompson construction: AST -> NFA with epsilon edges.
// 'any' / 'class' expand into one labeled edge per concrete alphabet symbol.
// ---------------------------------------------------------------------------
export function toNFA(ast, alphabet) {
  const states = [];
  const ns = () => { const s = { id: states.length, edges: [] }; states.push(s); return s; };

  function frag(node) {
    switch (node.type) {
      case 'empty': { const s = ns(), a = ns(); s.edges.push({ sym: EPS, to: a.id }); return { start: s.id, accept: a.id }; }
      case 'char': { const s = ns(), a = ns(); s.edges.push({ sym: node.c, to: a.id }); return { start: s.id, accept: a.id }; }
      case 'any': { const s = ns(), a = ns(); for (const sym of alphabet) s.edges.push({ sym, to: a.id }); return { start: s.id, accept: a.id }; }
      case 'class': { const s = ns(), a = ns(); for (const sym of alphabet) if (node.set.has(sym)) s.edges.push({ sym, to: a.id }); return { start: s.id, accept: a.id }; }
      case 'concat': {
        let f = frag(node.parts[0]);
        for (let k = 1; k < node.parts.length; k++) {
          const g = frag(node.parts[k]);
          states[f.accept].edges.push({ sym: EPS, to: g.start });
          f = { start: f.start, accept: g.accept };
        }
        return f;
      }
      case 'alt': {
        const s = ns(), a = ns();
        for (const o of node.opts) {
          const f = frag(o);
          s.edges.push({ sym: EPS, to: f.start });
          states[f.accept].edges.push({ sym: EPS, to: a.id });
        }
        return { start: s.id, accept: a.id };
      }
      case 'star': {
        const s = ns(), a = ns(), f = frag(node.node);
        s.edges.push({ sym: EPS, to: f.start }, { sym: EPS, to: a.id });
        states[f.accept].edges.push({ sym: EPS, to: f.start }, { sym: EPS, to: a.id });
        return { start: s.id, accept: a.id };
      }
      case 'plus': {
        const f = frag(node.node), a = ns();
        states[f.accept].edges.push({ sym: EPS, to: f.start }, { sym: EPS, to: a.id });
        return { start: f.start, accept: a.id };
      }
      case 'opt': {
        const s = ns(), a = ns(), f = frag(node.node);
        s.edges.push({ sym: EPS, to: f.start }, { sym: EPS, to: a.id });
        states[f.accept].edges.push({ sym: EPS, to: a.id });
        return { start: s.id, accept: a.id };
      }
    }
    throw new Error('toNFA: bad node ' + node.type);
  }

  const f = frag(ast);
  return { states, start: f.start, accept: f.accept, alphabet };
}

// ---------------------------------------------------------------------------
// Subset construction: NFA -> DFA (partial; missing transitions = reject).
// ---------------------------------------------------------------------------
function epsClosure(nfa, set) {
  const stack = [...set], out = new Set(set);
  while (stack.length) {
    const s = stack.pop();
    for (const e of nfa.states[s].edges) if (e.sym === EPS && !out.has(e.to)) { out.add(e.to); stack.push(e.to); }
  }
  return out;
}
function move(nfa, set, sym) {
  const out = new Set();
  for (const s of set) for (const e of nfa.states[s].edges) if (e.sym === sym) out.add(e.to);
  return out;
}
export function toDFA(nfa) {
  const { alphabet } = nfa;
  const key = (s) => [...s].sort((a, b) => a - b).join(',');
  const dstates = [], map = new Map();
  const getId = (set) => {
    const k = key(set);
    if (map.has(k)) return map.get(k);
    const idx = dstates.length;
    map.set(k, idx);
    dstates.push({ id: idx, trans: {}, accept: set.has(nfa.accept) });
    return idx;
  };
  const startSet = epsClosure(nfa, new Set([nfa.start]));
  const startId = getId(startSet);
  const sets = [startSet];
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift();
    for (const sym of alphabet) {
      const m = epsClosure(nfa, move(nfa, sets[id], sym));
      if (m.size === 0) continue;
      const had = map.has(key(m));
      const tid = getId(m);
      if (!had) { sets[tid] = m; queue.push(tid); }
      dstates[id].trans[sym] = tid;
    }
  }
  return { states: dstates, start: startId, alphabet };
}

// ---------------------------------------------------------------------------
// Moore minimization. Completes the DFA with an explicit dead state first so
// every state has a total transition function, then refines partitions.
// ---------------------------------------------------------------------------
export function minimizeDFA(dfa) {
  const { alphabet } = dfa;
  const states = dfa.states.map((s) => ({ accept: s.accept, trans: { ...s.trans } }));
  const dead = states.length;
  let needDead = false;
  for (const s of states) for (const sym of alphabet) if (s.trans[sym] === undefined) { s.trans[sym] = dead; needDead = true; }
  if (needDead) {
    const d = { accept: false, trans: {} };
    for (const sym of alphabet) d.trans[sym] = dead;
    states.push(d);
  }

  let part = states.map((s) => (s.accept ? 1 : 0));
  let numBlocks = new Set(part).size;
  while (true) {
    const groups = new Map();
    let next = 0;
    const newPart = new Array(states.length);
    for (let i = 0; i < states.length; i++) {
      const sig = part[i] + '|' + alphabet.map((sym) => part[states[i].trans[sym]]).join(',');
      if (!groups.has(sig)) groups.set(sig, next++);
      newPart[i] = groups.get(sig);
    }
    part = newPart;
    if (groups.size === numBlocks) break;
    numBlocks = groups.size;
  }

  const blocks = [];
  for (let b = 0; b < numBlocks; b++) blocks.push({ id: b, accept: false, trans: {}, dead: false });
  const reps = new Array(numBlocks).fill(-1);
  for (let i = 0; i < states.length; i++) if (reps[part[i]] === -1) reps[part[i]] = i;
  for (let b = 0; b < numBlocks; b++) {
    const rep = reps[b];
    blocks[b].accept = states[rep].accept;
    for (const sym of alphabet) blocks[b].trans[sym] = part[states[rep].trans[sym]];
  }
  for (const blk of blocks) blk.dead = !blk.accept && alphabet.every((sym) => blk.trans[sym] === blk.id);
  const start = part[dfa.start];
  const deadId = blocks.findIndex((b) => b.dead);
  return { states: blocks, start, alphabet, deadId };
}

// Build the whole pipeline for a pattern string over a given alphabet.
export function compile(pattern, alphabet) {
  const ast = parse(pattern);
  const nfa = toNFA(ast, alphabet);
  const dfa = toDFA(nfa);
  const min = minimizeDFA(dfa);
  return { ast, nfa, dfa, min };
}

// Step a (minimized, completed) DFA over an input; returns the visited-state
// trace for animation plus the accept verdict. -1 in the trace = dead/reject.
export function run(dfa, input) {
  let cur = dfa.start;
  const trace = [cur];
  for (const ch of input) {
    if (cur === -1) { trace.push(-1); continue; }
    const t = dfa.states[cur].trans;
    cur = Object.prototype.hasOwnProperty.call(t, ch) ? t[ch] : -1;
    trace.push(cur);
  }
  const accept = cur !== -1 && !!dfa.states[cur] && dfa.states[cur].accept;
  return { trace, accept };
}
