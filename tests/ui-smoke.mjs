// 没有浏览器可用时的启动级冒烟测试：用最小 DOM shim 真实执行 app.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class ClassList {
  constructor(el) { this.el = el; }
  add(...c) { const s = new Set(this.el.className.split(' ').filter(Boolean)); for (const x of c) s.add(x); this.el.className = [...s].join(' '); }
  remove(...c) { const s = new Set(this.el.className.split(' ').filter(Boolean)); for (const x of c) s.delete(x); this.el.className = [...s].join(' '); }
  toggle(c, force) { const has = this.el.className.split(' ').includes(c); const on = force === undefined ? !has : !!force; if (on) this.add(c); else this.remove(c); return on; }
  contains(c) { return this.el.className.split(' ').includes(c); }
}

function makeCtx() {
  const stats = { calls: 0 };
  const target = { stats, font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '', globalAlpha: 1 };
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      return () => { stats.calls++; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.style = {};
    this._text = '';
    this._class = '';
    this.value = '';
    this.parentElement = null;
    this.classList = new ClassList(this);
    this._ctx = null;
  }
  get className() { return this._class; }
  set className(v) { this._class = String(v); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this.children = []; }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); }
  dispatch(t, ev) { for (const fn of this.listeners[t] || []) fn(ev || { stopPropagation() {}, target: this }); }
  remove() {
    if (!this.parentElement) return;
    const i = this.parentElement.children.indexOf(this);
    if (i >= 0) this.parentElement.children.splice(i, 1);
    this.parentElement = null;
  }
  focus() {}
  select() {}
  getBoundingClientRect() { return { width: 760, height: 420, left: 0, top: 0, right: 760, bottom: 420 }; }
  getContext() { if (!this._ctx) this._ctx = makeCtx(); return this._ctx; }
  querySelector(sel) {
    if (sel.startsWith('#')) return null;
    const want = sel.startsWith('.') ? null : sel.toUpperCase();
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    for (const c of this.children) {
      if (cls && c.className.split(' ').includes(cls)) return c;
      if (want && c.tagName === want) return c;
      const deep = c.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }
}

const missing = [];
const registry = new Map();
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const m of html.matchAll(/id="([^"]+)"/g)) {
  registry.set(m[1], new El(m[1] === 'chart' ? 'canvas' : 'div'));
}
const documentShim = {
  body: new El('body'),
  createElement: (t) => new El(t),
  createElementNS: (ns, t) => new El(t),
  getElementById(id) {
    if (!registry.has(id)) { missing.push(id); registry.set(id, new El('div')); }
    return registry.get(id);
  },
};

const storage = new Map();
const localStorageShim = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};

globalThis.document = documentShim;
globalThis.localStorage = localStorageShim;
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
globalThis.addEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.confirm = () => true;
globalThis.alert = () => {};

function host(id) { return documentShim.getElementById(id); }
function all(root, pred, out = []) {
  for (const c of root.children) {
    if (pred(c)) out.push(c);
    all(c, pred, out);
  }
  return out;
}

test('app 启动：默认模板画成 4 个元件、1 个并联组，Nyquist 有绘制', async () => {
  host('chart').parentElement = new El('div');
  await import('../src/app.js');
  await new Promise((r) => setTimeout(r, 30));

  assert.deepEqual(missing, [], 'app 引用了不存在的元素 id: ' + missing.join(', '));

  const svg = host('circuit-host').querySelector('svg');
  assert.ok(svg, '应渲染出 SVG');
  const elems = all(svg, (c) => c.attrs['data-id'] && c.tagName === 'G');
  assert.equal(elems.length, 4, '默认模板应有 4 个元件');

  const calls = host('chart')._ctx.stats.calls;
  assert.ok(calls > 50, '图表应发生绘制调用，实际 ' + calls);

  elems[0].dispatch('click', { stopPropagation() {} });
  const side = host('side-body');
  assert.ok(side.children.length > 0, '侧栏应有内容');
  const inputs = all(side, (c) => c.tagName === 'INPUT');
  assert.ok(inputs.length >= 2, '侧栏应有名称和参数输入框');
  assert.equal(inputs[0].value, 'Rs', '第一个元件是 Rs');

  const before = host('chart')._ctx.stats.calls;
  inputs[0].value = 'Rs_modified';
  inputs[0].dispatch('input');
  assert.ok(host('chart')._ctx.stats.calls > before, '改名后应重绘');

  const app = await import('../src/app.js');
  const zBefore = app.__getState().sim[0];
  assert.ok(zBefore.zr > 9 && zBefore.zr < 11, 'Rs=10 时 1e6 Hz 实部约 10，实际 ' + zBefore.zr);

  const side1 = host('side-body');
  const typeSel = all(side1, (c) => c.tagName === 'SELECT')[0];
  assert.ok(typeSel, '应有类型下拉框');
  typeSel.value = 'C';
  typeSel.dispatch('change');
  const zAfter = app.__getState().sim[0];
  assert.ok(zAfter.zr < 5, '把 Rs 改成 C 后 1e6 Hz 实部应大幅下降，实际 ' + zAfter.zr);

  const side2 = host('side-body');
  const buttons = all(side2, (c) => c.tagName === 'BUTTON');
  const par = buttons.find((b) => b.textContent === '并联 →');
  assert.ok(par, '应有“并联 →”按钮');
  par.dispatch('click');
  const svg2 = host('circuit-host').querySelector('svg');
  const elems2 = all(svg2, (c) => c.attrs['data-id'] && c.tagName === 'G');
  assert.equal(elems2.length, 5, '并联插入后应有 5 个元件');

  // 框选放大 → 复位按钮进入 active；点复位后恢复
  const zoomBtn = host('btn-zoom-reset');
  const canvas = host('chart');
  const drawBefore = canvas._ctx.stats.calls;
  canvas.dispatch('mousedown', { button: 0, clientX: 200, clientY: 220 });
  canvas.dispatch('mousemove', { clientX: 430, clientY: 360 });
  canvas.dispatch('mouseup', {});
  assert.ok(zoomBtn.className.split(' ').includes('active'), '框选放大后应标记为已放大');
  assert.ok(canvas._ctx.stats.calls > drawBefore, '放大后应重绘');
  zoomBtn.dispatch('click');
  assert.ok(!zoomBtn.className.split(' ').includes('active'), '复位后应清除放大标记');
});
