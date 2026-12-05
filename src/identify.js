// 从实测数据反推等效电路：跑完候选库、按 BIC 排序、给一句人话结论。
// 这里只做"选型"，不负责画图，也不负责判断物理意义。

import { ECM_LIBRARY, buildEcm, describe } from './ecm-library.js';
import { fitAuto } from './fit.js';

// 归一化残差 RMS 的门槛：超过这个数就认为"候选库解释不了"
export const MAX_RMS = 0.05;
// ΔBIC 小于这个值视为无法区分
export const D_BIC = 2;
// 残差低于这个值就进了测量噪声，再比 SSR 已经没有意义（典型 EIS 噪声 0.5% 量级）
export const NOISE_FLOOR = 0.005;

function prepare(freqs, data, opts) {
  const list = opts.ids ? ECM_LIBRARY.filter((t) => opts.ids.includes(t.id)) : ECM_LIBRARY;
  // 串联电阻不可能大于实测 Re 的最小值，这是一条硬约束，先把 ECM-1 那类无理解挡掉
  let reMin = Infinity;
  for (const d of data) reMin = Math.min(reMin, d.zr);
  const fitOpts = Object.assign({ bound: { Rs: { max: Math.max(reMin, 1e-9) } } }, opts.fit);
  return { list, freqs, data, fitOpts };
}

// 跑一个模板：建树 → 多起点拟合 → 整理成表格用的一行
function makeRow(t, ctx) {
  const tree = buildEcm(t.id);
  const circuit = describe(tree);
  const r = fitAuto(tree, ctx.freqs, ctx.data, ctx.fitOpts);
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
    values: r.values || [],
    specs: (r.specs || []).map((s, i) => ({
      name: s.name, key: s.key, label: s.label, unit: s.unit,
      value: (r.values || [])[i],
    })),
    degenerate: r.degenerate || [],
    atBound: r.atBound || [],
  };
}

function finish(rows, n, opts) {
  const maxRms = opts.maxRms == null ? MAX_RMS : opts.maxRms;
  const noiseFloor = opts.noiseFloor == null ? NOISE_FLOOR : opts.noiseFloor;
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

  const out = { ok: Boolean(best), best, ranked: good, accepted, rejected, ties, chosenBy, maxRms, noiseFloor, n, total: rows.length };
  out.note = summarize(out);
  return out;
}

export function identify(freqs, data, opts = {}) {
  const ctx = prepare(freqs, data, opts);
  const rows = ctx.list.map((t) => makeRow(t, ctx));
  return finish(rows, data.length, opts);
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
  const out = finish(rows, data.length, opts);
  if (opts.onProgress) opts.onProgress(rows.length, ctx.list.length, null);
  return out;
}

const pct = (v) => (isFinite(v) ? (v * 100).toFixed(v * 100 < 1 ? 2 : 1) + '%' : '—');

export function summarize(res) {
  const { best, accepted, ties, ranked, maxRms, noiseFloor, chosenBy } = res;
  if (!best) {
    const lowest = ranked[0];
    return '候选库里没有一个能在 ' + (maxRms * 100).toFixed(0) + '% 以内解释这段数据'
      + (lowest ? '（最低残差 ' + pct(lowest.rms) + '，' + lowest.label + '）' : '')
      + '。先怀疑数据本身：接触电阻、频率范围够不够、有没有被感抗段带偏。';
  }
  let s = '最可能 ' + best.label + '（' + best.circuit + '），归一化残差 ' + pct(best.rms) + '，' + best.k + ' 个参数';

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
  return s + '。';
}
