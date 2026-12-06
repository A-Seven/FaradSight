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
});
