// 面板取数与剪贴板：错误按 401/403、503、5xx 分类，超时 180s，卸载后不 setState。

export const STATE_URL = '/api/plugin-vitals/state';

/**
 * force：触发后台重扫；signal：面板在卸载或新请求开始时中止。
 * 主动中止抛 code='aborted'（面板静默丢弃），180s 超时仍按采集失败上报。
 */
export async function fetchState(force, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort);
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
      if (signal && signal.aborted) {
        const cancelled = new Error('aborted');
        cancelled.code = 'aborted';
        throw cancelled;
      }
      const aborted = new Error('timeout');
      aborted.code = 'error.collect';
      throw aborted;
    }
    throw cause;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** clipboard 不可用或被拒时退回 execCommand；两条路都断了才返回 false，由调用方把命令文本摆出来让人手选。 */
export async function copyText(text) {
  if (typeof text !== 'string' || text.length === 0) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 回退到 execCommand */
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(area);
  let copied = false;
  try {
    area.select();
    copied = document.execCommand('copy') === true;
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
