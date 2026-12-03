import { syncWorkspace } from '../compiler/index.mjs';

export async function runDriftAudit(projectRoot) {
  const check = await syncWorkspace(projectRoot, { check: true });
  const findings = check.diffs.map((d) => ({
    ruleId: 'DRIFT-001',
    severity: 'error',
    file: d.path,
    message: `Generated adapter/map is ${d.status}; run "node core/cli.mjs sync"`
  }));

  return {
    checkedFiles: check.checkedFiles,
    findings
  };
}
