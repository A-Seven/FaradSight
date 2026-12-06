// 从实测数据反推等效电路：跑完候选库、按 BIC 排序、给一句人话结论。
// 这里只做"选型"，不负责画图，也不负责判断物理意义。

import { ECM_LIBRARY, buildEcm, describe } from './ecm-library.js';
import { fitAuto } from './fit.js';
import { evaluate } from './circuit.js';

// 归一化残差 RMS 的门槛：超过这个数就认为"候选库解释不了"
export const MAX_RMS = 0.05;
// ΔBIC 小于这个值视为无法区分
export const D_BIC = 2;
// 残差低于这个值就进了测量噪声，再比 SSR 已经没有意义（典型 EIS 噪声 0.5% 量级）
export const NOISE_FLOOR = 0.005;
// 离群点：偏差绝对下限（5% 以内一律当噪声，10 点/decade 的光滑谱曲率一般不到 3%）、
// 稳健阈值倍数、最多剔除的比例
export const OUTLIER_MIN = 0.05;
export const OUTLIER_K = 8;
export const OUTLIER_MAX_FRAC = 0.2;

function medianOf(xs) {
  const a = xs.slice().sort((p, q) => p - q);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// 离群点检测：EIS 谱在频率轴上应该光滑，拿左右两点的对数频率线性插值就能预测中间点。
// 预测不出来的点（接触不良、丢点、尖峰）先把残差和各参数一起拽偏——Zhao 2022 说这也是
// 全局优化算法失败的主因。阈值用中位数 + 8 倍 MAD（稳健版标准差），不会因为少数离群点自己抬高。
// 单个点的"不平滑度"：用它左右两个保留点按对数频率插值，看实测偏离多少。
// freqs 升序降序都行（w 用有符号比值算）。
function relAt(i, keep, freqs, data) {
  // 找 i 前后最近的保留点；i 自己不在 keep 里也能算（回填时要用）
  let a = -1;
  let c = -1;
  for (const k of keep) {
    if (k < i) a = k;
    else if (k > i) { c = k; break; }
  }
  if (a < 0 || c < 0) return Infinity;
  const f0 = Math.log10(Math.max(freqs[a], 1e-300));
  const f1 = Math.log10(Math.max(freqs[i], 1e-300));
  const f2 = Math.log10(Math.max(freqs[c], 1e-300));
  const d = f2 - f0;
  if (!(Math.abs(d) > 1e-12)) return Infinity;
  const w = Math.min(1, Math.max(0, (f1 - f0) / d));
  const pr = data[a].zr + w * (data[c].zr - data[a].zr);
  const pi = data[a].zi + w * (data[c].zi - data[a].zi);
  const mag = Math.hypot(data[i].zr, data[i].zi) || 1e-12;
  return Math.hypot(data[i].zr - pr, data[i].zi - pi) / mag;
}

function allRels(keep, freqs, data) {
  const out = [];
  for (let j = 1; j < keep.length - 1; j++) out.push({ i: keep[j], rel: relAt(keep[j], keep, freqs, data) });
  return out;
}

export function detectOutliers(freqs, data, opts = {}) {
  const n = data.length;
  const all = [];
  for (let i = 0; i < n; i++) all.push(i);
  if (n < 8) return { keep: all, dropped: [], threshold: Infinity };
  const minRel = opts.minRel == null ? OUTLIER_MIN : opts.minRel;
  const k = opts.k == null ? OUTLIER_K : opts.k;
  const cap = Math.floor(n * OUTLIER_MAX_FRAC);

  const rel = allRels(all, freqs, data);
  if (rel.length < 4) return { keep: all, dropped: [], threshold: Infinity };
  const med = medianOf(rel.map((d) => d.rel));
  const mad = medianOf(rel.map((d) => Math.abs(d.rel - med)));
  const thr = Math.max(minRel, med + k * 1.4826 * mad);

  // 第一遍：超阈值的点一起标出来。尖峰会把左右邻居也带坏（插值要穿过尖峰），
  // 所以先连坐一起拿掉；拿掉尖峰后重新插值，把其实没问题的邻居放回去。
  const flagged = rel.filter((d) => d.rel > thr).map((d) => d.i);
  if (!flagged.length) return { keep: all, dropped: [], threshold: thr };

  let keep = all.filter((i) => flagged.indexOf(i) < 0);
  if (keep.length < 8) return { keep: all, dropped: [], threshold: thr };
  let dropped = flagged.slice();
  // 反复回填到不动点：先回填一个邻居，另一个邻居的插值区间才恢复正常
  for (let changed = true; changed;) {
    changed = false;
    for (const i of dropped.slice()) {
      if (relAt(i, keep, freqs, data) > thr) continue;
      keep = keep.concat(i).sort((p, q) => p - q);
      dropped = dropped.filter((x) => x !== i);
      changed = true;
    }
  }
  // 兜底：踢掉太多说明数据本身不成谱，宁可少剔
  if (keep.length < 8 || dropped.length > cap) {
    const cut = dropped.slice(0, cap);
    const gone = new Set(cut);
    return { keep: all.filter((i) => !gone.has(i)), dropped: cut, threshold: thr };
  }
  return { keep, dropped: dropped.sort((p, q) => p - q), threshold: thr };
}

function prepare(freqs, data, opts) {
  const list = opts.ids ? ECM_LIBRARY.filter((t) => opts.ids.includes(t.id)) : ECM_LIBRARY;
  // 先剔离群点，后面的拟合、BIC、分段残差全部基于剩下的点
  let ob = opts.outliers === false
    ? { keep: data.map((_, i) => i), dropped: [] }
    : detectOutliers(freqs, data, opts.outlier);
  // opts.keep：用户手动“恢复”的点，即使仍在阈值外也强制保留，用来复算
  const forced = Array.isArray(opts.keep) ? opts.keep : [];
  if (forced.length) {
    const gone = new Set(ob.dropped);
    let changed = false;
    for (const i of forced) {
      if (Number.isInteger(i) && i >= 0 && i < data.length && gone.has(i)) {
        gone.delete(i);
        changed = true;
      }
    }
    if (changed) {
      const keep = [];
      for (let i = 0; i < data.length; i++) if (!gone.has(i)) keep.push(i);
      ob = { keep, dropped: [...gone].sort((a, b) => a - b), threshold: ob.threshold };
    }
  }
  const usedF = ob.keep.map((i) => freqs[i]);
  const usedD = ob.keep.map((i) => data[i]);
  // 串联电阻不可能大于实测 Re 的最小值，这是一条硬约束，先把 ECM-1 那类无理解挡掉
  let reMin = Infinity;
  for (const d of usedD) reMin = Math.min(reMin, d.zr);
  const fitOpts = Object.assign({ bound: { Rs: { max: Math.max(reMin, 1e-9) } } }, opts.fit);
  return {
    list,
    freqs: usedF,
    data: usedD,
    fitOpts,
    nAll: data.length,
    dropped: ob.dropped.map((i) => freqs[i]),
    droppedIdx: ob.dropped.slice(),
    outlier: ob,
  };
}

// 按频段拆残差：对数频率等分三段（低/中/高）。整条谱 rms 相同时，误差压在哪一段决定了
// 这个模板是不是"猜对了形状"——低频段出错通常意味着扩散/阻塞那部分没描述对。
function bandsOf(freqs, data, z) {
  const lo = Math.log10(Math.max(Math.min(...freqs), 1e-300));
  const hi = Math.log10(Math.max(Math.max(...freqs), 1e-300));
  const span = Math.max(hi - lo, 1e-9);
  const out = ['低', '中', '高'].map((label) => ({ label, n: 0, ssr: 0, rms: NaN }));
  for (let i = 0; i < freqs.length; i++) {
    const p = z[i];
    if (!p || p.ok === false || !isFinite(p.zr) || !isFinite(p.zi)) continue;
    const t = (Math.log10(Math.max(freqs[i], 1e-300)) - lo) / span;
    const b = Math.min(2, Math.max(0, Math.floor(t * 3)));
    const m = Math.hypot(data[i].zr, data[i].zi) || 1e-12;
    const dr = (p.zr - data[i].zr) / m;
    const di = (p.zi - data[i].zi) / m;
    out[b].n += 1;
    out[b].ssr += dr * dr + di * di;
  }
  for (const s of out) s.rms = s.n ? Math.sqrt(s.ssr / (2 * s.n)) : NaN;
  return out;
}

// 跑一个模板：建树 → 多起点拟合 → 整理成表格用的一行
function makeRow(t, ctx) {
  const tree = buildEcm(t.id);
  const circuit = describe(tree);
  const r = fitAuto(tree, ctx.freqs, ctx.data, ctx.fitOpts);
  const z = r.ok ? evaluate(tree, ctx.freqs) : [];
  return {
    id: t.id,
    label: t.label,
    name: t.name,
    circuit,
    ok: Boolean(r.ok) && isFinite(r.rms),
    rms: r.rms,
    bic: r.bic,
    k: r.k,
    n: r.n,
    bands: r.ok ? bandsOf(ctx.freqs, ctx.data, z) : null,
    values: r.values || [],
    specs: (r.specs || []).map((s, i) => ({
      name: s.name, key: s.key, label: s.label, unit: s.unit,
      value: (r.values || [])[i],
    })),
    degenerate: r.degenerate || [],
    atBound: r.atBound || [],
  };
}

function finish(rows, ctx, opts) {
  const maxRms = opts.maxRms == null ? MAX_RMS : opts.maxRms;
  const noiseFloor = opts.noiseFloor == null ? NOISE_FLOOR : opts.noiseFloor;
  const n = ctx.freqs.length;
  const good = rows.filter((r) => r.ok).sort((a, b) => a.bic - b.bic);
  const accepted = good.filter((r) => r.rms <= maxRms);
  const rejected = rows.filter((r) => !r.ok || r.rms > maxRms);

  // 残差已经低于测量噪声时，多出来的参数只是在拟合噪声。这时不比 BIC，直接取参数最少的。
  let best = accepted[0] || null;
  let chosenBy = best ? 'bic' : null;
  if (best && best.rms <= noiseFloor) {
    const near = accepted.filter((r) => r.rms <= noiseFloor).sort((a, b) => a.k - b.k || a.rms - b.rms);
    if (near.length && near[0].id !== best.id) chosenBy = 'parsimony';
    best = near[0];
  }

  for (const r of good) r.dBIC = best ? r.bic - best.bic : Infinity;
  const ties = [];
  if (best) {
    for (const r of accepted) {
      if (r.id === best.id) continue;
      if (r.rms <= noiseFloor) { r.tie = 'noise'; ties.push(r); }
      else if (r.dBIC < D_BIC) { r.tie = 'bic'; ties.push(r); }
    }
  }

  const out = {
    ok: Boolean(best), best, ranked: good, accepted, rejected, ties, chosenBy,
    maxRms, noiseFloor, n, total: rows.length,
    nAll: ctx.nAll, dropped: ctx.dropped, droppedIdx: ctx.outlier.dropped.slice(),
    bands: best ? best.bands : null,
  };
  out.note = summarize(out);
  return out;
}

export function identify(freqs, data, opts = {}) {
  const ctx = prepare(freqs, data, opts);
  const rows = ctx.list.map((t) => makeRow(t, ctx));
  return finish(rows, ctx, opts);
}

// 同一个算法，但每跑完一个模板让出一次事件循环：页面不会白屏，还能报进度。
// 单线程下总耗时不变，只是把 3 秒的卡顿切成 13 段。
export async function identifyAsync(freqs, data, opts = {}) {
  const ctx = prepare(freqs, data, opts);
  const rows = [];
  for (const t of ctx.list) {
    const row = makeRow(t, ctx);
    rows.push(row);
    if (opts.onProgress) opts.onProgress(rows.length, ctx.list.length, row);
    await new Promise((r) => setTimeout(r, 0));
  }
  const out = finish(rows, ctx, opts);
  if (opts.onProgress) opts.onProgress(rows.length, ctx.list.length, null);
  return out;
}

const pct = (v) => (isFinite(v) ? (v * 100).toFixed(v * 100 < 1 ? 2 : 1) + '%' : '—');
const fmtF = (f) => (f >= 1e4 ? (f / 1e3).toFixed(1) + 'k' : f >= 10 ? f.toPrecision(3) : f.toPrecision(2));

export function summarize(res) {
  const { best, accepted, ties, ranked, maxRms, noiseFloor, chosenBy } = res;
  const dropText = res.dropped && res.dropped.length
    ? '（已剔除 ' + res.dropped.length + ' 个离群点：'
      + res.dropped.slice(0, 4).map((f) => fmtF(f) + ' Hz').join('、')
      + (res.dropped.length > 4 ? ' 等' : '') + '）'
    : '';

  if (!best) {
    const lowest = ranked[0];
    return '候选库里没有一个能在 ' + (maxRms * 100).toFixed(0) + '% 以内解释这段数据'
      + (lowest ? '（最低残差 ' + pct(lowest.rms) + '，' + lowest.label + '）' : '')
      + '。先怀疑数据本身：接触电阻、频率范围够不够、有没有被感抗段带偏。' + dropText;
  }
  let s = '最可能 ' + best.label + '（' + best.circuit + '），归一化残差 ' + pct(best.rms) + '，' + best.k + ' 个参数';

  const bands = res.bands;
  if (bands && bands.every((b) => isFinite(b.rms))) {
    const worst = bands.reduce((a, b) => (b.rms > a.rms ? b : a));
    const rest = bands.filter((b) => b !== worst).map((b) => b.rms);
    s += '。按频段：低 ' + pct(bands[0].rms) + ' / 中 ' + pct(bands[1].rms) + ' / 高 ' + pct(bands[2].rms);
    if (worst.rms > 1.5 * Math.max(...rest)) s += '，误差主要集中在' + worst.label + '频段';
  }

  const byNoise = ties.filter((t) => t.tie === 'noise');
  const byBic = ties.filter((t) => t.tie === 'bic');
  if (byNoise.length) {
    const names = byNoise.map((t) => t.label + '(' + pct(t.rms) + ')');
    const shown = names.slice(0, 3).join('、') + (names.length > 3 ? ' 等 ' + names.length + ' 个模板' : '');
    s += '。残差已经低于 ' + (noiseFloor * 100).toFixed(1) + '% 的测量噪声，与 ' + shown
      + ' 在统计上无法区分'
      + (chosenBy === 'parsimony' ? '，按参数最少取了它' : '');
  } else if (byBic.length) {
    s += '；与 ' + byBic.map((t) => t.label).join('、') + ' 无法区分（ΔBIC < ' + D_BIC + '）';
  }

  const second = ties.length ? null : accepted.find((r) => r.id !== best.id);
  if (second) s += '。次优 ' + second.label + '，ΔBIC = ' + second.dBIC.toFixed(1);
  if (best.degenerate.length) {
    s += '。注意 ' + best.degenerate.join('、') + ' 已经发散，实际模型退化成了更简单的形式';
  }
  if (best.atBound.length) {
    s += '。' + best.atBound.join('、') + ' 贴在边界上，没有被数据约束住，这个数不能直接引用';
  }
  return s + dropText + '。';
}
