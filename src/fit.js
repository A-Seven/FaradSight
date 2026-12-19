// 拟合内核：受约束参数上的 Levenberg-Marquardt。
// 无上界的参数（R、C、T…）取对数；有上界的参数（P）取 logit。
// 两者都把物理约束变成无约束优化，避免拟合出 P > 1 这种没有物理意义的解。

import { evaluate } from './circuit.js';
import { TYPES } from './elements.js';

const FLOOR = 1e-30;

export function paramsOf(tree) {
  const out = [];
  const walk = (n) => {
    if (n.kind === 'element') {
      for (const d of TYPES[n.el].params) {
        out.push({
          node: n, key: d.key, label: d.label, el: n.el, name: n.name, unit: d.unit,
          min: d.min ?? 0, max: d.max ?? Infinity,
        });
      }
    } else n.children.forEach(walk);
  };
  walk(tree);
  return out;
}

export function setValues(tree, values) {
  paramsOf(tree).forEach((s, i) => { s.node.params[s.key] = values[i]; });
  return tree;
}

function span(s) {
  const lo = Math.max(s.min, 1e-12);
  const hi = s.max;
  return { lo, hi: isFinite(hi) ? hi : Infinity };
}

// 数值稳定型 sigmoid，x 很大或很小时都不溢出
function sig(x) {
  if (x >= 0) return 1 / (1 + Math.exp(-x));
  const e = Math.exp(x);
  return e / (1 + e);
}

function toX(v, s) {
  const { lo, hi } = span(s);
  if (isFinite(hi)) {
    const edge = (hi - lo) * 1e-9;
    const p = Math.min(Math.max(v, lo + edge), hi - edge);
    return Math.log((p - lo) / (hi - p));
  }
  return Math.log(Math.max(v, FLOOR));
}

function fromX(x, s) {
  const { lo, hi } = span(s);
  if (isFinite(hi)) return lo + (hi - lo) * sig(x);
  return Math.exp(x);
}

export function clampTo(s, v) {
  return fromX(toX(v, s), s);
}

// 初值全部从数据自身的几何量反推，不猜。
export function initialValues(tree, freqs, data) {
  const specs = paramsOf(tree);
  const wMin = 2 * Math.PI * Math.min(...freqs);
  const wMax = 2 * Math.PI * Math.max(...freqs);
  const wMid = Math.sqrt(wMin * wMax);
  const zr = data.map((d) => d.zr);
  const reMin = Math.min(...zr);
  const total = Math.max(Math.max(...zr) - reMin, 1e-9);
  let nR = 0;
  for (const s of specs) if (s.el === 'R' && s.name !== 'Rs') nR++;
  const rEach = Math.max(total / Math.max(nR, 1), 1e-9);
  const raw = specs.map((s) => {
    switch (s.el) {
      case 'R': return s.name === 'Rs' ? Math.max(reMin, 1e-6) : rEach;
      case 'C': return 1 / (rEach * wMid);
      case 'L': return total / Math.max(wMax, 1e-9);
      case 'CPE': return s.key === 'P' ? 0.85 : 1 / (rEach * Math.pow(wMid, 0.85));
      case 'W': return Math.max(total * Math.sqrt(wMin), 1e-9);
      case 'Ws': return s.key === 'R' ? rEach : s.key === 'T' ? 1 / wMin : 0.5;
      case 'Wo': return s.key === 'R' ? rEach : s.key === 'T' ? 1 / wMin : 0.5;
      default: {
        const d = TYPES[s.el].params.find((q) => q.key === s.key);
        return d ? d.def : 1;
      }
    }
  });
  return raw.map((v, i) => clampTo(specs[i], v));
}

// 残差按 1/|Z_meas| 归一，让跨八个数量级的数据点等权。
function makeResidualFree(specs, free, freqs, data) {
  const n = data.length;
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const m = Math.hypot(data[i].zr, data[i].zi);
    w[i] = m > 0 ? 1 / m : 1;
  }
  return function residual(x) {
    for (let j = 0; j < free.length; j++) {
      const i = free[j];
      specs[i].node.params[specs[i].key] = fromX(x[j], specs[i]);
    }
    const z = evaluate(specs.tree, freqs);
    const r = new Float64Array(2 * n);
    let ssr = 0;
    for (let i = 0; i < n; i++) {
      const p = z[i];
      if (!p || p.ok === false || !isFinite(p.zr) || !isFinite(p.zi)) return { r, ssr: Infinity };
      const a = (p.zr - data[i].zr) * w[i];
      const b = (p.zi - data[i].zi) * w[i];
      r[2 * i] = a;
      r[2 * i + 1] = b;
      ssr += a * a + b * b;
    }
    return { r, ssr };
  };
}

function choleskySolve(A, b, k) {
  const L = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * k + j];
      for (let p = 0; p < j; p++) s -= L[i * k + p] * L[j * k + p];
      if (i === j) {
        if (!(s > 0)) return null;
        L[i * k + j] = Math.sqrt(s);
      } else L[i * k + j] = s / L[j * k + j];
    }
  }
  const y = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    let s = b[i];
    for (let p = 0; p < i; p++) s -= L[i * k + p] * y[p];
    y[i] = s / L[i * k + i];
  }
  const out = new Float64Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let s = y[i];
    for (let p = i + 1; p < k; p++) s -= L[p * k + i] * out[p];
    out[i] = s / L[i * k + i];
  }
  return out;
}

// base 是当前点上的残差；给了就省一次求值，前向差分只剩 k 次。
function jacobian(residual, x, m, h, base) {
  const k = x.length;
  const J = new Float64Array(m * k);
  const xp = Float64Array.from(x);
  if (base) {
    for (let j = 0; j < k; j++) {
      const old = xp[j];
      xp[j] = old + h;
      const rp = residual(xp).r;
      xp[j] = old;
      for (let i = 0; i < m; i++) J[i * k + j] = (rp[i] - base[i]) / h;
    }
    return J;
  }
  for (let j = 0; j < k; j++) {
    const old = xp[j];
    xp[j] = old + h;
    const rp = residual(xp).r;
    xp[j] = old - h;
    const rm = residual(xp).r;
    xp[j] = old;
    for (let i = 0; i < m; i++) J[i * k + j] = (rp[i] - rm[i]) / (2 * h);
  }
  return J;
}

// BIC = n·ln(SSR/n) + k·ln(n)。n 取频点数，SSR 取归一化残差平方和。
export function bicOf(ssr, n, k) {
  if (!isFinite(ssr) || ssr <= 0 || n <= 0) return Infinity;
  return n * Math.log(ssr / n) + k * Math.log(n);
}

// 拟合器会把参数推向无穷来把模板退化成更简单的模板（例如 R1→∞ 让 R1∥Q1 变成单纯的 Q）。
// 这种解在数学上合法、在参数表上却是噪声，必须标出来。
function degenerateFlags(specs, values, data) {
  let scale = 1;
  for (const d of data) scale = Math.max(scale, Math.hypot(d.zr, d.zi));
  const out = [];
  specs.forEach((s, i) => {
    const v = values[i];
    if (s.el === 'R' && v > 1e6 * scale) out.push(s.name);
    if ((s.el === 'CPE' || s.el === 'Ws' || s.el === 'Wo') && s.key === 'T' && v < 1e-30) out.push(s.name);
  });
  return Array.from(new Set(out));
}

// 参数贴在边界上，说明它没有被数据约束住，数值不可信。
function boundFlags(specs, values) {
  const out = [];
  specs.forEach((s, i) => {
    const lo = Math.max(s.min, 1e-12);
    const v = values[i];
    if (isFinite(s.max)) {
      const hi = s.max;
      const inner = hi - lo;
      if (v > lo + 0.999 * inner || v < lo + 0.001 * inner) out.push(s.name + '.' + s.key);
    } else if (v <= lo * 100) out.push(s.name + '.' + s.key);
  });
  return out;
}

export function fitModel(tree, freqs, data, opts = {}) {
  const specs = paramsOf(tree);
  // 外部可以收紧某个参数的边界，例如 Rs 不可能超过实测 Re 的最小值
  if (opts.bound) {
    for (const s of specs) {
      const b = opts.bound[s.name];
      if (!b) continue;
      if (b.max != null) s.max = Math.min(s.max, b.max);
      if (b.min != null) s.min = Math.max(s.min, b.min);
    }
  }
  // 当前电路拟合允许按参数下标单独收紧上下限（limits[i] = {min,max}）
  if (Array.isArray(opts.limits)) {
    for (let i = 0; i < specs.length; i++) {
      const b = opts.limits[i];
      if (!b) continue;
      if (b.min != null) specs[i].min = Math.max(specs[i].min, b.min);
      if (b.max != null) specs[i].max = Math.min(specs[i].max, b.max);
    }
  }
  specs.tree = tree;
  const k = specs.length;
  const n = data.length;
  const maxIter = opts.maxIter || 200;
  // 前向差分 k 次残差求值，中心差分 2k 次。识别要跑一整库模板，这里直接省一半。
  const forward = opts.diff !== 'central';
  const h = opts.h || (forward ? 1e-6 : 1e-4);
  const fail = (reason) => ({ ok: false, reason, specs, values: [], ssr: Infinity, rms: Infinity, chi2: Infinity, bic: Infinity, stderr: [], corr: [], k, n, iters: 0 });
  if (k === 0) return fail('no-params');
  if (n < k) return fail('underdetermined');
  if (specs.some((s) => !(s.max > s.min))) return fail('bad-bounds');

  // opts.fixed 里的参数不参与优化，钉在初值上（ZView 的 fix 功能）
  const fixed = new Set(opts.fixed || []);
  const free = [];
  for (let i = 0; i < k; i++) if (!fixed.has(i)) free.push(i);
  const kf = free.length;

  const residual = makeResidualFree(specs, free, freqs, data);
  const base = opts.values || initialValues(tree, freqs, data);
  base.forEach((v, i) => { if (fixed.has(i)) specs[i].node.params[specs[i].key] = v; });
  let x = free.map((i) => toX(base[i], specs[i]));
  let cur = residual(x);
  let lambda = opts.lambda0 || 1e-3;
  let iters = 0;

  for (; iters < maxIter; iters++) {
    if (!isFinite(cur.ssr)) break;
    const m = cur.r.length;
    const J = jacobian(residual, x, m, h, forward ? cur.r : null);
    const JtJ = new Float64Array(kf * kf);
    const Jtr = new Float64Array(kf);
    for (let a = 0; a < kf; a++) {
      for (let b = a; b < kf; b++) {
        let s = 0;
        for (let i = 0; i < m; i++) s += J[i * kf + a] * J[i * kf + b];
        JtJ[a * kf + b] = s;
        JtJ[b * kf + a] = s;
      }
      let s = 0;
      for (let i = 0; i < m; i++) s += J[i * kf + a] * cur.r[i];
      Jtr[a] = s;
    }
    let accepted = false;
    for (let tries = 0; tries < 12; tries++) {
      const A = Float64Array.from(JtJ);
      for (let a = 0; a < kf; a++) A[a * kf + a] += lambda * (JtJ[a * kf + a] + 1e-12);
      const rhs = new Float64Array(kf);
      for (let a = 0; a < kf; a++) rhs[a] = -Jtr[a];
      const d = choleskySolve(A, rhs, kf);
      if (!d) { lambda *= 10; continue; }
      let big = 0;
      for (let a = 0; a < kf; a++) big = Math.max(big, Math.abs(d[a]));
      const cap = big > 2 ? 2 / big : 1;
      const xn = x.map((v, a) => v + d[a] * cap);
      const nxt = residual(xn);
      if (nxt.ssr < cur.ssr) {
        x = xn;
        cur = nxt;
        lambda = Math.max(lambda * 0.4, 1e-12);
        accepted = true;
        break;
      }
      lambda *= 8;
      if (lambda > 1e12) break;
    }
    if (!accepted) break;
    if (cur.ssr / (2 * n) < 1e-24) break;
  }

  // 循环最后一步可能停在试探值上，先还原到 x 再读参数
  cur = residual(x);
  const rms = Math.sqrt(cur.ssr / (2 * n));
  // 协方差只在需要时算（识别跑 13 个模板，默认不算，不拖慢）
  let stderr = [];
  let corr = [];
  if (opts.cov) {
    stderr = new Array(k).fill(NaN);
    corr = Array.from({ length: k }, () => new Array(k).fill(NaN));
  }
  const kFree = kf;
  if (opts.cov && isFinite(cur.ssr) && kFree > 0 && 2 * n > kFree) {
    const J = jacobian(residual, x, 2 * n, h, forward ? cur.r : null);
    cur = residual(x);
    const JtJ = new Float64Array(kFree * kFree);
    for (let a = 0; a < kFree; a++) {
      for (let b = a; b < kFree; b++) {
        let s = 0;
        for (let i = 0; i < 2 * n; i++) s += J[i * kFree + a] * J[i * kFree + b];
        JtJ[a * kFree + b] = s;
        JtJ[b * kFree + a] = s;
      }
    }
    const inv = [];
    let okInv = true;
    for (let c = 0; c < kFree; c++) {
      const e = new Float64Array(kFree);
      e[c] = 1;
      const col = choleskySolve(JtJ, e, kFree);
      if (!col) { okInv = false; break; }
      inv.push(col);
    }
    if (okInv) {
      const sigma2 = cur.ssr / (2 * n - kFree);
      const deriv = free.map((fi) => {
        const s = specs[fi];
        const v = specs[fi].node.params[s.key];
        const sp = span(s);
        if (isFinite(sp.hi)) {
          // fromX 是 lo + (hi-lo)*sigmoid(x)，对 x 求导
          return Math.max(0, (v - sp.lo) * (sp.hi - v) / (sp.hi - sp.lo));
        }
        return v; // exp(x) 的导数就是自身
      });
      for (let a = 0; a < kFree; a++) {
        const fi = free[a];
        stderr[fi] = Math.abs(deriv[a]) * Math.sqrt(Math.max(0, inv[a][a] * sigma2));
      }
      for (let a = 0; a < kFree; a++) {
        for (let b = 0; b < kFree; b++) {
          const fi = free[a];
          const fj = free[b];
          const covp = inv[a][b] * sigma2 * deriv[a] * deriv[b];
          const den = stderr[fi] * stderr[fj];
          corr[fi][fj] = den > 0 ? Math.max(-1, Math.min(1, covp / den)) : NaN;
        }
      }
    }
  }
  const values = specs.map((s) => s.node.params[s.key]);
  const kFreeCount = free.length;
  return {
    ok: isFinite(cur.ssr),
    reason: isFinite(cur.ssr) ? null : 'diverged',
    specs,
    values,
    ssr: cur.ssr,
    rms,
    chi2: kFreeCount < 2 * n ? cur.ssr / (2 * n - kFreeCount) : Infinity,
    bic: bicOf(cur.ssr, n, kFreeCount),
    degenerate: degenerateFlags(specs, values, data),
    atBound: boundFlags(specs, values),
    stderr,
    corr,
    k,
    n,
    iters,
  };
}

// 多起点：初值整体缩放若干倍，取 SSR 最小的那条。Rs 不缩放。
export function fitAuto(tree, freqs, data, opts = {}) {
  const specs = paramsOf(tree);
  const base = initialValues(tree, freqs, data);
  // 起点 4 个减到 2 个：每个起点都是一整轮 LM，识别 13 个模板时成本直接翻倍
  const scales = opts.scales || [1, 4];
  let best = null;
  for (const s of scales) {
    const vals = base.map((v, i) => clampTo(specs[i], specs[i].name === 'Rs' ? v : v * s));
    const res = fitModel(tree, freqs, data, Object.assign({}, opts, { values: vals }));
    if (!best || res.ssr < best.ssr) best = res;
  }
  // 树可能停在最后一次尝试上，收尾时把它拨回最优解
  if (best && best.ok) setValues(tree, best.values);
  return best;
}
