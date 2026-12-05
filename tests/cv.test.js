import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSweeps, analyzeCyclicVoltammetry, looksLikeCv } from '../src/cv.js';
import { parseCorrWare } from '../src/cor.js';

// 三角波：0 → 1 → 0 V，正向电流大、反向电流小
function triangle(cycles) {
  const rows = [];
  let t = 0;
  for (let c = 0; c < cycles; c++) {
    for (let i = 0; i <= 100; i++) {
      const e = i / 100;
      rows.push({ t: (t += 0.1), e: e, i: 1e-5 * (1 + Math.sin(Math.PI * e)) });
    }
    for (let i = 100; i >= 0; i--) {
      const e = i / 100;
      rows.push({ t: (t += 0.1), e: e, i: 5e-6 * (1 + Math.sin(Math.PI * e)) });
    }
  }
  return rows;
}

test('三角波拆成 2 段/圈，3 圈就是 6 段', () => {
  const rows = triangle(3);
  const segs = splitSweeps(rows);
  assert.equal(segs.length, 6);
  assert.equal(segs[0].dir, 1);
  assert.equal(segs[1].dir, -1);
});

test('每圈的阳极峰、顶点电流、阴极峰', () => {
  const a = analyzeCyclicVoltammetry(triangle(3));
  assert.equal(a.ok, true);
  assert.equal(a.cycles.length, 3);
  assert.ok(Math.abs(a.eMin - 0) < 1e-9);
  assert.ok(Math.abs(a.eMax - 1) < 1e-9);
  assert.ok(Math.abs(a.stats[0].iPa - 2e-5) < 1e-12, '阳极峰在 E=0.5 处应约 2e-5');
  assert.ok(Math.abs(a.stats[0].ePa - 0.5) < 0.02);
  assert.ok(Math.abs(a.stats[0].iPc - 5e-6) < 1e-12, '回线最低点约 5e-6');
  assert.ok(a.rate > 0);
});

test('E 不动的数据拆不出循环', () => {
  const rows = [];
  for (let k = 0; k < 50; k++) rows.push({ t: k * 0.1, e: 0.01 + 1e-5 * Math.sin(k), i: 3e-5 });
  const a = analyzeCyclicVoltammetry(rows);
  assert.equal(a.ok, false);
  assert.match(a.error, /太小|换向/);
});

test('CorrWare 的 Cyclic Voltammogram 能认出来并分流到 CV', () => {
  const head = [
    'CORRW ASCII',
    '  CorrWare for Windows: Version 3.6a',
    '  Cyclic Voltammogram\t[2 V,5 V,50 mV/s]\tx.cor',
    '  Begin Experiment:           Cyclic Voltammogram\t[2 V,5 V,50 mV/s]\tx.cor',
    '  E(Volts)\tI(A/cm2)\tT(Seconds)',
    'End Comments',
  ];
  const body = [];
  let t = 0;
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i <= 50; i++) {
      body.push((2 + 3 * i / 50).toFixed(4) + '\t' + (1e-5 * (1 + i / 50)).toExponential(4) + '\t' + (t += 1).toFixed(2));
    }
    for (let i = 50; i >= 0; i--) {
      body.push((2 + 3 * i / 50).toFixed(4) + '\t' + (2e-6 * (1 + i / 50)).toExponential(4) + '\t' + (t += 1).toFixed(2));
    }
  }
  const parsed = parseCorrWare(head.concat(body).join('\r\n'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.meta.technique, 'Cyclic Voltammogram');
  assert.equal(looksLikeCv(parsed), true);
  const a = analyzeCyclicVoltammetry(parsed.rows);
  assert.equal(a.ok, true);
  assert.equal(a.cycles.length, 2);
  assert.ok(a.eMax - a.eMin > 2.9);
});

test('恒电位极化不会被误判成 CV', () => {
  const rows = [];
  for (let k = 0; k < 100; k++) rows.push({ t: k, e: 0.01 + (k % 3) * 1e-6, i: 3.5e-5 });
  const parsed = { ok: true, rows: rows, meta: { technique: 'Potentiostatic' } };
  assert.equal(looksLikeCv(parsed), false);
});
