/**
 * 形态分类（横轴）与供应组合分层（纵轴）。
 *
 * 为什么要有形态：一个 0 调用的安全护栏和一个 0 调用的工具插件，含义完全不同。
 * 「是否该被调用」由形态决定，不由调用次数决定 —— 所以先判形态，再挑透镜。
 *
 * 约束：
 * - 判定顺序固定（guardrail → ui → knowledge → gateway → execution），顺序本身是规则的一部分；
 * - ui 只认「不注册工具、靠客户端交付」的插件：既有工具又有面板的仍按能力归类；
 * - 只用可解释的字段（名字、能力、客户端字节、静态 token、工具前缀），不猜语义；
 * - 用户可以覆写（config.tiers.byPlugin），覆写后来源标 override，报告里会区分。
 */

const GUARDRAIL = /(safety|guard|policy|ranger|sandbox|firewall|veto|shield)/i;
const KNOWLEDGE = /(memory|knowledge|recall|obsidian|note|wiki|rag|mnemon|hindsight)/i;
const GATEWAY = /(mcp|gateway|connector|proxy|bridge|hub)/i;

function haystack(plugin) {
  const caps = (plugin?.capabilities ?? plugin?.capability?.caps ?? []).join(' ');
  return `${plugin?.name ?? ''} ${plugin?.description ?? ''} ${caps}`;
}

/** 多工具前缀 = 一个包向模型暴露了多个「子服务」，这是 gateway 的硬证据。 */
export function subServicesOf(tools) {
  const prefixes = new Set();
  for (const tool of tools ?? []) {
    const name = String(tool?.name ?? tool ?? '');
    const idx = name.indexOf('_');
    if (idx > 0) prefixes.add(name.slice(0, idx));
  }
  return [...prefixes].sort();
}

export function inferForm({ plugin, staticTokens = 0, clientBytes = 0, tools = [] }) {
  const text = haystack(plugin);
  const evidence = [];
  if (GUARDRAIL.test(text)) {
    evidence.push('名称/能力命中安全护栏词');
    return { form: 'guardrail', evidence };
  }
  if (tools.length === 0 && (clientBytes > 0 || plugin?.dsh?.client !== undefined)) {
    evidence.push(clientBytes > 0 ? `纯界面插件，客户端 ${(clientBytes / 1024).toFixed(1)}KB` : '声明了 dsh.client 且不注册工具');
    return { form: 'ui', evidence };
  }
  if (KNOWLEDGE.test(text) || (tools.length === 0 && staticTokens > 0)) {
    evidence.push(KNOWLEDGE.test(text) ? '名称/描述命中记忆/知识词' : `知识型：常驻 ${staticTokens} token`);
    return { form: 'knowledge', evidence };
  }
  const subs = subServicesOf(tools);
  if (subs.length > 1) {
    evidence.push(`多子服务前缀 ${subs.slice(0, 3).join('/')}${subs.length > 3 ? '…' : ''}`);
    return { form: 'gateway', evidence };
  }
  if (GATEWAY.test(text)) {
    evidence.push('名称命中网关/连接器词');
    return { form: 'gateway', evidence };
  }
  return { form: 'execution', evidence: ['默认：提供具体能力的执行型插件'] };
}

const SRM_DEFAULT = {
  guardrail: 'leverage',
  knowledge: 'leverage',
  gateway: 'leverage',
  ui: 'routine',
  execution: 'routine',
};

export function inferSrm({ plugin, form, calls = 0, totalCalls = 0, config }) {
  const tiers = config?.tiers ?? {};
  const spike = Number(tiers.strategicSpikePct ?? 25);
  const essential = new Set(config?.essential ?? config?.benefit?.essential ?? []);
  if (essential.has(plugin?.name)) return { srm: 'strategic', evidence: ['在 essential 名单里'] };
  if (totalCalls > 0 && calls > 0) {
    const share = (calls / totalCalls) * 100;
    if (share >= spike && calls >= 50) return { srm: 'strategic', evidence: [`调用占比 ${share.toFixed(1)}% ≥ ${spike}%`] };
  }
  const base = SRM_DEFAULT[form] ?? 'routine';
  return { srm: base, evidence: [`形态默认（${form} → ${base}）`] };
}

/**
 * 入口：形态 + SRM + 覆写。
 * 覆写只换结论，不伪造证据 —— evidence 里会写明「用户指定」。
 */
export function classifyPlugin({ plugin, tools = [], staticTokens = 0, clientBytes = 0, calls = 0, totalCalls = 0, config }) {
  const override = config?.tiers?.byPlugin?.[plugin?.name] ?? {};
  const inferred = inferForm({ plugin, staticTokens, clientBytes, tools });
  const form = override.form ?? inferred.form;
  const formSource = override.form === undefined ? 'inferred' : 'override';
  const srmInferred = inferSrm({ plugin, form, calls, totalCalls, config });
  const srm = override.srm ?? srmInferred.srm;
  const srmSource = override.srm === undefined ? 'inferred' : 'override';
  return {
    form,
    formSource,
    formEvidence: formSource === 'override' ? ['用户指定（config.tiers.byPlugin）'] : inferred.evidence,
    srm,
    srmSource,
    srmEvidence: srmSource === 'override' ? ['用户指定（config.tiers.byPlugin）'] : srmInferred.evidence,
    subServices: subServicesOf(tools),
    clientBytes,
    staticTokens,
  };
}
