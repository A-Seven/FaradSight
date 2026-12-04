import { c, div, mul, scale, abs, inv } from './complex.js';

// (i·T·ω)^P = (Tω)^P · e^{iπP/2}
function powIT(w, T, P) {
  const m = Math.pow(Math.max(T * w, 0), P);
  const th = (Math.PI * P) / 2;
  return c(m * Math.cos(th), m * Math.sin(th));
}

// tanh(z) = (e^{2z} - 1) / (e^{2z} + 1)，Re(z) > 10 时饱和为 1
function tanh(a) {
  if (a.re > 10) return c(1, 0);
  const e2 = Math.exp(2 * a.re);
  const co = Math.cos(2 * a.im);
  const si = Math.sin(2 * a.im);
  const er = e2 * co;
  const ei = e2 * si;
  return div(c(er - 1, ei), c(er + 1, ei));
}

export const TYPES = {
  R: {
    label: 'R',
    cn: '电阻',
    params: [{ key: 'R', label: 'R', unit: 'Ω', def: 100, min: 0 }],
    formula: 'Z = R',
    z: (p) => c(p.R, 0),
  },
  C: {
    label: 'C',
    cn: '电容',
    params: [{ key: 'C', label: 'C', unit: 'F', def: 1e-6, min: 0 }],
    formula: 'Z = 1/(iωC)',
    z: (p, w) => c(0, -1 / (w * p.C)),
  },
  L: {
    label: 'L',
    cn: '电感',
    params: [{ key: 'L', label: 'L', unit: 'H', def: 1e-3, min: 0 }],
    formula: 'Z = iωL',
    z: (p, w) => c(0, w * p.L),
  },
  CPE: {
    label: 'CPE',
    cn: '常相位元件',
    params: [
      { key: 'T', label: 'T', unit: 'F·s^(P−1)', def: 1e-5, min: 0 },
      { key: 'P', label: 'P', unit: '', def: 0.9, min: 0.01, max: 1 },
    ],
    formula: 'Z = 1/[T(iω)^P]',
    z: (p, w) => inv(scale(powIT(w, 1, p.P), p.T)),
  },
  Ws: {
    label: 'Ws',
    cn: 'Warburg（短路端）',
    params: [
      { key: 'R', label: 'R', unit: 'Ω', def: 1000, min: 0 },
      { key: 'T', label: 'T', unit: 's', def: 0.1, min: 0 },
      { key: 'P', label: 'P', unit: '', def: 0.5, min: 0.01, max: 1 },
    ],
    formula: 'Z = R·tanh((iTω)^P)/(iTω)^P',
    z: (p, w) => {
      const x = powIT(w, p.T, p.P);
      if (abs(x) < 1e-12) return c(p.R, 0);
      return scale(div(tanh(x), x), p.R);
    },
  },
  Wo: {
    label: 'Wo',
    cn: 'Warburg（开路端）',
    params: [
      { key: 'R', label: 'R', unit: 'Ω', def: 300, min: 0 },
      { key: 'T', label: 'T', unit: 's', def: 0.1, min: 0 },
      { key: 'P', label: 'P', unit: '', def: 0.5, min: 0.01, max: 1 },
    ],
    formula: 'Z = R·ctnh((iTω)^P)/(iTω)^P',
    z: (p, w) => {
      const x = powIT(w, p.T, p.P);
      const d = mul(x, tanh(x));
      if (abs(d) < 1e-300) return c(Infinity, 0);
      return scale(div(c(1, 0), d), p.R);
    },
  },
  W: {
    label: 'W',
    cn: 'Warburg（半无限）',
    params: [{ key: 'S', label: 'σ', unit: 'Ω·s^-0.5', def: 350, min: 0 }],
    formula: 'Z = σ(1−j)/√ω',
    z: (p, w) => scale(c(1, -1), p.S / Math.sqrt(Math.max(w, 1e-300))),
  },
};

export const TYPE_KEYS = Object.keys(TYPES);

export function fmtNum(v) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e5) return String(+v.toPrecision(4));
  const e = Math.floor(Math.log10(a));
  const m = v / Math.pow(10, e);
  return `${+m.toFixed(3)}e${e}`;
}

export function summary(node) {
  const t = TYPES[node.el];
  return t.params.map((p) => `${p.label}=${fmtNum(node.params[p.key])}`).join(' ');
}
