# 关键参数（自动生成）

> 本文件由 `node build/params.mjs --write` 从 `bundle/defaults.json` 生成，**请勿手改**。
> 想调数值就改 defaults.json 或用户 config.json，再重建本文件；CI 会校验两者一致。

DESIGN.md 讲「为什么这样定」，本文件只讲「现在是多少」——两者都被机器校验。

<!-- params:begin -->
| 参数 | 取值 |
| --- | --- |
| 评分权重 | security 25 / benefit 30 / cost 25 / reliability 10 / maintenance 10 |
| 等级阈值 | A≥80 / B≥65 / C≥50 / D≥0 |
| 安全分档 | green 100 / yellow 65 / red 30 / 未测 55 / 未核实红线 −20 |
| 效益分档 | 未测 60，essential 下限 70，窗口 30 天 |
| 成本曲线 | 软上限 2000 / 硬上限 6000 / 软段扣 20 分；4.45 B/token；高频下限 500 次→50 分 |
| 可靠性 | 错误率线性，安装失败每次 −15，下限 40 |
| 维护分档 | ≤30天 100 / ≤90天 85 / ≤180天 70 / ≤365天 50 / ≤null天 30；无源 60；落后 ≥2 minor −10 |
| 宽限期 | 新装 30 天；闲置 14 天（≤3 次且 >1500 token）；停用候选 30 天 |
| 形态/组合阈值 | strategic 占比 25%；leverage ≥1500 token；环比基线 7 天 / 下限 200 token / 报警 50%；同组百分位 ≥5 |
| 软预算 | 24000 token/请求 |
| 治理时钟 | 冷却 7 天；daily 保留 120 条；period 保留 200 条 |
| 缓存 | trust 30 天 / market 24 小时 / usage 6 小时 |
| 会话扫描上限 | 64MB / 400 文件 |
| trust 超时 | 全量 600s；单包 180s；并发 2 |
<!-- params:end -->
