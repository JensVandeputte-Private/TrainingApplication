// charts.js — eenvoudige grafieken als SVG, zonder externe bibliotheek
// (zo werkt de app ook offline). Een SVG is een tekening opgebouwd uit lijnen, cirkels en tekst.

const NS = 'http://www.w3.org/2000/svg';
const fmt = n => (Math.round(n * 10) / 10).toLocaleString('nl-BE');
const shortDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('nl-BE', { day: 'numeric', month: 'short' }); };

function el(tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

// Rekent een mooie schaal uit voor de y-as.
function scale(values, pad = 0.08) {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

// points: [{x: 'YYYY-MM-DD', y: getal}], gesorteerd op datum
// opts: { unit, goal, avg }  — avg: een tweede reeks (bv. 7-dagengemiddelde) die als lijn getekend wordt;
//                                de losse metingen worden dan kleine bolletjes.
export function lineChart(host, points, opts = {}) {
  host.innerHTML = '';
  if (points.length === 0) { host.innerHTML = '<p class="empty">Nog geen gegevens.</p>'; return; }
  const W = host.clientWidth || 320, H = 200, L = 40, R = 12, T = 14, B = 26;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const line = opts.avg || points;
  const ys = points.map(p => p.y).concat(opts.goal != null ? [opts.goal] : []);
  const [lo, hi] = scale(ys);
  const days = points.map(p => Date.parse(p.x));
  const d0 = Math.min(...days), d1 = Math.max(...days) || d0 + 1;
  const X = t => L + (d1 === d0 ? (W - L - R) / 2 : (t - d0) / (d1 - d0) * (W - L - R));
  const Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  // rasterlijnen + labels links
  for (let i = 0; i <= 3; i++) {
    const v = lo + (hi - lo) * i / 3, y = Y(v);
    svg.append(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
    svg.append(el('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'lbl' }, fmt(v)));
  }
  if (opts.goal != null) {
    const y = Y(opts.goal);
    svg.append(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'goal' }));
    svg.append(el('text', { x: W - R, y: y - 5, 'text-anchor': 'end', class: 'lbl goal-l' }, `doel ${fmt(opts.goal)}`));
  }
  // de lijn zelf
  const d = line.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.x)).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  if (opts.avg) for (const p of points) svg.append(el('circle', { cx: X(Date.parse(p.x)), cy: Y(p.y), r: 3, class: 'rawdot' }));
  svg.append(el('path', { d, class: 'line' }));
  if (!opts.avg) for (const p of points) svg.append(el('circle', { cx: X(Date.parse(p.x)), cy: Y(p.y), r: 3.5, class: 'dot' }));
  // eerste en laatste datum onderaan
  svg.append(el('text', { x: L, y: H - 6, class: 'lbl' }, shortDate(points[0].x)));
  if (points.length > 1) svg.append(el('text', { x: W - R, y: H - 6, 'text-anchor': 'end', class: 'lbl' }, shortDate(points.at(-1).x)));
  // laatste waarde groot erbij
  const last = line.at(-1);
  svg.append(el('text', { x: Math.min(X(Date.parse(last.x)), W - R - 4), y: Y(last.y) - 9, 'text-anchor': 'end', class: 'val' }, `${fmt(last.y)}${opts.unit ? ' ' + opts.unit : ''}`));
  host.append(svg);
}

// bars: [{label, y}], opts: { line, unit }
export function barChart(host, bars, opts = {}) {
  host.innerHTML = '';
  if (!bars.some(b => b.y > 0)) { host.innerHTML = '<p class="empty">Nog geen gegevens.</p>'; return; }
  const W = host.clientWidth || 320, H = 180, L = 40, R = 8, T = 14, B = 26;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const ints = bars.every(b => Number.isInteger(b.y));
  let max = Math.max(...bars.map(b => b.y), opts.line || 0) * 1.1;
  if (ints) max = Math.max(2, Math.ceil(max / 2) * 2); // gehele getallen: mooie, even schaal
  const Y = v => T + (1 - v / max) * (H - T - B);
  const bw = (W - L - R) / bars.length;
  for (let i = 0; i <= 2; i++) {
    const v = max * i / 2, y = Y(v);
    svg.append(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
    svg.append(el('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'lbl' }, ints ? Math.round(v).toLocaleString('nl-BE') : fmt(v)));
  }
  bars.forEach((b, i) => {
    const h = Math.max(0, Y(0) - Y(b.y));
    svg.append(el('rect', { x: L + i * bw + bw * 0.15, y: Y(b.y), width: bw * 0.7, height: h, rx: 3, class: opts.line && b.y >= opts.line ? 'bar hit' : 'bar' }));
    if (bars.length <= 10 || i % 2 === 0) svg.append(el('text', { x: L + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle', class: 'lbl' }, b.label));
  });
  if (opts.line) {
    const y = Y(opts.line);
    svg.append(el('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'goal' }));
  }
  host.append(svg);
}
