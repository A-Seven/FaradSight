// 循环伏安：把 E(t) 拆成单调扫描段 → 两段一圈 → I–E 画闭环。
// 换向用滞回判据（回退超过量程的 2% 才算），避免把 E 的抖动当成换向。
import { niceTicks, fmtTick } from './axis.js';
import { pickScale, fmtScaled } from './cor.js';
import { clampTip } from './dom.js';

export function splitSweeps(rows, hystFrac) {
  const pts = (rows || []).filter((r) => Number.isFinite(r.e) && Number.isFinite(r.t));
  if (pts.length < 3) return [];
  let eMin = Infinity;
  let eMax = -Infinity;
  for (const p of pts) {
    if (p.e < eMin) eMin = p.e;
    if (p.e > eMax) eMax = p.e;
  }
  const hyst = Math.max((eMax - eMin) * (hystFrac > 0 ? hystFrac : 0.02), 1e-12);
  const segs = [];
  let start = 0;
  let dir = 0;
  let ext = pts[0].e;
  for (let i = 1; i < pts.length; i++) {
    const e = pts[i].e;
    if (dir === 0) {
      if (e > ext + hyst) { dir = 1; ext = e; }
      else if (e < ext - hyst) { dir = -1; ext = e; }
      continue;
    }
    if (dir > 0) {
      if (e > ext) ext = e;
      else if (e < ext - hyst) {
        segs.push({ from: start, to: i - 1, dir: 1 });
        start = i - 1;
        dir = -1;
        ext = e;
      }
    } else {
      if (e < ext) ext = e;
      else if (e > ext + hyst) {
        segs.push({ from: start, to: i - 1, dir: -1 });
        start = i - 1;
        dir = 1;
        ext = e;
      }
    }
  }
  segs.push({ from: start, to: pts.length - 1, dir: dir || 1 });
  return segs.map((s) => ({ dir: s.dir, rows: pts.slice(s.from, s.to + 1) }));
}

function median(arr) {
  if (!arr.length) return NaN;
  const a = arr.slice().sort((x, y) => x - y);
  return a[a.length >> 1];
}

// 一段扫描的扫速：|dE/dt| 的中位数，再取所有段的中位数
function scanRate(segs) {
  const per = [];
  for (const s of segs) {
    const r = [];
    for (let i = 1; i < s.rows.length; i++) {
      const dt = s.rows[i].t - s.rows[i - 1].t;
      if (dt > 0) r.push(Math.abs(s.rows[i].e - s.rows[i - 1].e) / dt);
    }
    if (r.length) per.push(median(r));
  }
  return median(per);
}

export function analyzeCyclicVoltammetry(rows, opts) {
  const segs = splitSweeps(rows, opts && opts.hystFrac);
  let eLo = Infinity;
  let eHi = -Infinity;
  for (const p of segs.flatMap((s) => s.rows)) {
    if (p.e < eLo) eLo = p.e;
    if (p.e > eHi) eHi = p.e;
  }
  if (eHi - eLo < 0.05) return { ok: false, error: 'E 扫描范围太小（<50 mV），不像循环伏安' };
  if (segs.length < 2) return { ok: false, error: '没找到换向，判断不出循环（E 可能没有扫动）' };

  const cycles = [];
  for (let k = 0; k + 1 < segs.length; k += 2) {
    const a = segs[k];
    const b = segs[k + 1];
    cycles.push({ index: cycles.length + 1, loop: a.rows.concat(b.rows.slice(1)) });
  }
  if (!cycles.length) return { ok: false, error: '扫描段不足两个，构不成一圈' };

  let eMin = Infinity;
  let eMax = -Infinity;
  let iMin = Infinity;
  let iMax = -Infinity;
  let n = 0;
  for (const p of segs.flatMap((s) => s.rows)) {
    if (p.e < eMin) eMin = p.e;
    if (p.e > eMax) eMax = p.e;
    if (p.i < iMin) iMin = p.i;
    if (p.i > iMax) iMax = p.i;
    n++;
  }

  const stats = cycles.map((c) => {
    let pa = { i: -Infinity, e: NaN };
    let pc = { i: Infinity, e: NaN };
    let top = { e: -Infinity, i: NaN };
    // 起扫那一小段常有充电/接触瞬态，找峰时跳过前 1%（至少 5 点）
    const skip = Math.min(Math.max(5, Math.floor(c.loop.length * 0.01)), c.loop.length - 1);
    for (let k = 0; k < c.loop.length; k++) {
      const p = c.loop[k];
      if (p.e > top.e) top = { e: p.e, i: p.i };
      if (k < skip) continue;
      if (p.i > pa.i) pa = { i: p.i, e: p.e };
      if (p.i < pc.i) pc = { i: p.i, e: p.e };
    }
    return {
      index: c.index,
      n: c.loop.length,
      iStart: c.loop[0].i,
      iPa: pa.i, ePa: pa.e,
      iPc: pc.i, ePc: pc.e,
      eTop: top.e, iTop: top.i,
    };
  });

  return {
    ok: true,
    cycles,
    stats,
    n,
    eMin,
    eMax,
    iMin,
    iMax,
    rate: scanRate(segs),
    segments: segs.length,
  };
}

// 判据：文件自己写了 Voltammogram，或 E 扫过 >0.5 V 且出现多次换向
export function looksLikeCv(parsed) {
  const tech = (parsed && parsed.meta && parsed.meta.technique) || '';
  if (/cyclic|voltamm/i.test(tech)) return true;
  if (!parsed || !parsed.ok) return false;
  const a = analyzeCyclicVoltammetry(parsed.rows);
  return a.ok && a.eMax - a.eMin > 0.5 && a.segments >= 4;
}

export function createCvChart(canvas, tip, opts) {
  const o = opts || {};
  const ctx = canvas.getContext('2d');
  const isActive = o.isActive || (function () { return true; });
  const M = { l: 70, r: 24, t: 30, b: 46 };
  let analysis = null;
  let highlight = 0;
  let showPeaks = false;
  let scale = { k: 1, prefix: '' };
  let unitBase = 'A';
  let geo = { w: 0, h: 0, W: 1, H: 1 };
  let plot = null;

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

    if (!analysis || !analysis.ok || !analysis.cycles.length) {
      plot = null;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px system-ui, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('导入 CV 数据后显示 I–E 回线', M.l + geo.W / 2, M.t + geo.H / 2);
      return;
    }

    scale = pickScale(Math.max(Math.abs(analysis.iMin), Math.abs(analysis.iMax)));
    const k = scale.k;

    const x0 = analysis.eMin;
    const x1 = analysis.eMax;
    let y0 = 0;
    let y1 = 0;
    for (const c of analysis.cycles) {
      for (const p of c.loop) {
        const v = p.i * k;
        if (v < y0) y0 = v;
        if (v > y1) y1 = v;
      }
    }
    const padx = (x1 - x0) * 0.04 || 0.05;
    const pady = (y1 - y0) * 0.08 || 1;
    const xa = x0 - padx;
    const xb = x1 + padx;
    const ya = y0 - pady;
    const yb = y1 + pady;

    const X = (e) => M.l + ((e - xa) / (xb - xa)) * geo.W;
    const Y = (i) => M.t + geo.H - ((i * k - ya) / (yb - ya)) * geo.H;

    const xt = niceTicks(xa, xb, 7);
    const yt = niceTicks(ya, yb, 5);
    ctx.font = '11px system-ui, "Microsoft YaHei", sans-serif';
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#eef2f7';
    ctx.fillStyle = '#94a3b8';
    for (const v of xt) {
      const x = X(v);
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + geo.H);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(fmtTick(v, xt[1] - xt[0] || 1), x, M.t + geo.H + 8);
    }
    for (const v of yt) {
      const y = Y(v / k);
      ctx.beginPath();
      ctx.moveTo(M.l, y);
      ctx.lineTo(M.l + geo.W, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtTick(v, yt[1] - yt[0] || 1), M.l - 8, y);
    }
    // 坐标轴和 Nyquist 图一致：更粗、更实
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(M.l, M.t);
    ctx.lineTo(M.l, M.t + geo.H);
    ctx.lineTo(M.l + geo.W, M.t + geo.H);
    ctx.stroke();
    ctx.lineWidth = 1;

    // I = 0 参考线
    if (ya < 0 && yb > 0) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(M.l, Y(0));
      ctx.lineTo(M.l + geo.W, Y(0));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('E (V)', M.l + geo.W / 2, cssH - 8);
    ctx.save();
    ctx.translate(14, M.t + geo.H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('I (' + scale.prefix + unitBase + ')', 0, 0);
    ctx.restore();

    const N = analysis.cycles.length;
    for (const c of analysis.cycles) {
      const t = N > 1 ? (c.index - 1) / (N - 1) : 0;
      const light = Math.round(78 - 40 * t);
      const on = highlight === c.index;
      ctx.strokeStyle = on ? '#ea580c' : 'hsl(212, 82%, ' + light + '%)';
      ctx.lineWidth = on ? 2.2 : 1.1;
      ctx.beginPath();
      for (let i = 0; i < c.loop.length; i++) {
        const x = X(c.loop[i].e);
        const y = Y(c.loop[i].i);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    if (showPeaks) {
      ctx.font = '11px system-ui, "Microsoft YaHei", sans-serif';
      const labelAll = analysis.stats.length <= 8;
      const boxes = [];
      const placeLabel = (text, x, y, color) => {
        const w = ctx.measureText(text).width;
        let left = x + 7;
        let align = 'left';
        if (left + w > M.l + geo.W - 4) {
          left = x - 7;
          align = 'right';
        }
        // 和已放的标签相交就往上挪，避免第 2/3 圈这种峰挨得近时叠在一起
        let cy = y - 10;
        for (let guard = 0; guard < 8; guard++) {
          const bx = align === 'left' ? left : left - w;
          const hit = boxes.some((b) => !(bx + w < b.x || b.x + b.w < bx || cy + 7 < b.y || b.y + b.h < cy - 7));
          if (!hit) break;
          cy -= 15;
        }
        boxes.push({ x: align === 'left' ? left : left - w, y: cy - 7, w: w, h: 14 });
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, left, cy);
      };
      const drawPeak = (e, i, color, hollow) => {
        const x = X(e);
        const y = Y(i);
        // 峰位竖虚线：从横轴拉到峰点，方便直接读电位
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = hollow ? 'rgba(37, 99, 235, 0.7)' : 'rgba(180, 83, 9, 0.7)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x, M.t + geo.H);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
        // 落点补一小段实线，让虚线和坐标轴接得住
        ctx.beginPath();
        ctx.moveTo(x, M.t + geo.H);
        ctx.lineTo(x, M.t + geo.H - 4);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        if (hollow) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        return { x: x, y: y };
      };
      for (const s of analysis.stats) {
        const showText = labelAll || s.index === highlight || s.index === 1 || s.index === analysis.stats.length;
        if (Number.isFinite(s.iPa) && Number.isFinite(s.ePa)) {
          const p = drawPeak(s.ePa, s.iPa, '#b45309', false);
          if (showText) placeLabel('第 ' + s.index + ' 圈 氧 ' + fmtScaled(s.iPa, k), p.x, p.y, '#b45309');
        }
        if (Number.isFinite(s.iPc) && Number.isFinite(s.ePc)) {
          const p = drawPeak(s.ePc, s.iPc, '#2563eb', true);
          if (showText) placeLabel('第 ' + s.index + ' 圈 还 ' + fmtScaled(s.iPc, k), p.x, p.y, '#2563eb');
        }
      }
    }

    // 圈数图例
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'hsl(212, 82%, 78%)';
    ctx.fillRect(M.l + geo.W - 96, M.t + 8, 16, 3);
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'left';
    ctx.fillText('第 1 圈', M.l + geo.W - 74, M.t + 10);
    ctx.fillStyle = 'hsl(212, 82%, 38%)';
    ctx.fillRect(M.l + geo.W - 96, M.t + 22, 16, 3);
    ctx.fillText('第 ' + N + ' 圈', M.l + geo.W - 74, M.t + 24);

    plot = { X: X, Y: Y, k: k, xa: xa, xb: xb, cycles: analysis.cycles };
  }

  canvas.addEventListener('mousemove', function (ev) {
    if (!isActive()) return;
    if (!plot) return;
    const rect = canvas.getBoundingClientRect();
    const px = Number(ev.clientX) - rect.left;
    const py = Number(ev.clientY) - rect.top;
    if (!(px >= M.l && px <= M.l + geo.W && py >= M.t && py <= M.t + geo.H)) {
      tip.style.display = 'none';
      return;
    }
    let best = null;
    let bd = Infinity;
    for (const c of plot.cycles) {
      for (const p of c.loop) {
        const dx = plot.X(p.e) - px;
        const dy = plot.Y(p.i) - py;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = { c: c.index, p: p }; }
      }
    }
    if (!best || bd > 400) { tip.style.display = 'none'; return; }
    tip.style.display = 'block';
    tip.textContent = '第 ' + best.c + ' 圈 · E = ' + best.p.e.toFixed(3) + ' V · I = '
      + fmtScaled(best.p.i, plot.k) + ' ' + scale.prefix + unitBase;
    tip.style.left = Math.round(px + 8) + 'px';
    tip.style.top = Math.round(py - 12) + 'px';
    clampTip(tip, canvas);
  });

  canvas.addEventListener('mouseleave', function () {
    if (isActive()) tip.style.display = 'none';
  });

  return {
    setData(a, hi, unit, peaks) {
      analysis = a || null;
      highlight = hi || 0;
      unitBase = unit || 'A';
      showPeaks = !!peaks;
      draw();
    },
    redraw: draw,
    hasData() { return !!(analysis && analysis.ok); },
  };
}
