/**
 * 形态分类（横轴）与供应组合分层（纵轴）。
 *
 * 为什么要有形态：一个 0 调用的安全护栏和一个 0 调用的工具插件，含义完全不同。
 * 「是否该被调用」由形态决定，不由调用次数决定 —— 所以先判形态，再挑透镜。
 *
 * 约束：
 * - 两层判定：硬证据（网关/能力声明/常驻技能/纯界面）优先，名称与描述只做软证据兜底；
 * - knowledge 在 ui 之前：带面板的知识/技能插件也要接受常驻 token 审计；
 * - gateway 只认硬证据（`mcp__` 工具、caps 精确含 mcp/gateway、≥2 个显式命名空间）；
 * - ui 只认「不注册工具、靠客户端交付」的插件：既有工具又有面板的仍按能力归类；
 * - 只用可解释的字段（名字、能力、客户端字节、静态 token、工具前缀），不猜语义；
 * - 用户可以覆写（config.tiers.byPlugin），覆写后来源标 override，报告里会区分。
 */

const GUARDRAIL = /(safety|guard|policy|ranger|sandbox|firewall|veto|shield)/i;
const KNOWLEDGE = /(memory|knowledge|recall|obsidian|note|wiki|rag|mnemon|hindsight)/i;
/** 网关只认「这是 MCP/连接器」的硬证据；普通业务词（office、manager）不算。 */
const GATEWAY_CAP = /^(mcp|gateway)$/i;
/**
 * 包名里的网关词必须带边界：`dsh-mcp-connector`、`dsh-windows-mcp` 命中，
 * `dsh-mcpfoo` / `notmcp` 不命中（0.5.2 补：只靠工具前缀会把真正的网关包全漏掉，
 * 因为 mcp 工具被归属规则记在虚拟 owner `mcp:github` 名下，包本体不带 `mcp__` 前缀）。
 */
const GATEWAY_NAME = /(^|[-/])mcp($|[-/])/i;
/** 能力清单里的硬守卫/硬知识标记（trust-check 的 capabilities）。 */
const HARD_GUARDRAIL_CAP = /(^|[-_ ])(policy|policies|guard|guardrail|safety|veto|shield)([-_ ]|$)/i;
const HARD_KNOWLEDGE_CAP = /(^|[-_ ])(knowledge|memory|recall|rag|notes?|wiki)([-_ ]|$)/i;

function capsOf(plugin) {
  return (plugin?.capabilities ?? plugin?.capability?.caps ?? []).map((cap) => String(cap));
}

function haystack(plugin) {
  const caps = capsOf(plugin).join(' ');
  return `${plugin?.name ?? ''} ${plugin?.description ?? ''} ${caps}`;
}

/**
 * 子服务清单：按工具名前缀分组（`univer_x`/`office_y` → univer/office），只用于展示与成本归属。
 * 注意它**不是**网关证据 —— 单下划线业务前缀（`git_status`/`fs_read`）非常常见。
 */
export function subServicesOf(tools) {
  const spaces = new Set();
  for (const tool of tools ?? []) {
    const name = String(tool?.name ?? tool ?? '');
    const prefix = /^([a-z][a-z0-9]*)_/i.exec(name);
    if (prefix) spaces.add(prefix[1].toLowerCase());
  }
  return [...spaces].sort();
}

/**
 * 网关证据只认显式命名空间：`mcp__github__x`、`srv:tool`。
 * 单下划线是业务动词前缀，把它当网关会让普通插件躲进「不考成本」的透镜。
 */
export function namespacesOf(tools) {
  const spaces = new Set();
  for (const tool of tools ?? []) {
    const name = String(tool?.name ?? tool ?? '');
    const pair = /^([a-z0-9]+)(?:__|:)/i.exec(name);
    if (pair) spaces.add(pair[1].toLowerCase());
  }
  return [...spaces].sort();
}

function gatewayEvidence({ plugin, tools }) {
  const caps = plugin?.capabilities ?? plugin?.capability?.caps ?? [];
  if (tools.some((tool) => String(tool?.name ?? tool ?? '').startsWith('mcp__'))) return '工具名以 mcp__ 开头（MCP 命名空间）';
  if (GATEWAY_NAME.test(String(plugin?.name ?? ''))) return '包名含 mcp 网关词（硬证据）';
  const capHit = caps.find((cap) => GATEWAY_CAP.test(String(cap)));
  if (capHit !== undefined) return `能力声明含 ${capHit}（硬证据）`;
  const spaces = namespacesOf(tools);
  if (spaces.length >= 2) return `多个命名空间 ${spaces.slice(0, 3).join('/')}${spaces.length > 3 ? '…' : ''}`;
  return null;
}

export function inferForm({ plugin, staticTokens = 0, clientBytes = 0, tools = [] }) {
  const evidence = [];
  const caps = capsOf(plugin);
  // 第一层：硬证据。网关先判（多个显式命名空间 / mcp 工具），否则会被普通词抢走。
  const gateway = gatewayEvidence({ plugin, tools });
  if (gateway !== null) {
    evidence.push(gateway);
    return { form: 'gateway', evidence };
  }
  const guardCap = caps.find((cap) => HARD_GUARDRAIL_CAP.test(cap));
  if (guardCap !== undefined) {
    evidence.push(`能力声明含 ${guardCap}（硬守卫证据）`);
    return { form: 'guardrail', evidence };
  }
  // 0 工具且带常驻技能描述：知识型硬证据，优先于 UI（带面板的知识插件仍要接受常驻 token 审计）。
  if (tools.length === 0 && staticTokens > 0) {
    evidence.push(`知识型：0 工具且常驻 ${staticTokens} token`);
    return { form: 'knowledge', evidence };
  }
  const knowledgeCap = caps.find((cap) => HARD_KNOWLEDGE_CAP.test(cap));
  if (knowledgeCap !== undefined) {
    evidence.push(`能力声明含 ${knowledgeCap}（硬知识证据）`);
    return { form: 'knowledge', evidence };
  }
  if (tools.length === 0 && (clientBytes > 0 || plugin?.dsh?.client !== undefined)) {
    evidence.push(clientBytes > 0 ? `纯界面插件，客户端 ${(clientBytes / 1024).toFixed(1)}KB` : '声明了 dsh.client 且不注册工具');
    return { form: 'ui', evidence };
  }
  // 第二层：文本软证据（名称/描述）。
  const text = `${plugin?.name ?? ''} ${plugin?.description ?? ''}`;
  if (GUARDRAIL.test(text)) {
    evidence.push('名称/描述命中安全护栏词');
    return { form: 'guardrail', evidence };
  }
  if (KNOWLEDGE.test(text)) {
    evidence.push('名称/描述命中记忆/知识词');
    return { form: 'knowledge', evidence };
  }
  return { form: 'execution', evidence: ['默认：提供具体能力的执行型插件'] };
}

/**
 * SRM 只做「能由遥测证明」的三档（0.5.2 修正）：
 * - strategic：essential 名单内，或调用占比高且调用量大（可证明是主力）；
 * - leverage：占工具面 ≥ leverMinTokens 但调用少（可证明「贵，且没在跑」）；
 * - routine：其余**全部默认**；形态不再直接决定 SRM。
 * 早先版本让 guardrail/knowledge/gateway 缺省 leverage，结果 0 token 的安全护栏
 * 被标成「降本主战场」——没有遥测证据就不该落 leverage。
 * bottleneck（低频刚需）只有业务方知道，**绝不由遥测推断**，只认 config.tiers.byPlugin 的人工标注。
 */
export function inferSrm({ plugin, form, calls = 0, tokens = 0, totalCalls = 0, totalTokens = 0, config }) {
  const tiers = config?.tiers ?? {};
  const spike = Number(tiers.strategicSpikePct ?? 25);
  const strategicMinCalls = Number(tiers.strategicMinCalls ?? 50);
  const leverMinTokens = Number(tiers.leverMinTokens ?? 1500);
  const leverSharePct = Number(tiers.leverTokenSharePct ?? 6);
  const essential = new Set(config?.essential ?? config?.benefit?.essential ?? []);
  if (essential.has(plugin?.name)) return { srm: 'strategic', evidence: ['在 essential 名单里'] };
  if (totalCalls > 0 && calls > 0) {
    const share = (calls / totalCalls) * 100;
    if (share >= spike && calls >= strategicMinCalls) {
      return { srm: 'strategic', evidence: [`调用占比 ${share.toFixed(1)}% ≥ ${spike}% 且调用 ${calls} ≥ ${strategicMinCalls}`] };
    }
  }
  // leverage 看「占工具面比例 + 绝对下限」，不再只凭调用次数。
  // 安全护栏不算「降本主战场」：即使常驻成本高，也应该由人工标 bottleneck 或维持 routine。
  if (form !== 'guardrail' && form !== 'gateway' && calls < strategicMinCalls && tokens >= leverMinTokens && totalTokens > 0) {
    const tokenShare = (tokens / totalTokens) * 100;
    if (tokenShare >= leverSharePct) {
      return {
        srm: 'leverage',
        evidence: [`遥测可证：占 token 面 ${tokenShare.toFixed(1)}% ≥ ${leverSharePct}% 且 ${tokens} ≥ ${leverMinTokens}`],
      };
    }
  }
  return { srm: 'routine', evidence: ['无遥测证据，缺省 routine'] };
}

/**
 * 入口：形态 + SRM + 覆写。
 * 覆写只换结论，不伪造证据 —— evidence 里会写明「用户指定」。
 */
export function classifyPlugin({ plugin, tools = [], staticTokens = 0, clientBytes = 0, calls = 0, tokens = 0, totalCalls = 0, totalTokens = 0, config }) {
  const override = config?.tiers?.byPlugin?.[plugin?.name] ?? {};
  const inferred = inferForm({ plugin, staticTokens, clientBytes, tools });
  const form = override.form ?? inferred.form;
  const formSource = override.form === undefined ? 'inferred' : 'override';
  // tokens 已含 staticTokens（由 costDimension 汇总）；不再重复相加。
  const srmInferred = inferSrm({ plugin, form, calls, tokens, totalCalls, totalTokens, config });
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
