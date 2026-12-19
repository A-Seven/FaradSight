import test from 'node:test';
import assert from 'node:assert/strict';
import { createChart } from '../src/nyquist.js';
import { clampTip } from '../src/dom.js';

function makeCtx() {
  const target = { font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '', globalAlpha: 1 };
  return new Proxy(target, {
    get(t, k) { return k in t ? t[k] : () => {}; },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makeCanvas(w, h) {
  const listeners = {};
  return {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ width: w, height: h, left: 0, top: 0 }),
    getContext: () => makeCtx(),
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    dispatch(t, ev) { for (const fn of listeners[t] || []) fn(ev); },
  };
}

globalThis.window = { devicePixelRatio: 1, addEventListener() {} };

const POINTS = [
  { f: 1e6, zr: 10, zi: -1, ok: true },
  { f: 1e3, zr: 100, zi: -100, ok: true },
  { f: 0.1, zr: 300, zi: -200, ok: true },
];

const W = 800 - 62 - 24;
const H = 600 - 28 - 48;

function wheel(canvas, dy, mode) {
  canvas.dispatch('wheel', { deltaY: dy, deltaMode: mode || 0, clientX: 400, clientY: 300, preventDefault() {} });
}

test('滚轮：向下滚缩小（看得更多），向上滚放大', () => {
  const canvas = makeCanvas(800, 600);
  const chart = createChart(canvas, { style: {} }, {});
  chart.setData(POINTS, null);
  const start = chart.getSpan();
  assert.ok(start > 0, '自动视野应有跨度');

  wheel(canvas, 100);
  const out = chart.getSpan();
  assert.ok(out > start, '向下滚应缩小视野，实际 ' + out + ' vs ' + start);

  wheel(canvas, -100);
  const back = chart.getSpan();
  assert.ok(back < out, '向上滚应放大视野');
  assert.ok(Math.abs(back - start) / start < 0.02, '一来一回应回到原尺度，实际 ' + back);

  wheel(canvas, -100);
  assert.ok(chart.getSpan() < start, '继续向上滚应更放大');

  chart.reset();
  assert.equal(chart.getView(), null, '复位回到自动视野');
});

test('滚轮单位换算：deltaMode=1（行）也能生效', () => {
  const canvas = makeCanvas(800, 600);
  const chart = createChart(canvas, { style: {} }, {});
  chart.setData(POINTS, null);
  const start = chart.getSpan();
  wheel(canvas, 3, 1);
  assert.ok(chart.getSpan() > start, '行模式向下滚应缩小视野');
});

test('按钮缩放：zoomIn 放大、zoomOut 缩小、复位清空', () => {
  const canvas = makeCanvas(800, 600);
  const chart = createChart(canvas, { style: {} }, {});
  chart.setData(POINTS, null);
  const start = chart.getSpan();
  chart.zoomIn();
  assert.ok(chart.getSpan() < start, 'zoomIn 应放大');
  chart.zoomOut();
  chart.zoomOut();
  assert.ok(chart.getSpan() > start, 'zoomOut 应缩小');
  chart.reset();
  assert.equal(chart.getView(), null);
});

test('像素级 1:1：缩放后两轴跨度比等于绘图区宽高比', () => {
  const canvas = makeCanvas(800, 600);
  const chart = createChart(canvas, { style: {} }, {});
  chart.setData(POINTS, null);
  chart.zoomIn();
  const v = chart.getView();
  const ratio = (v.x1 - v.x0) / (v.y1 - v.y0);
  assert.ok(Math.abs(ratio - W / H) < 1e-6, '跨度比应等于 ' + (W / H) + '，实际 ' + ratio);
});

test('自动视野包住全部数据点', () => {
  const canvas = makeCanvas(800, 600);
  const chart = createChart(canvas, { style: {} }, {});
  chart.setData(POINTS, null);
  const v = chart.getAutoView();
  assert.ok(v.x0 <= 10 && v.x1 >= 300, 'x 应覆盖 10..300，实际 ' + v.x0 + '..' + v.x1);
  assert.ok(v.y0 <= 0 && v.y1 >= 200, 'y 应覆盖 0..200，实际 ' + v.y0 + '..' + v.y1);
});

test('悬停读数框靠右/靠下时自动收进画布', () => {
  const canvas = { clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ width: 800, height: 600 }) };
  const tip = { style: { left: '700px', top: '300px' }, offsetWidth: 200, offsetHeight: 40 };
  clampTip(tip, canvas);
  assert.ok(parseFloat(tip.style.left) + 200 <= 800 - 6, '右边界应收进画布，left=' + tip.style.left);
  assert.ok(parseFloat(tip.style.top) <= 600 - 6, '下边界应收进画布，top=' + tip.style.top);
  assert.ok(parseFloat(tip.style.top) - 40 >= 4, '视觉上边界不应被裁掉，top=' + tip.style.top);
  const tip2 = { style: { left: '10px', top: '20px' }, offsetWidth: 100, offsetHeight: 30 };
  clampTip(tip2, canvas);
  assert.ok(parseFloat(tip2.style.top) - 30 >= 4, '靠近顶边时应放到下方，top=' + tip2.style.top);
  assert.ok(parseFloat(tip2.style.left) >= 4);
});
