import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseImpedanceText } from '../src/import-format.js';

test('ZPlot .z：跳过 metadata，按表头取列，Z″ 保持负号', () => {
  const t = [
    'ZPLOT2 ASCII',
    '  Measured Data, ZPlot:       3.6a',
    '    vs Freq-Initial:          1000000',
    '  Data Points:                2',
    "  Freq(Hz)\tAmpl\tBias\tTime(Sec)\tZ'(a)\tZ''(b)\tAux\tErr\tRange",
    ' End Comments',
    ' 1.000000E+06\t1.0000E-02\t-3.9000E-03\t4.48\t2.9065E+02\t-1.7905E+02\t0.0\t0\t4',
    ' 1.000000E+05\t1.0000E-02\t-3.9000E-03\t16.4\t7.0209E+02\t-2.6435E+02\t0.0\t0\t5',
  ].join('\n');
  const r = parseImpedanceText(t);
  assert.equal(r.ok, true);
  assert.equal(r.format, 'zplot');
  assert.equal(r.points.length, 2);
  assert.equal(r.points[0].f, 1e6);
  assert.equal(r.points[0].zr, 290.65);
  assert.equal(r.points[0].zi, -179.05);
});

test('纯数字表格：三列 = f, Z′, Z″', () => {
  const r = parseImpedanceText('1e3, 100, -50\n100, 120, -20\n');
  assert.equal(r.ok, true);
  assert.equal(r.points.length, 2);
  assert.equal(r.points[0].zr, 100);
});

test('两列且 Z″ 为正时自动取反', () => {
  const r = parseImpedanceText('100, 50\n120, 20\n');
  assert.equal(r.ok, true);
  assert.equal(r.points[0].zi, -50);
  assert.match(r.note, /取反|−Z″/);
});

test('真实样本 11-16-1.z：71 点，1e6 → 0.1 Hz', () => {
  const raw = readFileSync(new URL('./fixtures/11-16-1.z', import.meta.url), 'utf8');
  const r = parseImpedanceText(raw);
  assert.equal(r.ok, true);
  assert.equal(r.points.length, 71);
  assert.equal(r.freqRange[0], 1e6);
  assert.ok(Math.abs(r.freqRange[1] - 0.1) < 1e-9);
  assert.ok(Math.abs(r.points[0].zr - 290.65) < 1e-6);
  assert.ok(Math.abs(r.points[0].zi + 179.05) < 1e-6);
  assert.ok(r.points.every((p) => p.zi <= 0));
});
