// 辰华 CHI 的文本导出：参数区若干行 + 一行 "Potential/V, Current/A" 表头 + 逗号分隔的 E、I 两列。
// 转成和 parseCorrWare 一样的 { ok, rows: [{ t, e, i }], meta }：
// rows 的 t 必须是真秒数，否则 cv.js 用 |dE/dt| 估出来的扫速是「每点伏特」。
// 文本导出不含时间列，这里按 |ΔE| / 扫描速率 逐点累积。

const HEAD_RE = /potential\s*\/\s*v\b[^\n]*current\s*\/\s*a\b/i;
const TECHNIQUE_RE =
  /^(cyclic voltammetry|linear sweep|staircase|differential pulse|normal pulse|square wave|a\.?c\.? impedance|chronoamperometry|chronocoulometry|open circuit potential)/i;
const MIN_POINTS = 8;

// 只看前 4 KB：表头总在参数区之后、数据区之前，大文件不必整份匹配
export function isChiText(text) {
  if (typeof text !== 'string') return false;
  return HEAD_RE.test(text.slice(0, 4000));
}

export function parseChiText(text) {
  const lines = String(text).split(/\r?\n/);
  let head = -1;
  for (let i = 0; i < lines.length; i++) {
    if (HEAD_RE.test(lines[i])) {
      head = i;
      break;
    }
  }
  if (head < 0) {
    return { ok: false, error: '没找到「Potential/V, Current/A」表头行，可能不是 CHI 文本导出' };
  }

  const params = {};
  const meta = {
    technique: '',
    unit: 'A',
    columns: ['Potential/V', 'Current/A'],
    source: 'CHI',
  };
  for (let i = 0; i < head && i < 60; i++) {
    const line = lines[i].trim();
    const m = /^([A-Za-z][A-Za-z0-9 ().\/-]*?)\s*=\s*(.+)$/.exec(line);
    if (m) {
      params[m[1].trim()] = m[2].trim();
    } else if (!meta.technique && TECHNIQUE_RE.test(line)) {
      meta.technique = line;
    }
  }

  const rate = Number(params['Scan Rate (V/s)']);
  const rows = [];
  let t = 0;
  let prevE = null;
  for (let i = head + 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/[,\s]+/);
    if (parts.length < 2) continue;
    const e = Number(parts[0]);
    const cur = Number(parts[1]);
    if (!Number.isFinite(e) || !Number.isFinite(cur)) continue;
    if (prevE !== null) t += rate > 0 ? Math.abs(e - prevE) / rate : 1;
    prevE = e;
    rows.push({ t: t, e: e, i: cur });
  }
  if (rows.length < MIN_POINTS) {
    return { ok: false, error: '表头下面只有 ' + rows.length + ' 行数值，不够画一条曲线' };
  }

  meta.date = lines[0] ? lines[0].trim() : '';
  meta.dataPoints = rows.length;
  meta.params = params;
  if (rate > 0) {
    meta.scanRate = rate;
    meta.rates = [rate];
  }
  const initE = Number(params['Init E (V)']);
  if (Number.isFinite(initE)) meta.potential = initE;
  const area = Number(params['Area (cm2)']);
  if (Number.isFinite(area)) meta.area = area;
  return { ok: true, rows: rows, meta: meta };
}
