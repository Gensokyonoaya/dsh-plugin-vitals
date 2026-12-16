/** 版本比较：纯函数，market 采集与维护维度共用。 */

function compareVersions(a, b) {
  const pa = String(a ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = String(b ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function minorBehind(installed, latest) {
  const p = (v) => String(v ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const [aMajor, aMinor] = p(installed);
  const [bMajor, bMinor] = p(latest);
  if (!Number.isFinite(aMajor) || !Number.isFinite(bMajor)) return 0;
  if (bMajor > aMajor) return (bMajor - aMajor) * 12;
  return Math.max(0, bMinor - aMinor);
}

export { minorBehind, compareVersions };
