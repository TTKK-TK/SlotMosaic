# SlotMosaic · 课表修复台

一间教室临时关闭，至少得挪几场课？SlotMosaic 会先尽量保留参考课表，再在改动数相同的方案里择优。它可以给出可行安排、最优性下界，或指出一组无法同排的课程。

**[打开课表修复台](https://ttkk-tk.github.io/SlotMosaic/)**　·　[完整场景](examples/campus.json)　·　[临时维修](examples/disruption.json)　·　[算法与边界](docs/SOLVER.md)

![工作台内实际求得的维修课表，显示三个移动课程和最优性下界](docs/preview.png)

**[打开教室停用影响图](https://ttkk-tk.github.io/SlotMosaic/resilience/)**。逐个关闭原本开放的 59 个教室时段，34 种情况可以不挪课，22 种至少挪 1 场，另有 1 种至少挪 2 场、2 种至少挪 3 场。点击任一格可查看见证课表。[完整核对方法](docs/RESILIENCE.md)

## 看一次维修如何影响三场课

1. 默认示例有 16 场活动、5 间教室和 3 个教学日。周一第 2 节关闭光学校准室，原本占两节的「暗箱与光路」无法继续按原计划开课。
2. 新课表将「暗箱与光路」移到周一第 3–4 节，「针孔标定」移到周二第 1 节，「透镜比对图谱」移到周二第 3 节。搜索证明至少移动 **3 场**，在只动 3 场的安排里最低偏好代价是 **12 分**。
3. 点「重新开放这个时段」，可以保留全部参考位置，代价回到 3 分。点「三课两时段」再查找冲突组，会看到删除任意一场都能排开，但三场无法同时保留。

在下方选择第一个教学日，可以导出标准日历、CSV 或 JSON。自有数据从本机导入，求解在浏览器工作线程中完成。

点「计算取舍方案」，还可以看到这次维修的全部有效取舍：**3 场 / 12 分、4 场 / 9 分、5 场 / 6 分**。点任一项可查看新增的变动并导出对应课表。[三种方案怎样证明](docs/FRONTIER.md)

## 本地运行

```sh
node tools/serve.mjs
node tools/slot.mjs solve examples/disruption.json > result.json
node tools/slot.mjs verify examples/disruption.json result.json
node tools/slot.mjs core examples/impossible.json
node tools/slot.mjs solve examples/campus.json --format ics --first-day 2028-02-28 > week.ics
node --test
```

启动网页后打开 <http://127.0.0.1:4180>。Node.js 20+ 即可，仓库内已提供编译好的 WebAssembly。独立 C++20 搜索也能编译为原生程序。浏览器会在搜索未完成时区分「已有可行课表」和「尚未找到解」。

| 可以复查什么 | 入口 |
| --- | --- |
| C++ 怎样证明不能再少挪一场 | [搜索内核](core/solver.cpp)和[下界说明](docs/SOLVER.md) |
| 随机时段、设备、容量和连堂是否会冲突 | [180 份小课表](tests/optimality.test.mjs)与独立穷举逐项比对，输出后再次检查每个占用时段 |
| 原课表与维修案例的最优值来自哪里 | [独立 Python 参考](validation/reference.py)和[整数规划模型](validation/milp_reference.py) |

**English.** SlotMosaic repairs room and resource timetables with an explicitly lexicographic objective. A freestanding C++20 search kernel runs natively and as WebAssembly. The project includes bounded search, infeasible-subset explanations, calendar export and independently checked synthetic scenarios.
