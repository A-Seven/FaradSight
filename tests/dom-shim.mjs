// 没有浏览器时用的最小 DOM shim：真实执行 app.js，并留下句柄给测试用。
// 只实现 app 真正用到的部分（classList、事件、canvas 上下文、SVG 属性、ResizeObserver）。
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

export class El {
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
  insertBefore(c, ref) {
    const i = this.children.indexOf(ref);
    if (i < 0) return this.appendChild(c);
    this.children.splice(i, 0, c);
    c.parentElement = this;
    return c;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); }
  dispatch(t, ev) { for (const fn of this.listeners[t] || []) fn(ev || { stopPropagation() {}, target: this }); }
  click() { this.dispatch('click', { stopPropagation() {}, target: this }); }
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

export const missing = [];
export const windowListeners = {};
export const registry = new Map();
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// 连标签上的 hidden 属性一起认，否则 shim 里的浮层永远是"打开"的
for (const m of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
  const node = new El(m[1] === 'chart' ? 'canvas' : 'div');
  if (/\shidden(\s|>|=)/.test(m[0])) node.hidden = true;
  registry.set(m[1], node);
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
globalThis.addEventListener = (type, fn) => {
  (windowListeners[type] || (windowListeners[type] = [])).push(fn);
};
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.confirm = () => true;
globalThis.alert = () => {};

export function host(id) { return documentShim.getElementById(id); }

// 派发 window 级事件（app 的 Ctrl+Z 监听靠它测）
export function dispatchWindow(type, ev) {
  for (const fn of windowListeners[type] || []) fn(ev);
}

export function all(root, pred, out = []) {
  for (const c of root.children) {
    if (pred(c)) out.push(c);
    all(c, pred, out);
  }
  return out;
}

// 启动 app：canvas 的父元素要存在，否则尺寸探测会炸
export async function bootApp() {
  host('chart').parentElement = new El('div');
  const app = await import('../src/app.js');
  await new Promise((r) => setTimeout(r, 30));
  return app;
}
