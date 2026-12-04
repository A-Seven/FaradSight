import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEcm } from '../src/ecm-library.js';
import { evaluate } from '../src/circuit.js';
import { setValues } from '../src/fit.js';
import { identify, summarize } from '../src/identify.js';

const FREQS = Array.from({ length: 71 }, (_, i) => 1e6 * Math.pow(10, -i / 10));

function rng(seed) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function synthetic(id, vals, rel = 0, seed = 7) {
  const tree = buildEcm(id);
  setValues(tree, vals);
  const u = rng(seed);
  return evaluate(tree, FREQS).map((p) => ({
    zr: p.zr * (1 + (u() - 0.5) * 2 * rel),
    zi: p.zi * (1 + (u() - 0.5) * 2 * rel),
  }));
}

test('直线数据识别为 ECM-13', () => {
  const res = identify(FREQS, synthetic('ecm13', [20, 2e-4, 0.82], 0.005));
  console.log('  ' + res.note);
  assert.equal(res.best.id, 'ecm13');
  assert.ok(res.best.rms < 0.01);
});

test('单半圆数据识别为 ECM-1', () => {
  const res = identify(FREQS, synthetic('ecm1', [10, 500, 1e-6, 0.9], 0.005));
  console.log('  ' + res.note);
  assert.equal(res.best.id, 'ecm1');
});

test('散点数据判为解释不了', () => {
  const u = rng(99);
  const junk = Array.from({ length: 40 }, () => ({ zr: 1000 * u(), zi: -1000 * u() }));
  const res = identify(FREQS.slice(0, 40), junk);
  console.log('  ' + res.note);
  assert.equal(res.ok, false);
  assert.equal(res.best, null);
});

test('结论里带模板名和残差', () => {
  const res = identify(FREQS, synthetic('ecm13', [20, 2e-4, 0.82], 0.005));
  const s = summarize(res);
  assert.ok(s.includes('ECM-13'));
  assert.ok(s.includes('%'));
});
