# FaradSight

画等效电路 → 出 Nyquist / Bode；也能导入 CorrWare 的极化与 CV 曲线看图。零依赖单页应用，面向固态电池 / 聚合物电解质 EIS 的谱图解释。

## 启动

**Windows 双击 `start.py`**。

也可以在终端：

```bash
python start.py            # 自动选端口（3000 起）并打开浏览器
python start.py 8080       # 指定端口
python start.py --no-open  # 只起服务，不开浏览器
```

bash / macOS / WSL 用 `./start.sh`。也可以直接 `python -m http.server 3000`，效果一样（少了自动选端口和打开浏览器）。

`start.bat` 是等价的批处理版本；部分 Windows 会在启动时弹一次“无法验证发布者”（对 .bat 的附件检查），点“运行”即可。

不要双击 `index.html`：ES modules 在 `file://` 下会被 CORS 拦掉，必须走 http。

没有构建步骤，没有 npm 依赖。Node 只用来跑测试：`npm test`（75 条）。

## 用法

- 默认就是 `Rs - (R1∥CPE1) - W` 模板，改参数曲线实时变。
- 左侧是 Nyquist（铺满左栏），右上画电路，右下改参数。
- 图上**拖动框选**放大，**滚轮**缩放，或用右上 **＋ / －**；**双击**或“⟲ 复位”回到全景。
- 点图中元件 → 右侧改名称、类型、参数，每次改动曲线立刻重算；双击直接跳到输入框。
- “串联 / 并联”四个按钮以选中元件为基准插入（ZView 语义：并联会包成组，串联父级里并联会加分支）。
- 顶部“导入实测数据”支持 ZPlot `.z`（ZPLOT2 ASCII）、ZView `.txt`、CSV，或粘贴三列数字。
- 等效电路栏的“识别电路”：拿导入的实测数据在 13 个候选等效电路里挑最可能的（归一化残差 + BIC 排序），点一行就把该电路和拟合出的参数装到画布；识别时剔除的离群点在图上标红，面板里可恢复。
- 等效电路栏的“拟合当前电路”：打开约束面板，可改各参数初值、勾“固定”、设上下限；拟合结果给出归一化残差、±1σ、95% CI、强相关（|ρ|≥0.7）以及“贴边界/退化/误差不可估”标记，结果可撤销。
- 顶部“↶ 撤销 / ↷ 重做”（Ctrl+Z / Ctrl+Shift+Z）回退改参数、插入、删除和导入；连续打字只算一步。
- 顶部页签 **Nyquist / Bode / 极化 I–t / CV**：阻抗三张图共用一套电路；导入 CorrWare `.cor` 时按数据自动进极化或 CV 视图；E、I 两列的文本导出（CHI 的 `Potential/V, Current/A`，或 VersaStudio 的 `Potential (V) / Current (A)`）也按内容自动分流；后者没有时间列，扫速显示为未知。
- 极化 I–t：I₀ 可在前五个采样点中选（默认第 1 点）；末段同时检查前后窗漂移和窗内线性趋势，给出“末段平缓/稳态”判定；电流单位可在 A 与 A/cm² 之间切换（按文件里的 Surface Area 换算，没有 Surface Area 时保持原单位）。
- 右上「1:1 / 铺满」切换比例：宽屏默认 1:1（等比例），窄屏默认铺满；判断半圆形状前切回 1:1。
- “保存 JSON / 打开 JSON”换机器用；日常改动自动保存 localStorage（只存电路、扫频、阻抗实测点；极化 / CV 数据不保存）。
- 等效电路栏的「导出拟合 TXT」（仅 Nyquist 模式显示）：把当前电路在实测频率上的拟合曲线（实测与拟合的 Z′/Z″、残差、是否参与拟合）连同电路和参数导出为制表符 TXT，可直接再导入。

## 支持的元件

| 元件 | Z | 参数 |
|---|---|---|
| R | `R` | R (Ω) |
| C | `1/(iωC)` | C (F) |
| L | `iωL` | L (H) |
| CPE | `1/[T(iω)^P]` | T, P |
| Ws | `R·tanh((iTω)^P)/(iTω)^P` | R, T, P（P=0.5 为经典有限长） |
| Wo | `R·ctnh((iTω)^P)/(iTω)^P` | R, T, P |
| W | `σ(1−j)/√ω` 半无限 Warburg | σ (Ω·s^-0.5)。ZView 没有这个元件，是理想化写法 |

## 文件

- `src/elements.js` 元件阻抗
- `src/circuit.js` 树求值 / 插入 / 删除 / 校验
- `src/sweep.js` 对数扫频（上限 20000 点）
- `src/layout.js` 电路图自动布局
- `src/circuit-view.js` SVG 渲染
- `src/nyquist.js` Canvas 图表（1:1 / 铺满、1/2/5 刻度、悬停读数、缩放平移）
- `src/axis.js` 1/2/5 刻度（Bode、CV 共用）
- `src/bode.js` Bode 三块面板（|Z|、相位、残差）
- `src/polar-view.js` 极化 I–t 绘图
- `src/cv.js` 循环伏安：拆扫描段、圈统计、I–E 图
- `src/cor.js` CorrWare `.cor` 解析 + 极化关键量 + 电流单位换算
- `src/import-format.js` ZPlot / 表格解析
- `src/chi-text.js` E、I 两列文本导出解析（CHI / VersaStudio，有扫速才补时间列）
- `src/store.js` localStorage + JSON/文本下载
- `src/dom.js` DOM helper（`$` / `el` / `clampTip` 悬停框边界）
- `src/history.js` 撤销/重做历史栈
- `src/files.js` 文件读取（`.cor` 按 Windows-1252）
- `src/identify-view.js` 识别结果面板
- `src/notices.js` 右上角非阻塞提示（替代 alert）
- `src/ecm-library.js` 13 个候选等效电路模板
- `src/fit.js` 非线性最小二乘（LM + BIC + 可选协方差/误差）
- `src/identify.js` 跑候选库、排序、出结论句
- `src/fit-view.js` 当前电路拟合面板（初值/固定/上下限 + 误差结果）
- `src/export-fit.js` 拟合数据与参数导出为 TXT
