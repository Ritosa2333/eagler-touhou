export const STATUS_SCHEMA = 'eagler-touhou/port-status/1';
export const sourceChecks = new Set(['source-contract', 'source-inputs', 'module']);
export const verificationLevels = new Set(['build','package']);
export function validateStatusReport(report, {expectedTargets = [], allowedTargets = expectedTargets, checkIds} = {}) {
  const issues = [];
  if (report?.schema !== STATUS_SCHEMA || !Array.isArray(report.targets)) return ['适配检查报告格式无效'];
  const seen = new Set();
  const allowed = new Set(allowedTargets.map(target=>`${target.game}/${target.variant}`));
  for (const target of report.targets) {
    const key = `${target.game}/${target.variant}`;
    if (seen.has(key)) issues.push(`适配检查目标重复：${key}`);
    seen.add(key);
    if (allowed.size && !allowed.has(key)) issues.push(`适配检查目标未登记：${key}`);
    const unavailable = target.sourceDigest === null && target.gates?.some(gate=>gate.id==='source-inputs' && gate.status==='failed');
    if (!unavailable && !/^[a-f0-9]{64}$/.test(target.sourceDigest ?? '')) issues.push(`${key} 缺少源码身份`);
    if (!Array.isArray(target.gates) || !target.gates.length) {issues.push(`${key} 缺少检查结果`); continue;}
    const gateIds = new Set();
    for (const gate of target.gates) {
      if (!gate.id || gateIds.has(gate.id)) issues.push(`${key} 检查编号缺失或重复：${gate.id}`);
      gateIds.add(gate.id);
      if (!['passed','failed'].includes(gate.status)) issues.push(`${key}/${gate.id} 检查状态无效`);
      if (!Array.isArray(gate.checks) || (gate.level !== 'module' && !gate.checks.length)) issues.push(`${key}/${gate.id} 没有适配编号`);
      else if (checkIds && gate.checks.some(id=>!checkIds.has(id))) issues.push(`${key}/${gate.id} 引用未登记适配编号`);
      if (!sourceChecks.has(gate.level) && !verificationLevels.has(gate.level)) issues.push(`${key}/${gate.id} 缺少检查范围`);
      if (verificationLevels.has(gate.level) && ((gate.status==='passed' && !/^[a-f0-9]{64}$/.test(gate.evidence?.sha256 ?? '')) ||
          !Array.isArray(gate.command) || !gate.command.length || !gate.environment)) issues.push(`${key}/${gate.id} 缺少执行命令、环境或产物身份`);
      if (gate.status === 'failed' && !gate.error) issues.push(`${key}/${gate.id} 缺少失败依据`);
    }
  }
  for (const target of expectedTargets) if (!seen.has(`${target.game}/${target.variant}`)) issues.push(`适配检查漏掉 ${target.game}/${target.variant}`);
  return issues;
}
