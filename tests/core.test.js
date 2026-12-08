import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, fmtNum } from '../src/elements.js';
import {
  group, createElement, evalZ, defaultCircuit,
  insertRelative, removeNode, validate,
} from '../src/circuit.js';
import { MAX_SWEEP_POINTS, sweepFreqs, sweepPointCount } from '../src/sweep.js';

const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const nearZ = (z, re, im, tol = 1e-6) => {
  assert.ok(near(z.re, re, tol), `Re: ${z.re} != ${re}`);
  assert.ok(near(z.im, im, tol), `Im: ${z.im} != ${im}`);
};

test('单电阻 Z = R', () => {
  const root = group('series', [createElement({ children: [] }, 'R', { R: 123.4 })]);
  for (const f of [1e-2, 1, 1e6]) nearZ(evalZ(root, 2 * Math.PI * f), 123.4, 0);
});

test('串联 R + C', () => {
  const root = group('series', [
    createElement({ children: [] }, 'R', { R: 100 }),
    createElement({ children: [] }, 'C', { C: 1e-6 }),
  ]);
  const w = 2 * Math.PI * 1e3;
  nearZ(evalZ(root, w), 100, -1 / (w * 1e-6));
});

test('并联 R ∥ C 是半圆：顶点 (R/2, -R/2)，ω=1/RC', () => {
  const root = group('parallel', [
    createElement({ children: [] }, 'R', { R: 100 }),
    createElement({ children: [] }, 'CPE', { T: 1e-6, P: 1 }),
  ]);
  const w = 1 / (100 * 1e-6);
  nearZ(evalZ(root, w), 50, -50, 1e-9);
  const zLow = evalZ(root, w * 1e-4);
  assert.ok(zLow.re > 99.99, `低频实部 ${zLow.re}`);
});

test('Ws 低频趋近实轴 R', () => {
  const z = TYPES.Ws.z({ R: 1000, T: 0.1, P: 0.5 }, 2 * Math.PI * 1e-6);
  assert.ok(Math.abs(z.re - 1000) < 1, `Re ${z.re}`);
  assert.ok(Math.abs(z.im) < 5, `Im ${z.im}`);
});

test('Wo 低频是电容 C = T/R，实部趋于 R/3', () => {
  const R = 1e5;
  const T = 0.01;
  const w = 2 * Math.PI * 1e-3;
  const z = TYPES.Wo.z({ R, T, P: 0.5 }, w);
  const C = T / R;
  assert.ok(Math.abs(z.re - R / 3) / (R / 3) < 1e-3, `Re ${z.re} 应趋于 R/3`);
  assert.ok(Math.abs(z.im + 1 / (w * C)) / (1 / (w * C)) < 1e-3, `Im ${z.im}`);
});

test('扫频：1e6 → 1e-1，10 点/decade', () => {
  const f = sweepFreqs({ fHigh: 1e6, fLow: 1e-1, perDecade: 10 });
  assert.equal(f.length, 71);
  assert.equal(sweepPointCount({ fHigh: 1e6, fLow: 1e-1, perDecade: 10 }), 71);
  const capped = sweepFreqs({ fHigh: 1e6, fLow: 1e-1, perDecade: 1e6 });
  assert.equal(capped.length, MAX_SWEEP_POINTS, '异常大的点数应被压到上限');
  nearZ({ re: f[0], im: 0 }, 1e6, 0, 1e-12);
  nearZ({ re: f[f.length - 1], im: 0 }, 1e-1, 0, 1e-12);
  for (let i = 1; i < f.length; i++) assert.ok(f[i] < f[i - 1]);
});

test('ZView 插入语义：串联后插 / 串联父级里并联包裹 / 并联父级里加分支 / 并联父级里串入', () => {
  const root = defaultCircuit();
  const [rs, p1] = [root.children[0], root.children[1]];

  const added = insertRelative(root, rs.id, 'series', 'after');
  assert.equal(root.children[1], added, '串联后插应成为相邻兄弟');

  const wo = root.children[root.children.length - 1];
  const wrapped = insertRelative(root, wo.id, 'parallel', 'after');
  const holder = root.children[root.children.length - 1];
  assert.equal(holder.kind, 'parallel');
  assert.equal(holder.children[0], wo);
  assert.equal(holder.children[1], wrapped);

  const r1 = p1.children[0];
  const branch = insertRelative(root, r1.id, 'parallel', 'after');
  assert.equal(p1.children.length, 3, '并联父级里并联应在同一组加分支');
  assert.equal(p1.children[1], branch);

  const branchEl = p1.children[0];
  insertRelative(root, branchEl.id, 'series', 'after');
  assert.equal(p1.children[0].kind, 'series', '并联父级里串联应包成串联组');
});

test('删除后单子分组塌缩，校验不报错', () => {
  const root = defaultCircuit();
  const p = root.children[1];
  removeNode(root, p.children[1].id);
  assert.equal(root.children[1].kind, 'element');
  assert.deepEqual(validate(root).errors, []);
});

test('数值格式化', () => {
  assert.equal(fmtNum(100), '100');
  assert.equal(fmtNum(1e-5), '1e-5');
  assert.equal(fmtNum(0.9), '0.9');
});
