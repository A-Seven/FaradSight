import { TYPES, TYPE_KEYS, fmtNum } from './elements.js';
import {
  createElement, defaultCircuit, insertRelative, removeNode, validate, evaluate, findPath,
} from './circuit.js';
import { MAX_SWEEP_POINTS, sweepFreqs, sweepPointCount } from './sweep.js';
import { renderCircuit } from './circuit-view.js';
import { createChart } from './nyquist.js';
import { parseImpedanceText } from './import-format.js';
import { deserialize, saveLocal, loadLocal, clearLocal, downloadJSON, downloadText, DEFAULT_SWEEP } from './store.js';
import { buildEcm, toCanvasTree } from './ecm-library.js';
import { identifyAsync } from './identify.js';
import { fitModel, setValues } from './fit.js';
import { buildFitText } from './export-fit.js';
import { parseCorrWare, isCorrWare, analyzePolarization, polarUnitScale, pickScale, fmtScaled } from './cor.js';
import { createPolarChart } from './polar-view.js';
import { createBodeChart } from './bode.js';
import { analyzeCyclicVoltammetry, looksLikeCv, createCvChart } from './cv.js';
import { $, el } from './dom.js';
import { createHistory } from './history.js';
import { createIdentifyView } from './identify-view.js';
import { createFitView } from './fit-view.js';
import { readTextFile } from './files.js';
import { notice } from './notices.js';
import { isChiText, parseChiText } from './chi-text.js';

const state = {
  circuit: null,
  sweep: Object.assign({}, DEFAULT_SWEEP),
  overlay: null,
  selectedId: null,
  sim: [],
  issues: { errors: [], warnings: [] },
  mode: 'imp',
  polar: null,
  cv: null,
  cvIndex: 0,
  cvPeaks: false,
  // 识别时被剔除的离群点：叠在 Nyquist 图上，可在结果面板里逐个恢复
  identifyKeep: [],
  identifyDropped: [],
  identifyDroppedIdx: [],
};

let chart = null;
let polarChart = null;
let bodeChart = null;
let cvChart = null;
let saveTimer = 0;
let aspectTouched = false;
const history = createHistory({ snapshot, apply: applySnapshot });

function applyAspect(mode) {
  chart.setAspect(mode);
  const btn = $('btn-aspect');
  if (btn) {
    btn.textContent = mode === 'fill' ? '铺满' : '1:1';
    btn.classList.toggle('active', mode === 'fill');
  }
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
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveLocal(state);
  }, 400);
}

function commit() {
  renderAll();
  scheduleSave();
}

// ── 撤销 / 重做 ──
// 历史栈在 src/history.js；这里只决定快照里放什么、恢复时怎么重绘。
// 电路树会被就地改（参数、插入、删除），扫频也可能被导入流程就地改，所以两者都要复制；
// 实测曲线、极化/CV 是整体替换、从不就地修改，存引用即可，避免复制上万个点。
function cloneTree(node) {
  if (typeof structuredClone === 'function') return structuredClone(node);
  return JSON.parse(JSON.stringify(node));
}

function snapshot() {
  return {
    circuit: cloneTree(state.circuit),
    sweep: { ...state.sweep },
    overlay: state.overlay,
    polar: state.polar,
    cv: state.cv,
    cvIndex: state.cvIndex,
    cvPeaks: state.cvPeaks,
    mode: state.mode,
    selectedId: state.selectedId,
    identifyKeep: state.identifyKeep.slice(),
    identifyDropped: state.identifyDropped.slice(),
    identifyDroppedIdx: state.identifyDroppedIdx.slice(),
  };
}

function refreshHistoryButtons() {
  const u = $('btn-undo');
  const r = $('btn-redo');
  if (u) u.disabled = !history.canUndo();
  if (r) r.disabled = !history.canRedo();
}

function clearIdentifyMarks() {
  state.identifyKeep = [];
  state.identifyDropped = [];
  state.identifyDroppedIdx = [];
}

function pushHistory(snap) {
  history.push(snap);
  refreshHistoryButtons();
}

function applySnapshot(s) {
  state.circuit = s.circuit;
  state.sweep = s.sweep;
  state.overlay = s.overlay;
  state.polar = s.polar;
  state.cv = s.cv;
  state.cvIndex = s.cvIndex;
  state.cvPeaks = s.cvPeaks;
  state.selectedId = s.selectedId;
  state.identifyKeep = s.identifyKeep.slice();
  state.identifyDropped = (s.identifyDropped || []).slice();
  state.identifyDroppedIdx = (s.identifyDroppedIdx || []).slice();
  syncSweepInputs();
  setMode(s.mode);
  scheduleSave();
  refreshHistoryButtons();
}

function undo() {
  history.undo();
  refreshHistoryButtons();
}

function redo() {
  history.redo();
  refreshHistoryButtons();
}

// 输入框连续打字只算一步：获得焦点时存快照，第一次 input 时才入栈
function beginEdit(key) { history.beginEdit(key); }
function noteEdit(key) {
  history.noteEdit(key);
  refreshHistoryButtons();
}

function redrawOnly() {
  if (state.mode === 'cv') {
    renderCvSide();
    if (cvChart) {
      cvChart.setData(state.cv ? state.cv.analysis : null, state.cvIndex,
        (state.cv && state.cv.meta && state.cv.meta.unit) || 'A', state.cvPeaks);
    }
    return;
  }
  if (state.mode === 'bode') {
    renderBode();
    return;
  }
  if (state.mode === 'pol') {
    renderSide();
    if (polarChart) polarChart.setData(polarDisplay(state.polar));
    return;
  }
  recompute();
  renderCircuitView();
  renderIssues();
  renderLegend();
  chart.setData(state.sim, state.overlay ? state.overlay.points : null, state.identifyDropped);
}

function renderCircuitView() {
  renderCircuit($('circuit-host'), state.circuit, state.selectedId, {
    select(id) {
      fitView.close();
      state.selectedId = id;
      renderAll();
    },
    edit(id) {
      fitView.close();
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
  if (state.mode === 'cv') {
    renderCvSide();
    if (cvChart) {
      cvChart.setData(state.cv ? state.cv.analysis : null, state.cvIndex,
        (state.cv && state.cv.meta && state.cv.meta.unit) || 'A', state.cvPeaks);
    }
    return;
  }
  if (state.mode === 'bode') {
    renderBode();
    return;
  }
  if (state.mode === 'pol') {
    renderSide();
    if (polarChart) polarChart.setData(polarDisplay(state.polar));
    return;
  }
  recompute();
  renderCircuitView();
  renderSide();
  renderIssues();
  renderLegend();
  chart.setData(state.sim, state.overlay ? state.overlay.points : null, state.identifyDropped);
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
      pushHistory();
      state.overlay = null;
      clearIdentifyMarks();
      commit();
    });
    item.appendChild(rm);
    lg.appendChild(item);
  }
  if (state.overlay && state.identifyDropped.length) {
    const item = el('div', 'item');
    item.appendChild(el('span', 'swatch drop'));
    item.appendChild(el('span', null, '剔除 ' + state.identifyDropped.length + ' 点'));
    const back = el('button', null, '恢复');
    back.title = '把这些点加回拟合，重新识别';
    back.addEventListener('click', () => restoreDropped(state.identifyDroppedIdx.slice()));
    item.appendChild(back);
    lg.appendChild(item);
  }
}

function renderSide() {
  if (state.mode === 'bode' || state.mode === 'cv') return;
  if (state.mode === 'pol') {
    renderPolarSide();
    return;
  }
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
  const nameKey = 'name:' + node.id;
  nameInput.type = 'text';
  nameInput.value = node.name;
  nameInput.spellcheck = false;
  nameInput.addEventListener('focus', () => beginEdit(nameKey));
  nameInput.addEventListener('input', () => {
    noteEdit(nameKey);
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
    pushHistory();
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
    const pKey = 'param:' + node.id + ':' + d.key;
    inp.type = 'text';
    inp.spellcheck = false;
    inp.value = numText(node.params[d.key]);
    inp.addEventListener('focus', () => beginEdit(pKey));
    inp.addEventListener('input', () => {
      noteEdit(pKey);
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
      pushHistory();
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
    pushHistory();
    removeNode(state.circuit, node.id);
    state.selectedId = null;
    commit();
  });
  body.appendChild(del);
}

function renderCvSide() {
  const body = $('side-body');
  body.textContent = '';
  body.appendChild(el('h3', null, '循环伏安 · CV'));

  const cv = state.cv;
  if (!cv) {
    body.appendChild(el('p', 'side-hint',
      '还没有载入 CV 数据。点顶栏「导入实测数据」，选 CorrWare 的 .cor 文件（Cyclic Voltammogram）。'));
    body.appendChild(el('p', 'side-hint', '判据：文件里写了 Voltammogram，或者 E 扫过 0.5 V 以上且多次换向。'));
    return;
  }

  const a = cv.analysis;
  const meta = cv.meta || {};
  if (!a || !a.ok) {
    body.appendChild(el('p', 'side-hint', '这条数据拆不出循环：' + ((a && a.error) || '未知原因')));
    return;
  }

  const sc = pickScale(Math.max(Math.abs(a.iMin), Math.abs(a.iMax)));
  const unit = sc.prefix + (meta.unit || 'A');

  const grid = el('div', 'pol-stats');
  const add = (k, v) => {
    grid.appendChild(el('div', 'k', k));
    grid.appendChild(el('div', 'v', v));
  };
  add('文件', cv.name);
  add('点数', String(cv.rows.length));
  add('圈数', String(a.cycles.length));
  add('E 范围', a.eMin.toFixed(3) + ' ~ ' + a.eMax.toFixed(3) + ' V');
  if (meta.timeIsIndex) {
    // 只有 E、I 两列又没写扫速时，时间轴是按点序号折的，算出来的「扫速」没有意义
    add('扫速', '未知（文本没有时间列）');
  } else if (Number.isFinite(a.rate)) {
    add('扫速', (a.rate * 1000).toFixed(2) + ' mV/s');
  }
  add('电流单位', unit);
  body.appendChild(grid);

  const field = el('div', 'field');
  field.appendChild(el('label', null, '看哪一圈'));
  const pick = el('select');
  const allOpt = el('option', null, '全部（浅 → 深）');
  allOpt.value = '0';
  if (!state.cvIndex) allOpt.selected = true;
  pick.appendChild(allOpt);
  for (const s of a.stats) {
    const o = el('option', null, '第 ' + s.index + ' 圈');
    o.value = String(s.index);
    if (state.cvIndex === s.index) o.selected = true;
    pick.appendChild(o);
  }
  pick.addEventListener('change', () => {
    state.cvIndex = Number(pick.value) || 0;
    renderAll();
  });
  field.appendChild(pick);
  body.appendChild(field);

  const s = state.cvIndex ? (a.stats.find((x) => x.index === state.cvIndex) || a.stats[0]) : a.stats[0];
  const peaks = el('div', 'pol-stats');
  const add2 = (k, v) => {
    peaks.appendChild(el('div', 'k', k));
    peaks.appendChild(el('div', 'v', v));
  };
  add2('起扫电流', fmtScaled(s.iStart, sc.k) + ' ' + unit);
  add2('氧化峰', fmtScaled(s.iPa, sc.k) + ' ' + unit + ' @ ' + s.ePa.toFixed(3) + ' V');
  add2(s.eTop.toFixed(2) + ' V 处', fmtScaled(s.iTop, sc.k) + ' ' + unit);
  add2('还原峰', fmtScaled(s.iPc, sc.k) + ' ' + unit + ' @ ' + s.ePc.toFixed(3) + ' V');
  if (Number.isFinite(s.iPa) && Number.isFinite(s.iPc) && Math.abs(s.ePa - s.ePc) > 0) {
    add2('峰位差 ΔEp', Math.abs(s.ePa - s.ePc).toFixed(3) + ' V');
  }
  body.appendChild(peaks);

  if (a.stats.length > 1) {
    const first = a.stats[0];
    const last = a.stats[a.stats.length - 1];
    const rel = first.iPa !== 0 ? ((last.iPa / first.iPa - 1) * 100) : NaN;
    body.appendChild(el('p', 'id-note',
      '第 1 圈峰值 ' + fmtScaled(first.iPa, sc.k) + '，第 ' + last.index + ' 圈 '
      + fmtScaled(last.iPa, sc.k) + ' ' + unit
      + (Number.isFinite(rel) ? '（' + (rel >= 0 ? '+' : '') + rel.toFixed(1) + '%）' : '')
      + '。峰位随圈数移动说明电极在变。'));
  }

  const rm = el('button', 'btn', '移除 CV 数据');
  rm.style.width = '100%';
  rm.style.marginTop = '10px';
  rm.addEventListener('click', () => {
    pushHistory();
    state.cv = null;
    state.cvIndex = 0;
    setMode('imp');
    commit();
  });
  body.appendChild(rm);
}

function fmtDur(t) {
  if (!Number.isFinite(t)) return '—';
  const a = Math.abs(t);
  if (a >= 3600) return (t / 3600).toFixed(2) + ' h';
  if (a >= 60) return (t / 60).toFixed(1) + ' min';
  return (a >= 10 ? t.toFixed(0) : t.toFixed(1)) + ' s';
}

function polarDisplay(pol) {
  if (!pol) return null;
  const meta = pol.meta || {};
  const sc = polarUnitScale(meta, pol.unit);
  const rows = sc.factor === 1
    ? (pol.rows || [])
    : (pol.rows || []).map((r) => Object.assign({}, r, { i: r.i * sc.factor }));
  let analysis = pol.analysis;
  if (analysis && analysis.ok && sc.factor !== 1) {
    analysis = Object.assign({}, analysis, {
      i0: analysis.i0 * sc.factor,
      iss: analysis.iss * sc.factor,
      i0Candidates: Array.isArray(analysis.i0Candidates)
        ? analysis.i0Candidates.map((c) => Object.assign({}, c, { i: c.i * sc.factor }))
        : analysis.i0Candidates,
    });
  }
  return { name: pol.name, rows, meta: Object.assign({}, meta, { unit: sc.unit }), analysis };
}
function renderPolarSide() {
  const body = $('side-body');
  body.textContent = '';
  body.appendChild(el('h3', null, '极化 · I–t'));

  const pol = state.polar;
  if (!pol) {
    const unitBtn = $('btn-pol-unit');
    if (unitBtn) {
      unitBtn.textContent = 'A';
      unitBtn.disabled = true;
      unitBtn.title = '导入极化数据后可切换 A / A/cm²';
    }
    body.appendChild(el('p', 'side-hint',
      '还没有载入极化数据。点顶栏「导入实测数据」，选 CorrWare 的 .cor 文件（恒电位极化、LSV 都能读）。'));
    body.appendChild(el('p', 'side-hint',
      '读进来会画 I–t，自动标出起始电流 I₀ 和末段稳态电流 Iss。'));
    return;
  }

  const disp = polarDisplay(pol);
  const unitBtn = $('btn-pol-unit');
  if (unitBtn) {
    const sc = polarUnitScale(pol.meta || {}, pol.unit);
    unitBtn.textContent = disp.meta.unit;
    unitBtn.disabled = !sc.canConvert;
    unitBtn.title = sc.canConvert
      ? '按文件 Surface Area 在 A 与 A/cm² 之间切换'
      : '文件没有可用的 Surface Area，保持原单位';
  }
  const rows = disp.rows;
  const meta = disp.meta;
  const a = disp.analysis || { ok: false, error: '没有分析结果' };
  let maxAbs = 0;
  for (const r of rows) {
    const v = Math.abs(r.i);
    if (v > maxAbs) maxAbs = v;
  }
  const sc = pickScale(maxAbs);
  const unit = sc.prefix + (meta.unit || 'A');

  const grid = el('div', 'pol-stats');
  const add = (k, v) => {
    grid.appendChild(el('div', 'k', k));
    grid.appendChild(el('div', 'v', v));
  };
  add('文件', pol.name);
  add('点数 / 时长', rows.length + ' / ' + fmtDur(a.ok ? a.dur : 0));
  if (Number.isFinite(meta.potential)) add('电位', (meta.potential * 1000).toFixed(0) + ' mV');
  if (Number.isFinite(meta.area) && meta.area > 0) add('面积', fmtNum(meta.area) + ' cm²');
  add('电流单位', unit);
  if (a.ok) {
    add('I₀', fmtScaled(a.i0, sc.k) + ' ' + unit);
    add('Iss', fmtScaled(a.iss, sc.k) + ' ' + unit);
    add('Iss / I₀', (a.ratio * 100).toFixed(1) + '%');
    add('末段漂移', (a.drift * 100).toFixed(2) + '%');
    add('末段线性变化', (a.tailTrend * 100).toFixed(2) + '%');
    add('末段平缓', a.tailFlat ? '✔ 已趋平' : '✘ 仍在变');
    add('稳态', a.steady ? '✔ 已稳定' : '✘ 还在变');
    if (a.t90 !== null) add('进入 ±10% 带', fmtDur(a.t90));
  }
  body.appendChild(grid);

  if (a.ok && Array.isArray(a.i0Candidates) && a.i0Candidates.length > 1) {
    const field = el('div', 'field');
    field.appendChild(el('label', null, 'I₀ 取点'));
    const pick = el('select');
    for (const c of a.i0Candidates) {
      const opt = el('option', null,
        '第 ' + (c.index + 1) + ' 点 · t=' + fmtDur(c.t - a.t0) + ' · I=' + fmtScaled(c.i, sc.k) + ' ' + unit);
      opt.value = String(c.index);
      if (c.index === a.i0Index) opt.selected = true;
      pick.appendChild(opt);
    }
    pick.addEventListener('change', () => {
      const idx = Number(pick.value) || 0;
      state.polar = Object.assign({}, state.polar, {
        analysis: analyzePolarization(state.polar.rows, { i0Index: idx }),
      });
      renderAll();
    });
    field.appendChild(pick);
    body.appendChild(field);
  }

  if (!a.ok) {
    body.appendChild(el('p', 'side-hint', '这条曲线算不出稳态：' + a.error));
  } else if (a.steady) {
    body.appendChild(el('p', 'id-note',
      '电流在 ' + fmtDur(a.dur) + ' 内从 I₀ 衰减到 Iss，末段 10% 前后窗变化 '
      + (Math.abs(a.drift) * 100).toFixed(2) + '%，窗内线性变化 '
      + (Math.abs(a.tailTrend) * 100).toFixed(2) + '%，可以按稳态读。Iss/I₀ = '
      + (a.ratio * 100).toFixed(1) + '%。'));
    body.appendChild(el('p', 'side-hint',
      '迁移数还要配合极化前后的 EIS：R₀ 和 R_ss 从 .z 拟合出来才能算 t₊，这里只给电流本身。'));
  } else {
    body.appendChild(el('p', 'id-note',
      '末段 10% 前后窗变化 ' + (Math.abs(a.drift) * 100).toFixed(2) + '%，窗内线性变化 '
      + (Math.abs(a.tailTrend) * 100).toFixed(2) + '%，看起来还没到稳态，'
      + 'Iss 只能当参考；把极化时间拉长再看。'));
  }

  if (meta.technique && !/potentiostatic/i.test(meta.technique)) {
    body.appendChild(el('p', 'side-hint',
      '文件记录的曲线类型是「' + meta.technique + '」，不是恒电位保持；'
      + '如果是电位扫描，横轴时间并不等于电位，要另做 E–I 视图。'));
  }

  const rm = el('button', 'btn', '移除极化数据');
  rm.style.width = '100%';
  rm.style.marginTop = '10px';
  rm.addEventListener('click', () => {
    pushHistory();
    state.polar = null;
    setMode('imp');
    commit();
  });
  body.appendChild(rm);
}

function renderBode() {
  recompute();
  const meas = (state.overlay && state.overlay.points) || [];
  let mz = [];
  if (meas.length && !state.issues.errors.length) {
    mz = evaluate(state.circuit, meas.map((p) => p.f));
  }
  if (bodeChart) bodeChart.setData(state.sim, meas, mz);
}

function activeChart() {
  if (state.mode === 'pol') return polarChart;
  if (state.mode === 'bode') return bodeChart;
  if (state.mode === 'cv') return cvChart;
  return chart;
}

function setMode(next) {
  const mode = next === 'pol' || next === 'bode' || next === 'cv' ? next : 'imp';
  state.mode = mode;
  const layout = $('layout');
  if (layout && layout.classList) {
    layout.classList.toggle('mode-pol', mode === 'pol');
    layout.classList.toggle('mode-bode', mode === 'bode');
    layout.classList.toggle('mode-cv', mode === 'cv');
  }
  $('tab-imp').classList.toggle('active', mode === 'imp');
  $('tab-pol').classList.toggle('active', mode === 'pol');
  $('tab-bode').classList.toggle('active', mode === 'bode');
  $('tab-cv').classList.toggle('active', mode === 'cv');
  $('btn-cv-peaks').classList.toggle('active', !!state.cvPeaks);
  const idBtn = $('btn-identify');
  idBtn.disabled = mode !== 'imp';
  idBtn.title = mode === 'imp' ? '' : '识别电路需要阻抗谱';
  const fitBtn = $('btn-fit-current');
  if (fitBtn) {
    fitBtn.disabled = mode !== 'imp';
    fitBtn.title = mode === 'imp' ? '' : '拟合当前电路需要阻抗谱视图';
  }
  const exportBtn = $('btn-export-fit');
  if (exportBtn) {
    exportBtn.disabled = mode !== 'imp';
    exportBtn.title = mode === 'imp'
      ? '当前电路在实测频率上的拟合曲线、残差和参数，导出为制表符 TXT'
      : '拟合导出需要 Nyquist 阻抗谱';
  }
  const hint = $('chart-hint');
  if (hint) {
    hint.textContent = mode === 'pol'
      ? '悬停读数 · 末 10% 的均值记为 Iss'
      : mode === 'cv'
        ? '悬停读数 · 回线按圈数由浅到深'
        : mode === 'bode'
          ? '悬停读数 · 残差 = (模型 − 实测)/|实测|'
          : '拖动框选放大 · 滚轮缩放 · 中键拖动平移 · 双击复位';
  }
  identifyView.close();
  fitView.close();
  renderAll();
}

function loadCorData(name, text) {
  // CHI 文本导出只有 E、I 两列，没有时间列，由 chi-text.js 按扫速补出 t
  const r = isChiText(text) ? parseChiText(text) : parseCorrWare(text);
  if (!r.ok) {
    notice('读不出来：' + r.error);
    return false;
  }
  // CV 的 E 会在两个顶点之间来回扫，恒电位极化的 E 基本不动，靠这个分流
  if (looksLikeCv(r)) {
    const analysis = analyzeCyclicVoltammetry(r.rows);
    if (!analysis.ok) {
      notice('这条曲线拆不出循环：' + analysis.error);
      return false;
    }
    pushHistory();
    clearIdentifyMarks();
    state.cv = { name: name, rows: r.rows, meta: r.meta, analysis: analysis };
    state.cvIndex = 0;
    state.polar = null;
    setMode('cv');
    commit();
    return true;
  }
  const analysis = analyzePolarization(r.rows);
  pushHistory();
  clearIdentifyMarks();
  state.polar = { name: name, rows: r.rows, meta: r.meta, analysis: analysis, unit: r.meta.unit };
  state.cv = null;
  state.cvIndex = 0;
  state.cvPeaks = false;
  setMode('pol');
  commit();
  if (!analysis.ok) notice('极化数据读到了，但算不出稳态：' + analysis.error, { kind: 'warn' });
  return true;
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
  if (sweepPointCount({ fHigh: hi, fLow: lo, perDecade: ppd }) > MAX_SWEEP_POINTS) {
    $('issues').textContent = '';
    $('issues').appendChild(el('div', 'err',
      `✖ 扫频点太多（上限 ${MAX_SWEEP_POINTS}）：请减小频率范围或每 decade 点数`));
    return;
  }
  if (hi === state.sweep.fHigh && lo === state.sweep.fLow && ppd === state.sweep.perDecade) return;
  noteEdit('sweep');
  state.sweep = { fHigh: hi, fLow: lo, perDecade: ppd };
  redrawOnly();
  scheduleSave();
}

/* ── 反推电路：候选库拟合 → 排名 → 点一行装到画布 ── */

let identifyBusy = false;
let fitBusy = false;

const identifyView = createIdentifyView({
  isBusy: () => identifyBusy,
  onApply(row) {
    pushHistory();
    const tree = buildEcm(row.id);
    setValues(tree, row.values);
    state.circuit = toCanvasTree(tree);
    state.selectedId = null;
    identifyView.close();
    commit();
  },
  onRestore(idxs) { restoreDropped(idxs); },
});

const fitView = createFitView({
  isBusy: () => fitBusy,
  onFit(constraints) { return runCurrentFit(constraints); },
});

// 恢复被剔除的点：记下下标，下一次识别时强制保留；面板和图上的标记一起清掉
function restoreDropped(idxs) {
  if (!idxs || !idxs.length) return;
  pushHistory();
  for (const i of idxs) if (state.identifyKeep.indexOf(i) < 0) state.identifyKeep.push(i);
  state.identifyDropped = [];
  state.identifyDroppedIdx = [];
  if (identifyBusy) return;
  runIdentify();
}

async function runIdentify() {
  if (identifyBusy) return;
  const pts = ((state.overlay && state.overlay.points) || []).filter(
    (p) => Number.isFinite(p.f) && Number.isFinite(p.zr) && Number.isFinite(p.zi),
  );
  if (pts.length < 5) {
    notice('识别需要一份带频率列的实测数据，先用“导入实测数据”载入。', { kind: 'warn' });
    return;
  }

  fitView.close();
  identifyView.open();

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
        keep: state.identifyKeep.slice(),
        onProgress(done, total, row) { identifyView.progress(done, total, row); },
      },
    );
  } catch (err) {
    identifyView.fail(err.message);
    identifyBusy = false;
    btn.disabled = false;
    btn.textContent = '识别电路';
    return;
  }

  identifyBusy = false;
  btn.disabled = false;
  btn.textContent = '识别电路';

  const dropIdx = Array.isArray(res.droppedIdx) ? res.droppedIdx.slice() : [];
  state.identifyDroppedIdx = dropIdx;
  state.identifyDropped = dropIdx.map((i) => pts[i]).filter(Boolean);

  identifyView.finish({
    res, pts, dropIdx, pointCount: pts.length, seconds: (Date.now() - t0) / 1000,
  });
  // 图上同步标出被剔除的点，图例里也给一键恢复
  redrawOnly();
}

function measurementPoints() {
  const all = ((state.overlay && state.overlay.points) || []).filter(
    (p) => Number.isFinite(p.f) && Number.isFinite(p.zr) && Number.isFinite(p.zi),
  );
  const dropped = new Set(state.identifyDropped || []);
  return { all, used: all.filter((p) => !dropped.has(p)) };
}

function openCurrentFit() {
  const { all, used } = measurementPoints();
  if (used.length < 2) {
    notice('拟合当前电路需要至少 2 个带频率的实测点，先导入实测数据。', { kind: 'warn' });
    return;
  }
  const issues = validate(state.circuit);
  if (issues.errors.length) {
    notice('电路有错误，不能拟合：' + issues.errors[0], { kind: 'warn' });
    return;
  }
  identifyView.close();
  const rsMax = Math.max(Math.min(...used.map((p) => p.zr)), 1e-9);
  fitView.open(state.circuit, { count: used.length, dropped: all.length - used.length, rsMax });
}

function runCurrentFit({ values, fixed, limits }) {
  const { used } = measurementPoints();
  if (used.length < 2) throw new Error('需要至少 2 个有效实测点');
  const issues = validate(state.circuit);
  if (issues.errors.length) throw new Error(issues.errors[0]);
  const freqs = used.map((p) => p.f);
  const data = used.map((p) => ({ zr: p.zr, zi: p.zi }));
  const reMin = Math.max(Math.min(...used.map((p) => p.zr)), 1e-9);
  const tree = cloneTree(state.circuit);
  fitBusy = true;
  let res;
  try {
    res = fitModel(tree, freqs, data, {
      values, fixed, limits, cov: true,
      bound: { Rs: { max: reMin } },
    });
  } finally {
    fitBusy = false;
  }
  if (!res.ok) return res;
  pushHistory();
  state.circuit = tree;
  commit();
  return res;
}

function exportFitText() {
  const pts = ((state.overlay && state.overlay.points) || []).filter(
    (p) => Number.isFinite(p.f) && Number.isFinite(p.zr) && Number.isFinite(p.zi),
  );
  if (pts.length < 2) {
    notice('没有可导出的拟合数据：先导入带频率列的实测数据。', { kind: 'warn' });
    return;
  }
  if (state.mode !== 'imp') {
    notice('拟合导出只支持 Nyquist 阻抗谱视图，请切回 Nyquist。', { kind: 'warn' });
    return;
  }
  const issues = validate(state.circuit);
  if (issues.errors.length) {
    notice('电路有错误，无法导出拟合数据：' + issues.errors[0], { kind: 'warn' });
    return;
  }
  const src = (state.overlay && state.overlay.name) || 'fit';
  const base = src.replace(/\.[^.]+$/, '') || 'fit';
  const filename = base + '-fit.txt';
  const text = buildFitText({
    circuit: state.circuit,
    points: pts,
    dropped: state.identifyDropped,
    name: state.overlay && state.overlay.name,
  });
  downloadText(text, filename, 'text/plain;charset=utf-8');
  notice('已导出拟合数据：' + filename);
}

function bind() {
  $('btn-add').addEventListener('click', () => {
    fitView.close();
    pushHistory();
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
  $('btn-fit-current').addEventListener('click', openCurrentFit);
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('tab-imp').addEventListener('click', () => { if (state.mode !== 'imp') setMode('imp'); });
  $('tab-pol').addEventListener('click', () => { if (state.mode !== 'pol') setMode('pol'); });
  $('tab-bode').addEventListener('click', () => { if (state.mode !== 'bode') setMode('bode'); });
  $('tab-cv').addEventListener('click', () => { if (state.mode !== 'cv') setMode('cv'); });
  $('btn-cv-peaks').addEventListener('click', () => {
    state.cvPeaks = !state.cvPeaks;
    $('btn-cv-peaks').classList.toggle('active', state.cvPeaks);
    renderAll();
  });
  $('btn-pol-log').addEventListener('click', () => {
    const on = !polarChart.getLog();
    polarChart.setLog(on);
    $('btn-pol-log').classList.toggle('active', on);
  });
  $('btn-pol-unit').addEventListener('click', () => {
    const pol = state.polar;
    if (!pol) return;
    const sc = polarUnitScale(pol.meta || {}, pol.unit);
    if (!sc.canConvert) return;
    const next = sc.unit === 'A' ? 'A/cm²' : 'A';
    state.polar = Object.assign({}, pol, { unit: next });
    renderAll();
  });
  $('btn-save').addEventListener('click', () => downloadJSON(state, 'faradsight.json'));
  $('btn-export-fit').addEventListener('click', exportFitText);
  $('btn-open').addEventListener('click', () => $('file-json').click());
  $('btn-reset').addEventListener('click', () => {
    if (!window.confirm('重置为默认模板？当前电路和实测数据会丢失。')) return;
    pushHistory();
    clearIdentifyMarks();
    clearLocal();
    state.circuit = defaultCircuit();
    state.sweep = Object.assign({}, DEFAULT_SWEEP);
    state.overlay = null;
    state.polar = null;
    state.cv = null;
    state.cvIndex = 0;
    state.cvPeaks = false;
    state.selectedId = null;
    setMode('imp');
    syncSweepInputs();
    commit();
  });

  $('file-data').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    fitView.close();
    try {
      const text = await readTextFile(f);
      if (/\.cor$/i.test(f.name) || isCorrWare(text) || isChiText(text)) {
        loadCorData(f.name, text);
      } else {
        const r = parseImpedanceText(text);
        if (!r.ok) {
          notice('读不出来：' + r.error);
        } else {
          pushHistory();
          clearIdentifyMarks();
          state.overlay = { name: f.name, points: r.points, note: r.note || '' };
          state.polar = null;
          state.cv = null;
          state.cvIndex = 0;
          state.cvPeaks = false;
          // 扫频范围跟着数据走，否则高频段（比如 2 MHz）根本没被画出来
          const withF = r.points.map((p) => p.f).filter((v) => Number.isFinite(v) && v > 0);
          if (withF.length) {
            state.sweep = {
              ...state.sweep,
              fHigh: Math.max.apply(null, withF),
              fLow: Math.min.apply(null, withF),
            };
            syncSweepInputs();
          }
          if (state.mode !== 'imp') setMode('imp');
          commit();
        }
      }
    } catch (err) {
      notice('读取失败：' + err.message);
    }
    ev.target.value = '';
  });

  $('file-json').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    fitView.close();
    try {
      const obj = JSON.parse(await readTextFile(f));
      const st = deserialize(obj);
      pushHistory();
      clearIdentifyMarks();
      state.circuit = st.circuit;
      state.sweep = st.sweep;
      state.overlay = st.overlay;
      state.polar = null;
      state.cv = null;
      state.cvIndex = 0;
      state.cvPeaks = false;
      state.selectedId = null;
      syncSweepInputs();
      commit();
    } catch (err) {
      notice('打开失败：' + err.message);
    }
    ev.target.value = '';
  });

  let sweepTimer = 0;
  for (const id of ['fHigh', 'fLow', 'ppd']) {
    $(id).addEventListener('focus', () => beginEdit('sweep'));
    $(id).addEventListener('input', () => {
      clearTimeout(sweepTimer);
      sweepTimer = setTimeout(applySweep, 350);
    });
    $(id).addEventListener('change', () => {
      clearTimeout(sweepTimer);
      applySweep();
    });
  }

  window.addEventListener('resize', () => {
    const c = activeChart();
    if (c) c.redraw();
  });
  window.addEventListener('pagehide', () => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    saveLocal(state);
  });

  // 输入框里的 Ctrl+Z 留给浏览器自己的文本撤销；焦点在画布/页面上时才走全局历史
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const t = e.target;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 'z') {
      if (e.preventDefault) e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    } else if (k === 'y') {
      if (e.preventDefault) e.preventDefault();
      redo();
    }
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
    isActive: () => state.mode === 'imp',
    onZoomChange(zoomed) {
      $('btn-zoom-reset').classList.toggle('active', zoomed);
    },
  });
  polarChart = createPolarChart($('chart'), $('tip'), {
    isActive: () => state.mode === 'pol',
  });
  bodeChart = createBodeChart($('chart'), $('tip'), {
    isActive: () => state.mode === 'bode',
  });
  cvChart = createCvChart($('chart'), $('tip'), {
    isActive: () => state.mode === 'cv',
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
  refreshHistoryButtons();
  requestAnimationFrame(() => {
    chart.redraw();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => {
        const c = activeChart();
        if (c) c.redraw();
      });
      ro.observe($('chart').parentElement);
    }
  });
}

// 测试钩子：无浏览器环境下断言内部状态
export function __getState() {
  return state;
}

boot();
