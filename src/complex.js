// 复数最小实现：{ re, im }
export const c = (re = 0, im = 0) => ({ re, im });
export const add = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
export const sub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
export const mul = (a, b) => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
export const div = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
export const scale = (a, s) => ({ re: a.re * s, im: a.im * s });
export const abs = (a) => Math.hypot(a.re, a.im);
export const inv = (a) => div(c(1, 0), a);
export const finite = (a) => Number.isFinite(a.re) && Number.isFinite(a.im);
