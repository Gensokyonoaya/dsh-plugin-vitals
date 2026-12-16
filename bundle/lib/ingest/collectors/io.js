/**
 * 采集层的端口门面：ingest 不 import persist，读写能力由 app 注入到 runtime.io，
 * 配置由 app 注入到 runtime.configOf —— 采集器因此可以塞假 io 单测。
 */
export function io(runtime) {
  if (!runtime?.io) throw new Error('runtime.io 未注入：app 层负责提供读写端口');
  return runtime.io;
}

export async function configOf(runtime) {
  if (typeof runtime?.configOf === 'function') return runtime.configOf();
  return runtime.config ?? {};
}
