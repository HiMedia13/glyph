// app.js — UI glue: examples -> synthesis (in a worker) -> regex -> live DFA.
import { PRESETS } from './presets.js';
import { synthesize, prettify } from './synth.js';
import { compile, run } from './automata.js';
import { renderDFA } from './viz.js';

const $ = (id) => document.getElementById(id);
const linesToList = (txt) => txt.split('\n').map((l) => l.replace(/\r$/, ''));
const escapeHtml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const showStr = (s) => (s === '' ? '<em>ε (빈 문자열)</em>' : escapeHtml(s));

let state = { dfa: null, trace: null, step: 0, timer: null };

// ---- presets ----
const sel = $('preset');
PRESETS.forEach((p, i) => {
  const o = document.createElement('option');
  o.value = i; o.textContent = p.name;
  sel.appendChild(o);
});
function loadPreset(i) {
  const p = PRESETS[i];
  $('pos').value = p.pos.join('\n');
  $('neg').value = p.neg.join('\n');
  $('blurb').textContent = p.blurb;
  resetResult();
}
sel.addEventListener('change', () => loadPreset(+sel.value));
$('load').addEventListener('click', () => loadPreset(+sel.value));

function resetResult() {
  stopPlay();
  state = { dfa: null, trace: null, step: 0, timer: null };
  $('regex').textContent = '—';
  $('meta').textContent = '';
  $('dfa').innerHTML = '<div class="hint">예시로 정규식을 합성하면 여기 DFA가 살아납니다.</div>';
  $('verdict').textContent = '';
  $('runner').classList.add('disabled');
}

// ---- synthesis ----
let worker = null;
function makeWorker() {
  try { return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); }
  catch { return null; }
}

// gather examples from a textarea: one per line, blank line = ε; a wholly empty
// box means "no examples" (not a single ε).
const gather = (id) => ($(id).value === '' ? [] : [...new Set(linesToList($(id).value))]);

$('synth').addEventListener('click', () => {
  const posL = gather('pos');
  const negL = gather('neg');
  if (posL.length === 0) { $('meta').textContent = '⚠ 양성 예시를 최소 1개 입력하세요.'; return; }
  const clash = posL.find((s) => negL.includes(s));
  if (clash !== undefined) { $('meta').textContent = `⚠ 모순: "${clash || 'ε'}"가 양성·음성 양쪽에 있습니다.`; return; }

  resetResult();
  $('synth').disabled = true;
  $('regex').textContent = '…';
  const started = performance.now();
  $('meta').innerHTML = '<span class="spin"></span> 탐색 중…';

  const finish = (r) => {
    $('synth').disabled = false;
    if (!r.regex) {
      $('regex').textContent = '∅';
      $('meta').textContent = `예산 내 간결한 정규식을 못 찾음 (${r.popped.toLocaleString()}개 언어 탐색, ${r.ms}ms). 예시를 더 주거나 단순화해 보세요.`;
      return;
    }
    const pretty = prettify(r.regex);
    $('regex').textContent = '/^' + pretty + '$/';
    $('meta').innerHTML = `최단 정규식 · 비용 ${r.cost} · <b>${r.popped.toLocaleString()}</b>개 후보 언어 탐색 · ${r.ms}ms`;
    buildDFA(r.regex, r.alphabet);
  };

  worker = makeWorker();
  if (worker) {
    worker.onmessage = (e) => {
      if (e.data.type === 'progress') {
        $('meta').innerHTML = `<span class="spin"></span> 탐색 중… <b>${e.data.popped.toLocaleString()}</b>개 후보 언어 (${e.data.ms}ms)`;
      } else if (e.data.type === 'done') {
        worker.terminate(); worker = null;
        finish(e.data.result);
      }
    };
    worker.postMessage({ pos: posL, neg: negL, opts: {} });
  } else {
    // fallback: main thread (may briefly block on the hardest puzzles)
    setTimeout(() => finish(synthesize(posL, negL, {})), 30);
  }
});

$('cancel').addEventListener('click', () => {
  if (worker) { worker.terminate(); worker = null; $('synth').disabled = false; $('regex').textContent = '—'; $('meta').textContent = '취소됨.'; }
});

// ---- DFA + string runner ----
function buildDFA(regex, alphabet) {
  let pipe;
  try { pipe = compile(regex, alphabet); }
  catch (err) { $('dfa').innerHTML = '<div class="hint">DFA 빌드 실패: ' + escapeHtml(String(err)) + '</div>'; return; }
  state.dfa = pipe.min;
  $('meta').innerHTML += ` · NFA ${pipe.nfa.states.length}상태 → DFA ${pipe.dfa.states.length} → 최소화 ${pipe.min.states.filter((s) => !s.dead).length}`;
  renderDFA($('dfa'), state.dfa, { current: state.dfa.start });
  $('runner').classList.remove('disabled');
  $('input').value = '';
  $('verdict').textContent = '';
}

function doRun(animated) {
  if (!state.dfa) return;
  stopPlay();
  const input = $('input').value;
  const bad = [...input].find((c) => !state.dfa.alphabet.includes(c));
  const { trace, accept } = run(state.dfa, input);
  state.trace = trace; state.step = 0;
  const setVerdict = () => {
    $('verdict').className = 'verdict ' + (accept ? 'ok' : 'no');
    $('verdict').innerHTML = (accept ? '✓ ACCEPT' : '✗ REJECT') +
      (bad !== undefined ? ` <span class="warn">(알파벳 밖 문자 '${escapeHtml(bad)}' → reject)</span>` : '');
  };
  if (!animated) {
    renderDFA($('dfa'), state.dfa, { current: trace[trace.length - 1] === -1 ? state.dfa.deadId : trace[trace.length - 1] });
    setVerdict();
    return;
  }
  $('verdict').textContent = '';
  renderDFA($('dfa'), state.dfa, { current: trace[0] });
  let i = 0;
  state.timer = setInterval(() => {
    i++;
    if (i >= trace.length) { stopPlay(); setVerdict(); return; }
    const cur = trace[i] === -1 ? state.dfa.deadId : trace[i];
    renderDFA($('dfa'), state.dfa, { current: cur ?? state.dfa.start });
    $('verdict').className = 'verdict step';
    $('verdict').textContent = `읽음: "${input.slice(0, i)}"  ·  q${trace[i] === -1 ? '∅' : trace[i]}`;
  }, 650);
}
function stopPlay() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

$('run').addEventListener('click', () => doRun(false));
$('play').addEventListener('click', () => doRun(true));
$('input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doRun(false); });

// boot
const auto = new URLSearchParams(location.search).get('auto');
loadPreset(auto !== null && PRESETS[+auto] ? +auto : 0);
if (auto !== null) sel.value = PRESETS[+auto] ? +auto : 0;

// ?auto=N — deep-link that synthesizes a preset immediately on load (also lets
// a single screenshot capture the full result). Runs on the main thread.
if (auto !== null) {
  const pos = [...new Set(PRESETS[+auto]?.pos ?? PRESETS[0].pos)];
  const neg = [...new Set(PRESETS[+auto]?.neg ?? PRESETS[0].neg)];
  const r = synthesize(pos, neg, {});
  if (r.regex) {
    $('regex').textContent = '/^' + prettify(r.regex) + '$/';
    $('meta').innerHTML = `최단 정규식 · 비용 ${r.cost} · <b>${r.popped.toLocaleString()}</b>개 후보 언어 탐색 · ${r.ms}ms`;
    buildDFA(r.regex, r.alphabet);
    $('input').value = (PRESETS[+auto]?.pos ?? PRESETS[0].pos).find((s) => s.length) || '';
    doRun(false);
  }
}
