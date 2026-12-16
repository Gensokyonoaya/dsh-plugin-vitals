# dsh-plugin-vitals（插件管家）

本地 DSH 插件运营项目。产出物是插件包 `bundle/`（公开仓 `dsh-plugin-vitals`），工作区里的 `docs/` 记录
架构、形态透镜口径与运营流程。本会话负责该插件的开发、维护与改进；运营动作（体检、看分、查成本）由插件本身完成，
不依赖任何会话记忆。

## 状态

0.6.1：审查修复——`report out` 只写插件报告目录（或白名单）、token 按 Unicode 码点估算中英文、零调用按未观测口径、`explain` 列出被挡建议的原因、分类硬证据优先且网关不进 leverage、写盘失败重试、串行测试入口与参数表闸门；157 例测试，闸门 selfcheck / ws-check 全绿。

## 文件地图

| 路径 | 内容 |
| --- | --- |
| `bundle/` | 可发布 npm 包 `dsh-plugin-vitals`（零运行时依赖，可选 peer） |
| `bundle/index.js` | host 入口：装配工具、命令、路由、skill |
| `bundle/lib/contract/` | 对外接口：`plugin_ops` 工具、`/plugin-vitals` 命令、`/api/plugin-vitals/state` 路由、skill 注册 |
| `bundle/lib/app/` | 编排：runtime（配置/路径/单飞/后台扫描/持久化/端口注入） |
| `bundle/lib/domain/` | 纯逻辑：评分、形态与透镜、建议码、历史与结账、文本与月报 |
| `bundle/lib/ingest/` | 采集层：inventory / sessions / cost / usage / ops / market / trust（`order` 串行、失败隔离） |
| `bundle/lib/persist/` | 存储层：读写、路径、默认配置与用户覆盖 |
| `bundle/client.js` | 只读面板（侧栏图标 + 中央面板，深/浅色主题 token） |
| `bundle/defaults.json` | 权重、阈值、归属规则、缓存 TTL；用户可用 `config.json` 深合并覆盖 |
| `bundle/skill/SKILL.md` | 每月体检剧本（随包注册为 skill `plugin-vitals`） |
| `docs/DESIGN.md` | 定位、架构、数据与口径、五维公式、6 个建议码、隐私、UI |
| `docs/OPS.md` | 7 天节奏、三个固定动作、读表、排障、发布步骤、停码期 |
| `docs/ARCHIVE.md` | 旧文档（01–09）索引 → `archive/2026-11/dsh-plugin-vitals-docs/` |
| `build/check.mjs` | 项目自检钩子（ws-check 调用） |
| `output/` | 月报导出与验收截图等交付物 |

## 快速开始

```bash
# 安装（工作区内、绝对路径；HMR 开启时重装需先 remove_bundle）
# plugin_manager action=install_bundle target=<workspace>/projects/dsh-plugin-vitals/bundle
```

装好后：侧栏出现「插件管家」面板；斜杠命令 `/plugin-vitals`；Host 工具名 `plugin_ops`（工具名不随命令改名）。

## 关键约束

- 数据只落 `$DSH_HOME/storages/plugin-vitals/`，不进仓库。
- 只读采集：不调用 `plugin_manager` 的变更动作，不改任何插件配置。
- 自评豁免：`dsh-plugin-vitals` 在表里单列、不产建议。
