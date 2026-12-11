// E、I 两列的文本导出，认两种表头：
//   辰华 CHI：参数区若干行 + "Potential/V, Current/A" + 逗号分隔，参数区里有 Scan Rate
//   VersaStudio（案例/par/1 那批）：首行就是 "Potential (V)\tCurrent (A)"，TAB 分隔，没有参数区
// 转成和 parseCorrWare 一样的 { ok, rows: [{ t, e, i }], meta }：
// rows 的 t 必须是真秒数，否则 cv.js 用 |dE/dt| 估出来的扫速是「每点伏特」。
// 文本导出不含时间列：有扫速就按 |ΔE| / 扫速 逐点累积；没扫速只能按点序号记时，
// 同时把 meta.timeIsIndex 置真，让界面别把「每点伏特」当扫速显示。

const HEAD_RE = /potential\s*(?:\/\s*v\b|\s*\(\s*v\s*\))[^\n]*current\s*(?:\/\s*a\b|\(\s*a\s*\))/i;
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
    return { ok: false, error: '没找到「Potential/V, Current/A」或「Potential (V) / Current (A)」表头行，可能不是 E、I 两列的文本导出' };
  }

  const params = {};
  const header = lines[head].trim();
  const chiStyle = /potential\s*\//i.test(header);
  const meta = {
    technique: '',
    unit: 'A',
    columns: header.split(/[\t,;]+/).map((s) => s.trim()).filter(Boolean),
    source: chiStyle ? 'CHI' : 'E/I 文本',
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
  const byIndex = !(rate > 0);
  const rows = [];
  let t = 0;
  let prevE = null;
  for (let i = head + 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/[,\s]+/);
    if (parts.length < 2) continue;
    const e = Number(parts[0]);
    const cur = Number(parts[1]);
    if (!Number.isFinite(e) || !Number.isFinite(cur)) continue;
    if (prevE !== null) t += byIndex ? 1 : Math.abs(e - prevE) / rate;
    prevE = e;
    rows.push({ t: t, e: e, i: cur });
  }
  if (rows.length < MIN_POINTS) {
    return { ok: false, error: '表头下面只有 ' + rows.length + ' 行数值，不够画一条曲线' };
  }

  meta.date = head > 0 && lines[0] ? lines[0].trim() : '';
  meta.dataPoints = rows.length;
  meta.params = params;
  meta.timeIsIndex = byIndex;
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
