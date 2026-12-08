// 从高频到低频的对数扫频
// 点数上限：防止导入或手输异常大的 perDecade 时分配巨量数组卡死页面。
export const MAX_SWEEP_POINTS = 20000;

// 计算扫频点数；参数不合法返回 0。界面用它判断是否超上限。
export function sweepPointCount({ fHigh, fLow, perDecade }) {
  const hi = Number(fHigh);
  const lo = Number(fLow);
  const ppd = Number(perDecade);
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || !Number.isFinite(ppd)) return 0;
  if (!(hi > 0) || !(lo > 0) || !(hi > lo) || !(ppd > 0)) return 0;
  const decades = Math.log10(hi) - Math.log10(lo);
  return Math.max(2, Math.round(decades * ppd) + 1);
}

export function sweepFreqs({ fHigh, fLow, perDecade }) {
  const hi = Number(fHigh);
  const lo = Number(fLow);
  // 最后一层保险：即使调用方绕过界面校验，也不分配超过上限的数组。
  const n = Math.min(MAX_SWEEP_POINTS, sweepPointCount({ fHigh, fLow, perDecade }));
  if (!(n >= 2)) return [];
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = hi * Math.pow(lo / hi, i / (n - 1));
  return out;
}
