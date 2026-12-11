import test from 'node:test';
import assert from 'node:assert/strict';
import { isChiText, parseChiText } from '../src/chi-text.js';

// 辰华 CHI760E 的文本导出：参数区 + "Potential/V, Current/A" + 逗号分隔两列
const CV_TEXT = "Oct. 23, 2026   15:56:03\nCyclic Voltammetry\nFile: 10-22-1.bin\nInstrument Model:  CHI760E\n\nInit E (V) = 2\nHigh E (V) = 5\nLow E (V) = 2\nFinal E (V) = 2\nInit P/N = P\nScan Rate (V/s) = 0.001\nSegment = 6\nSample Interval (V) = 0.001\nQuiet Time (sec) = 2\nSensitivity (A/V) = 1e-4\n\nSegment 1:\n\nPotential/V, Current/A\n\n2.000, -7.265e-4\n2.001, -7.100e-4\n2.002, -6.940e-4\n2.003, -6.780e-4\n2.004, -6.620e-4\n2.005, -6.460e-4\n2.006, -6.300e-4\n2.007, -6.140e-4";

test('isChiText 认 CHI 文本、不认 ZPlot 与 CorrWare', () => {
  assert.equal(isChiText(CV_TEXT), true);
  assert.equal(isChiText('CORRW\n  E(V)  I(A)\n  0.1  1e-5\n'), false);
  assert.equal(isChiText('Freq(Hz)\tZ\'(ohm)\tZ\'\'(ohm)\n1\t10\t-2\n'), false);
  assert.equal(isChiText(''), false);
  assert.equal(isChiText(null), false);
});

test('parseChiText 读出 E、I 与参数', () => {
  const r = parseChiText(CV_TEXT);
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 8);
  assert.equal(r.rows[0].e, 2);
  assert.ok(Math.abs(r.rows[0].i + 7.265e-4) < 1e-12);
  assert.equal(r.meta.technique, 'Cyclic Voltammetry');
  assert.equal(r.meta.unit, 'A');
  assert.equal(r.meta.scanRate, 0.001);
  assert.equal(r.meta.dataPoints, 8);
  assert.equal(r.meta.potential, 2);
});

test('parseChiText 用 |ΔE|/扫速 合成真实秒数', () => {
  const r = parseChiText(CV_TEXT);
  // 每点 0.001 V、扫速 0.001 V/s → 每点 1 s
  const ts = r.rows.map((p) => p.t);
  ts.forEach((t, i) => assert.ok(Math.abs(t - i) < 1e-9, 't[' + i + '] = ' + t + '，应为 ' + i));
});

test('parseChiText 没有表头就报错，而不是当成阻抗', () => {
  const r = parseChiText('Freq(Hz)\tZ\'(ohm)\n1\t10\n');
  assert.equal(r.ok, false);
  assert.match(r.error, /Potential\/V/);
});

test('parseChiText 数值行太少也报错', () => {
  const r = parseChiText('Potential/V, Current/A\n2.000, -7.2e-4\n2.001, -7.1e-4\n');
  assert.equal(r.ok, false);
  assert.match(r.error, /行数值/);
});

// VersaStudio 的文本导出：首行就是表头、TAB 分隔，没有参数区也没有时间列
const VS_ROWS = [2.0068, 2.0075, 2.0082, 2.0089, 2.0096, 2.0103, 2.011, 2.0117, 2.0124, 2.0131];
const VS_TEXT = 'Potential (V)\tCurrent (A)\t\n'
  + VS_ROWS.map((e, i) => e.toFixed(4) + '\t' + (-7.8e-4 + i * 1e-6).toFixed(9) + '\t').join('\n');

test('isChiText 也认 VersaStudio 的「Potential (V) / Current (A)」表头', () => {
  assert.equal(isChiText(VS_TEXT), true);
  assert.equal(isChiText('Potential (V)\tPotential (V)\n2.0\t2.1\n'), false, '缺 Current 列不算');
});

test('parseChiText 读 VersaStudio 文本：没有扫速就按点序号记时', () => {
  const r = parseChiText(VS_TEXT);
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, VS_ROWS.length);
  assert.ok(Math.abs(r.rows[0].e - 2.0068) < 1e-9);
  assert.deepEqual(r.meta.columns, ['Potential (V)', 'Current (A)']);
  assert.equal(r.meta.source, 'E/I 文本');
  assert.equal(r.meta.timeIsIndex, true);
  assert.equal(r.meta.scanRate, undefined, '没有 Scan Rate 就不该编一个出来');
  assert.equal(r.meta.date, '', '表头就是首行时别把表头当日期');
  assert.equal(r.rows[3].t, 3);
});
