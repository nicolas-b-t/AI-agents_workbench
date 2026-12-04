import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { runPortabilityAudit } from './portability.mjs';
import { runOrgPolicyAudit } from './org-policy.mjs';
import { runContextRotAudit } from './context-rot.mjs';
import { runDriftAudit } from './drift.mjs';

export async function runAudit(projectRoot, {
  portabilityOnly = false,
  strict = false
} = {}) {
  const { systemRoot: root, installed } = resolveWorkspacePaths(projectRoot);
  const findings = [];
  const metrics = {};

  const port = await runPortabilityAudit(root);
  findings.push(...port.findings);
  metrics.portabilityCheckedFiles = port.checkedFiles;

  if (!portabilityOnly) {
    const org = await runOrgPolicyAudit(root, { installed });
    const rot = await runContextRotAudit(root);
    const drift = await runDriftAudit(root);

    findings.push(...org.findings, ...rot.findings, ...drift.findings);
    metrics.orgCheckedFiles = org.checkedFiles;
    metrics.context = rot.metrics;
    metrics.driftCheckedFiles = drift.checkedFiles;
  }

  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warn');
  const ok = errors.length === 0 && (!strict || warnings.length === 0);

  return {
    ok,
    mode: portabilityOnly ? 'portability' : 'full',
    strict,
    errorCount: errors.length,
    warningCount: warnings.length,
    metrics,
    findings
  };
}
