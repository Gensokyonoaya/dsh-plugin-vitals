// 面板取数与剪贴板：错误按 401/403、503、5xx 分类，超时 180s，卸载后不 setState。

export const STATE_URL = '/api/plugin-vitals/state';

export async function fetchState(force) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  try {
    const response = await fetch(`${STATE_URL}${force ? '?force=1' : ''}`, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const detail = body && typeof body.error === 'string' ? body.error : '';
      const failure = new Error(detail || `HTTP ${response.status}`);
      failure.status = response.status;
      failure.code =
        response.status === 401 || response.status === 403
          ? 'error.auth'
          : response.status === 503
            ? 'error.unavailable'
            : response.status >= 500
              ? 'error.collect'
              : 'error.http';
      throw failure;
    }
    return await response.json();
  } catch (cause) {
    if (cause && cause.name === 'AbortError') {
      const aborted = new Error('timeout');
      aborted.code = 'error.collect';
      throw aborted;
    }
    throw cause;
  } finally {
    clearTimeout(timer);
  }
}

export async function copyText(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 回退到下方的手动方式 */
  }
  return false;
}
