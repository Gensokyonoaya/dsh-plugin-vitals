# Plugin Vitals (dsh-plugin-vitals)

Operations companion for local DSH plugins: what is installed, what each plugin really costs in
tokens per request, how often it is used, and whether it should stay.

Read-only collection, advice only. Nothing is enabled, disabled, updated or reconfigured without you.

**Internal tooling — not published to npm.** 0.2.0 is tuned for running against a real profile first.

## What it gathers

| Fact | Source |
| --- | --- |
| Installed plugins and versions | profile `package.json` → `dependencies` |
| Disabled entries | profile and per-bundle `cordis.patch.yml` |
| Tool-surface tokens per request | session log `request/header` records, per-tool schema bytes ÷ 4.45 |
| Usage and failures (30 days) | session log `tool/call` / `tool/result`, joined by `toolCallId` |
| Install/update failures | `$DSH_HOME/logs/plugin-operations/operations.jsonl` |
| Security band and red lines | `dsh-trust-check` CLI, reused until the plugin content changes (version + patch mtime + scanner version fingerprint) |
| Latest version and publish date | npm registry and downloads API (24-hour cache) |

## Scoring

Weighted five dimensions — security 25, benefit 30, cost 25, reliability 10, maintenance 10 —
mapped to grades A≥80, B≥65, C≥50, D<50 and to advice codes:
`P0_SECURITY`, `UPDATE_FAILED`, `DISABLE_CANDIDATE`, `REPLACE_CANDIDATE`, `UPDATE_AVAILABLE`, `WATCH`,
`DISABLE_DECIDED`.

Benefit blends absolute 30-day call count with calls-per-tool density (configurable); cost includes the
SKILL.md description text a plugin injects into the prompt catalog; unverified red lines cap the grade at C
instead of silently scoring above an outright red flag.

## Surfaces

- Tool `plugin_ops` with actions `status|scan|evaluate|cost|usage|market|report|explain|verdict`;
  `scan`/`evaluate` return immediately and scan in the background (add `wait:true` to block)
- Command `/plugin-vitals`
- Sidebar panel 「插件管家」 (read-only: overview, score table, trend, advice)
- Skill `plugin-vitals`: the monthly check-up playbook
- Data under `$DSH_HOME/storages/plugin-vitals/`

## Scope limits (0.2)

No enable/disable, no uninstall, no config edits, no self-score, current profile only, no scheduler,
no tool-registration hook (new plugins appear on the next scan).

MIT © 解天成
