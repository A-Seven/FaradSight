// 候选等效电路库。
// 前九个取自文献里常见的九种 ECM（Q = CPE，W = 半无限 Warburg）；ECM-10~13 为补充。
// 全部是串并联树，evalZ / evaluate 可以直接算，不需要新的数学引擎。
import { TYPES } from './elements.js';
import { nextId } from './circuit.js';

let uid = 0;
const S = (...children) => ({ kind: 'series', id: 'ts' + (++uid), children });
const P = (...children) => ({ kind: 'parallel', id: 'tp' + (++uid), children });
const E = (name, el, params = {}) => {
  const t = TYPES[el];
  if (!t) throw new Error('未知元件类型: ' + el);
  const p = {};
  for (const d of t.params) p[d.key] = params[d.key] ?? d.def;
  return { kind: 'element', id: 'te' + (++uid), el, name, params: p };
};

const Rs = (v = 50) => E('Rs', 'R', { R: v });
// 一个弥散半圆：R 与 Q 并联
const zarc = (n, R = 500, T = 1e-5, Pp = 0.9) =>
  P(E('R' + n, 'R', { R }), E('Q' + n, 'CPE', { T, P: Pp }));
// 一个 Randles 块：R 与 W 串联后再与 Q 并联
const randles = (n, R = 500, Sg = 200, T = 1e-5, Pp = 0.9) =>
  P(S(E('R' + n, 'R', { R }), E('W' + n, 'W', { S: Sg })), E('Q' + n, 'CPE', { T, P: Pp }));

const TEMPLATES = [
  {
    id: 'ecm1',
    label: 'ECM-1',
    name: '单半圆',
    note: '一个弥散半圆：体相或单一界面',
    build: () => S(Rs(), zarc(1)),
  },
  {
    id: 'ecm2',
    label: 'ECM-2',
    name: '双半圆',
    note: '两个时间常数；靠得近时会并成一个',
    build: () => S(Rs(), zarc(1, 300, 1e-6, 0.9), zarc(2, 800, 1e-3, 0.85)),
  },
  {
    id: 'ecm3',
    label: 'ECM-3',
    name: '双半圆 + 感抗',
    note: '低频回勾到第四象限（−Z″ 变负）',
    build: () =>
      S(Rs(), P(E('Q1', 'CPE', { T: 1e-5, P: 0.9 }), E('R2', 'R', { R: 500 }),
        S(E('L1', 'L', { L: 1e-3 }), E('R3', 'R', { R: 200 })))),
  },
  {
    id: 'ecm4',
    label: 'ECM-4',
    name: 'Randles',
    note: '经典 Randles：半圆接 45° 扩散尾',
    build: () => S(Rs(), randles(1)),
  },
  {
    id: 'ecm5',
    label: 'ECM-5',
    name: '双半圆 + 扩散',
    note: '两个半圆后接串联 Warburg',
    build: () => S(Rs(), zarc(1, 300, 1e-6, 0.9), zarc(2, 800, 1e-3, 0.85), E('W1', 'W', { S: 150 })),
  },
  {
    id: 'ecm6',
    label: 'ECM-6',
    name: '半圆 + Randles',
    note: '一个半圆，再接一个 Randles 块',
    build: () => S(Rs(), zarc(1, 200, 1e-6, 0.9), randles(2, 600)),
  },
  {
    id: 'ecm7',
    label: 'ECM-7',
    name: '半圆 + 扩散',
    note: '半圆小到看不见，只剩 45°',
    build: () => S(Rs(), zarc(1, 200, 1e-6, 0.9), E('W1', 'W', { S: 250 })),
  },
  {
    id: 'ecm8',
    label: 'ECM-8',
    name: 'Randles + 阻塞',
    note: '扩散之后被阻塞电极挡住，低频变竖线',
    build: () => S(Rs(), randles(1), E('Q2', 'CPE', { T: 1e-3, P: 0.9 })),
  },
  {
    id: 'ecm9',
    label: 'ECM-9',
    name: '双 Q 夹 R',
    note: 'Q1 与 [R2 串 (R3∥Q2)] 并联',
    build: () => S(Rs(), P(E('Q1', 'CPE', { T: 1e-5, P: 0.9 }),
      S(E('R2', 'R', { R: 800 }), P(E('R3', 'R', { R: 600 }), E('Q2', 'CPE', { T: 1e-4, P: 0.9 }))))),
  },
  {
    id: 'ecm10',
    label: 'ECM-10',
    name: '理想半圆',
    note: '补充：用理想 C，检验 P 是否真需要',
    build: () => S(Rs(), P(E('R1', 'R', { R: 500 }), E('C1', 'C', { C: 1e-6 }))),
  },
  {
    id: 'ecm11',
    label: 'ECM-11',
    name: '三半圆',
    note: '补充：体相 + 晶界 + 界面三层',
    build: () => S(Rs(), zarc(1, 200, 1e-7, 0.95), zarc(2, 400, 1e-5, 0.9), zarc(3, 900, 1e-3, 0.85)),
  },
  {
    id: 'ecm12',
    label: 'ECM-12',
    name: '纯电阻',
    note: '补充：兜底，检查接线与校准',
    build: () => S(E('Rs', 'R', { R: 100 })),
  },
  {
    id: 'ecm13',
    label: 'ECM-13',
    name: '阻塞电极',
    note: '补充：Rs 串一个 Q，画出来是一条直线，斜率 90°×P',
    build: () => S(Rs(), E('Q1', 'CPE', { T: 1e-5, P: 0.85 })),
  },
];

export const ECM_LIBRARY = TEMPLATES;

export function getTemplate(id) {
  return TEMPLATES.find((t) => t.id === id) || null;
}

export function buildEcm(id) {
  const t = getTemplate(id);
  if (!t) throw new Error('未知电路模板: ' + id);
  return t.build();
}

// 树 → "Rs-(R1∥Q1)-W1" 这样的可读串
export function describe(node) {
  if (node.kind === 'element') return node.name;
  const parts = node.children.map((c) => {
    const s = describe(c);
    // 并联分支里若还套着串联组，加方括号，避免 "R1—W1∥Q1" 这种读不清的写法
    return node.kind === 'parallel' && c.kind === 'series' && c.children.length > 1 ? '[' + s + ']' : s;
  });
  return node.kind === 'series' ? parts.join('—') : '(' + parts.join('∥') + ')';
}

function byId(tree) {
  const map = new Map();
  const walk = (n) => {
    if (n.kind === 'element') map.set(n.id, n);
    else n.children.forEach(walk);
  };
  walk(tree);
  return map;
}

// 可拟合参数清单：每个元件的每个数值参数各一条
export function paramSpecs(tree) {
  const out = [];
  for (const n of byId(tree).values()) {
    for (const d of TYPES[n.el].params) {
      out.push({
        id: n.id, el: n.el, name: n.name, key: d.key, label: d.label,
        unit: d.unit, min: d.min ?? 0, max: d.max ?? Infinity,
        value: n.params[d.key],
      });
    }
  }
  return out;
}

export function getValues(tree) {
  return paramSpecs(tree).map((s) => s.value);
}

export function applyValues(tree, specs, values) {
  const map = byId(tree);
  specs.forEach((s, i) => {
    const n = map.get(s.id);
    if (n) n.params[s.key] = values[i];
  });
  return tree;
}

// 深拷贝到画布：换成 circuit.js 的 id 空间，避免和现有节点撞号
export function toCanvasTree(tree) {
  const clone = (n) => {
    if (n.kind === 'element') {
      return { kind: 'element', id: nextId('e'), el: n.el, name: n.name, params: { ...n.params } };
    }
    return { kind: n.kind, id: nextId(n.kind === 'series' ? 's' : 'p'), children: n.children.map(clone) };
  };
  return clone(tree);
}
