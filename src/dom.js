// 最小 DOM helper。$ 每次都重新查：renderSide 会重建整块节点，缓存会指向已脱离文档的旧元素。
export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
