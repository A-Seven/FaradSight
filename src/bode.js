// Bode 视图：|Z|–f、−φ–f、残差–f 三块，共用一条对数频率轴。
// 目的是诊断：频率轴显式展开，高频的小结构（Nyquist 上只有几个像素）在这里按 decade 均匀分到宽度。
import { niceTicks, fmtTick, fmtLogLabel } from './axis.js';
import { clampTip } from './dom.js';

export function createBodeChart(canvas, tip, opts) {
  const o = opts || {};
  const ctx = canvas.getContext('2d');
  const isActive = o.isActive || (function () { return true; });
  const M = { l: 68, r: 22, t: 24, b: 44 };
  const GAP = 24;
  let sim = [];
  let meas = [];
  let model = [];
  let geo = { w: 0, h: 0 };
  let plot = null;

  const okZ = (p) => p && p.ok !== false && Number.isFinite(p.zr) && Number.isFinite(p.zi);
  const mag = (p) => Math.hypot(p.zr, p.zi);
  const pha = (p) => -Math.atan2(p.zi, p.zr) * 180 / Math.PI;

  function placeholder() {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('载入实测数据或画一个电路后显示 Bode 图', M.l + (geo.w - M.l - M.r) / 2, geo.h / 2);
  }

  function draw() {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, rect.width);
    const cssH = Math.max(220, rect.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    geo = { w: cssW, h: cssH };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);

    const fs = [];
    for (const p of sim) if (okZ(p) && p.f > 0) fs.push(Math.log10(p.f));
    for (const p of meas) if (Number.isFinite(p.f) && p.f > 0 && okZ(p)) fs.push(Math.log10(p.f));
    if (!fs.length) { plot = null; placeholder(); return; }

    let lx0 = Math.min.apply(null, fs);
    let lx1 = Math.max.apply(null, fs);
    if (!(lx1 > lx0)) { lx0 -= 0.2; lx1 += 0.2; }
    const padx = (lx1 - lx0) * 0.03;
    lx0 -= padx;
    lx1 += padx;

    const plots = [];
    for (const p of sim) if (okZ(p) && p.f > 0) plots.push(p);
    for (const p of meas) if (okZ(p) && p.f > 0) plots.push(p);

    const y1v = plots.map((p) => Math.log10(Math.max(mag(p), 1e-12)));
    const y2v = plots.map(pha);
    const y1d = padRange(Math.min.apply(null, y1v), Math.max.apply(null, y1v), 0.08);
    const y2d = padRange(Math.min.apply(null, y2v), Math.max.apply(null, y2v), 0.12);

    let y3d = { lo: -1, hi: 1 };
    const res = [];
    for (let i = 0; i < meas.length; i++) {
      const m = meas[i];
      const z = model[i];
      if (!okZ(m) || !okZ(z) || !(Number.isFinite(m.f) && m.f > 0)) continue;
      const den = Math.max(mag(m), 1e-12);
      res.push({ f: m.f, rx: (z.zr - m.zr) / den * 100, ry: (z.zi - m.zi) / den * 100 });
    }
    if (res.length) {
      let a = 0;
      for (const r of res) a = Math.max(a, Math.abs(r.rx), Math.abs(r.ry));
      a = padRange(-a, a, 0.15);
      y3d = { lo: a.lo, hi: a.hi };
    }

    const H = geo.h - M.t - M.b - GAP * 2;
    const h1 = H * 0.36;
    const h2 = H * 0.30;
    const h3 = H - h1 - h2;
    const panels = [
      { y: M.t, h: h1, lo: y1d.lo, hi: y1d.hi, log: true, title: 'log|Z| (Ω)', label: (v) => fmtTick(Math.pow(10, v), 0.1) },
      { y: M.t + h1 + GAP, h: h2, lo: y2d.lo, hi: y2d.hi, title: '−φ (°)', label: (v) => fmtTick(v, 1) },
      { y: M.t + h1 + h2 + 2 * GAP, h: h3, lo: y3d.lo, hi: y3d.hi, title: '残差 (%)', label: (v) => fmtTick(v, 1) },
    ];

    const W = geo.w - M.l - M.r;
    const X = (lf) => M.l + ((lf - lx0) / (lx1 - lx0)) * W;
    const Y = (panel, v) => panel.y + panel.h - ((v - panel.lo) / (panel.hi - panel.lo || 1)) * panel.h;

    ctx.font = '11px system-ui, "Microsoft YaHei", sans-serif';

    // 频率轴：跨两个以上 decade 时按 10^n 标注，并补 2..9 的次刻度
    const decadeTicks = (lo, hi) => {
      const out = [];
      for (let d = Math.ceil(lo); d <= Math.floor(hi); d++) out.push(d);
      return out;
    };
    const decades = decadeTicks(lx0, lx1);
    const logAxis = decades.length >= 2;
    const xt = logAxis ? decades : niceTicks(lx0, lx1, 6);
    const minorXt = [];
    if (logAxis) {
      for (let d = Math.floor(lx0); d <= Math.ceil(lx1); d++) {
        for (let m = 2; m <= 9; m++) {
          const t = d + Math.log10(m);
          if (t > lx0 && t < lx1) minorXt.push(t);
        }
      }
    }
    const xLabel = (t) => (logAxis ? fmtLogLabel(t) : fmtTick(Math.pow(10, t), 0.1));
    for (const panel of panels) {
      ctx.strokeStyle = '#eef2f7';
      ctx.lineWidth = 1;
      let yt = niceTicks(panel.lo, panel.hi, 4);
      if (panel.log) {
        const dts = decadeTicks(panel.lo, panel.hi);
        if (dts.length >= 3) yt = dts;
      }
      for (const v of yt) {
        const y = Y(panel, v);
        ctx.beginPath();
        ctx.moveTo(M.l, y);
        ctx.lineTo(M.l + W, y);
        ctx.stroke();
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(panel.label(v), M.l - 8, y);
      }
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(M.l, panel.y);
      ctx.lineTo(M.l, panel.y + panel.h);
      ctx.lineTo(M.l + W, panel.y + panel.h);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(panel.title, M.l + 6, panel.y + 4);
      for (const t of xt) {
        const x = X(t);
        ctx.strokeStyle = '#f1f5f9';
        ctx.beginPath();
        ctx.moveTo(x, panel.y);
        ctx.lineTo(x, panel.y + panel.h);
        ctx.stroke();
      }
    }

    // 底部的频率刻度：主刻度向外画长线并标 10^n，decade 内补短线
    const axisY = panels[2].y + panels[2].h;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of minorXt) {
      const x = X(t);
      ctx.moveTo(x, axisY);
      ctx.lineTo(x, axisY + 3);
    }
    for (const t of xt) {
      const x = X(t);
      ctx.moveTo(x, axisY);
      ctx.lineTo(x, axisY + 6);
    }
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of xt) ctx.fillText(xLabel(t), X(t), axisY + 8);
    ctx.fillStyle = '#64748b';
    ctx.textBaseline = 'bottom';
    ctx.fillText('f (Hz)', M.l + W / 2, geo.h - 6);

    // 曲线
    const line = (pts, get, panel, color, width, dash) => {
      if (!pts.length) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        const v = get(p);
        if (v === null || !Number.isFinite(v)) continue;
        const x = X(Math.log10(p.f));
        const y = Y(panel, v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (dash) ctx.setLineDash([]);
    };

    const simP = sim.filter((p) => okZ(p) && p.f > 0);
    const measP = meas.filter((p) => okZ(p) && p.f > 0);

    line(simP, (p) => Math.log10(Math.max(mag(p), 1e-12)), panels[0], '#2563eb', 1.6);
    line(simP, pha, panels[1], '#2563eb', 1.6);
    line(measP, (p) => Math.log10(Math.max(mag(p), 1e-12)), panels[0], '#ea580c', 1, [2, 3]);
    line(measP, pha, panels[1], '#ea580c', 1, [2, 3]);

    ctx.fillStyle = '#ea580c';
    for (const p of measP) {
      const x = X(Math.log10(p.f));
      ctx.beginPath();
      ctx.arc(x, Y(panels[0], Math.log10(Math.max(mag(p), 1e-12))), 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, Y(panels[1], pha(p)), 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (res.length) {
      const y0 = Y(panels[2], 0);
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(M.l, y0);
      ctx.lineTo(M.l + W, y0);
      ctx.stroke();
      line(res, (r) => r.rx, panels[2], '#2563eb', 1.3);
      line(res, (r) => r.ry, panels[2], '#7c3aed', 1.3, [4, 3]);
    }

    // 图例
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const lx = M.l + W - 8;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(lx - 74, panels[0].y + 8, 12, 2);
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'left';
    ctx.fillText('模拟', lx - 58, panels[0].y + 9);
    ctx.fillStyle = '#ea580c';
    ctx.textAlign = 'right';
    ctx.fillText('实测', lx, panels[0].y + 9);

    plot = { X: X, lx0: lx0, lx1: lx1, panels: panels, meas: measP, W: W };
  }

  function padRange(lo, hi, frac) {
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    const p = (hi - lo) * frac;
    return { lo: lo - p, hi: hi + p };
  }

  function nearest(px) {
    if (!plot || !plot.meas.length) return null;
    const lf = plot.lx0 + ((px - M.l) / plot.W) * (plot.lx1 - plot.lx0);
    let best = null;
    let bd = Infinity;
    for (const p of plot.meas) {
      const d = Math.abs(Math.log10(p.f) - lf);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  canvas.addEventListener('mousemove', (ev) => {
    if (!isActive()) return;
    if (!plot) return;
    const rect = canvas.getBoundingClientRect();
    const px = Number(ev.clientX) - rect.left;
    if (!(px >= M.l && px <= M.l + plot.W)) { tip.style.display = 'none'; return; }
    const p = nearest(px);
    if (!p) return;
    tip.style.display = 'block';
    tip.textContent = 'f = ' + fmtTick(p.f, p.f * 0.01) + ' Hz · |Z| = ' + mag(p).toPrecision(4)
      + ' Ω · −φ = ' + pha(p).toFixed(1) + '°';
    tip.style.left = Math.round(px + 8) + 'px';
    tip.style.top = Math.round(plot.panels[0].y + 10) + 'px';
    clampTip(tip, canvas);
  });

  canvas.addEventListener('mouseleave', () => {
    if (isActive()) tip.style.display = 'none';
  });

  return {
    setData(s, m, md) {
      sim = Array.isArray(s) ? s : [];
      meas = Array.isArray(m) ? m : [];
      model = Array.isArray(md) ? md : [];
      draw();
    },
    redraw: draw,
    hasData() { return sim.length > 0 || meas.length > 0; },
  };
}
