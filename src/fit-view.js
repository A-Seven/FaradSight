// 当前电路拟合面板：参数初值/固定/上下限 + 拟合结果（误差、相关、标记）。
import { $, el } from './dom.js';
import { paramsOf } from './fit.js';
import { fmtNum } from './elements.js';

const pctText = (v) => (Number.isFinite(v) ? (v * 100).toFixed(v * 100 < 1 ? 2 : 1) + '%' : '—');
const numText = (v) => (Number.isFinite(v) ? String(+v.toPrecision(12)) : '');

function textInput(value = '', placeholder = '') {
  const i = el('input');
  i.type = 'text';
  i.spellcheck = false;
  i.value = value;
  if (placeholder) i.placeholder = placeholder;
  return i;
}

export function createFitView({ onFit, isBusy = () => false }) {
  let rows = [];
  let resultBox = null;
  let startBtn = null;
  let busy = false;
  let rsMax = NaN;

  function close() {
    const p = $('fit-panel');
    if (!p) return;
    p.hidden = true;
    p.textContent = '';
    rows = [];
    resultBox = null;
    startBtn = null;
    rsMax = NaN;
  }

  function open(tree, info = {}) {
    const p = $('fit-panel');
    if (!p) return;
    p.hidden = false;
    p.textContent = '';
    rows = [];
    resultBox = null;
    startBtn = null;
    rsMax = Number.isFinite(info.rsMax) ? info.rsMax : NaN;

    const head = el('div', 'id-head');
    head.appendChild(el('h3', null, '拟合当前电路'));
    const closeBtn = el('button', 'btn small', '关闭');
    closeBtn.addEventListener('click', close);
    head.appendChild(closeBtn);
    p.appendChild(head);

    const hint = '参与拟合 ' + info.count + ' 个实测点'
      + (info.dropped ? '（另有 ' + info.dropped + ' 个识别离群点不参与）' : '')
      + '。勾选「固定」的参数不优化，初值同时作为固定值；Rs 自动限制在实测最小 Re 以内。';
    p.appendChild(el('p', 'fit-hint', hint));

    const gridHead = el('div', 'fit-grid head');
    for (const t of ['参数', '初值', '固定', '下限', '上限']) gridHead.appendChild(el('span', null, t));
    p.appendChild(gridHead);

    for (const s of paramsOf(tree)) {
      const row = el('div', 'fit-grid');
      const name = el('span', 'fit-pname', s.name + '.' + s.key);
      if (s.unit) name.title = s.unit;
      row.appendChild(name);
      const value = textInput(numText(s.node.params[s.key]));
      value.className = 'fit-val';
      row.appendChild(value);
      const cb = el('input');
      cb.type = 'checkbox';
      cb.className = 'fit-fixed';
      cb.title = '固定该参数';
      const cbWrap = el('label', 'fit-check');
      cbWrap.appendChild(cb);
      row.appendChild(cbWrap);
      const min = textInput('', s.min > 1e-12 ? numText(s.min) : '0');
      min.className = 'fit-min';
      row.appendChild(min);
      let maxPh = Number.isFinite(s.max) ? numText(s.max) : '∞';
      if (s.name === 'Rs' && Number.isFinite(rsMax)) maxPh = numText(rsMax);
      const max = textInput('', maxPh);
      max.className = 'fit-max';
      row.appendChild(max);
      p.appendChild(row);
      rows.push({ spec: s, value, fixed: cb, min, max });
    }

    const actions = el('div', 'fit-actions');
    startBtn = el('button', 'btn primary', '开始拟合');
    startBtn.addEventListener('click', submit);
    actions.appendChild(startBtn);
    p.appendChild(actions);

    resultBox = el('div', 'fit-result');
    p.appendChild(resultBox);
  }

  function readConstraints() {
    const values = [];
    const fixed = [];
    const limits = [];
    for (const row of rows) {
      const s = row.spec;
      const key = s.name + '.' + s.key;
      const v = Number(row.value.value.trim());
      if (!Number.isFinite(v)) return { ok: false, error: key + ' 的初值不是有效数字' };
      const minText = row.min.value.trim();
      const maxText = row.max.value.trim();
      let min, max;
      if (minText !== '') {
        min = Number(minText);
        if (!Number.isFinite(min)) return { ok: false, error: key + ' 的下限不是有效数字' };
      }
      if (maxText !== '') {
        max = Number(maxText);
        if (!Number.isFinite(max)) return { ok: false, error: key + ' 的上限不是有效数字' };
      }
      let lo = Math.max(s.min, min == null ? s.min : min);
      let hi = Math.min(s.max, max == null ? s.max : max);
      if (s.name === 'Rs' && Number.isFinite(rsMax)) hi = Math.min(hi, rsMax);
      if (!(hi > lo)) return { ok: false, error: key + ' 的下限必须小于上限' };
      if (v < lo || v > hi) return { ok: false, error: key + ' 的初值不在允许的上下限内' };
      values.push(v);
      fixed.push(row.fixed.checked ? 1 : 0);
      const lim = {};
      if (min != null) lim.min = min;
      if (max != null) lim.max = max;
      limits.push(lim);
    }
    return {
      ok: true, values, limits,
      fixed: fixed.map((flag, i) => (flag ? i : -1)).filter((i) => i >= 0),
    };
  }

  function fail(message) {
    if (!resultBox) return;
    resultBox.textContent = '';
    resultBox.appendChild(el('p', 'id-note', '拟合失败：' + message));
  }

  function finish(r) {
    if (!resultBox) return;
    resultBox.textContent = '';
    if (!r || !r.ok) {
      const reason = !r ? '没有返回结果'
        : r.reason === 'underdetermined' ? '点数少于参数个数'
          : r.reason === 'bad-bounds' ? '参数上下限设置不合法'
            : (r.reason || '未收敛');
      fail(reason);
      return;
    }
    resultBox.appendChild(el('p', 'id-status fit-status',
      '拟合完成 · 归一化残差 ' + pctText(r.rms) + ' · ' + r.n + ' 点 · ' + r.k + ' 参数'));
    if (Array.isArray(r.values)) {
      rows.forEach((row, i) => {
        if (Number.isFinite(r.values[i])) row.value.value = numText(r.values[i]);
      });
    }
    const deg = new Set(r.degenerate || []);
    const bound = new Set(r.atBound || []);
    const gridHead = el('div', 'fit-res-grid head');
    for (const t of ['参数', '拟合值', '±1σ', '95% CI', '标记']) gridHead.appendChild(el('span', 'h', t));
    resultBox.appendChild(gridHead);
    rows.forEach((row, i) => {
      const s = row.spec;
      const isFixed = row.fixed.checked;
      const se = r.stderr ? r.stderr[i] : NaN;
      const out = el('div', 'fit-res-grid');
      out.appendChild(el('span', 'fit-pname', s.name + '.' + s.key));
      out.appendChild(el('span', 'num', fmtNum(r.values[i])));
      out.appendChild(el('span', 'num', isFixed ? '—' : (Number.isFinite(se) ? '±' + fmtNum(se) : '—')));
      out.appendChild(el('span', 'num', isFixed ? '—' : (Number.isFinite(se) ? '±' + fmtNum(1.96 * se) : '—')));
      const flags = [];
      if (isFixed) flags.push('固定');
      if (deg.has(s.name)) flags.push('退化');
      if (bound.has(s.name + '.' + s.key)) flags.push('贴边界');
      if (!isFixed && !Number.isFinite(se)) flags.push('误差不可估');
      out.appendChild(el('span', flags.length ? 'fit-flag' : '', flags.join('、') || '—'));
      resultBox.appendChild(out);
    });
    const pairs = [];
    let freeCount = 0;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].fixed.checked) continue;
      freeCount++;
      for (let j = i + 1; j < rows.length; j++) {
        if (rows[j].fixed.checked) continue;
        const rho = r.corr && r.corr[i] ? r.corr[i][j] : NaN;
        if (Number.isFinite(rho) && Math.abs(rho) >= 0.7) {
          pairs.push({ i, j, rho });
        }
      }
    }
    pairs.sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
    let corrText;
    if (freeCount < 2) corrText = '自由参数不足两个，无法评估相关性。';
    else if (pairs.length) {
      corrText = '强相关（|ρ|≥0.7）：' + pairs.slice(0, 8).map((p) =>
        rows[p.i].spec.name + '.' + rows[p.i].spec.key + ' ↔ '
        + rows[p.j].spec.name + '.' + rows[p.j].spec.key + ' ρ=' + p.rho.toFixed(2)).join('；');
    } else corrText = '参数间没有 |ρ|≥0.7 的强相关。';
    resultBox.appendChild(el('p', 'fit-corr', corrText));
  }

  async function submit() {
    if (busy || isBusy()) return;
    const c = readConstraints();
    if (!c.ok) { fail(c.error); return; }
    busy = true;
    if (startBtn) { startBtn.disabled = true; startBtn.textContent = '拟合中…'; }
    try {
      const r = await onFit(c);
      finish(r);
    } catch (err) {
      fail(err && err.message ? err.message : String(err));
    }
    busy = false;
    if (startBtn) { startBtn.disabled = false; startBtn.textContent = '开始拟合'; }
  }

  return { open, close, finish, fail };
}
