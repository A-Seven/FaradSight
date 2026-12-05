// 坐标轴刻度的小工具，Bode 图用。
export function niceTicks(min, max, count) {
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

export function fmtTick(v, step) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    return (v / Math.pow(10, e)).toFixed(1) + 'e' + e;
  }
  const dec = Math.max(0, -Math.floor(Math.log10(Math.abs(step) || 1)));
  return String(+v.toFixed(Math.min(dec, 6)));
}
