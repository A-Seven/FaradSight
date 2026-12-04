function fmtTick(v, step) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    return (v / Math.pow(10, e)).toFixed(1) + 'e' + e;
  }
  const dec = Math.max(0, -Math.floor(Math.log10(step)));
  return String(+v.toFixed(Math.min(dec, 6)));
}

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

export function createChart(canvas, tip, opts) {
  const ctx = canvas.getContext('2d');
  const M = { l: 62, r: 24, t: 16, b: 48 };
  const onZoom = opts && opts.onZoomChange ? opts.onZoomChange : function () {};

  let sim = [];
  let overlay = null;
  let screen = [];
  let view = null;
  let drag = null;
  let geo = { w: 0, h: 0, W: 1, H: 1, ox: 0, oy: 0 };

  function dataPoints() {
    const all = [];
    for (const p of sim) {
      if (p.ok && Number.isFinite(p.zr) && Number.isFinite(p.zi)) all.push({ x: p.zr, y: -p.zi });
    }
    if (overlay) {
      for (const p of overlay) {
        if (Number.isFinite(p.zr) && Number.isFinite(p.zi)) all.push({ x: p.zr, y: -p.zi });
      }
    }
    return all.filter((p) => Math.abs(p.x) < 1e12 && Math.abs(p.y) < 1e12);
  }

  // 数据范围 + 8% 边距
  function autoBounds(all) {
    if (!all.length) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of all) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
    if (x1 - x0 < 1e-9) { x0 -= 1; x1 += 1; }
    if (y1 - y0 < 1e-9) { y0 -= 1; y1 += 1; }
    const padx = (x1 - x0) * 0.08;
    const pady = (y1 - y0) * 0.08;
    return { x0: x0 - padx, x1: x1 + padx, y0: y0 - pady, y1: y1 + pady };
  }

  // 按绘图区宽高比撑开，保证像素级 1:1
  function fit(b, W, H) {
    const s = Math.min(W / (b.x1 - b.x0), H / (b.y1 - b.y0));
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    return {
      x0: cx - W / s / 2,
      x1: cx + W / s / 2,
      y0: cy - H / s / 2,
      y1: cy + H / s / 2,
    };
  }

  // 自动视野：原点钉在左下角，按面板宽高比向上/右扩展
  function anchoredView(all, W, H) {
    let xmax = 0, ymax = 0, xmin = 0, ymin = 0;
    for (const p of all) {
      if (p.x > xmax) xmax = p.x;
      if (p.x < xmin) xmin = p.x;
      if (p.y > ymax) ymax = p.y;
      if (p.y < ymin) ymin = p.y;
    }
    if (xmin < 0 || ymin < 0) return fit(autoBounds(all), W, H);
    const dx = Math.max(xmax * 1.08, 1e-9);
    const dy = Math.max(ymax * 1.08, 1e-9);
    // 左下留 6% 余量：原点不再死死贴在边框上
    const pad = 0.06;
    const s = (1 - pad) * Math.min(W / dx, H / dy);
    const spanX = W / s;
    const spanY = H / s;
    return {
      x0: -pad * spanX,
      x1: (1 - pad) * spanX,
      y0: -pad * spanY,
      y1: (1 - pad) * spanY,
    };
  }

  function currentView(all) {
    return view ? fit(view, geo.W, geo.H) : anchoredView(all, geo.W, geo.H);
  }

  function minSpan(auto) {
    if (!auto) return 1e-9;
    return Math.min(auto.x1 - auto.x0, auto.y1 - auto.y0) / 3000;
  }
  function maxSpan(auto) {
    if (!auto) return Infinity;
    return Math.max(auto.x1 - auto.x0, auto.y1 - auto.y0) * 20;
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, rect.width);
    const cssH = Math.max(220, rect.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);

    const W = cssW - M.l - M.r;
    const H = cssH - M.t - M.b;
    geo = { w: cssW, h: cssH, W, H, ox: M.l, oy: M.t };
    screen = [];

    const all = dataPoints();
    if (!all.length || W < 40 || H < 40) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('无数据：先画电路或修好参数', cssW / 2, cssH / 2);
      return;
    }

    const auto = autoBounds(all);
    const v = view ? fit(view, W, H) : anchoredView(all, W, H);
    const s = W / (v.x1 - v.x0);
    const X = (val) => M.l + (val - v.x0) * s;
    const Y = (val) => M.t + H - (val - v.y0) * s;

    const xt = niceTicks(v.x0, v.x1, 6);
    const yt = niceTicks(v.y0, v.y1, 6);

    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of xt) {
      const x = X(t);
      ctx.strokeStyle = '#eef2f7';
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + H);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(fmtTick(t, xt.length > 1 ? xt[1] - xt[0] : 1), x, M.t + H + 14);
    }
    ctx.textAlign = 'right';
    for (const t of yt) {
      const y = Y(t);
      ctx.strokeStyle = '#eef2f7';
      ctx.beginPath();
      ctx.moveTo(M.l, y);
      ctx.lineTo(M.l + W, y);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(fmtTick(t, yt.length > 1 ? yt[1] - yt[0] : 1), M.l - 10, y);
    }

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(M.l, M.t, W, H);

    ctx.fillStyle = '#334155';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText("Z′ (Ω)", M.l + W / 2, cssH - 8);
    ctx.save();
    ctx.translate(14, M.t + H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('−Z″ (Ω)', 0, 0);
    ctx.restore();

    if (overlay && overlay.length) {
      for (const p of overlay) {
        if (!Number.isFinite(p.zr) || !Number.isFinite(p.zi)) continue;
        const px = X(p.zr), py = Y(-p.zi);
        if (px < M.l - 40 || px > M.l + W + 40 || py < M.t - 40 || py > M.t + H + 40) continue;
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ea580c';
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (const p of sim) {
      if (!p.ok || !Number.isFinite(p.zr) || !Number.isFinite(p.zi)) { started = false; continue; }
      const px = X(p.zr), py = Y(-p.zi);
      if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      screen.push({ x: px, y: py, p });
    }
    ctx.stroke();

    ctx.fillStyle = '#1e40af';
    for (const sp of screen) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (drag) {
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      const dx = Math.min(drag.x0, drag.x1);
      const dy = Math.min(drag.y0, drag.y1);
      const dw = Math.abs(drag.x1 - drag.x0);
      const dh = Math.abs(drag.y1 - drag.y0);
      ctx.fillRect(dx, dy, dw, dh);
      ctx.strokeRect(dx, dy, dw, dh);
      ctx.restore();
    }
  }

  function nearest(mx, my) {
    let best = null, bd = 16 * 16;
    for (const sp of screen) {
      const d = (sp.x - mx) * (sp.x - mx) + (sp.y - my) * (sp.y - my);
      if (d < bd) { bd = d; best = sp; }
    }
    return best;
  }

  function pos(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function showTip(sp) {
    const p = sp.p;
    const fTxt = Number.isFinite(p.f) ? p.f.toPrecision(4) + ' Hz' : '—';
    tip.style.display = 'block';
    tip.style.left = sp.x + 14 + 'px';
    tip.style.top = sp.y - 10 + 'px';
    tip.textContent = 'f = ' + fTxt + ' ｜ Z′ = ' + p.zr.toPrecision(4) + ' ｜ −Z″ = ' + (-p.zi).toPrecision(4);
  }

  function zoomRect(d) {
    const all = dataPoints();
    if (!all.length || !geo.W) return;
    const auto = autoBounds(all);
    const v0 = currentView(all);
    const s0 = geo.W / (v0.x1 - v0.x0);
    const cxS = (d.x0 + d.x1) / 2;
    const cyS = (d.y0 + d.y1) / 2;
    const cx = v0.x0 + (cxS - M.l) / s0;
    const cy = v0.y0 + (M.t + geo.H - cyS) / s0;
    const dw = Math.abs(d.x1 - d.x0) / s0;
    const dh = Math.abs(d.y1 - d.y0) / s0;
    if (!(dw > 0) || !(dh > 0)) { draw(); return; }
    let sNew = Math.min(geo.W / dw, geo.H / dh);
    const spanX = Math.min(Math.max(geo.W / sNew, minSpan(auto)), maxSpan(auto));
    sNew = geo.W / spanX;
    view = {
      x0: cx - geo.W / sNew / 2,
      x1: cx + geo.W / sNew / 2,
      y0: cy - geo.H / sNew / 2,
      y1: cy + geo.H / sNew / 2,
    };
    onZoom(true);
    draw();
  }

  function zoomBy(f) {
    const all = dataPoints();
    if (!all.length) return;
    const auto = autoBounds(all);
    const v0 = currentView(all);
    const cx = (v0.x0 + v0.x1) / 2;
    const cy = (v0.y0 + v0.y1) / 2;
    const spanX = Math.min(Math.max((v0.x1 - v0.x0) * f, minSpan(auto)), maxSpan(auto));
    const s = geo.W / spanX;
    view = {
      x0: cx - geo.W / s / 2,
      x1: cx + geo.W / s / 2,
      y0: cy - geo.H / s / 2,
      y1: cy + geo.H / s / 2,
    };
    onZoom(true);
    draw();
  }

  function wheelZoom(ev) {
    const all = dataPoints();
    if (!all.length) return;
    const auto = autoBounds(all);
    const v0 = currentView(all);
    const s0 = geo.W / (v0.x1 - v0.x0);
    const p = pos(ev);
    const cx = v0.x0 + (p.x - M.l) / s0;
    const cy = v0.y0 + (M.t + geo.H - p.y) / s0;
    const mode = Number(ev.deltaMode) || 0;
    let raw = Number(ev.deltaY) || 0;
    if (mode === 1) raw *= 16;
    else if (mode === 2) raw *= 100;
    const d = Math.max(-200, Math.min(200, raw));
    let factor = Math.exp(d * 0.0008);
    factor = factor > 1 ? Math.max(factor, 1.02) : Math.min(factor, 0.98);
    const spanX = Math.min(Math.max((v0.x1 - v0.x0) * factor, minSpan(auto)), maxSpan(auto));
    const s = geo.W / spanX;
    view = {
      x0: cx - geo.W / s / 2,
      x1: cx + geo.W / s / 2,
      y0: cy - geo.H / s / 2,
      y1: cy + geo.H / s / 2,
    };
    onZoom(true);
    draw();
  }

  function reset() {
    view = null;
    onZoom(false);
    draw();
  }

  canvas.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const p = pos(ev);
    drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    tip.style.display = 'none';
  });

  canvas.addEventListener('mousemove', (ev) => {
    const p = pos(ev);
    if (drag) {
      drag.x1 = p.x;
      drag.y1 = p.y;
      draw();
      return;
    }
    const hit = nearest(p.x, p.y);
    if (!hit) { tip.style.display = 'none'; return; }
    showTip(hit);
  });

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    const dx = Math.abs(d.x1 - d.x0);
    const dy = Math.abs(d.y1 - d.y0);
    if (dx > 6 && dy > 6) zoomRect(d);
    else draw();
  }

  canvas.addEventListener('mouseup', endDrag);
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('mouseup', endDrag);
  canvas.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  canvas.addEventListener('dblclick', reset);
  canvas.addEventListener('wheel', (ev) => {
    if (ev.preventDefault) ev.preventDefault();
    wheelZoom(ev);
  }, { passive: false });

  return {
    setData(simData, overlayData) {
      sim = simData || [];
      overlay = overlayData || null;
      draw();
    },
    redraw: draw,
    reset,
    zoomIn() { zoomBy(1 / 1.6); },
    zoomOut() { zoomBy(1.6); },
    isZoomed() { return !!view; },
    getView() { return view ? { x0: view.x0, x1: view.x1, y0: view.y0, y1: view.y1 } : null; },
    getAutoView() {
      const all = dataPoints();
      if (!all.length) return null;
      return anchoredView(all, geo.W, geo.H);
    },
    getSpan() {
      const all = dataPoints();
      if (!all.length) return null;
      const v = view ? fit(view, geo.W, geo.H) : anchoredView(all, geo.W, geo.H);
      return v.x1 - v.x0;
    },
  };
}
