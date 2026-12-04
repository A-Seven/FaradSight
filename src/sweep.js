// 从高频到低频的对数扫频
export function sweepFreqs({ fHigh, fLow, perDecade }) {
  const hi = Number(fHigh);
  const lo = Number(fLow);
  const ppd = Number(perDecade);
  if (!(hi > 0) || !(lo > 0) || !(hi > lo) || !(ppd > 0)) return [];
  const decades = Math.log10(hi / lo);
  const n = Math.max(2, Math.round(decades * ppd) + 1);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = hi * Math.pow(lo / hi, i / (n - 1));
  return out;
}
