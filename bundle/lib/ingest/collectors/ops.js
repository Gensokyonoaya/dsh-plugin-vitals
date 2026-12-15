/**
 * 安装/更新运维：从 $DSH_HOME/logs/plugin-operations/operations.jsonl 里读。
 *
 * 失败判定：同 runId 只有 started 没有 settled，或 settled 的 exitCode ≠ 0。
 * 只统计，不据此自动重试 —— 重试是用户的事。
 */
import { io } from './io.js';

function packageOf(command) {
  const target = String(command?.target ?? '');
  const at = target.lastIndexOf('@');
  if (at > 0) return target.slice(0, at);
  return target;
}

export default {
  id: 'ops',
  order: 60,
  label: { zh: '安装运维', en: 'Install operations' },

  async collect({ runtime }) {
    const text = await io(runtime).readText(runtime.paths.operationsLog, '');
    if (!text) {
      return { facts: { runs: 0, byPackage: {} }, warnings: ['没有 plugin-operations 日志（可能还没装过插件）'] };
    }
    const runs = new Map();
    let lines = 0;
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      lines += 1;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      const command = record.pluginCommand ?? {};
      const runId = record.runId ?? command.id ?? `${command.time}:${command.target}`;
      const entry = runs.get(runId) ?? {
        runId,
        action: command.action ?? 'unknown',
        target: command.target ?? '',
        version: command.version ?? null,
        started: false,
        settled: false,
        exitCode: null,
        at: command.time ?? null,
      };
      if (command.phase === 'started') entry.started = true;
      if (command.phase === 'settled') {
        entry.settled = true;
        entry.exitCode = command.exitCode ?? null;
      }
      if (command.time) entry.at = command.time;
      runs.set(runId, entry);
    }

    const byPackage = {};
    let failures = 0;
    for (const entry of runs.values()) {
      const name = packageOf(entry);
      if (name === '') continue;
      const failed = entry.started && (!entry.settled || (entry.exitCode !== null && entry.exitCode !== 0));
      const bucket = (byPackage[name] ??= {
        package: name,
        runs: 0,
        failures: 0,
        lastFailureAt: null,
        lastAction: null,
        installedAt: null,
      });
      bucket.runs += 1;
      bucket.lastAction = entry.action;
      // 本机安装时间：成功 settle 的 add/install/install_bundle 里最近的一次。
      // 「新装宽限期」必须用它，而不是 npm 的 publishedAt —— 否则插件每两周发个 patch，
      // 闲置重型插件就能永久躲过 IDLE_EXPENSIVE 审查（第三轮 D9）。
      const installed =
        entry.settled && (entry.exitCode === null || entry.exitCode === 0) && /^(add|install|install_bundle)$/.test(String(entry.action));
      if (installed && entry.at && (bucket.installedAt === null || entry.at > bucket.installedAt)) {
        bucket.installedAt = entry.at;
      }
      if (failed) {
        failures += 1;
        bucket.failures += 1;
        if (entry.at && (bucket.lastFailureAt === null || entry.at > bucket.lastFailureAt)) {
          bucket.lastFailureAt = entry.at;
        }
      }
    }

    return { facts: { lines, runs: runs.size, failures, byPackage }, warnings: [] };
  },
};
