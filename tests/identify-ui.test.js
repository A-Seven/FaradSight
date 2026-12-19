// 端到端：导入实测数据 → 点“识别电路” → 出排名 → 点一行换电路。
// 用的是仓库里的 fixture，不依赖 案例/ 目录。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { host, all, bootApp } from './dom-shim.mjs';
import { parseImpedanceText } from '../src/import-format.js';
import { evaluate, defaultCircuit } from '../src/circuit.js';

test('识别电路：13 个模板排名 → 点一行把电路和参数装到画布', async () => {
  const app = await bootApp();

  const txt = readFileSync(new URL('./fixtures/11-16-1.z', import.meta.url), 'utf8');
  const parsed = parseImpedanceText(txt);
  assert.ok(parsed.ok, 'fixture 应能解析：' + parsed.error);
  const pts = parsed.points.filter((p) => Number.isFinite(p.f));
  assert.ok(pts.length >= 5, 'fixture 应有足够频点');
  app.__getState().overlay = { name: '11-16-1.z', points: parsed.points, note: parsed.note || '' };

  const panel = host('identify-panel');
  assert.equal(panel.hidden, true, '一开始面板应关着');

  host('btn-identify').dispatch('click');
  assert.equal(panel.hidden, false, '点击后应打开面板');

  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    if (host('btn-identify').textContent === '识别电路' && panel.children.length >= 3) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(host('btn-identify').textContent, '识别电路', '跑完按钮应恢复');
  assert.equal(host('btn-identify').disabled, false, '跑完按钮应可用');

  const rows = all(panel, (c) => c.className.split(' ').includes('id-row'));
  assert.equal(rows.length, 13, '候选库 13 个模板都该有一行');

  const best = rows.filter((c) => c.className.split(' ').includes('best'));
  assert.equal(best.length, 1, '应恰好高亮一行');

  const note = all(panel, (c) => c.className === 'id-note')[0];
  assert.ok(note, '应有结论句');
  assert.match(note.textContent, /残差/, '结论句里应有残差');

  const before = app.__getState().circuit;
  best[0].dispatch('click');
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(panel.hidden, true, '应用后面板应关闭');
  const after = app.__getState().circuit;
  assert.notEqual(after, before, '电路应被替换');
  assert.ok(/R1/.test(JSON.stringify(after)), '装进来的电路应带 R1');

  const sim = app.__getState().sim;
  assert.ok(sim.length > 0, '应用后应重新算出模拟曲线');
  assert.ok(Number.isFinite(sim[0].zr), '首点实部应是有限数');

  const svg = host('circuit-host').querySelector('svg');
  assert.ok(svg, '画布应重绘出 SVG');
  assert.ok(all(svg, (c) => c.attrs['data-id']).length >= 3, '画布上应有多个元件');
});

test('导出拟合 TXT：Blob 里带参数头和实测/拟合数据列', async () => {
  const app = await bootApp();
  const st = app.__getState();
  st.mode = 'imp';
  st.overlay = {
    name: 'demo.z',
    points: [
      { f: 1000, zr: 10, zi: -5 },
      { f: 100, zr: 20, zi: -10 },
      { f: 10, zr: 30, zi: -15 },
    ],
    note: '',
  };
  st.identifyDropped = [];
  let blob = null;
  let anchor = null;
  const origCreate = globalThis.document.createElement;
  const origCreateURL = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (b) => { blob = b; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  globalThis.document.createElement = (tag) => {
    const n = origCreate(tag);
    if (String(tag).toLowerCase() === 'a') anchor = n;
    return n;
  };
  try {
    host('btn-export-fit').dispatch('click');
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(blob, '应创建 Blob');
    assert.equal(anchor.download, 'demo-fit.txt');
    const text = await blob.text();
    assert.match(text, /# FaradSight fit export/);
    assert.match(text, /# circuit: /);
    assert.match(text, /Freq\(Hz\)\tZ'\(meas\)\tZ''\(meas\)\tZ'\(fit\)/);
    assert.equal(text.split('\n').filter((l) => l && !l.startsWith('#') && !l.startsWith('Freq')).length, 3);
  } finally {
    globalThis.document.createElement = origCreate;
    URL.createObjectURL = origCreateURL;
    URL.revokeObjectURL = origRevoke;
  }
});

test('拟合当前电路：打开面板、开始拟合、显示误差与相关、关闭', async () => {
  const app = await bootApp();
  const st = app.__getState();
  st.circuit = defaultCircuit();
  st.mode = 'imp';
  st.selectedId = null;
  const freqs = Array.from({ length: 25 }, (_, i) => 1e5 * Math.pow(10, -i / 8));
  const zs = evaluate(st.circuit, freqs);
  st.overlay = { name: 'synthetic.z', points: zs.map((p) => ({ f: p.f, zr: p.zr, zi: p.zi })), note: '' };
  st.identifyDropped = [];
  host('btn-fit-current').dispatch('click');
  const panel = host('fit-panel');
  assert.equal(panel.hidden, false, '点击后应打开拟合面板');
  const grids = all(panel, (c) => c.className.split(' ').includes('fit-grid'));
  assert.ok(grids.length >= 5, '应有表头和参数约束行');
  const start = all(panel, (c) => c.tagName === 'BUTTON').find((b) => b.textContent === '开始拟合');
  assert.ok(start, '应有开始拟合按钮');
  start.dispatch('click');
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    if (all(panel, (c) => c.className.split(' ').includes('fit-status')).length) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  const status = all(panel, (c) => c.className.split(' ').includes('fit-status'));
  assert.equal(status.length, 1, '应显示拟合完成');
  assert.match(status[0].textContent, /归一化残差/);
  const resRows = all(panel, (c) => c.className === 'fit-res-grid');
  assert.ok(resRows.length >= 5, '应有参数结果行');
  const allText = all(panel, () => true).map((c) => c.textContent).join(' ');
  assert.match(allText, /±1σ/);
  assert.match(allText, /强相关|没有 \|ρ\|/);
  const close = all(panel, (c) => c.tagName === 'BUTTON').find((b) => b.textContent === '关闭');
  assert.ok(close, '应有面板关闭按钮');
  close.dispatch('click');
  assert.equal(panel.hidden, true, '关闭后应隐藏');
});
