// 极化视图的 UI 冒烟：切 tab 后布局、标题、侧栏都要跟着变
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, all, bootApp } from './dom-shim.mjs';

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

test('导入极化 .cor：I₀ 可选前五个点，侧栏显示末段平缓状态', async () => {
  const app = await bootApp();
  const lines = [
    'CORRW ASCII',
    '  Potentiostatic\t[0.01 Ref,20 Sec][default]\ttest.cor',
    '  Potential:                0.01',
    '  Total Time:               20',
    '  Begin Experiment:           Potentiostatic\t[0.01 Ref,20 Sec][default]\ttest.cor',
    '  E(Volts)\tI(A/cm2)\tT(Seconds)',
    'End Comments',
  ];
  for (let k = 0; k <= 20; k++) {
    const t = k;
    const i = 2e-5 + 8e-5 * Math.exp(-t / 2);
    lines.push('0.010000\t' + i.toExponential(6) + '\t' + t.toFixed(3));
  }
  const text = lines.join('\r\n') + '\r\n';
  const bytes = new Uint8Array([...text].map((c) => c.charCodeAt(0)));
  host('file-data').dispatch('change', {
    target: { files: [{ name: 'test.cor', arrayBuffer: async () => bytes }], value: '' },
  });
  await new Promise((r) => setTimeout(r, 50));
  const st = app.__getState();
  assert.equal(st.mode, 'pol');
  assert.ok(st.polar, '应载入极化数据');
  assert.equal(st.polar.analysis.ok, true);
  assert.equal(st.polar.analysis.i0Candidates.length, 5);
  assert.equal(st.polar.analysis.i0Index, 0);
  const side = host('side-body');
  const pick = all(side, (c) => c.tagName === 'SELECT')[0];
  assert.ok(pick, '侧栏应有 I₀ 取点下拉框');
  const bodyText = all(side, () => true).map((c) => c.textContent).join(' ');
  assert.match(bodyText, /末段平缓/);
  pick.value = '1';
  pick.dispatch('change');
  assert.equal(st.polar.analysis.i0Index, 1);
  assert.ok(Math.abs(st.polar.analysis.i0 - st.polar.rows[1].i) < 1e-15);
  const unitBtn = host('btn-pol-unit');
  assert.equal(unitBtn.disabled, true, '没有 Surface Area 时应禁用切换');
  assert.equal(unitBtn.textContent, 'A/cm²', '没有 Surface Area 时保持文件原单位');
});

test('电流单位按钮：有 Surface Area 时在 A 与 A/cm² 之间切换', async () => {
  const app = await bootApp();
  const lines = [
    'CORRW ASCII',
    '  Potentiostatic\t[0.01 Ref,20 Sec][default]\ttest.cor',
    '  Potential:                0.01',
    '  Total Time:               20',
    '  Surface Area:             2',
    '  Begin Experiment:           Potentiostatic\t[0.01 Ref,20 Sec][default]\ttest.cor',
    '  E(Volts)\tI(A/cm2)\tT(Seconds)',
    'End Comments',
  ];
  for (let k = 0; k <= 20; k++) {
    const t = k;
    const i = 2e-5 + 8e-5 * Math.exp(-t / 2);
    lines.push('0.010000\t' + i.toExponential(6) + '\t' + t.toFixed(3));
  }
  const text = lines.join('\r\n') + '\r\n';
  const bytes = new Uint8Array([...text].map((c) => c.charCodeAt(0)));
  host('file-data').dispatch('change', {
    target: { files: [{ name: 'area.cor', arrayBuffer: async () => bytes }], value: '' },
  });
  await new Promise((r) => setTimeout(r, 50));
  const st = app.__getState();
  assert.equal(st.mode, 'pol');
  assert.equal(st.polar.meta.area, 2);
  const stats = all(host('side-body'), (c) => c.className === 'pol-stats')[0];
  assert.ok(stats, '应有极化统计表');
  const labels = stats.children.filter((c) => c.className === 'k').map((c) => c.textContent);
  const potIdx = labels.indexOf('电位');
  const areaIdx = labels.indexOf('面积');
  assert.ok(potIdx >= 0 && areaIdx === potIdx + 1, '面积应显示在电位下面');
  assert.equal(stats.children[areaIdx * 2 + 1].textContent, '2 cm²');
  const btn = host('btn-pol-unit');
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, 'A/cm²');
  btn.dispatch('click');
  assert.equal(st.polar.unit, 'A');
  assert.equal(btn.textContent, 'A');
  btn.dispatch('click');
  assert.equal(st.polar.unit, 'A/cm²');
  assert.equal(btn.textContent, 'A/cm²');
});
