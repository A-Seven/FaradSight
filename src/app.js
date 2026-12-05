import { TYPES, TYPE_KEYS, fmtNum } from './elements.js';
import {
  createElement, defaultCircuit, insertRelative, removeNode, validate, evaluate, findPath,
} from './circuit.js';
import { sweepFreqs } from './sweep.js';
import { renderCircuit } from './circuit-view.js';
import { createChart } from './nyquist.js';
import { parseImpedanceText } from './import-format.js';
import { deserialize, saveLocal, loadLocal, clearLocal, downloadJSON, DEFAULT_SWEEP } from './store.js';
import { buildEcm, toCanvasTree } from './ecm-library.js';
import { identifyAsync } from './identify.js';
import { setValues } from './fit.js';

const $ = (id) => document.getElementById(id);

const state = {
  circuit: null,
  sweep: Object.assign({}, DEFAULT_SWEEP),
  overlay: null,
  selectedId: null,
  sim: [],
  issues: { errors: [], warnings: [] },
};

let chart = null;
let saveTimer = 0;
let aspectTouched = false;

function applyAspect(mode) {
  chart.setAspect(mode);
  const btn = $('btn-aspect');
  if (btn) {
    btn.textContent = mode === 'fill' ? '铺满' : '1:1';
    btn.classList.toggle('active', mode === 'fill');
  }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function numText(v) {
  if (!Number.isFinite(v)) return '';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-4 && a < 1e5) return String(v);
  return v.toExponential(4).replace(/\.?0+e/, 'e').replace('e+', 'e');
}

function isAutoName(name) {
  return /^(R|C|L|CPE|Ws|Wo|W)\d+$/.test(name || '');
}

function recompute() {
  state.issues = validate(state.circuit);
  state.sim = state.issues.errors.length ? [] : evaluate(state.circuit, sweepFreqs(state.sweep));
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveLocal(state), 400);
}

function commit() {
  renderAll();
  scheduleSave();
}

function redrawOnly() {
  recompute();
  renderCircuitView();
  renderIssues();
  renderLegend();
  chart.setData(state.sim, state.overlay ? state.overlay.points : null);
}

function renderCircuitView() {
  renderCircuit($('circuit-host'), state.circuit, state.selectedId, {
    select(id) {
      state.selectedId = id;
      renderAll();
    },
    edit(id) {
      state.selectedId = id;
      renderAll();
      focusFirstParam();
    },
  });
  const svg = $('circuit-host').querySelector('svg');
  if (svg) {
    svg.addEventListener('click', () => {
      if (state.selectedId) {
        state.selectedId = null;
        renderAll();
      }
    });
  }
}

function focusFirstParam() {
  const inp = $('side-body').querySelector('input');
  if (inp) {
    inp.focus();
    if (inp.select) inp.select();
  }
}

function renderAll() {
  recompute();
  renderCircuitView();
  renderSide();
  renderIssues();
  renderLegend();
  chart.setData(state.sim, state.overlay ? state.overlay.points : null);
}

function renderIssues() {
  const box = $('issues');
  box.textContent = '';
  for (const e of state.issues.errors) box.appendChild(el('div', 'err', '✖ ' + e));
  for (const w of state.issues.warnings.slice(0, 3)) box.appendChild(el('div', 'warn', '⚠ ' + w));
  if (state.overlay && state.overlay.note) box.appendChild(el('div', 'warn', '⚠ ' + state.overlay.note));
  if (state.issues.errors.length === 0 && state.sim.length) {
    const bad = state.sim.filter((p) => !p.ok).length;
    if (bad) box.appendChild(el('div', 'warn', '⚠ ' + bad + ' 个频点超出量程，已跳过'));
  }
}

function renderLegend() {
  const lg = $('legend');
  lg.textContent = '';
  if (state.sim.length) {
    const item = el('div', 'item');
    item.appendChild(el('span', 'swatch'));
    item.appendChild(el('span', null, '模拟 ' + state.sim.length + ' 点'));
    lg.appendChild(item);
  }
  if (state.overlay) {
    const item = el('div', 'item');
    item.appendChild(el('span', 'swatch dot'));
    item.appendChild(el('span', null, '实测 ' + state.overlay.points.length + ' 点'));
    const rm = el('button', null, '移除');
    rm.addEventListener('click', () => {
      state.overlay = null;
      commit();
    });
    item.appendChild(rm);
    lg.appendChild(item);
  }
}

function renderSide() {
  const body = $('side-body');
  body.textContent = '';
  const loc = state.selectedId ? findPath(state.circuit, state.selectedId) : null;
  if (!loc) {
    renderIdleSide(body);
    return;
  }
  const node = loc.node;
  const t = TYPES[node.el];

  const heading = el('h3', null, '元件 · ' + node.name);
  body.appendChild(heading);

  const nameWrap = el('div', 'field');
  nameWrap.appendChild(el('label', null, '名称'));
  const nameInput = el('input');
  nameInput.type = 'text';
  nameInput.value = node.name;
  nameInput.spellcheck = false;
  nameInput.addEventListener('input', () => {
    node.name = nameInput.value || node.el;
    redrawOnly();
    scheduleSave();
  });
  nameInput.addEventListener('change', () => {
    heading.textContent = '元件 · ' + node.name;
  });
  nameWrap.appendChild(nameInput);
  body.appendChild(nameWrap);

  const typeWrap = el('div', 'field');
  typeWrap.appendChild(el('label', null, '类型'));
  const sel = el('select');
  for (const k of TYPE_KEYS) {
    const o = el('option', null, k + ' · ' + TYPES[k].cn);
    o.value = k;
    if (k === node.el) o.selected = true;
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => {
    const fresh = createElement(state.circuit, sel.value);
    node.el = sel.value;
    node.params = Object.assign({}, fresh.params);
    if (isAutoName(node.name)) node.name = fresh.name;
    renderAll();
    scheduleSave();
  });
  typeWrap.appendChild(sel);
  body.appendChild(typeWrap);

  const paramsBox = el('div', 'params');
  body.appendChild(paramsBox);
  for (const d of t.params) {
    const wrap = el('div', 'field');
    wrap.appendChild(el('label', null, d.label + (d.unit ? '  (' + d.unit + ')' : '')));
    const inp = el('input');
    inp.type = 'text';
    inp.spellcheck = false;
    inp.value = numText(node.params[d.key]);
    inp.addEventListener('input', () => {
      const v = Number(inp.value.trim());
      node.params[d.key] = Number.isFinite(v) ? v : NaN;
      inp.classList.toggle('bad', !Number.isFinite(v));
      redrawOnly();
      scheduleSave();
    });
    wrap.appendChild(inp);
    paramsBox.appendChild(wrap);
  }

  body.appendChild(el('div', 'formula', t.formula));

  if (loc.parent) {
    const kind = loc.parent.kind === 'parallel' ? '并联组（' + loc.parent.children.length + ' 个分支）' : '串联组';
    body.appendChild(el('div', 'ops-title', '所在位置：' + kind));
  }

  body.appendChild(el('div', 'ops-title', '以它为基准插入'));
  const ops = el('div', 'ops');
  const defs = [
    ['series', 'before', '← 串联'],
    ['parallel', 'before', '← 并联'],
    ['series', 'after', '串联 →'],
    ['parallel', 'after', '并联 →'],
  ];
  for (const d of defs) {
    const b = el('button', 'btn', d[2]);
    b.addEventListener('click', () => {
      const neu = insertRelative(state.circuit, node.id, d[0], d[1]);
      if (neu) {
        state.selectedId = neu.id;
        commit();
      }
    });
    ops.appendChild(b);
  }
  body.appendChild(ops);

  const del = el('button', 'btn danger', '删除此元件');
  del.style.width = '100%';
  del.style.marginTop = '12px';
  del.addEventListener('click', () => {
    removeNode(state.circuit, node.id);
    state.selectedId = null;
    commit();
  });
  body.appendChild(del);
}

function renderIdleSide(body) {
  body.appendChild(el('h3', null, '电路'));
  body.appendChild(el('p', 'side-hint',
    '点击图中元件编辑参数，双击直接跳到输入框。插入用“串联 / 并联”按钮，位置相对于选中的元件。'));

  let nEl = 0;
  let nPar = 0;
  (function walk(x) {
    if (x.kind === 'element') nEl++;
    if (x.kind === 'parallel') nPar++;
    if (x.children) for (const c of x.children) walk(c);
  })(state.circuit);

  body.appendChild(el('p', 'side-hint', '当前：' + nEl + ' 个元件，' + nPar + ' 个并联组'));

  if (state.overlay) {
    body.appendChild(el('p', 'side-hint',
      '已载入实测数据 ' + state.overlay.points.length + ' 点。点顶栏「识别电路」，会在候选库里挑最可能的等效电路。'));
  }

  const add = el('button', 'btn primary', '在末尾添加串联元件');
  add.style.width = '100%';
  add.addEventListener('click', () => {
    const neu = createElement(state.circuit, 'R');
    state.circuit.children.push(neu);
    state.selectedId = neu.id;
    commit();
  });
  body.appendChild(add);

  body.appendChild(el('div', 'ops-title', '说明'));
  body.appendChild(el('p', 'side-hint',
    '串联：Z = ΣZᵢ；并联：1/Z = Σ(1/Zᵢ)。树结构保证任何组网都能直接求值，不需要接地或端口。'));
}

function syncSweepInputs() {
  $('fHigh').value = numText(state.sweep.fHigh);
  $('fLow').value = numText(state.sweep.fLow);
  $('ppd').value = String(state.sweep.perDecade);
}

function applySweep() {
  const hi = Number($('fHigh').value.trim());
  const lo = Number($('fLow').value.trim());
  const ppd = Number($('ppd').value.trim());
  if (!(hi > 0) || !(lo > 0) || !(hi > lo) || !(ppd > 0)) {
    $('issues').textContent = '';
    $('issues').appendChild(el('div', 'err', '✖ 扫频设置不合法：需要 f 高 > f 低 > 0，点数 > 0'));
    return;
  }
  state.sweep = { fHigh: hi, fLow: lo, perDecade: ppd };
  redrawOnly();
  scheduleSave();
}

/* ── 反推电路：候选库拟合 → 排名 → 点一行装到画布 ── */

let identifyBusy = false;

const pctText = (v) => (Number.isFinite(v) ? (v * 100).toFixed(v * 100 < 1 ? 2 : 1) + '%' : '—');

function closeIdentify() {
  const p = $('identify-panel');
  if (!p) return;
  p.hidden = true;
  p.textContent = '';
}

// 一行 = 一个模板。点一下就把这个模板和它拟合出的参数装到画布上。
function idRow(row, best) {
  const cls = 'id-row' + (best ? ' best' : '') + (row.ok ? '' : ' bad');
  const b = el('button', cls);
  b.appendChild(el('span', 'id-name', row.label + ' · ' + row.name));
  b.appendChild(el('span', 'id-rms', pctText(row.rms) + ' · ' + row.k + ' 参数'));
  b.appendChild(el('span', 'id-circ', row.circuit));
  // 没收敛的模板参数是空的，套上去只会画出空电路，直接禁掉
  if (!row.ok) {
    b.disabled = true;
    b.title = row.label + ' 没有收敛，不能套用';
    return b;
  }
  b.title = '点击：把 ' + row.label + ' 和拟合出的参数装到画布';
  b.addEventListener('click', () => {
    if (identifyBusy) return;
    const tree = buildEcm(row.id);
    setValues(tree, row.values);
    state.circuit = toCanvasTree(tree);
    state.selectedId = null;
    closeIdentify();
    commit();
  });
  return b;
}

async function runIdentify() {
  if (identifyBusy) return;
  const pts = ((state.overlay && state.overlay.points) || []).filter(
    (p) => Number.isFinite(p.f) && Number.isFinite(p.zr) && Number.isFinite(p.zi),
  );
  if (pts.length < 5) {
    window.alert('识别需要一份带频率列的实测数据，先用“导入实测数据”载入。');
    return;
  }

  const panel = $('identify-panel');
  panel.hidden = false;
  panel.textContent = '';

  const head = el('div', 'id-head');
  head.appendChild(el('h3', null, '候选电路'));
  const closeBtn = el('button', 'btn small', '关闭');
  closeBtn.addEventListener('click', closeIdentify);
  head.appendChild(closeBtn);
  panel.appendChild(head);

  const status = el('p', 'id-status', '正在拟合…');
  panel.appendChild(status);
  const list = el('div', 'id-list');
  panel.appendChild(list);

  const btn = $('btn-identify');
  const t0 = Date.now();
  identifyBusy = true;
  btn.disabled = true;
  btn.textContent = '识别中…';

  let res = null;
  try {
    // 一个模板一个模板地跑，每跑完一个让出一次事件循环，页面不会卡死
    res = await identifyAsync(
      pts.map((p) => p.f),
      pts.map((p) => ({ zr: p.zr, zi: p.zi })),
      {
        onProgress(done, total, row) {
          status.textContent = '正在拟合 ' + done + '/' + total
            + (row ? '：' + row.label + ' ' + pctText(row.rms) : '');
          if (row) list.appendChild(idRow(row, false));
        },
      },
    );
  } catch (err) {
    status.textContent = '识别失败：' + err.message;
    identifyBusy = false;
    btn.disabled = false;
    btn.textContent = '识别电路';
    return;
  }

  identifyBusy = false;
  btn.disabled = false;
  btn.textContent = '识别电路';

  const dropped = res.dropped && res.dropped.length ? '（剔除 ' + res.dropped.length + ' 个离群点）' : '';
  status.textContent = pts.length + ' 个点' + dropped + ' × ' + res.total + ' 个模板，'
    + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒';
  list.textContent = '';
  for (const r of res.ranked) list.appendChild(idRow(r, Boolean(res.best) && r.id === res.best.id));
  for (const r of res.rejected) if (!r.ok) list.appendChild(idRow(r, false));
  // 结论放列表上面：一屏就能读到"最可能是什么"，不用滚到底
  panel.insertBefore(el('p', 'id-note', res.note), list);
}

function bind() {
  $('btn-add').addEventListener('click', () => {
    const neu = createElement(state.circuit, 'R');
    state.circuit.children.push(neu);
    state.selectedId = neu.id;
    commit();
  });

  $('btn-zoom-reset').addEventListener('click', () => chart.reset());
  $('btn-zoom-in').addEventListener('click', () => chart.zoomIn());
  $('btn-zoom-out').addEventListener('click', () => chart.zoomOut());
  $('btn-aspect').addEventListener('click', () => {
    aspectTouched = true;
    applyAspect(chart.getAspect() === 'fill' ? 'equal' : 'fill');
  });
  $('btn-data').addEventListener('click', () => $('file-data').click());
  $('btn-identify').addEventListener('click', runIdentify);
  $('btn-save').addEventListener('click', () => downloadJSON(state, 'nyquistpad.json'));
  $('btn-open').addEventListener('click', () => $('file-json').click());
  $('btn-reset').addEventListener('click', () => {
    if (!window.confirm('重置为默认模板？当前电路和实测数据会丢失。')) return;
    clearLocal();
    state.circuit = defaultCircuit();
    state.sweep = Object.assign({}, DEFAULT_SWEEP);
    state.overlay = null;
    state.selectedId = null;
    syncSweepInputs();
    commit();
  });

  $('file-data').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    try {
      const text = await f.text();
      const r = parseImpedanceText(text);
      if (!r.ok) {
        window.alert('读不出来：' + r.error);
      } else {
        state.overlay = { name: f.name, points: r.points, note: r.note || '' };
        commit();
      }
    } catch (err) {
      window.alert('读取失败：' + err.message);
    }
    ev.target.value = '';
  });

  $('file-json').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const st = deserialize(obj);
      state.circuit = st.circuit;
      state.sweep = st.sweep;
      state.overlay = st.overlay;
      state.selectedId = null;
      syncSweepInputs();
      commit();
    } catch (err) {
      window.alert('打开失败：' + err.message);
    }
    ev.target.value = '';
  });

  let sweepTimer = 0;
  for (const id of ['fHigh', 'fLow', 'ppd']) {
    $(id).addEventListener('input', () => {
      clearTimeout(sweepTimer);
      sweepTimer = setTimeout(applySweep, 350);
    });
  }

  window.addEventListener('resize', () => {
    if (chart) chart.redraw();
  });
}

function boot() {
  const saved = loadLocal();
  if (saved) {
    state.circuit = saved.circuit;
    state.sweep = saved.sweep;
    state.overlay = saved.overlay;
  } else {
    state.circuit = defaultCircuit();
  }
  syncSweepInputs();
  chart = createChart($('chart'), $('tip'), {
    onZoomChange(zoomed) {
      $('btn-zoom-reset').classList.toggle('active', zoomed);
    },
  });
  const narrow = window.matchMedia ? window.matchMedia('(max-width: 1200px)') : null;
  applyAspect(narrow && narrow.matches ? 'fill' : 'equal');
  if (narrow && narrow.addEventListener) {
    narrow.addEventListener('change', (e) => {
      if (!aspectTouched) applyAspect(e.matches ? 'fill' : 'equal');
    });
  }
  bind();
  commit();
  requestAnimationFrame(() => {
    chart.redraw();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => chart.redraw());
      ro.observe($('chart').parentElement);
    }
  });
}

// 测试钩子：无浏览器环境下断言内部状态
export function __getState() {
  return state;
}

boot();
