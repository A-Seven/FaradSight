import { layoutCircuit } from './layout.js';
import { summary } from './elements.js';

const NS = 'http://www.w3.org/2000/svg';
const COLOR = {
  R: '#2563eb',
  C: '#059669',
  L: '#7c3aed',
  CPE: '#0d9488',
  Ws: '#ea580c',
  Wo: '#d97706',
};

function svgEl(name, attrs) {
  const n = document.createElementNS(NS, name);
  if (attrs) for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  return n;
}

function clip(text, px, size) {
  const max = Math.max(4, Math.floor(px / (size * 0.58)));
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export function renderCircuit(host, root, selectedId, handlers) {
  host.textContent = '';
  const geo = layoutCircuit(root);

  const svg = svgEl('svg', {
    viewBox: '0 0 ' + geo.width + ' ' + geo.height,
    preserveAspectRatio: 'xMidYMid meet',
    class: 'circuit-svg',
  });

  for (const g of geo.groups) {
    svg.appendChild(svgEl('rect', {
      x: g.x, y: g.y, width: g.w, height: g.h, rx: 12,
      fill: '#f8fafc', stroke: '#e2e8f0', 'stroke-width': 1,
    }));
  }

  for (const w of geo.wires) {
    svg.appendChild(svgEl('line', {
      x1: w[0], y1: w[1], x2: w[2], y2: w[3],
      stroke: '#94a3b8', 'stroke-width': 1.6, 'stroke-linecap': 'round',
    }));
    svg.appendChild(svgEl('circle', { cx: w[0], cy: w[1], r: 2.4, fill: '#94a3b8' }));
  }

  for (const b of geo.boxes) {
    const node = b.node;
    const sel = node.id === selectedId;
    const g = svgEl('g', { 'data-id': node.id, class: 'elem' + (sel ? ' sel' : '') });
    g.appendChild(svgEl('rect', {
      x: b.x, y: b.y, width: b.w, height: b.h, rx: 8,
      fill: sel ? '#eff6ff' : '#ffffff',
      stroke: sel ? '#2563eb' : COLOR[node.el] || '#475569',
      'stroke-width': sel ? 2.4 : 1.4,
    }));
    const t1 = svgEl('text', { x: b.x + b.w / 2, y: b.y + 16, 'text-anchor': 'middle', class: 'el-name' });
    t1.textContent = clip(node.name, b.w - 10, 12);
    const t2 = svgEl('text', { x: b.x + b.w / 2, y: b.y + 30, 'text-anchor': 'middle', class: 'el-sum' });
    t2.textContent = clip(summary(node), b.w - 10, 10);
    g.appendChild(t1);
    g.appendChild(t2);
    g.addEventListener('click', (ev) => {
      ev.stopPropagation();
      handlers.select(node.id);
    });
    g.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      handlers.edit(node.id);
    });
    svg.appendChild(g);
  }

  host.appendChild(svg);
}
