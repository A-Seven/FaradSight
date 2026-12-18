import { TYPES } from './elements.js';
import { nextId, resetIds } from './circuit.js';
import { MAX_SWEEP_POINTS, sweepPointCount } from './sweep.js';

const KEY = 'faradsight:v1';
const LEGACY_KEY = 'nyquistpad:v1'; // 旧版 NyquistPad 的存储键，只读，用于一次性迁移

export const FORMAT_VERSION = 1;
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
    version: FORMAT_VERSION,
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
  // 旧版 nyquistpad 没有 version，按 1 处理；比当前新的文件拒绝，避免静默读错。
  const version = obj.version == null ? FORMAT_VERSION : Number(obj.version);
  if (!Number.isInteger(version) || version < 1) throw new Error('文件版本不合法');
  if (version > FORMAT_VERSION) throw new Error(`文件版本 ${version} 过新，当前只支持 ${FORMAT_VERSION}`);
  if (!obj.circuit) throw new Error('缺少 circuit 字段');
  resetIds();
  let root = rebuild(obj.circuit);
  if (root.kind === 'element') root = { kind: 'series', id: nextId('s'), children: [root] };
  if (root.kind === 'parallel') root = { kind: 'series', id: nextId('s'), children: [root] };
  const sw = obj.sweep || {};
  const fHigh = Number(sw.fHigh);
  const fLow = Number(sw.fLow);
  const ppd = Number(sw.perDecade);
  let sweep = {
    fHigh: Number.isFinite(fHigh) && fHigh > 0 ? fHigh : DEFAULT_SWEEP.fHigh,
    fLow: Number.isFinite(fLow) && fLow > 0 ? fLow : DEFAULT_SWEEP.fLow,
    perDecade: Number.isFinite(ppd) && ppd > 0 ? ppd : DEFAULT_SWEEP.perDecade,
  };
  if (!(sweep.fHigh > sweep.fLow)) sweep = { ...DEFAULT_SWEEP };
  // 旧文件/损坏文件里的超大 perDecade 不能把页面卡死：保留频率范围，降低密度到上限内。
  if (sweepPointCount(sweep) > MAX_SWEEP_POINTS) {
    const decades = Math.log10(sweep.fHigh) - Math.log10(sweep.fLow);
    const fit = Math.floor((MAX_SWEEP_POINTS - 1) / decades);
    sweep.perDecade = Number.isFinite(fit) && fit >= 1 ? fit : DEFAULT_SWEEP.perDecade;
    if (sweepPointCount(sweep) > MAX_SWEEP_POINTS) sweep = { ...DEFAULT_SWEEP };
  }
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

export function downloadText(text, filename, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || 'faradsight.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function downloadJSON(state, filename) {
  downloadText(JSON.stringify(serialize(state), null, 2), filename || 'faradsight.json', 'application/json');
}
