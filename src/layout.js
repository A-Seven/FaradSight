export const ELEM_W = 112;
export const ELEM_H = 42;
export const H_GAP = 18;
export const V_GAP = 14;
export const PAD = 12;
export const MARGIN = 20;

function measure(node) {
  if (node.kind === 'element') {
    node._w = ELEM_W;
    node._h = ELEM_H;
    return;
  }
  for (const ch of node.children) measure(ch);
  const n = node.children.length;
  const ws = node.children.map((c) => c._w);
  const hs = node.children.map((c) => c._h);
  if (node.kind === 'series') {
    node._w = ws.reduce((s, v) => s + v, 0) + H_GAP * Math.max(0, n - 1);
    node._h = hs.length ? Math.max.apply(null, hs) : 0;
  } else {
    node._w = (ws.length ? Math.max.apply(null, ws) : 0) + 2 * PAD;
    node._h = hs.reduce((s, v) => s + v, 0) + V_GAP * Math.max(0, n - 1);
  }
}

function place(node, x, y) {
  node._x = x;
  node._y = y;
  node._cx = x + node._w / 2;
  node._cy = y + node._h / 2;
  if (!node.children) return;
  if (node.kind === 'series') {
    let cx = x;
    for (const ch of node.children) {
      place(ch, cx, y + (node._h - ch._h) / 2);
      cx += ch._w + H_GAP;
    }
  } else {
    let cy = y;
    for (const ch of node.children) {
      place(ch, x + (node._w - ch._w) / 2, cy);
      cy += ch._h + V_GAP;
    }
  }
}

function wiresFor(node, out) {
  if (node.kind === 'series') {
    for (let i = 0; i < node.children.length - 1; i++) {
      const a = node.children[i];
      const b = node.children[i + 1];
      out.push([a._x + a._w, a._cy, b._x, b._cy]);
    }
  } else if (node.kind === 'parallel' && node.children.length > 0) {
    const ch = node.children;
    const top = ch[0]._cy;
    const bot = ch[ch.length - 1]._cy;
    out.push([node._x, top, node._x, bot]);
    out.push([node._x + node._w, top, node._x + node._w, bot]);
    for (const cnode of ch) {
      out.push([node._x, cnode._cy, cnode._x, cnode._cy]);
      out.push([cnode._x + cnode._w, cnode._cy, node._x + node._w, cnode._cy]);
    }
  }
  if (node.children) for (const ch of node.children) wiresFor(ch, out);
}

function collect(node, boxes, groups) {
  if (node.kind === 'element') {
    boxes.push({ node, x: node._x, y: node._y, w: node._w, h: node._h });
  } else if (node.kind === 'parallel') {
    groups.push({ node, x: node._x, y: node._y, w: node._w, h: node._h });
  }
  if (node.children) for (const ch of node.children) collect(ch, boxes, groups);
}

export function layoutCircuit(root) {
  measure(root);
  place(root, MARGIN, MARGIN);
  const boxes = [];
  const groups = [];
  collect(root, boxes, groups);
  const wires = [];
  wiresFor(root, wires);
  return {
    width: root._w + MARGIN * 2,
    height: root._h + MARGIN * 2,
    boxes,
    groups,
    wires,
  };
}
