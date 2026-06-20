// viz.js — render a minimized DFA as SVG and animate a string walking through it.
const SVG = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}) => {
  const n = document.createElementNS(SVG, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
};

// Lay states out in BFS layers from the start state.
function layout(dfa, w, h) {
  const layer = new Map([[dfa.start, 0]]);
  const queue = [dfa.start];
  while (queue.length) {
    const s = queue.shift();
    for (const sym of dfa.alphabet) {
      const t = dfa.states[s].trans[sym];
      if (t !== undefined && !layer.has(t)) { layer.set(t, layer.get(s) + 1); queue.push(t); }
    }
  }
  // unreachable (shouldn't happen post-minimize) -> last layer
  dfa.states.forEach((_, i) => { if (!layer.has(i)) layer.set(i, 0); });
  const byLayer = new Map();
  for (const [s, l] of layer) (byLayer.get(l) || byLayer.set(l, []).get(l)).push(s);
  const maxL = Math.max(...layer.values());
  const pos = new Map();
  const padX = 90, padY = 60;
  for (const [l, states] of byLayer) {
    const x = maxL === 0 ? w / 2 : padX + (l / maxL) * (w - 2 * padX);
    states.forEach((s, i) => {
      const y = states.length === 1 ? h / 2 : padY + (i / (states.length - 1)) * (h - 2 * padY);
      pos.set(s, { x, y });
    });
  }
  return pos;
}

// Group a state's transitions by target; label collapses to "Σ" when every
// alphabet symbol leads to the same target.
function edgesOf(dfa, s) {
  const byTarget = new Map();
  for (const sym of dfa.alphabet) {
    const t = dfa.states[s].trans[sym];
    if (t === undefined) continue;
    (byTarget.get(t) || byTarget.set(t, []).get(t)).push(sym);
  }
  return [...byTarget].map(([to, syms]) => ({
    to,
    label: syms.length === dfa.alphabet.length ? 'Σ' : syms.join(','),
  }));
}

export function renderDFA(host, dfa, { current = null, hideDead = true } = {}) {
  host.innerHTML = '';
  const w = host.clientWidth || 640, h = Math.max(260, host.clientHeight || 320);
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: h, class: 'dfa' });
  const defs = el('defs');
  defs.innerHTML = `<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#8b9bb4"/></marker>`;
  svg.appendChild(defs);

  const visible = (s) => !(hideDead && dfa.states[s].dead && s !== current);
  const pos = layout(dfa, w, h);

  // edges
  for (let s = 0; s < dfa.states.length; s++) {
    if (!visible(s)) continue;
    const a = pos.get(s);
    for (const e of edgesOf(dfa, s)) {
      if (!visible(e.to)) continue;
      const b = pos.get(e.to);
      const active = current !== null && s === current;
      if (e.to === s) {
        // self loop
        const path = el('path', {
          d: `M ${a.x - 12} ${a.y - 18} C ${a.x - 60} ${a.y - 70}, ${a.x + 60} ${a.y - 70}, ${a.x + 12} ${a.y - 18}`,
          fill: 'none', stroke: '#5b6b86', 'stroke-width': 1.6, 'marker-end': 'url(#arrow)',
        });
        svg.appendChild(path);
        svg.appendChild(el('text', { x: a.x, y: a.y - 64, 'text-anchor': 'middle', class: 'elabel' })).textContent = e.label;
      } else {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const off = (b.x < a.x ? 34 : 22); // bow back-edges more
        const cx = mx - (dy / len) * off, cy = my + (dx / len) * off;
        const path = el('path', {
          d: `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`,
          fill: 'none', stroke: active ? '#ffcf5c' : '#5b6b86',
          'stroke-width': active ? 2.6 : 1.6, 'marker-end': 'url(#arrow)',
        });
        svg.appendChild(path);
        const t = el('text', { x: cx, y: cy - 4, 'text-anchor': 'middle', class: 'elabel' });
        t.textContent = e.label;
        svg.appendChild(t);
      }
    }
  }

  // start arrow
  const sp = pos.get(dfa.start);
  svg.appendChild(el('path', {
    d: `M ${sp.x - 58} ${sp.y} L ${sp.x - 26} ${sp.y}`, stroke: '#8b9bb4', 'stroke-width': 1.8, 'marker-end': 'url(#arrow)', fill: 'none',
  }));

  // nodes
  for (let s = 0; s < dfa.states.length; s++) {
    if (!visible(s)) continue;
    const p = pos.get(s);
    const isCur = s === current;
    const g = el('g', { class: 'node' + (isCur ? ' cur' : '') });
    if (dfa.states[s].accept) g.appendChild(el('circle', { cx: p.x, cy: p.y, r: 26, fill: 'none', stroke: isCur ? '#ffcf5c' : '#9fb2d6', 'stroke-width': 1.4 }));
    g.appendChild(el('circle', {
      cx: p.x, cy: p.y, r: 22,
      fill: isCur ? '#ffcf5c' : (dfa.states[s].dead ? '#2a2f3a' : '#1b2230'),
      stroke: isCur ? '#ffcf5c' : '#9fb2d6', 'stroke-width': 2,
      'stroke-dasharray': dfa.states[s].dead ? '4 3' : '',
    }));
    const label = dfa.states[s].dead ? '∅' : 'q' + s;
    g.appendChild(Object.assign(el('text', { x: p.x, y: p.y + 5, 'text-anchor': 'middle', class: 'nlabel' + (isCur ? ' cur' : '') }), { textContent: label }));
    svg.appendChild(g);
  }
  host.appendChild(svg);
}
