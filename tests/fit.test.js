import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEcm } from '../src/ecm-library.js';
import { evaluate } from '../src/circuit.js';
import { fitAuto, paramsOf, setValues } from '../src/fit.js';

const FREQS = Array.from({ length: 71 }, (_, i) => 1e6 * Math.pow(10, -i / 10));
const sample = (tree) => evaluate(tree, FREQS).map((p) => ({ zr: p.zr, zi: p.zi }));
const synthetic = (id, vals) => {
  const t = buildEcm(id);
  setValues(t, vals);
  return sample(t);
};

// 固定种子的伪随机，保证测试可复现
function rng(seed) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function noisy(data, rel, seed = 7) {
  const u = rng(seed);
  return data.map((d) => ({
    zr: d.zr * (1 + (u() - 0.5) * 2 * rel),
    zi: d.zi * (1 + (u() - 0.5) * 2 * rel),
  }));
}
const show = (tag, r) =>
  '  ' + tag + ' rms=' + r.rms.toExponential(2) + ' bic=' + r.bic.toFixed(1) +
  ' k=' + r.k + ' p=[' + r.values.map((v) => v.toExponential(2)).join(', ') + ']';

test('ECM-13：无噪声合成数据能收敛回真值', () => {
  const truth = [20, 2e-4, 0.82];
  const r = fitAuto(buildEcm('ecm13'), FREQS, synthetic('ecm13', truth));
  console.log(show('ecm13', r));
  assert.ok(r.ok);
  assert.ok(r.rms < 1e-9, 'rms too big: ' + r.rms);
  truth.forEach((v, i) => assert.ok(Math.abs(r.values[i] - v) / v < 1e-3, 'param ' + i));
});

test('ECM-1：弥散半圆的真值也能回收', () => {
  const truth = [10, 500, 1e-6, 0.9];
  const r = fitAuto(buildEcm('ecm1'), FREQS, synthetic('ecm1', truth));
  console.log(show('ecm1', r));
  assert.ok(r.ok);
  assert.ok(r.rms < 1e-9, 'rms too big: ' + r.rms);
  truth.forEach((v, i) => assert.ok(Math.abs(r.values[i] - v) / v < 1e-3, 'param ' + i));
});

test('退化：ECM-1 把 R1 推向无穷就能精确复现 ECM-13 的直线', () => {
  const r = fitAuto(buildEcm('ecm1'), FREQS, synthetic('ecm13', [20, 2e-4, 0.82]));
  console.log(show('ecm1<-ecm13', r));
  assert.ok(r.rms < 1e-9, 'ECM-1 是 ECM-13 的超集，应该能精确复现，rms=' + r.rms);
});

test('参数被推向无穷时标记为退化', () => {
  const r = fitAuto(buildEcm('ecm1'), FREQS, synthetic('ecm13', [20, 2e-4, 0.82]));
  console.log('  degenerate=' + JSON.stringify(r.degenerate));
  assert.ok(r.degenerate.includes('R1'), 'should flag R1: ' + JSON.stringify(r.degenerate));
});

test('带 0.5% 噪声时 BIC 选中真模板', () => {
  const data = noisy(synthetic('ecm13', [20, 2e-4, 0.82]), 0.005);
  const ids = ['ecm13', 'ecm1', 'ecm2', 'ecm7', 'ecm12'];
  const fits = ids.map((id) => ({ id, r: fitAuto(buildEcm(id), FREQS, data) }));
  fits.forEach((f) => console.log(show(f.id, f.r)));
  const best = fits.reduce((a, b) => (b.r.bic < a.r.bic ? b : a));
  assert.equal(best.id, 'ecm13', 'BIC 应选中最简单的真模板，实际选中 ' + best.id);
});
