// CV 视图 UI 冒烟：切页签、布局切换、识别按钮禁用，再切回
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, bootApp, all } from './dom-shim.mjs';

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

test('导入 VersaStudio 的 E–I 文本 → 直接进 CV 视图，扫速显示未知', async () => {
  const app = await bootApp();
  const lines = ['Potential (V)\tCurrent (A)\t'];
  for (let c = 0; c < 2; c++) {
    for (let i = 0; i < 120; i++) {
      const e = 2 + (3 * i) / 119;
      lines.push(e.toFixed(4) + '\t' + (-7.8e-4 + 1e-5 * (i / 119)).toExponential(9) + '\t');
    }
    for (let i = 119; i >= 0; i--) {
      const e = 2 + (3 * i) / 119;
      lines.push(e.toFixed(4) + '\t' + (-7.8e-4 + 2e-6 * (i / 119)).toExponential(9) + '\t');
    }
  }
  host('file-data').dispatch('change', {
    target: { files: [{ name: '1.txt', text: async () => lines.join('\n') }], value: '' },
  });
  await new Promise((r) => setTimeout(r, 30));

  const st = app.__getState();
  assert.equal(st.mode, 'cv', '应自动分流到 CV 视图');
  assert.ok(st.cv, '应载入 CV 数据');
  assert.equal(st.cv.analysis.cycles.length, 2);
  // shim 的 textContent 不递归，必须把所有节点的文本摊平再查
  const side = all(host('side-body'), () => true).map((n) => n.textContent).filter(Boolean).join(' | ');
  assert.match(side, /未知（文本没有时间列）/, '没有时间列时不该编扫速');
});
