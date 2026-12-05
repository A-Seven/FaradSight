// 启动级冒烟测试：用最小 DOM shim 真实执行 app.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, all, missing, bootApp } from './dom-shim.mjs';

test('app 启动：默认模板画成 4 个元件、1 个并联组，Nyquist 有绘制', async () => {
  const app = await bootApp();

  assert.deepEqual(missing, [], 'app 引用了不存在的元素 id: ' + missing.join(', '));

  const svg = host('circuit-host').querySelector('svg');
  assert.ok(svg, '应渲染出 SVG');
  const elems = all(svg, (c) => c.attrs['data-id'] && c.tagName === 'G');
  assert.equal(elems.length, 4, '默认模板应有 4 个元件');

  const calls = host('chart')._ctx.stats.calls;
  assert.ok(calls > 50, '图表应发生绘制调用，实际 ' + calls);

  elems[0].dispatch('click', { stopPropagation() {} });
  const side = host('side-body');
  assert.ok(side.children.length > 0, '侧栏应有内容');
  const inputs = all(side, (c) => c.tagName === 'INPUT');
  assert.ok(inputs.length >= 2, '侧栏应有名称和参数输入框');
  assert.equal(inputs[0].value, 'Rs', '第一个元件是 Rs');

  const before = host('chart')._ctx.stats.calls;
  inputs[0].value = 'Rs_modified';
  inputs[0].dispatch('input');
  assert.ok(host('chart')._ctx.stats.calls > before, '改名后应重绘');

  const zBefore = app.__getState().sim[0];
  assert.ok(zBefore.zr > 9 && zBefore.zr < 11, 'Rs=10 时 1e6 Hz 实部约 10，实际 ' + zBefore.zr);

  const side1 = host('side-body');
  const typeSel = all(side1, (c) => c.tagName === 'SELECT')[0];
  assert.ok(typeSel, '应有类型下拉框');
  typeSel.value = 'C';
  typeSel.dispatch('change');
  const zAfter = app.__getState().sim[0];
  assert.ok(zAfter.zr < 5, '把 Rs 改成 C 后 1e6 Hz 实部应大幅下降，实际 ' + zAfter.zr);

  const side2 = host('side-body');
  const buttons = all(side2, (c) => c.tagName === 'BUTTON');
  const par = buttons.find((b) => b.textContent === '并联 →');
  assert.ok(par, '应有“并联 →”按钮');
  par.dispatch('click');
  const svg2 = host('circuit-host').querySelector('svg');
  const elems2 = all(svg2, (c) => c.attrs['data-id'] && c.tagName === 'G');
  assert.equal(elems2.length, 5, '并联插入后应有 5 个元件');

  // 框选放大 → 复位按钮进入 active；点复位后恢复
  const zoomBtn = host('btn-zoom-reset');
  const canvas = host('chart');
  const drawBefore = canvas._ctx.stats.calls;
  canvas.dispatch('mousedown', { button: 0, clientX: 200, clientY: 220 });
  canvas.dispatch('mousemove', { clientX: 430, clientY: 360 });
  canvas.dispatch('mouseup', {});
  assert.ok(zoomBtn.className.split(' ').includes('active'), '框选放大后应标记为已放大');
  assert.ok(canvas._ctx.stats.calls > drawBefore, '放大后应重绘');
  zoomBtn.dispatch('click');
  assert.ok(!zoomBtn.className.split(' ').includes('active'), '复位后应清除放大标记');
});
