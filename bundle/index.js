/**
 * 插件管家 Host 半边装配。
 *
 * 只做装配：所有能力都在 lib/ 下的模块里，便于单测、也便于后续替换某一个表面
 * （工具 / 命令 / 路由 / 面板 / skill）而不动其它。
 * 每个表面单独 inject 对应服务：某个服务缺失时只丢一个表面，不影响插件整体。
 */
import { createRuntime } from './lib/app/runtime.js';
import { registerTool } from './lib/contract/tool.js';
import { registerCommand } from './lib/contract/command.js';
import { registerRoutes } from './lib/contract/routes.js';
import { registerSkill } from './lib/contract/skill.js';

/** patch 行里的 name 决定加载的包，这里导出便于宿主日志显示。 */
export const name = 'dsh-plugin-vitals';

function injectSurface(ctx, services, run, logger) {
  try {
    ctx.inject(services, (sctx) => {
      try {
        run(sctx);
      } catch (error) {
        logger.warn(`[plugin-vitals] 表面装配失败：${error instanceof Error ? error.message : String(error)}`);
      }
    });
  } catch (error) {
    logger.warn(`[plugin-vitals] inject ${services.join(',')} 失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

export function apply(ctx, config = {}) {
  const runtime = createRuntime(ctx, config ?? {});
  runtime.disposers = [];
  const logger = runtime.logger;

  injectSurface(ctx, ['tools'], (sctx) => registerTool(sctx, runtime), logger);
  injectSurface(ctx, ['commands'], (sctx) => registerCommand(sctx, runtime), logger);
  injectSurface(ctx, ['webServer'], (sctx) => registerRoutes(sctx, runtime), logger);
  injectSurface(ctx, ['skills'], (sctx) => {
    registerSkill(sctx, runtime).catch((error) => {
      logger.warn(`[plugin-vitals] skill 注册失败：${error instanceof Error ? error.message : String(error)}`);
    });
  }, logger);

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of runtime.disposers.splice(0)) {
        try {
          dispose();
        } catch {
          /* 卸载阶段忽略单点失败 */
        }
      }
    });
  }

  logger.info?.(`[plugin-vitals] ready · profile=${runtime.profileName} · data=${runtime.paths.storage}`);
}
