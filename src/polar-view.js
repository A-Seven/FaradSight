// 极化曲线（I–t）的轻量 Canvas 绘图。跟 Nyquist 图同一块画布、同一个提示层，
// 但只做一屏到底：不做框选/滚轮缩放，数值靠悬停读。
import { pickScale, fmtScaled } from './cor.js';
import { clampTip } from './dom.js';

function niceTicks(min, max, count) {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  let step = mag;
  if (n > 5) step = 10 * mag;
  else if (n > 2) step = 5 * mag;
  else if (n > 1) step = 2 * mag;
  const start = Math.ceil(min / step) * step;
  const out = [];
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(12));
  return out;
}

function fmtTick(v, step) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    return (v / Math.pow(10, e)).toFixed(1) + 'e' + e;
  }
  const dec = Math.max(0, -Math.floor(Math.log10(Math.abs(step) || 1)));
  return String(+v.toFixed(Math.min(dec, 6)));
}

function fmtTime(t) {
  if (!Number.isFinite(t)) return '—';
  if (Math.abs(t) >= 100) return String(Math.round(t));
  if (Math.abs(t) >= 10) return t.toFixed(1);
  return t.toFixed(2);
}

export function createPolarChart(canvas, tip, opts) {
  const o = opts || {};
  const ctx = canvas.getContext('2d');
  const isActive = o.isActive || (function () { return true; });
  const M = { l: 68, r: 24, t: 24, b: 46 };
  let data = null;
  let logY = false;
  let geo = { w: 0, h: 0, W: 1, H: 1 };
  let plot = null;

  function rowsOf() {
    return data && Array.isArray(data.rows) ? data.rows : [];
  }

  function placeholder() {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('导入 .cor 极化数据后显示', M.l + geo.W / 2, M.t + geo.H / 2);
  }

  function draw() {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, rect.width);
    const cssH = Math.max(220, rect.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    geo = { w: cssW, h: cssH, W: Math.max(40, cssW - M.l - M.r), H: Math.max(40, cssH - M.t - M.b) };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);

    const rows = rowsOf();
    if (!rows.length) {
      plot = null;
      placeholder();
      return;
    }

    let tMin = rows[0].t;
    let tMax = rows[rows.length - 1].t;
    if (!(tMax > tMin)) tMax = tMin + 1;

    let maxAbs = 0;
    for (const r of rows) {
      const v = Math.abs(r.i);
      if (v > maxAbs) maxAbs = v;
    }
    const sc = pickScale(maxAbs);
    const k = sc.k;
    const unitBase = (data.meta && data.meta.unit) || 'A';

    const yv = function (i) {
      const v = i * k;
      return logY ? Math.log10(Math.max(v, 1e-12)) : v;
    };
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of rows) {
      const v = yv(r.i);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const xpad = (tMax - tMin) * 0.02;
    const x0 = tMin - xpad;
    const x1 = tMax + xpad;

    const X = function (t) { return M.l + ((t - x0) / (x1 - x0)) * geo.W; };
    const Yv = function (i) { return M.t + geo.H - ((yv(i) - lo) / (hi - lo)) * geo.H; };

    const xt = niceTicks(x0, x1, 6);
    const yt = niceTicks(lo, hi, 5);

    ctx.font = '11px system-ui, "Microsoft YaHei", sans-serif';
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#eef2f7';
    ctx.fillStyle = '#94a3b8';
    for (let i = 0; i < xt.length; i++) {
      const x = X(xt[i]);
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + geo.H);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(fmtTick(xt[i], xt.length > 1 ? xt[1] - xt[0] : 1), x, M.t + geo.H + 8);
    }
    const ystep = yt.length > 1 ? Math.abs(yt[1] - yt[0]) : 1;
    for (const v of yt) {
      const y = M.t + geo.H - ((v - lo) / (hi - lo)) * geo.H;
      ctx.beginPath();
      ctx.moveTo(M.l, y);
      ctx.lineTo(M.l + geo.W, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtTick(logY ? Math.pow(10, v) : v, logY ? Math.max(Math.pow(10, v) * 0.01, 1e-9) : ystep), M.l - 8, y);
    }

    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(M.l, M.t);
    ctx.lineTo(M.l, M.t + geo.H);
    ctx.lineTo(M.l + geo.W, M.t + geo.H);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('t (s)', M.l + geo.W / 2, cssH - 8);
    ctx.save();
    ctx.translate(14, M.t + geo.H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('I (' + sc.prefix + unitBase + ')', 0, 0);
    ctx.restore();

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < rows.length; i++) {
      const x = X(rows[i].t);
      const y = Yv(rows[i].i);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const a = data.analysis;
    if (a && a.ok) {
      const yIss = Yv(a.iss);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(M.l, yIss);
      ctx.lineTo(M.l + geo.W, yIss);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ea580c';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Iss ' + fmtScaled(a.iss, k), M.l + 6, yIss - 4);

      const xI0 = X(a.i0At);
      const yI0 = Yv(a.i0);
      ctx.beginPath();
      ctx.arc(xI0, yI0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('I₀ ' + fmtScaled(a.i0, k), xI0 + 6, yI0 - 4);

      if (a.window) {
        const xw = X(a.window.from);
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xw, M.t);
        ctx.lineTo(xw, M.t + geo.H);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('末 10%', xw + 4, M.t + 4);
      }
    }

    plot = {
      rows: rows,
      x0: x0,
      x1: x1,
      k: k,
      unitLabel: sc.prefix + unitBase,
      Y: Yv,
      X: X,
    };
  }

  function nearestRow(px) {
    if (!plot || !plot.rows.length) return null;
    const t = plot.x0 + ((px - M.l) / geo.W) * (plot.x1 - plot.x0);
    const rows = plot.rows;
    let lo = 0;
    let hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    const a = rows[Math.max(0, lo - 1)];
    const b = rows[lo];
    return Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b;
  }

  canvas.addEventListener('mousemove', function (ev) {
    if (!isActive()) return;
    if (!plot) return;
    const rect = canvas.getBoundingClientRect();
    const px = Number(ev.clientX) - rect.left;
    if (!(px >= M.l && px <= M.l + geo.W)) {
      tip.style.display = 'none';
      return;
    }
    const r = nearestRow(px);
    if (!r) return;
    tip.style.display = 'block';
    tip.textContent = 't = ' + fmtTime(r.t) + ' s · I = ' + fmtScaled(r.i, plot.k) + ' ' + plot.unitLabel
      + (Number.isFinite(r.e) ? ' · E = ' + r.e.toFixed(4) + ' V' : '');
    tip.style.left = Math.round(px + 8) + 'px';
    tip.style.top = Math.round(plot.Y(r.i) - 10) + 'px';
    clampTip(tip, canvas);
  });

  canvas.addEventListener('mouseleave', function () {
    if (isActive()) tip.style.display = 'none';
  });

  return {
    setData(d) {
      if (d && Array.isArray(d.rows) && d.rows.length) {
        const rows = d.rows.slice().sort(function (p, q) { return p.t - q.t; });
        data = { name: d.name, rows: rows, meta: d.meta || {}, analysis: d.analysis || null };
      } else {
        data = null;
      }
      draw();
    },
    redraw: draw,
    setLog(v) {
      logY = !!v;
      draw();
    },
    getLog() {
      return logY;
    },
    hasData() {
      return !!(data && data.rows.length);
    },
  };
}
