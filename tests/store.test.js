import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serialize, deserialize, saveLocal, loadLocal, clearLocal, DEFAULT_SWEEP,
} from '../src/store.js';
import { defaultCircuit } from '../src/circuit.js';
import { TYPES } from '../src/elements.js';
import { MAX_SWEEP_POINTS, sweepPointCount } from '../src/sweep.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

function baseState() {
  return {
    sweep: { fHigh: 2e6, fLow: 0.05, perDecade: 12 },
    circuit: defaultCircuit(),
    overlay: {
      name: 'x.z',
      points: [{ f: 1, zr: 10, zi: -2 }, { f: 10, zr: 8, zi: -1 }],
    },
  };
}

test('serialize：只存 circuit/sweep/overlay，且不带运行时 id', () => {
  const s = serialize(baseState());
  assert.equal(s.format, 'faradsight');
  assert.equal(s.version, 1);
  assert.deepEqual(s.sweep, { fHigh: 2e6, fLow: 0.05, perDecade: 12 });
  assert.equal(s.overlay.points.length, 2);
  assert.deepEqual(s.overlay.points[0], [1, 10, -2]);
  assert.ok(!JSON.stringify(s).includes('"id"'), '序列化结果里不应有 id');
  assert.equal(s.circuit.kind, 'series');
});

test('serialize：没有实测数据时 overlay 为 null，有数据时名字兜底', () => {
  const s = serialize(Object.assign(baseState(), { overlay: null }));
  assert.equal(s.overlay, null);
  const s2 = serialize(Object.assign(baseState(), { overlay: { points: [{ f: 1, zr: 2, zi: -1 }] } }));
  assert.equal(s2.overlay.name, '实测');
});

test('deserialize：往返后电路结构、参数、扫频、实测点都保留', () => {
  const st = deserialize(JSON.parse(JSON.stringify(serialize(baseState()))));
  assert.equal(st.circuit.kind, 'series');
  assert.equal(st.circuit.children.length, 3);
  const rs = st.circuit.children[0];
  assert.equal(rs.el, 'R');
  assert.equal(rs.name, 'Rs');
  assert.equal(rs.params.R, 10);
  assert.ok(rs.id, '重建后应分配新 id');
  assert.deepEqual(st.sweep, { fHigh: 2e6, fLow: 0.05, perDecade: 12 });
  assert.equal(st.overlay.name, 'x.z');
  assert.deepEqual(st.overlay.points[1], { f: 10, zr: 8, zi: -1 });
});

test('deserialize：缺参数/坏参数回落到类型默认值', () => {
  const obj = serialize(baseState());
  const r1 = obj.circuit.children[1].children[0];
  delete r1.params.R;
  const st = deserialize(JSON.parse(JSON.stringify(obj)));
  const def = TYPES.R.params.find((d) => d.key === 'R').def;
  assert.equal(st.circuit.children[1].children[0].params.R, def);

  const obj2 = serialize(baseState());
  obj2.circuit.children[1].children[0].params.R = 'oops';
  const st2 = deserialize(JSON.parse(JSON.stringify(obj2)));
  assert.equal(st2.circuit.children[1].children[0].params.R, def);
});

test('deserialize：扫频缺失或非法时用默认值', () => {
  const st = deserialize({ format: 'faradsight', circuit: { kind: 'series', children: [] } });
  assert.deepEqual(st.sweep, DEFAULT_SWEEP);
  const st2 = deserialize({
    format: 'faradsight',
    circuit: { kind: 'series', children: [] },
    sweep: { fHigh: -1, fLow: 'x', perDecade: 0 },
  });
  assert.deepEqual(st2.sweep, DEFAULT_SWEEP);
  const st3 = deserialize({
    format: 'faradsight',
    circuit: { kind: 'series', children: [] },
    sweep: { fHigh: 1e6, fLow: 1e-1, perDecade: 1e9 },
  });
  assert.ok(sweepPointCount(st3.sweep) <= MAX_SWEEP_POINTS, '过大的 perDecade 应压到上限内');
  assert.equal(st3.sweep.fHigh, 1e6);
  assert.equal(st3.sweep.fLow, 1e-1);
});

test('deserialize：实测点里的坏行被丢掉，全坏则 overlay 为 null', () => {
  const st = deserialize({
    format: 'faradsight',
    circuit: { kind: 'series', children: [] },
    overlay: { name: 'm', points: [[1, 2, -3], [2, 'x', 4], [5, 6, 7]] },
  });
  assert.equal(st.overlay.points.length, 2);
  const st2 = deserialize({
    format: 'faradsight',
    circuit: { kind: 'series', children: [] },
    overlay: { points: [['a', 1, 2]] },
  });
  assert.equal(st2.overlay, null);
});

test('deserialize：兼容旧版 nyquistpad 顶层格式，并把裸元件/并联根包成串联', () => {
  const elRoot = deserialize({
    format: 'nyquistpad',
    circuit: { kind: 'element', el: 'R', name: 'Rx', params: { R: 3 } },
  });
  assert.equal(elRoot.circuit.kind, 'series');
  assert.equal(elRoot.circuit.children[0].el, 'R');
  const parRoot = deserialize({
    format: 'nyquistpad',
    circuit: { kind: 'parallel', children: [{ kind: 'element', el: 'C', params: { C: 1e-6 } }] },
  });
  assert.equal(parRoot.circuit.kind, 'series');
  assert.equal(parRoot.circuit.children[0].kind, 'parallel');
});

test('deserialize：拒收非本程序文件、缺 circuit、未知元件/节点', () => {
  assert.throws(() => deserialize(null), /不是 FaradSight 文件/);
  assert.throws(() => deserialize({ format: 'other' }), /不是 FaradSight 文件/);
  assert.throws(() => deserialize({ format: 'faradsight' }), /缺少 circuit/);
  assert.throws(
    () => deserialize({ format: 'faradsight', circuit: { kind: 'element', el: 'X' } }),
    /未知元件类型/,
  );
  assert.throws(
    () => deserialize({ format: 'faradsight', circuit: { kind: 'weird', children: [] } }),
    /未知节点类型/,
  );
  const v2 = serialize(baseState());
  v2.version = 2;
  assert.throws(() => deserialize(v2), /版本 2 过新/);
  const badVer = serialize(baseState());
  badVer.version = 'x';
  assert.throws(() => deserialize(badVer), /版本不合法/);
  const noVer = serialize(baseState());
  delete noVer.version;
  assert.equal(deserialize(noVer).sweep.fHigh, 2e6, '旧文件没有 version 时按 1 处理');
});

test('saveLocal / loadLocal / clearLocal：本地存储往返 + 旧键迁移', () => {
  globalThis.localStorage = memoryStorage();
  assert.equal(saveLocal(baseState()), true);
  assert.ok(globalThis.localStorage.getItem('faradsight:v1'));
  const st = loadLocal();
  assert.equal(st.circuit.children.length, 3);
  clearLocal();
  assert.equal(loadLocal(), null);

  const legacy = serialize(baseState());
  legacy.format = 'nyquistpad';
  globalThis.localStorage.setItem('nyquistpad:v1', JSON.stringify(legacy));
  const migrated = loadLocal();
  assert.equal(migrated.circuit.children.length, 3);
  assert.equal(globalThis.localStorage.getItem('nyquistpad:v1'), null, '旧键应被删除');
  assert.ok(globalThis.localStorage.getItem('faradsight:v1'), '应已转存到新键');
});

test('loadLocal：坏 JSON / 坏结构返回 null 而不是抛错', () => {
  globalThis.localStorage = memoryStorage();
  globalThis.localStorage.setItem('faradsight:v1', '{oops');
  assert.equal(loadLocal(), null);
  globalThis.localStorage.setItem('faradsight:v1', JSON.stringify({ format: 'faradsight' }));
  assert.equal(loadLocal(), null);
});

test('saveLocal：存储不可用时返回 false，不抛错', () => {
  globalThis.localStorage = {
    getItem() { return null; },
    setItem() { throw new Error('quota'); },
    removeItem() {},
  };
  assert.equal(saveLocal(baseState()), false);
});
