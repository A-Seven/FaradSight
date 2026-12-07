// 识别结果面板的 DOM 构建。不 import app.js：套用候选、恢复剔除点都由调用方注入。
import { $, el } from './dom.js';

const pctText = (v) => (Number.isFinite(v) ? (v * 100).toFixed(v * 100 < 1 ? 2 : 1) + '%' : '—');

export function createIdentifyView({ onApply, onRestore, isBusy = () => false }) {
  let status = null;
  let list = null;

  function close() {
    const p = $('identify-panel');
    if (!p) return;
    p.hidden = true;
    p.textContent = '';
    status = null;
    list = null;
  }

  // 一行 = 一个模板。点一下就把这个模板和它拟合出的参数装到画布上。
  function row(r, best) {
    const cls = 'id-row' + (best ? ' best' : '') + (r.ok ? '' : ' bad');
    const b = el('button', cls);
    b.appendChild(el('span', 'id-name', r.label + ' · ' + r.name));
    b.appendChild(el('span', 'id-rms', pctText(r.rms) + ' · ' + r.k + ' 参数'));
    b.appendChild(el('span', 'id-circ', r.circuit));
    // 没收敛的模板参数是空的，套上去只会画出空电路，直接禁掉
    if (!r.ok) {
      b.disabled = true;
      b.title = r.label + ' 没有收敛，不能套用';
      return b;
    }
    b.title = '点击：把 ' + r.label + ' 和拟合出的参数装到画布';
    b.addEventListener('click', () => {
      if (isBusy()) return;
      onApply(r);
    });
    return b;
  }

  // 打开面板并搭好标题、状态行、结果列表；进度行由 progress 追加
  function open() {
    const p = $('identify-panel');
    p.hidden = false;
    p.textContent = '';

    const head = el('div', 'id-head');
    head.appendChild(el('h3', null, '候选电路'));
    const closeBtn = el('button', 'btn small', '关闭');
    closeBtn.addEventListener('click', close);
    head.appendChild(closeBtn);
    p.appendChild(head);

    status = el('p', 'id-status', '正在拟合…');
    p.appendChild(status);
    list = el('div', 'id-list');
    p.appendChild(list);
  }

  function progress(done, total, r) {
    if (!status || !list) return;
    status.textContent = '正在拟合 ' + done + '/' + total
      + (r ? '：' + r.label + ' ' + pctText(r.rms) : '');
    if (r) list.appendChild(row(r, false));
  }

  function fail(message) {
    if (status) status.textContent = '识别失败：' + message;
  }

  // 最终结果：结论放列表上面，未收敛模板排最后，剔除点单独一块
  function finish({ res, pts, dropIdx, pointCount, seconds }) {
    const p = $('identify-panel');
    if (!status || !list) return;
    const dropped = res.dropped && res.dropped.length
      ? '（剔除 ' + res.dropped.length + ' 个离群点）' : '';
    status.textContent = pointCount + ' 个点' + dropped + ' × ' + res.total + ' 个模板，'
      + seconds.toFixed(1) + ' 秒';
    list.textContent = '';
    for (const r of res.ranked) list.appendChild(row(r, Boolean(res.best) && r.id === res.best.id));
    for (const r of res.rejected) if (!r.ok) list.appendChild(row(r, false));
    p.insertBefore(el('p', 'id-note', res.note), list);
    if (dropIdx.length) {
      const box = el('div', 'id-drops');
      box.appendChild(el('div', 'id-drops-title',
        '识别时剔除的 ' + dropIdx.length + ' 个点（不参与拟合）'));
      for (const i of dropIdx) {
        const pt = pts[i];
        if (!pt) continue;
        const line = el('div', 'id-drop');
        line.appendChild(el('span', null,
          pt.f.toPrecision(4) + ' Hz ｜ Z′ ' + pt.zr.toPrecision(3) + ' ｜ −Z″ ' + (-pt.zi).toPrecision(3)));
        const back = el('button', 'btn small', '恢复');
        back.title = '把这个点加回拟合，重新识别';
        back.addEventListener('click', () => onRestore([i]));
        line.appendChild(back);
        box.appendChild(line);
      }
      p.insertBefore(box, list);
    }
  }

  return { open, close, progress, fail, finish };
}
