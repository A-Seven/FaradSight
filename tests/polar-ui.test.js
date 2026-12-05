// 极化视图的 UI 冒烟：切 tab 后布局、标题、侧栏都要跟着变
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, bootApp } from './dom-shim.mjs';

test('切到极化 I–t：布局切换、识别按钮禁用、侧栏给提示', async () => {
  await bootApp();
  host('tab-pol').dispatch('click');

  assert.ok(host('layout').className.split(' ').includes('mode-pol'));
  assert.equal(host('btn-identify').disabled, true);
  assert.equal(host('tab-pol').className.split(' ').includes('active'), true);

  const side = host('side-body');
  assert.ok(side.children.length > 0, '侧栏应有极化说明');
  const text = JSON.stringify(side.children.map((c) => c.textContent));
  assert.ok(/极化/.test(text));
  assert.ok(/导入实测数据/.test(text));

  host('tab-imp').dispatch('click');
  assert.ok(!host('layout').className.split(' ').includes('mode-pol'));
  assert.equal(host('btn-identify').disabled, false);
});
