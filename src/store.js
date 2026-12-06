import { TYPES } from './elements.js';
import { nextId, resetIds } from './circuit.js';

const KEY = 'faradsight:v1';
const LEGACY_KEY = 'nyquistpad:v1'; // 旧版 NyquistPad 的存储键，只读，用于一次性迁移

export const DEFAULT_SWEEP = { fHigh: 1e6, fLow: 1e-1, perDecade: 10 };

function strip(node) {
  if (node.kind === 'element') {
    return { kind: 'element', el: node.el, name: node.name, params: { ...node.params } };
  }
  return { kind: node.kind, children: node.children.map(strip) };
}

export function serialize(state) {
  return {
    format: 'faradsight',
    version: 1,
    sweep: {
      fHigh: state.sweep.fHigh,
      fLow: state.sweep.fLow,
      perDecade: state.sweep.perDecade,
    },
    circuit: strip(state.circuit),
    overlay: state.overlay
      ? {
          name: state.overlay.name || '实测',
          points: state.overlay.points.map((p) => [p.f, p.zr, p.zi]),
        }
      : null,
  };
}

function rebuild(node) {
  if (node.kind === 'element') {
    const t = TYPES[node.el];
    if (!t) throw new Error('未知元件类型: ' + node.el);
    const params = {};
    for (const d of t.params) {
      const v = Number(node.params ? node.params[d.key] : NaN);
      params[d.key] = Number.isFinite(v) ? v : d.def;
    }
    return { kind: 'element', id: nextId('e'), el: node.el, name: String(node.name || node.el), params };
  }
  if (node.kind !== 'series' && node.kind !== 'parallel') throw new Error('未知节点类型: ' + node.kind);
  return {
    kind: node.kind,
    id: nextId(node.kind === 'series' ? 's' : 'p'),
    children: (node.children || []).map(rebuild),
  };
}

export function deserialize(obj) {
  // 兼容旧版 NyquistPad 导出的 JSON
  if (!obj || (obj.format !== 'faradsight' && obj.format !== 'nyquistpad')) throw new Error('不是 FaradSight 文件');
  if (!obj.circuit) throw new Error('缺少 circuit 字段');
  resetIds();
  let root = rebuild(obj.circuit);
  if (root.kind === 'element') root = { kind: 'series', id: nextId('s'), children: [root] };
  if (root.kind === 'parallel') root = { kind: 'series', id: nextId('s'), children: [root] };
  const sw = obj.sweep || {};
  const sweep = {
    fHigh: Number(sw.fHigh) > 0 ? Number(sw.fHigh) : DEFAULT_SWEEP.fHigh,
    fLow: Number(sw.fLow) > 0 ? Number(sw.fLow) : DEFAULT_SWEEP.fLow,
    perDecade: Number(sw.perDecade) > 0 ? Number(sw.perDecade) : DEFAULT_SWEEP.perDecade,
  };
  let overlay = null;
  if (obj.overlay && Array.isArray(obj.overlay.points) && obj.overlay.points.length) {
    const points = obj.overlay.points
      .filter((p) => Array.isArray(p)
        && Number.isFinite(Number(p[0])) && Number(p[0]) > 0
        && Number.isFinite(Number(p[1])) && Number.isFinite(Number(p[2])))
      .map((p) => ({ f: Number(p[0]), zr: Number(p[1]), zi: Number(p[2]) }));
    if (points.length) overlay = { name: obj.overlay.name || '实测', points };
  }
  return { circuit: root, sweep, overlay };
}

export function saveLocal(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(serialize(state)));
    return true;
  } catch (e) {
    return false;
  }
}

export function loadLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return deserialize(JSON.parse(raw));
    // 旧版键：读一次，转存到新键后删除
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (!legacy) return null;
    const state = deserialize(JSON.parse(legacy));
    saveLocal(state);
    localStorage.removeItem(LEGACY_KEY);
    return state;
  } catch (e) {
    return null;
  }
}

export function clearLocal() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch (e) {}
}

export function downloadJSON(state, filename) {
  const blob = new Blob([JSON.stringify(serialize(state), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || 'faradsight.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
