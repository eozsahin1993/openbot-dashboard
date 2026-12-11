// Deterministic synthetic chart SVGs for the e-ink mockups. 1-bit friendly:
// integer coordinates, crisp rects, pattern fills instead of grays.
const fs = require('fs');
const path = require('path');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

let seed = 20261210;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const defs = `<defs>
<pattern id="dot25" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#000"/></pattern>
<pattern id="checker50" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#000"/><rect x="1" y="1" width="1" height="1" fill="#000"/></pattern>
<pattern id="dot75" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="#000"/><rect x="1" y="1" width="1" height="1" fill="#fff"/></pattern>
</defs>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>\n`;
const write = (name, s) => { fs.writeFileSync(path.join(out, name), s); console.log(name, s.length); };

// 30-day visitors series
const visitors = [];
for (let i = 0; i < 30; i++) { const trend = 3500 + i * 32; const dow = (i + 3) % 7; const wk = dow === 5 ? -520 : dow === 6 ? -610 : 0; visitors.push(Math.round(trend + wk + (rnd() - 0.5) * 360)); }
visitors[28] = 4296; visitors[29] = 4812;

function spark(w, h, data, stroke, marker, avg) {
  const pad = Math.ceil(stroke / 2) + Math.ceil(marker / 2);
  const min = Math.min(...data), max = Math.max(...data);
  const base = h - 2; // 2px baseline at bottom
  const yOf = (d) => Math.round(pad + (1 - (d - min) / (max - min)) * (base - pad * 2 - 4));
  const xOf = (i) => Math.round(pad + i * (w - pad * 2) / (data.length - 1));
  const pts = data.map((d, i) => `${xOf(i)},${yOf(d)}`).join(' ');
  let body = `<polygon points="${xOf(0)},${base} ${pts} ${xOf(data.length - 1)},${base}" fill="url(#dot25)"/>`;
  if (avg) { const a = data.reduce((s, x) => s + x, 0) / data.length; const y = yOf(a); body += `<line x1="0" y1="${y}.5" x2="${w}" y2="${y}.5" stroke="#000" stroke-width="1" stroke-dasharray="6 4" shape-rendering="crispEdges"/>`; }
  body += `<polyline points="${pts}" fill="none" stroke="#000" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="square"/>`;
  const lx = xOf(data.length - 1), ly = yOf(data[data.length - 1]);
  body += `<rect x="${lx - marker / 2}" y="${ly - marker / 2}" width="${marker}" height="${marker}" fill="#000" shape-rendering="crispEdges"/>`;
  body += `<rect x="0" y="${base}" width="${w}" height="2" fill="#000" shape-rendering="crispEdges"/>`;
  return svg(w, h, body);
}
write('spark-full.svg', spark(768, 264, visitors, 3, 12, true));
write('spark-quad.svg', spark(368, 80, visitors, 2, 8, false));

function bars(w, h, data, todayIdx, labelPad) {
  const n = data.length, slot = w / n, bw = Math.round(slot * 0.62), max = Math.max(...data);
  const base = h - 4; let body = '';
  data.forEach((d, i) => {
    const bh = Math.max(2, Math.round((d / max) * (base - labelPad)));
    const x = Math.round(i * slot + (slot - bw) / 2), y = base - bh;
    if (i === todayIdx) body += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="#000"/>`;
    else body += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="url(#checker50)"/><rect x="${x}" y="${y}" width="${bw}" height="2" fill="#000"/><rect x="${x}" y="${y}" width="2" height="${bh}" fill="#000"/><rect x="${x + bw - 2}" y="${y}" width="2" height="${bh}" fill="#000"/>`;
  });
  body += `<rect x="0" y="${base}" width="${w}" height="4" fill="#000"/>`;
  return svg(w, h, `<g shape-rendering="crispEdges">${body}</g>`);
}
const signups = [52, 61, 70, 66, 74, 38, 41, 63, 72, 79, 81, 77, 45, 86];
write('bars-14.svg', bars(616, 120, signups, 13, 0));
const mail = [42, 12, 18, 51, 37, 29, 33];
write('bars-7.svg', bars(364, 92, mail, 6, 0));
fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify({ visitors, signups, mail }, null, 1));

function heat(weeks, cell, gap, fillFrac) {
  const step = cell + gap, w = weeks * step - gap, h = 7 * step - gap; let body = '';
  for (let wk = 0; wk < weeks; wk++) for (let d = 0; d < 7; d++) {
    const x = wk * step, y = d * step;
    if (wk === weeks - 1 && d > 3) continue; // future days
    let r = rnd(); if (d === 0 || d === 6) r *= 0.6; if (wk > weeks * 0.7) r = Math.min(1, r * 1.25);
    const lvl = r < (1 - fillFrac) ? 0 : r < 0.62 ? 1 : r < 0.78 ? 2 : r < 0.9 ? 3 : 4;
    if (lvl === 0) body += `<rect x="${x + cell / 2 - 1}" y="${y + cell / 2 - 1}" width="2" height="2" fill="#000"/>`;
    else if (lvl === 4) body += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="#000"/>`;
    else { const p = ['', 'dot25', 'checker50', 'dot75'][lvl]; body += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="url(#${p})"/>`; }
  }
  return svg(w, h, `<g shape-rendering="crispEdges">${body}</g>`);
}
write('heat-53.svg', heat(53, 12, 2, 0.62));
write('heat-26.svg', heat(26, 10, 2, 0.7));
// legend swatches 0..4
let lg = ''; ['dot0', 'dot25', 'checker50', 'dot75', 'ink'].forEach((p, i) => { const x = i * 16; if (p === 'dot0') lg += `<rect x="${x + 5}" y="5" width="2" height="2" fill="#000"/>`; else if (p === 'ink') lg += `<rect x="${x}" y="0" width="12" height="12" fill="#000"/>`; else lg += `<rect x="${x}" y="0" width="12" height="12" fill="url(#${p})"/>`; });
write('heat-legend.svg', svg(76, 12, `<g shape-rendering="crispEdges">${lg}</g>`));
