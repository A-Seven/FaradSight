// CorrWare (.cor) 极化数据的解析 + 关键量提取。
//
// 文件是 Windows-1252 编码的 ASCII（里面的 GBK 路径会显示成乱码，不影响数据）：
//   CORRW ASCII
//     CorrWare for Windows: Version 3.6a
//     Potentiostatic	[0.01 Ref,3600 Sec][default]	11-22-2-1.cor
//     Date: 11-25-2026    Time: 13:24:24
//     Potential:                0.01
//     Total Time:               3600
//     Data Points:              17985
//   E(Volts)	I(A/cm2)	T(Seconds)
//   End Comments
//   1.045271E-02	3.749051E-05	0.000000E+00
//
// 列顺序不固定（有的文件 T 在最前），所以按表头里的 E( / I( / T( 认列。

export const STEADY_DRIFT = 0.02;

export function isCorrWare(text) {
  return /^\s*CORRW\b/i.test(String(text).slice(0, 64));
}

function toNum(s) {
  const v = Number(String(s === undefined || s === null ? '' : s).trim());
  return Number.isFinite(v) ? v : NaN;
}

function mean(arr) {
  let s = 0;
  for (const v of arr) s += v;
  return arr.length ? s / arr.length : NaN;
}

export function parseCorrWare(text) {
  const lines = String(text).split(/\r?\n/);
  const meta = {};
  let hi = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = /^\s*([^:\t]{1,40}):\s*(.*)$/.exec(l);
    if (m) {
      const key = m[1].trim();
      if (!(key in meta)) meta[key] = m[2].trim();
    }
    if (hi < 0 && /\bE\s*\(/.test(l) && /\bI\s*\(/.test(l)) hi = i;
  }
  if (hi < 0) return { ok: false, error: '没找到 E(…)/I(…) 表头行，可能不是 CorrWare 数据文件' };

  const cols = lines[hi].trim().split(/[\t ]+/).filter(Boolean);
  const idx = { e: -1, i: -1, t: -1 };
  for (let k = 0; k < cols.length; k++) {
    const c = cols[k];
    if (idx.e < 0 && /^E\s*\(/i.test(c)) idx.e = k;
    else if (idx.i < 0 && /^I\s*\(/i.test(c)) idx.i = k;
    else if (idx.t < 0 && /^T\s*\(/i.test(c)) idx.t = k;
  }
  if (idx.e < 0 || idx.i < 0) return { ok: false, error: '表头里缺 E 或 I 列：' + cols.join(' ') };

  const need = Math.max(idx.e, idx.i, idx.t) + 1;
  const rows = [];
  for (let i = hi + 1; i < lines.length; i++) {
    const toks = lines[i].trim().split(/[\t,;]+|\s+/).filter(Boolean);
    if (toks.length < need) continue;
    const e = toNum(toks[idx.e]);
    const cur = toNum(toks[idx.i]);
    if (!Number.isFinite(e) || !Number.isFinite(cur)) continue;
    const t = idx.t >= 0 ? toNum(toks[idx.t]) : NaN;
    rows.push({ t: Number.isFinite(t) ? t : rows.length, e, i: cur });
  }
  if (rows.length < 3) return { ok: false, error: '没读到数值数据行（需要 E / I / T 三列数字）' };

  const density = /cm\s*2|cm²/i.test(cols[idx.i] || '');
  const technique = String(meta['Begin Experiment'] || lines[2] || '').split('\t')[0].trim();
  return {
    ok: true,
    rows,
    meta: {
      technique,
      density,
      date: meta['Date'] || '',
      potential: toNum(meta['Potential']),
      totalTime: toNum(meta['Total Time']),
      dataPoints: toNum(meta['Data Points']),
      area: toNum(meta['Surface Area']),
      rates: ['Measure Rate #1', 'Measure Rate #2', 'Measure Rate #3', 'Measure Rate #4']
        .map((k) => toNum(meta[k]))
        .filter((v) => Number.isFinite(v)),
      unit: density ? 'A/cm²' : 'A',
      columns: cols,
    },
  };
}

// 恒电位极化：I0 可在前五个采样点中选（默认第 1 点），Iss 取最后 frac 段的均值；
// drift 是「末 frac 段均值」相对「再往前 frac 段均值」的变化；tailTrend 是末段窗口内的线性趋势，
// 两者都不过阈值才算末段已经趋平。
export function analyzePolarization(rows, opts) {
  const o = opts || {};
  const frac = o.windowFrac > 0 && o.windowFrac < 0.5 ? o.windowFrac : 0.1;
  const pts = (rows || [])
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.i))
    .slice()
    .sort((a, b) => a.t - b.t);
  if (pts.length < 5) return { ok: false, error: '有效数据点太少（少于 5 个）' };

  const t0 = pts[0].t;
  const tEnd = pts[pts.length - 1].t;
  const dur = tEnd - t0;
  if (!(dur > 0)) return { ok: false, error: '时间列没有跨度，判断不了稳态' };

  // 第一个点可能还在切换瞬态里：I0 给出前五个候选点，默认取第 1 点。
  const i0Candidates = pts.slice(0, Math.min(5, pts.length)).map((p, index) => ({
    index, t: p.t, i: p.i,
  }));
  const req = Number.isInteger(o.i0Index) ? o.i0Index : 0;
  const i0Index = Math.max(0, Math.min(i0Candidates.length - 1, req));
  const i0 = i0Candidates[i0Index].i;
  const i0At = i0Candidates[i0Index].t;
  const from = tEnd - dur * frac;
  const tail = pts.filter((p) => p.t >= from);
  if (tail.length < 3) return { ok: false, error: '末尾窗口内点数太少' };
  const iss = mean(tail.map((p) => p.i));

  const prevFrom = tEnd - dur * 2 * frac;
  const prev = pts.filter((p) => p.t >= prevFrom && p.t < from);
  const prevMean = prev.length ? mean(prev.map((p) => p.i)) : iss;
  const drift = Math.abs(iss) > 0 ? (iss - prevMean) / Math.abs(iss) : 0;

  // 末段窗口内的最小二乘趋势（换算成窗口两端的相对变化）：
  // 只看前后窗均值可能漏掉末段内部仍在缓慢漂移的情况。
  let tailTrend = 0;
  if (tail.length >= 2) {
    let sx = 0;
    let sy = 0;
    for (const p of tail) {
      sx += p.t;
      sy += p.i;
    }
    const mx = sx / tail.length;
    const my = sy / tail.length;
    let sxx = 0;
    let sxy = 0;
    for (const p of tail) {
      const dx = p.t - mx;
      sxx += dx * dx;
      sxy += dx * (p.i - my);
    }
    const slope = sxx > 0 ? sxy / sxx : 0;
    tailTrend = Math.abs(iss) > 0 ? slope * (tEnd - from) / Math.abs(iss) : 0;
  }
  const tailFlat = Math.abs(tailTrend) <= STEADY_DRIFT;
  const steady = Math.abs(drift) <= STEADY_DRIFT && tailFlat;

  const delta = i0 - iss;
  let t90 = null;
  if (delta !== 0) {
    const lim = 0.1 * Math.abs(delta);
    for (let k = pts.length - 1; k >= 0; k--) {
      if (Math.abs(pts[k].i - iss) > lim) {
        t90 = k + 1 < pts.length ? pts[k + 1].t : null;
        break;
      }
    }
  }

  return {
    ok: true,
    n: pts.length,
    t0,
    tEnd,
    dur,
    i0,
    i0At,
    i0Index,
    i0Candidates,
    iss,
    ratio: i0 !== 0 ? iss / i0 : NaN,
    drift,
    tailTrend,
    tailFlat,
    t90,
    steady,
    window: { from, to: tEnd, frac },
  };
}

// 极化电流单位换算：按文件 Surface Area 在 A 与 A/cm² 之间切换。
// 缺面积 / 面积 ≤0 / 原始单位不认识时保持原单位，不做换算。
export function polarUnitScale(meta, displayUnit) {
  const native = meta && meta.unit ? meta.unit : 'A';
  const area = Number(meta && meta.area);
  const known = native === 'A' || native === 'A/cm²';
  const canConvert = known && Number.isFinite(area) && area > 0;
  const want = displayUnit === 'A' || displayUnit === 'A/cm²' ? displayUnit : native;
  const unit = canConvert ? want : native;
  let factor = 1;
  if (canConvert && unit !== native) {
    if (native === 'A' && unit === 'A/cm²') factor = 1 / area;
    else if (native === 'A/cm²' && unit === 'A') factor = area;
  }
  return { unit, factor, native, canConvert };
}
// 电流量级的显示单位：100 µA 以下用 µA，100 mA 以下用 mA
export function pickScale(maxAbs) {
  const a = Math.abs(maxAbs) || 0;
  if (a > 0 && a < 1e-4) return { k: 1e6, prefix: 'µ' };
  if (a > 0 && a < 1e-1) return { k: 1e3, prefix: 'm' };
  return { k: 1, prefix: '' };
}

export function fmtScaled(v, k) {
  const x = v * k;
  if (!Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a === 0) return '0';
  if (a >= 1000 || a < 0.01) return x.toExponential(2).replace(/\.?0+e/, 'e');
  if (a >= 100) return x.toFixed(0);
  if (a >= 10) return x.toFixed(1);
  return x.toFixed(2);
}
