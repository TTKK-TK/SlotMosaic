# 棱镜工坊开放周

三个案例里的课程、场地和教学席都为本项目编写。原排课和维修情景共用 16 场活动、5 间教室、3 天、每天 4 节。两份文件的 `calendarId` 都是 `prism-open-week`，同一场活动在调整前后可沿用同一个日历标识。

| 输入 | 要解决的问题 | 已证明的结果 |
| --- | --- | --- |
| [campus.json](../examples/campus.json) | 原排课能否原样保留？ | 挪动 0 场，偏好代价 3。 |
| [disruption.json](../examples/disruption.json) | 周一第 2 节维修光学校准室，最少挪动几场？ | 挪动 3 场，同为 3 场时最低代价为 12。 |
| [impossible.json](../examples/impossible.json) | 两间教室、三个不同的教学席，能否在两节内排完三场工作坊？ | 无解。删除任意一场，余下两场均可排。 |

## 周一为什么要连挪三场

原排课里只有「地纹制图」带来代价。它周一第 1 节的时段代价为 1，在阶梯展演厅上课又比首选的制图教室多 2。原排课所有人都能照常上课，因此优先保留已有安排时，总数是 0 场挪动、代价 3。

维修只在 `prism` 的停用清单中增加了 `{"day":0,"period":1}`。这是从 0 计数的周一第 2 节，即 09:50–10:35。两节连堂按相邻节次占用教室，原定 09:00 开始的「暗箱与光路」也受到影响。

| 场次 | 原排课 | 维修后最优排课 | 新时段代价 |
| --- | --- | --- | ---: |
| 暗箱与光路 `darkbox` | 周一第 1–2 节 | 周一第 3–4 节 | 4 |
| 针孔标定 `pinhole` | 周一第 3 节 | 周二第 1 节 | 2 |
| 透镜比对图谱 `lenses` | 周二第 1 节 | 周二第 3 节 | 3 |

这三场都需要 `optics`，只有光学校准室具备。暗箱课只有两个可选开课时段，向后挪两节便占了针孔课的位置。针孔课唯一剩余时段又占了透镜课的位置，故少于 3 场挪动一定无解。

若全表只挪这 3 场，透镜课剩下周二第 2 节和第 3 节可用，代价分别为 4 和 3。它另一个代价为 0 的星期三时段已有「日影刻度试验」。选周二第 3 节，代价合计为 `4 + 2 + 3 + 3 = 12`。

也可以让透镜课占周三第 1 节，同时把日影课移到周三第 2 节。该安排的代价降到 9，但挪动增加到 4 场。SlotMosaic 优先比较挪动场数，场数相同时才比较偏好代价。

## 为什么两间教室也排不下

「水尺读图」「堤线折纸」「潮位记谱」属于同一个潮汐组，每场 1 节。两间教室和三个教学席都可用，但潮汐组不能同时参加两场。3 场活动只给了 2 个不同的节次，因此完整集合无解。逐场删除后，任意一对都可各占一节。

## 独立复算

公用命令行运行 C++ 的 WebAssembly 构建。Python 校验器从原始 JSON 重新列出每个时段和教室的组合，检查连续节次、容量、标签、停用时段、教学席和组别冲突。以下命令在仓库根目录运行。

```sh
python validation/make_examples.py --check
node tools/slot.mjs solve examples/disruption.json > disruption-result.json
python validation/reference.py examples/disruption.json --check-result disruption-result.json
node tools/slot.mjs core examples/impossible.json
python -m unittest discover -s validation -p "test_*.py" -v
```

Python 搜索固定每场课的候选顺序。对尚未排的活动，先忽略它们彼此之间的冲突，再分别取最小的「是否挪动、时段与教室代价」。把这些数对相加，就得到不会高估最优结果的下界。达到搜索预算会明确返回 `feasible` 或 `unknown`，只有完整证明才报告 `optimal` 或 `infeasible`。

测试还覆盖 36 份固定随机种子的三场微型案例。它对每个案例逐一枚举全部排法，逐节复核约束，再与带下界的 Python 搜索和 C++ WebAssembly 的结果对照。多个最优解可以有不同的安排，逐场可行性和最优数对需一致。

另外可用 SciPy 的 HiGHS 求解器重算上述三个结果。本次使用 Python 3.14.6 和 SciPy 1.18.1。每个允许的放置创建一个 0–1 变量，每场恰好选一个，每个房间、教学席和组别在每节最多出现一次。第一次求解最少挪动数，固定该数值后再求最低偏好代价。

```sh
python validation/milp_reference.py examples/campus.json examples/disruption.json examples/impossible.json
```

三份公开案例和 36 份微型案例全部得到了相同的可行状态和最优数对。HiGHS 与标准库搜索共享 Python 生成的候选放置，分别采用整数规划和分支搜索，最终排课另用原始约束逐项检查。运行网页、命令行和标准库测试均无需安装 SciPy。
