// Bode 视图 UI 冒烟：切页签、布局整宽、识别按钮禁用，再切回
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, bootApp } from './dom-shim.mjs';

test('切到 Bode：整宽布局、识别按钮禁用、能切回 Nyquist', async () => {
  await bootApp();
  host('tab-bode').dispatch('click');

  assert.ok(host('layout').className.split(' ').includes('mode-bode'));
  assert.equal(host('btn-identify').disabled, true);
  assert.equal(host('btn-export-fit').disabled, true);
  assert.ok(host('tab-bode').className.split(' ').includes('active'));
  assert.ok(!host('tab-imp').className.split(' ').includes('active'));

  host('tab-imp').dispatch('click');
  assert.ok(!host('layout').className.split(' ').includes('mode-bode'));
  assert.equal(host('btn-identify').disabled, false);
  assert.equal(host('btn-export-fit').disabled, false);
  assert.ok(host('tab-imp').className.split(' ').includes('active'));
});
