// CV 视图 UI 冒烟：切页签、布局切换、识别按钮禁用，再切回
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, bootApp } from './dom-shim.mjs';

test('切到 CV：两列布局、识别按钮禁用、侧栏给提示', async () => {
  await bootApp();
  host('tab-cv').dispatch('click');

  assert.ok(host('layout').className.split(' ').includes('mode-cv'));
  assert.equal(host('btn-identify').disabled, true);
  assert.ok(host('tab-cv').className.split(' ').includes('active'));

  const text = JSON.stringify(host('side-body').children.map((c) => c.textContent));
  assert.ok(/循环伏安/.test(text));

  const canvas = host('chart');
  const before = canvas._ctx.stats.calls;
  host('btn-cv-peaks').dispatch('click');
  assert.ok(host('btn-cv-peaks').className.split(' ').includes('active'), '标峰按钮应进入 active');
  assert.ok(canvas._ctx.stats.calls > before, '标峰后应重绘');
  host('btn-cv-peaks').dispatch('click');
  assert.ok(!host('btn-cv-peaks').className.split(' ').includes('active'));

  host('tab-imp').dispatch('click');
  assert.ok(!host('layout').className.split(' ').includes('mode-cv'));
  assert.equal(host('btn-identify').disabled, false);
});
