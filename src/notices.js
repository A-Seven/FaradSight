// 页面内非阻塞提示：替代 window.alert，尤其在 CV / 极化 / Bode 模式下也能看到
import { el } from './dom.js';

const MAX_NOTICES = 3;
const DEFAULT_TIMEOUT = 6000;

// kind: 'error'（默认，红色）| 'warn'（琥珀色）；timeout <= 0 表示不自动关闭
export function notice(message, { kind = 'error', timeout = DEFAULT_TIMEOUT } = {}) {
  const box = document.getElementById('notices');
  if (!box) return;

  const item = el('div', 'notice notice-' + kind);
  item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  item.appendChild(el('span', 'notice-text', message));

  const close = el('button', 'notice-x', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭提示');
  close.addEventListener('click', () => item.remove());
  item.appendChild(close);

  box.appendChild(item);
  while (box.children.length > MAX_NOTICES) box.children[0].remove();

  if (timeout > 0) {
    const timer = setTimeout(() => item.remove(), timeout);
    // 测试环境下不让定时器拖住进程；浏览器里 setTimeout 返回数字，没有 unref
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
}
