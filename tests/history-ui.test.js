// 撤销/重做：用最小 DOM shim 真跑 app.js，覆盖按钮、Ctrl+Z 和打字合并
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, all, bootApp, dispatchWindow } from './dom-shim.mjs';

const elements = () => all(host('circuit-host').querySelector('svg'),
  (c) => c.attrs['data-id'] && c.tagName === 'G');

test('撤销/重做：加、删、改参数都能回退，Ctrl+Z 等效', async () => {
  const app = await bootApp();
  assert.equal(elements().length, 4);
  assert.equal(host('btn-undo').disabled, true);

  // 关页/刷新前，防抖中的状态也要落盘
  const st0 = app.__getState();
  st0.sweep.fHigh = 777;
  dispatchWindow('pagehide', {});
  const saved = JSON.parse(globalThis.localStorage.getItem('faradsight:v1'));
  assert.equal(saved.sweep.fHigh, 777, 'pagehide 时应立即保存当前状态');
  st0.sweep.fHigh = 1e6;

  // 非法扫频不应留下一条无变化的历史
  host('fHigh').dispatch('focus');
  host('fHigh').value = 'abc';
  host('fHigh').dispatch('input');
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(host('btn-undo').disabled, true, '非法扫频不应产生历史步');
  assert.equal(app.__getState().sweep.fHigh, 1e6);
  host('fHigh').value = '1e6';

  // 扫频点数超过上限应被拒绝，且不写历史
  host('ppd').dispatch('focus');
  host('ppd').value = '1000000';
  host('ppd').dispatch('change');
  assert.match(host('issues').children[0].textContent, /上限 20000/);
  assert.equal(app.__getState().sweep.perDecade, 10, '超上限不应改状态');
  assert.equal(host('btn-undo').disabled, true, '超上限不应产生历史步');
  host('ppd').value = '10';

  // CV 分析失败的导入不应写历史，也不应清掉识别标记
  const badCv = [
    'CORRW ASCII',
    '  Begin Experiment:           Cyclic Voltammogram\t[0.01 Ref][default]\tbad.cor',
    '  E(Volts)\tI(A/cm2)\tT(Seconds)',
    'End Comments',
    '0.000\t1.0E-6\t0.0',
    '0.010\t1.1E-6\t1.0',
    '0.020\t1.2E-6\t2.0',
  ].join('\r\n');
  const bytes = new Uint8Array([...badCv].map((c) => c.charCodeAt(0)));
  let alertCalled = false;
  globalThis.alert = () => { alertCalled = true; };
  host('file-data').dispatch('change', {
    target: { files: [{ name: 'bad.cv.cor', arrayBuffer: async () => bytes }], value: '' },
  });
  await new Promise((r) => setTimeout(r, 30));
  globalThis.alert = () => {};
  const notes = host('notices').children;
  assert.equal(alertCalled, false, '不该再弹阻塞对话框');
  assert.match(notes[notes.length - 1].querySelector('.notice-text').textContent,
    /拆不出循环/, '应走到 CV 分析失败，而不是解析失败');
  assert.equal(host('btn-undo').disabled, true, 'CV 分析失败不应留下历史步');
  assert.equal(app.__getState().cv, null);
  assert.equal(app.__getState().mode, 'imp');

  host('btn-add').dispatch('click');
  assert.equal(elements().length, 5);
  assert.equal(host('btn-undo').disabled, false);

  host('btn-undo').dispatch('click');
  assert.equal(elements().length, 4, '撤销后应回到 4 个元件');
  assert.equal(host('btn-redo').disabled, false);

  host('btn-redo').dispatch('click');
  assert.equal(elements().length, 5, '重做后应回到 5 个元件');

  // 选中 Rs 改参数：一次聚焦 + 连续输入只产生一步历史
  elements()[0].dispatch('click', { stopPropagation() {} });
  const inputs = all(host('side-body'), (c) => c.tagName === 'INPUT');
  const rInput = inputs[1];
  assert.equal(rInput.value, '10');
  rInput.dispatch('focus');
  rInput.value = '2';
  rInput.dispatch('input');
  rInput.value = '25';
  rInput.dispatch('input');
  assert.equal(app.__getState().circuit.children[0].params.R, 25);

  host('btn-undo').dispatch('click');
  assert.equal(app.__getState().circuit.children[0].params.R, 10,
    '一次撤销应回到编辑前的 10，而不是中间值 2');

  // 删除再撤销
  const del = all(host('side-body'), (c) => c.tagName === 'BUTTON')
    .find((b) => b.textContent === '删除此元件');
  assert.ok(del, '应有删除按钮');
  del.dispatch('click');
  assert.equal(elements().length, 4);
  host('btn-undo').dispatch('click');
  assert.equal(elements().length, 5, '撤销删除应把元件恢复回来');

  // 键盘：Ctrl+Z 撤销刚才添加的元件
  dispatchWindow('keydown', {
    ctrlKey: true, key: 'z', shiftKey: false,
    target: { tagName: 'BODY' }, preventDefault() {},
  });
  assert.equal(elements().length, 4, 'Ctrl+Z 应等同撤销按钮');

  // 重置要把 CV 数据和标峰状态一起清掉
  const st = app.__getState();
  st.cv = { name: 'x', rows: [], meta: {}, analysis: null };
  st.cvIndex = 2;
  st.cvPeaks = true;
  host('btn-reset').dispatch('click');
  assert.equal(st.cv, null, '重置后 CV 数据应清空');
  assert.equal(st.cvIndex, 0);
  assert.equal(st.cvPeaks, false, '重置后标峰状态应关闭');
  assert.equal(st.overlay, null);

  // 历史快照里的 sweep 不能和当前对象共享，否则导入时的就地修改会改到旧历史
  const st2 = app.__getState();
  const fBefore = st2.sweep.fHigh;
  host('btn-add').dispatch('click');
  st2.sweep.fHigh = 12345;
  host('btn-undo').dispatch('click');
  assert.equal(st2.sweep.fHigh, fBefore, '撤销后扫频应回到导入前的值');
});
