// ZPlot(.z) ASCII / ZView .txt / 粘贴表格 的解析。
// .z 结构：首行 "ZPLOT2 ASCII"，~140 行 metadata，之后一行表头
//   Freq(Hz) Ampl Bias Time(Sec) Z'(a) Z''(b) Aux Err Range
// 再之后是 TAB 分隔的数据行。

function splitHeader(line) {
  let parts = line.split(/[\t;]|,/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) parts = line.trim().split(/\s+/).filter(Boolean);
  return parts;
}

function splitRow(line) {
  return line.trim().split(/[\t,;]+|\s+/).map((s) => s.trim()).filter(Boolean);
}

function findHeader(lines) {
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!/freq/i.test(l)) continue;
    if (!/hz/i.test(l) && !/z\s*['"\u2032\u2033]/i.test(l)) continue;
    return i;
  }
  return -1;
}

function columnMap(header) {
  const low = header.map((h) => h.toLowerCase());
  // 先判双撇（虚部），否则 Z'' 会被 Z' 的正则吞掉
  const zi = low.findIndex((h) => h.includes("''") || h.includes('"') || h.includes('imag') || h.includes('\u2033'));
  const zr = low.findIndex((h, i) => i !== zi && (h.includes("'") || h.includes('real') || h.includes('\u2032')));
  const fi = low.findIndex((h) => h.includes('freq') || h.includes('hz'));
  return { fi, zr, zi };
}

function numericRows(lines, start, minCols) {
  const rows = [];
  for (let i = start; i < lines.length; i++) {
    const toks = splitRow(lines[i]);
    if (toks.length < minCols) continue;
    const nums = toks.map(Number);
    if (nums.some((v) => !Number.isFinite(v))) continue;
    rows.push(nums);
  }
  return rows;
}

function normalize(points) {
  let pos = 0;
  for (const p of points) if (p.zi > 0) pos++;
  let note = '';
  if (points.length && pos > points.length * 0.7) {
    for (const p of points) p.zi = -p.zi;
    note = '输入里的 Z″ 多为正值，已按 −Z″ 处理';
  }
  return note;
}

export function parseImpedanceText(text) {
  const lines = String(text).split(/\r?\n/);
  const hi = findHeader(lines);
  const isZplot = /ZPLOT2/i.test(lines[0] || '') || hi >= 0;
  const points = [];
  let meta = { format: isZplot ? 'zplot' : 'table' };

  if (hi >= 0) {
    const header = splitHeader(lines[hi]);
    const { fi, zr, zi } = columnMap(header);
    meta.header = header;
    for (const nums of numericRows(lines, hi + 1, 3)) {
      const pick = (idx, fallback) => (idx >= 0 && idx < nums.length ? nums[idx] : nums[fallback]);
      const f = fi >= 0 ? pick(fi, 0) : NaN;
      const re = pick(zr, 1);
      const im = pick(zi, 2);
      if (!Number.isFinite(re) || !Number.isFinite(im)) continue;
      points.push({ f, zr: re, zi: im });
    }
  } else {
    for (const nums of numericRows(lines, 0, 2)) {
      if (nums.length >= 3) points.push({ f: nums[0], zr: nums[1], zi: nums[2] });
      else points.push({ f: NaN, zr: nums[0], zi: nums[1] });
    }
  }

  const note = normalize(points);
  if (!points.length) return { ok: false, error: '没找到数值行（需要 Freq / Z′ / Z″ 三列，或 ZPLOT2 文件）' };
  const withF = points.filter((p) => Number.isFinite(p.f));
  return {
    ok: true,
    format: meta.format,
    note,
    points,
    freqRange: withF.length ? [withF[0].f, withF[withF.length - 1].f] : null,
  };
}
