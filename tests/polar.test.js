import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCorrWare, parseCorrWare, analyzePolarization, polarUnitScale, pickScale, fmtScaled,
} from '../src/cor.js';

// 合成一条恒电位极化：i = Iss + A·exp(−t/τ)，E 固定在 0.01 V
function makeCor() {
  const head = [
    'CORRW ASCII',
    '  CorrWare for Windows: Version 3.6a',
    '  Potentiostatic\t[0.01 Ref,3600 Sec][default]\ttest.cor',
    '  Date: 11-25-2026    Time: 13:24:24',
    '  Potential:                0.01',
    '  Total Time:               20',
    '  Surface Area:             1',
    '  Data Points:              201',
    '  Measure Rate #1:          2000',
    '  Begin Experiment:           Potentiostatic\t[0.01 Ref,3600 Sec][default]\ttest.cor',
    '  End Experiment:             Potentiostatic\t[0.01 Ref,3600 Sec][default]\ttest.cor',
    '  E(Volts)\tI(A/cm2)\tT(Seconds)',
    'End Comments',
  ];
  const rows = [];
  for (let k = 0; k <= 200; k++) {
    const t = k * 0.1;
    const i = 2e-5 + 8e-5 * Math.exp(-t / 1.5);
    rows.push('1.000000E-02\t' + i.toExponential(6) + '\t' + t.toFixed(3));
  }
  return head.concat(rows).join('\r\n') + '\r\n';
}

test('CorrWare .cor：按表头认列，读出 E/I/T 和实验参数', () => {
  const text = makeCor();
  assert.equal(isCorrWare(text), true);
  const r = parseCorrWare(text);
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 201);
  assert.equal(r.rows[0].t, 0);
  assert.ok(Math.abs(r.rows[0].i - 1e-4) < 1e-12);
  assert.equal(r.meta.potential, 0.01);
  assert.equal(r.meta.technique, 'Potentiostatic');
  assert.equal(r.meta.density, true);
  assert.equal(r.meta.unit, 'A/cm²');
  assert.equal(r.meta.dataPoints, 201);
});

test('列顺序换了也能读：T/I/E 与 I(A) 未归一化', () => {
  const text = [
    'CORRW ASCII',
    '  E(Volts)'.replace('E(Volts)', 'T(Seconds)\tI(A)\tE(Volts)'),
    '0.000\t1.0000E-05\t0.500',
    '1.000\t9.0000E-06\t0.500',
    '2.000\t8.0000E-06\t0.500',
    '3.000\t7.0000E-06\t0.500',
    '4.000\t6.0000E-06\t0.500',
    '5.000\t5.0000E-06\t0.500',
  ].join('\r\n');
  const r = parseCorrWare(text);
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 6);
  assert.equal(r.rows[0].e, 0.5);
  assert.equal(r.rows[0].i, 1e-5);
  assert.equal(r.meta.density, false);
  assert.equal(r.meta.unit, 'A');
});

test('不是 CorrWare 的文件直接拒绝', () => {
  const r = parseCorrWare('1,2,3\n4,5,6\n');
  assert.equal(r.ok, false);
  assert.match(r.error, /表头/);
  assert.equal(isCorrWare('ZPLOT2 ASCII\n'), false);
});

test('I₀ / Iss / 末段漂移 / ±10% 带宽', () => {
  const r = parseCorrWare(makeCor());
  const a = analyzePolarization(r.rows);
  assert.equal(a.ok, true);
  assert.ok(Math.abs(a.i0 - 1e-4) < 1e-12, 'I₀ 取首点');
  assert.ok(Math.abs(a.iss - 2e-5) < 1e-9, 'Iss 是末 10% 均值');
  assert.ok(Math.abs(a.ratio - 0.2) < 1e-3);
  assert.equal(a.steady, true);
  assert.ok(a.t90 > 3 && a.t90 < 4, 'τ=1.5 时 10% 带宽约在 3.5 s，实际 ' + a.t90);
  assert.equal(a.i0Index, 0);
  assert.equal(a.i0Candidates.length, 5);
  assert.equal(a.tailFlat, true);
});

test('I₀ 备选前五个点，末段平缓需要窗内线性趋势也过关', () => {
  const r = parseCorrWare(makeCor());
  const a = analyzePolarization(r.rows, { i0Index: 2 });
  assert.equal(a.ok, true);
  assert.equal(a.i0Index, 2);
  assert.equal(a.i0At, r.rows[2].t);
  assert.ok(Math.abs(a.i0 - r.rows[2].i) < 1e-15);
  assert.equal(a.steady, true);
  const clamped = analyzePolarization(r.rows, { i0Index: 99 });
  assert.equal(clamped.i0Index, 4);
  const flat = [];
  const drifting = [];
  for (let k = 0; k <= 100; k++) {
    flat.push({ t: k, i: 1e-5, e: 0.01 });
    drifting.push({ t: k, i: 1e-5 * (1 + 0.3 * k / 100), e: 0.01 });
  }
  const f = analyzePolarization(flat);
  assert.equal(f.ok, true);
  assert.equal(f.tailFlat, true);
  assert.equal(f.steady, true);
  const d = analyzePolarization(drifting);
  assert.equal(d.ok, true);
  assert.equal(d.tailFlat, false);
  assert.equal(d.steady, false);
  assert.ok(Math.abs(d.tailTrend) > 0.02);
});

test('时间没有跨度时给错误而不是 NaN', () => {
  const rows = [];
  for (let k = 0; k < 10; k++) rows.push({ t: 0, i: 1e-5, e: 0.01 });
  const a = analyzePolarization(rows);
  assert.equal(a.ok, false);
  assert.match(a.error, /跨度/);
});

test('电流单位换算：按 Surface Area 在 A 与 A/cm² 之间切换', () => {
  assert.deepEqual(polarUnitScale({ unit: 'A/cm²', area: 2 }, 'A'), { unit: 'A', factor: 2, native: 'A/cm²', canConvert: true });
  assert.deepEqual(polarUnitScale({ unit: 'A/cm²', area: 2 }, 'A/cm²'), { unit: 'A/cm²', factor: 1, native: 'A/cm²', canConvert: true });
  assert.deepEqual(polarUnitScale({ unit: 'A', area: 2 }, 'A/cm²'), { unit: 'A/cm²', factor: 0.5, native: 'A', canConvert: true });
  assert.deepEqual(polarUnitScale({ unit: 'A', area: 2 }, 'A'), { unit: 'A', factor: 1, native: 'A', canConvert: true });
  assert.deepEqual(polarUnitScale({ unit: 'A/cm²', area: 0 }, 'A'), { unit: 'A/cm²', factor: 1, native: 'A/cm²', canConvert: false });
  assert.deepEqual(polarUnitScale({}, 'A'), { unit: 'A', factor: 1, native: 'A', canConvert: false });
});

test('电流显示单位：µA 量级自动放大', () => {
  const sc = pickScale(3.6e-5);
  assert.equal(sc.k, 1e6);
  assert.equal(sc.prefix, 'µ');
  assert.equal(fmtScaled(3.5e-5, sc.k), '35.0');
  assert.equal(pickScale(2e-2).prefix, 'm');
  assert.equal(pickScale(1.5).prefix, '');
});
