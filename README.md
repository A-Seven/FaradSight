# NyquistPad

画等效电路 → 出 Nyquist。零依赖单页应用，面向固态电池 / 聚合物电解质 EIS 的谱图解释。

## 启动

**Windows 双击 `start.py`**（会开一个控制台窗口，约 1 秒后自动打开浏览器）。

也可以在终端：

```bash
python start.py            # 自动选端口（3000 起）并打开浏览器
python start.py 8080       # 指定端口
python start.py --no-open  # 只起服务，不开浏览器
```

bash / macOS / WSL 用 `./start.sh`。也可以直接 `python -m http.server 3000`，效果一样（少了自动选端口和打开浏览器）。

`start.bat` 是等价的批处理版本；部分 Windows 会在启动时弹一次“无法验证发布者”（对 .bat 的附件检查），点“运行”即可。

不要双击 `index.html`：ES modules 在 `file://` 下会被 CORS 拦掉，必须走 http。

没有构建步骤，没有 npm 依赖。Node 只用来跑测试。

## 用法

- 默认就是 `Rs - (R1∥CPE1) - (R2∥CPE2) - Wo` 模板，改参数曲线实时变。
- 左侧是 Nyquist（铺满左栏），右上画电路，右下改参数。
- 图上**拖动框选**放大，**滚轮**缩放，或用右上 **＋ / －**；**双击**或“⟲ 复位”回到全景。比例始终 1:1。
- 点图中元件 → 右侧改名称、类型、参数，每次改动曲线立刻重算；双击直接跳到输入框。
- “串联 / 并联”四个按钮以选中元件为基准插入（ZView 语义：并联会包成组，串联父级里并联会加分支）。
- 顶部“导入实测数据”支持 ZPlot `.z`（ZPLOT2 ASCII）、ZView `.txt`、CSV，或粘贴三列数字。
- “保存 JSON / 打开 JSON”换机器用；日常改动自动存 localStorage，刷新不丢。

## 支持的元件

| 元件 | Z | 参数 |
|---|---|---|
| R | `R` | R (Ω) |
| C | `1/(iωC)` | C (F) |
| L | `iωL` | L (H) |
| CPE | `1/[T(iω)^P]` | T, P |
| Ws | `R·tanh((iTω)^P)/(iTω)^P` | R, T, P（P=0.5 为经典有限长） |
| Wo | `R·ctnh((iTω)^P)/(iTω)^P` | R, T, P |

## 测试

```bash
npm test
```

含真实 `.z` 样本（`tests/fixtures/11-16-1.z`，71 点，1e6→0.1 Hz）的解析回归。

## 文件

- `src/elements.js` 元件阻抗
- `src/circuit.js` 树求值 / 插入 / 删除 / 校验
- `src/sweep.js` 对数扫频
- `src/layout.js` 电路图自动布局
- `src/circuit-view.js` SVG 渲染
- `src/nyquist.js` Canvas 图表（1:1、1/2/5 刻度、悬停读数）
- `src/import-format.js` ZPlot / 表格解析
- `src/store.js` localStorage + JSON
- `PLAN.md` 锁定方案与验收
