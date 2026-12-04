import { TYPES } from './elements.js';
import { add, inv, abs, finite, c } from './complex.js';

let seq = 0;
export function nextId(prefix = 'n') {
  return `${prefix}${++seq}`;
}
export function resetIds() {
  seq = 0;
}

export function walk(node, fn) {
  fn(node);
  if (node.children) for (const ch of node.children) walk(ch, fn);
}

export function countType(root, el) {
  let n = 0;
  walk(root, (x) => {
    if (x.kind === 'element' && x.el === el) n++;
  });
  return n;
}

export function createElement(root, el, params = {}) {
  const t = TYPES[el];
  if (!t) throw new Error(`未知元件类型: ${el}`);
  const p = {};
  for (const d of t.params) p[d.key] = params[d.key] ?? d.def;
  return {
    kind: 'element',
    id: nextId('e'),
    el,
    name: `${el}${countType(root, el) + 1}`,
    params: p,
  };
}

export function group(kind, children) {
  return { kind, id: nextId(kind === 'series' ? 's' : 'p'), children };
}

export function findPath(node, id, parent = null, index = -1) {
  if (node.id === id) return { node, parent, index };
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      const r = findPath(node.children[i], id, node, i);
      if (r) return r;
    }
  }
  return null;
}

export function evalZ(node, w) {
  if (node.kind === 'element') {
    const t = TYPES[node.el];
    if (!t) return c(NaN, NaN);
    return t.z(node.params, w);
  }
  if (node.kind === 'series') {
    let s = c(0, 0);
    for (const ch of node.children) {
      s = add(s, evalZ(ch, w));
      if (!finite(s)) return s;
    }
    return s;
  }
  if (node.kind === 'parallel') {
    if (node.children.length === 0) return c(Infinity, 0);
    let y = c(0, 0);
    for (const ch of node.children) {
      const zc = evalZ(ch, w);
      if (!finite(zc)) return zc;
      if (abs(zc) === 0) return c(Infinity, 0);
      y = add(y, inv(zc));
    }
    return inv(y);
  }
  return c(NaN, NaN);
}

export function evaluate(root, freqs) {
  return freqs.map((f) => {
    const zc = evalZ(root, 2 * Math.PI * f);
    return { f, zr: zc.re, zi: zc.im, ok: finite(zc) };
  });
}

// ZView 语义：以选中元素为基准，前/后 × 串/并
export function insertRelative(root, id, mode, where) {
  const loc = findPath(root, id);
  if (!loc || !loc.parent) return null;
  const { parent, index, node } = loc;
  const neu = createElement(root, mode === 'series' ? 'R' : 'CPE');
  if (parent.kind === 'series') {
    if (mode === 'series') {
      parent.children.splice(where === 'before' ? index : index + 1, 0, neu);
    } else {
      parent.children[index] = group('parallel', where === 'before' ? [neu, node] : [node, neu]);
    }
  } else {
    if (mode === 'series') {
      parent.children[index] = group('series', where === 'before' ? [neu, node] : [node, neu]);
    } else {
      parent.children.splice(where === 'before' ? index : index + 1, 0, neu);
    }
  }
  return neu;
}

function collapseChildren(node) {
  if (!node.children) return;
  for (const ch of node.children) collapseChildren(ch);
  for (let i = 0; i < node.children.length; i++) {
    const ch = node.children[i];
    if (ch.children && ch.children.length === 0) {
      node.children.splice(i, 1);
      i--;
    } else if (ch.children && ch.children.length === 1) {
      node.children[i] = ch.children[0];
    }
  }
}

export function removeNode(root, id) {
  const loc = findPath(root, id);
  if (!loc || !loc.parent) return false;
  loc.parent.children.splice(loc.index, 1);
  collapseChildren(root);
  return true;
}

export function validate(root) {
  const errors = [];
  const warnings = [];
  if (!root.children || root.children.length === 0) errors.push('电路为空');
  walk(root, (n) => {
    if (n.kind === 'element') {
      const t = TYPES[n.el];
      if (!t) {
        errors.push(`未知元件类型: ${n.el}`);
        return;
      }
      for (const d of t.params) {
        const v = n.params[d.key];
        if (!Number.isFinite(v)) {
          errors.push(`${n.name}: ${d.label} 不是有效数字`);
        } else if (d.min !== undefined && v < d.min) {
          errors.push(`${n.name}: ${d.label} 必须 ≥ ${d.min}`);
        } else if (d.max !== undefined && v > d.max) {
          errors.push(`${n.name}: ${d.label} 必须 ≤ ${d.max}`);
        }
      }
    }
    if (n.kind === 'parallel' && n.children.length < 2) {
      warnings.push(`并联组只有 ${n.children.length} 个分支`);
    }
  });
  return { errors, warnings };
}

export function defaultCircuit() {
  resetIds();
  const root = group('series', []);
  root.children.push(
    createElement(root, 'R', { R: 10 }),
    group('parallel', [
      createElement(root, 'R', { R: 200 }),
      createElement(root, 'CPE', { T: 1e-6, P: 0.9 }),
    ]),
    group('parallel', [
      createElement(root, 'R', { R: 400 }),
      createElement(root, 'CPE', { T: 1e-4, P: 0.85 }),
    ]),
    createElement(root, 'Wo', { R: 300, T: 0.2, P: 0.5 }),
  );
  root.children[0].name = 'Rs';
  root.children[1].children[0].name = 'R1';
  root.children[1].children[1].name = 'CPE1';
  root.children[2].children[0].name = 'R2';
  root.children[2].children[1].name = 'CPE2';
  root.children[3].name = 'Wo1';
  return root;
}
