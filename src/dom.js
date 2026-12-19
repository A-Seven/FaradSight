// 最小 DOM helper。$ 每次都重新查：renderSide 会重建整块节点，缓存会指向已脱离文档的旧元素。
export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

// 把悬停读数框限制在画布内：靠近右边/下边时往左/上收，避免框被裁掉。
// CSS 里 .tip 用 translateY(-100%)，所以 style.top 表示框的底边。
export function clampTip(tip, canvas) {
  if (!tip || !canvas) return;
  const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
  const cw = canvas.clientWidth || (rect && rect.width) || 0;
  const ch = canvas.clientHeight || (rect && rect.height) || 0;
  const tw = tip.offsetWidth || 0;
  const th = tip.offsetHeight || 0;
  const pad = 4;
  const gap = 6;
  let left = parseFloat(tip.style.left);
  let top = parseFloat(tip.style.top);
  if (!Number.isFinite(left)) left = pad;
  if (!Number.isFinite(top)) top = pad + th;
  if (cw > 0) {
    if (left + tw > cw - gap) left = cw - gap - tw;
    if (left < pad) left = pad;
  }
  if (ch > 0) {
    if (top > ch - gap) top = ch - gap;
    if (top - th < pad) top = pad + th;
    if (top > ch - gap) top = ch - gap;
  }
  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(top) + 'px';
}
