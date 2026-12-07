// 撤销 / 重做历史栈。不 import app.js：快照怎么取、恢复后怎么重绘都由调用方注入，
// 这样 app.js 仍可以随意拆分而不产生循环依赖。
export function createHistory({ snapshot, apply, limit = 50 }) {
  const undoStack = [];
  const redoStack = [];
  let pending = null;

  function push(snap) {
    undoStack.push(snap || snapshot());
    if (undoStack.length > limit) undoStack.shift();
    redoStack.length = 0;
    pending = null;
  }

  function undo() {
    if (!undoStack.length) return false;
    pending = null;
    redoStack.push(snapshot());
    if (redoStack.length > limit) redoStack.shift();
    apply(undoStack.pop());
    return true;
  }

  function redo() {
    if (!redoStack.length) return false;
    pending = null;
    undoStack.push(snapshot());
    if (undoStack.length > limit) undoStack.shift();
    apply(redoStack.pop());
    return true;
  }

  // 输入框连续打字只算一步：聚焦时记下快照，第一次 input 时才入栈
  function beginEdit(key) {
    pending = { key: key, snap: snapshot() };
  }

  function noteEdit(key) {
    if (!pending || pending.key !== key) return;
    const snap = pending.snap;
    pending = null;
    push(snap);
  }

  return {
    push,
    undo,
    redo,
    beginEdit,
    noteEdit,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
  };
}
