// Zero-dependency test harness:  node test/run.js
import { parse, astToString, compile, run } from '../src/automata.js';
import { synthesize, prettify } from '../src/synth.js';
import { PRESETS } from '../src/presets.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ FAIL:', msg); } };

// ---- automata: parse round-trips + DFA matching matches native RegExp ----
console.log('# automata');
for (const pat of ['a*b', '(a|b)*ab', 'a+', 'a?b', '[ab]*c', 'ab|ba', '.*a.*']) {
  const alpha = [...new Set(pat.replace(/[.*+?()[\]|\\]/g, '').split(''))].concat(['a', 'b', 'c', '0', '1'])
    .filter((v, i, s) => s.indexOf(v) === i);
  const { min } = compile(pat, alpha);
  const native = new RegExp('^(?:' + pat + ')$');
  // exhaustively check all strings up to length 4 over the alphabet
  const strs = [''];
  for (let L = 1; L <= 4; L++) {
    const out = [];
    for (const s of strs) for (const c of alpha) out.push(s + c);
    strs.push(...out);
  }
  let mism = 0;
  for (const s of strs) if (run(min, s).accept !== native.test(s)) mism++;
  ok(mism === 0, `DFA(${pat}) disagrees with native on ${mism} strings`);
  ok(astToString(parse(pat)).length > 0, `astToString(${pat}) empty`);
}

// ---- synthesis: each preset solved, and the solution is actually consistent ----
console.log('# synthesis');
for (const p of PRESETS) {
  const r = synthesize(p.pos, p.neg);
  ok(r.regex !== null, `no regex for "${p.name}" (popped ${r.popped})`);
  if (r.regex) {
    const re = new RegExp('^(?:' + r.regex + ')$');
    const posOk = p.pos.every((s) => re.test(s));
    const negOk = p.neg.every((s) => !re.test(s));
    ok(posOk && negOk, `"${p.name}" regex /${r.regex}/ inconsistent (pos ${posOk}, neg ${negOk})`);
    // synthesized pattern must also be parseable + DFA-equivalent to native
    const { min } = compile(r.regex, r.alphabet);
    const re2 = new RegExp('^(?:' + r.regex + ')$');
    const allOk = [...p.pos, ...p.neg].every((s) => run(min, s).accept === re2.test(s));
    ok(allOk, `"${p.name}" DFA != native for /${r.regex}/`);
    console.log(`  ✓ ${p.name.padEnd(16)} -> /${prettify(r.regex)}/  (cost ${r.cost}, popped ${r.popped}, ${r.ms}ms)`);
  }
}

// ---- synthesis: impossible request fails gracefully (same string +/-) ----
console.log('# graceful failure');
{
  const r = synthesize(['ab'], ['ab'], { timeBudgetMs: 1500 });
  ok(r.regex === null, 'contradictory examples should yield no regex');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
