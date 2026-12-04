# NyquistPad v1 — 锁定方案

> 固态电池 / 聚合物电解质 EIS 的「画等效电路 → 出 Nyquist」单页工具。
> 用途：解释已测谱图（改电路、调参数，看形状怎么变），不是拟合工具。

## 一、已锁定决策

| 项 | 决定 |
|---|---|
| 交付形态 | 零依赖单页 Web（原生 ES modules + SVG + Canvas），`python -m http.server` 即用 |
| 模型范式 | **串并联树**（ZView 语义）：series / parallel / element 三种节点 |
| 求解 | 递归组合 `Z_series = ΣZ`、`Z_parallel = 1/Σ(1/Z)`，**不用 MNA**、无端口/接地 |
| 元件 | `R`、`C`、`L`、`CPE(T,P)`、`Ws(R,T,P)`、`Wo(R,T,P)` |
| 布局 | 自动布局（结构决定位置），不持久化坐标 |
| 插入语义 | ZView 式：以选中元素为基准，前/后 × 串/并 |
| 参数编辑 | 双击元素 → 右侧面板；元素名可改（R1 → Rct） |
| 扫频 | 起频 / 止频 / 每十倍频点数，默认 1e6 → 1e-1、10 |
| 图表 | Nyquist 1:1，刻度 1/2/5×10ⁿ，悬停读数，实测散点叠加 |
| 持久化 | localStorage 自动保存 + JSON 文件导出/导入 |
| 界面 | 中文文案 + 英文技术符号，浅色主题 |

## 二、数据模型

```json
{
  "format": "nyquistpad",
  "version": 1,
  "sweep": { "fHigh": 1000000, "fLow": 0.1, "perDecade": 10 },
  "circuit": {
    "kind": "series",
    "children": [
      { "kind": "element", "el": "R", "name": "Rs", "params": { "R": 10 } },
      { "kind": "parallel", "children": [
        { "kind": "element", "el": "R", "name": "R1", "params": { "R": 200 } },
        { "kind": "element", "el": "CPE", "name": "CPE1", "params": { "T": 1e-5, "P": 0.9 } }
      ]},
      { "kind": "element", "el": "Wo", "name": "Wo1", "params": { "R": 300, "T": 0.1, "P": 0.5 } }
    ]
  },
  "overlay": { "name": "sample", "points": [[f, zr, zi]] }
}
```

id 不落盘，加载时重新分配。`overlay.points` 里的 `zi` 是**原始 Z″**（通常为负），绘图时取 `-zi`。

## 三、元件公式（与 ZView 一致）

| 元件 | Z | 参数 |
|---|---|---|
| R | `R` | R (Ω) |
| C | `1/(iωC)` | C (F) |
| L | `iωL` | L (H) |
| CPE | `1/[T(iω)^P]` | T, P∈(0,1] |
| Ws | `R·tanh((iTω)^P)/(iTω)^P` | R, T, P（P=0.5 即经典 FLW） |
| Wo | `R·ctnh((iTω)^P)/(iTω)^P` | R, T, P |

`(iTω)^P = (Tω)^P·e^{iπP/2}`，避开复数对数主值问题。
低频行为：Ws → 实轴平台 R；Wo → 容性竖直尾 `C = T/R`。

## 四、非目标（v1 明确不做）

Bode 图、参数拟合、PNG/SVG/CSV 导出、ZView `.z` 二进制解析（等样本，先做 txt/csv/粘贴）、
拖拽重排、桥式拓扑、暗色主题、频率标注、多电路对比。

## 五、验收

1. 打开即默认模板 `Rs - (R1∥CPE1) - (R2∥CPE2) - Wo`，能算能画
2. 插入/删除/替换元件；并联组可嵌并联组
3. 改参数曲线实时更新
4. Nyquist 1:1、悬停读数、刻度 1/2/5
5. 导入 ZView `.txt`（f, Z′, Z″）或粘贴三列数字，散点叠加
6. 扫频可改，默认 1e6→1e-1、10 点/decade
7. 刷新不丢；可导出/导入 JSON
8. `node --test` 四条闭式单测全绿

## 六、验证

`tests/core.test.js`：单 R / R+C 串联 / R∥C 半圆 / Ws 低频 → R / Wo 低频 → C=T/R / 扫频点数。
不追求与商用软件逐点一致（用户明确"只做模拟"），只保证公式与组合逻辑不出静默错。
