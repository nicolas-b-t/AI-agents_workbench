import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { collectAuditableFiles, runPortabilityAudit } from './portability.mjs';
import { runOrgPolicyAudit } from './org-policy.mjs';
import { runContextRotAudit } from './context-rot.mjs';

async function checkDrift(systemRoot) {
  const check = await syncWorkspace(systemRoot, { check: true });
  return {
    checkedFiles: check.checkedFiles,
    findings: check.diffs.map((d) => ({
      ruleId: 'DRIFT-001',
      severity: 'error',
      file: d.path,
      message: `Generated adapter/map is ${d.status}; run "node core/cli.mjs sync"`
    }))
  };
}

export async function runAudit(projectRoot, {
  portabilityOnly = false,
  strict = false
} = {}) {
  const { systemRoot: root, installed } = resolveWorkspacePaths(projectRoot);
  const walked = await collectAuditableFiles(root, { installed });
  const findings = [];
  const metrics = {};

  const port = await runPortabilityAudit(root, { walked, installed });
  findings.push(...port.findings);
  metrics.portabilityCheckedFiles = port.checkedFiles;

  if (!portabilityOnly) {
    const org = await runOrgPolicyAudit(root, { walked, installed });
    const rot = await runContextRotAudit(root);
    const drift = await checkDrift(root);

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
