// 把当前拟合（电路 + 实测频率）导出成制表符文本：参数在 # 注释里，
// 数据区与导入格式兼容，可再用 FaradSight 当阻抗表打开。
import { evaluate } from './circuit.js';
import { describe } from './ecm-library.js';
import { paramsOf } from './fit.js';

const num = (v) => (Number.isFinite(v) ? String(+v.toPrecision(10)) : '');

export function buildFitText({ circuit, points, dropped = [], name = '' }) {
  const pts = (points || []).filter(
    (p) => p && Number.isFinite(p.f) && Number.isFinite(p.zr) && Number.isFinite(p.zi),
  );
  const droppedSet = new Set(dropped || []);
  const zs = evaluate(circuit, pts.map((p) => p.f));
  let ssr = 0;
  let used = 0;
  const lines = [];
  lines.push('# FaradSight fit export');
  if (name) lines.push('# source: ' + name);
  lines.push('# circuit: ' + describe(circuit));
  for (const s of paramsOf(circuit)) {
    const v = s.node.params[s.key];
    lines.push('#   ' + s.name + '.' + s.key + ' = ' + num(v) + (s.unit ? ' ' + s.unit : ''));
  }
  const excluded = pts.filter((p) => droppedSet.has(p)).length;
  const header = [
    "Freq(Hz)", "Z'(meas)", "Z''(meas)", "Z'(fit)", "Z''(fit)",
    'Residual_Re', 'Residual_Im', 'Zmag_meas', 'Zmag_fit', 'RelErr', 'Used',
  ].join('\t');
  // 先算 RMS 再写注释，所以数据行暂存在 rows 里
  const rows = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const z = zs[i];
    const haveFit = z && z.ok !== false && Number.isFinite(z.zr) && Number.isFinite(z.zi);
    const isDropped = droppedSet.has(p);
    const magM = Math.hypot(p.zr, p.zi);
    const magF = haveFit ? Math.hypot(z.zr, z.zi) : NaN;
    let rel = NaN;
    if (haveFit) {
      const dr = z.zr - p.zr;
      const di = z.zi - p.zi;
      rel = magM > 0 ? Math.hypot(dr, di) / magM : NaN;
      if (!isDropped && magM > 0) {
        ssr += (dr * dr + di * di) / (magM * magM);
        used++;
      }
    }
    const cols = [
      num(p.f), num(p.zr), num(p.zi),
      haveFit ? num(z.zr) : '', haveFit ? num(z.zi) : '',
      haveFit ? num(z.zr - p.zr) : '', haveFit ? num(z.zi - p.zi) : '',
      num(magM), haveFit ? num(magF) : '',
      haveFit ? num(rel) : '',
      isDropped ? '0' : '1',
    ];
    rows.push(cols.join('\t'));
  }
  lines.push('# points: ' + pts.length + ' total, ' + excluded + ' excluded by identify');
  if (used) {
    const rms = Math.sqrt(ssr / (2 * used));
    lines.push('# normalized RMS (used points): ' + (rms * 100).toPrecision(4) + '%');
  } else {
    lines.push('# normalized RMS (used points): -');
  }
  lines.push('# residual = (Z_fit - Z_measured) / |Z_measured|, normalized RMS = sqrt(sum(|dZ|^2/|Z|^2)/(2*n))');
  lines.push(header);
  lines.push(...rows);
  return lines.join('\n') + '\n';
}
