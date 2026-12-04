import path from 'node:path';
import { exists, readJson, walkFiles } from '../lib/fs-utils.mjs';

const MANDATED_NAMES = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'SKILL.md',
  'AGENT.md',
  'UPSTREAM.md',
  'NOTICE.md',
  'README.md',
  'LICENSE',
  'NOTICE',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'CODEOWNERS',
  'package.json',
  'workspace.json',
  'workspace.schema.json',
  'mcp_config.json',
  'opencode.json',
  'plugin.json',
  'marketplace.json',
  'config.toml',
  'cordis.patch.yml',
  'ci.yml',
  '.gitattributes',
  '.editorconfig',
  '.gitignore',
  '.gitkeep',
  '.mcp.json'
]);

const KEBAB_ASCII_RE = /^[a-z0-9][a-z0-9._-]*$/;

const RUNTIME_MOUNT_PREFIXES = [
  '.agents/skills',
  'adapters/antigravity/skills',
  'adapters/claude-code/skills',
  'adapters/codex/skills',
  'adapters/opencode/skills',
  'adapters/chatgpt/skills'
];

export async function runOrgPolicyAudit(projectRoot, { installed = false } = {}) {
  const root = path.resolve(projectRoot);
  const findings = [];

  const ignoreDirs = new Set(['.git', 'node_modules', 'projects', 'sources', 'my-knowledge', 'tmp']);
  if (installed) ignoreDirs.add('runtime');
  const walked = await walkFiles(root, { ignoreDirs, includeSymlinks: false });

  for (const item of walked) {
    if (
      item.relPath === 'workspace.local.json'
      || item.relPath === '.agents/runtime-config.json'
      || item.relPath.startsWith('.agents/local-mcp/')
      || (installed && item.relPath.startsWith('adapters/dsh/skills/'))
      || RUNTIME_MOUNT_PREFIXES.some((p) => item.relPath === p || item.relPath.startsWith(`${p}/`))
    ) {
      continue;
    }
    const parts = item.relPath.split('/');
    const dirDepth = parts.length - 1;

    // ORG-002: directory depth <= 4
    if (dirDepth > 4) {
      findings.push({
        ruleId: 'ORG-002',
        severity: 'error',
        file: item.relPath,
        message: `Directory depth ${dirDepth} exceeds maximum allowed depth 4`
      });
    }

    // ORG-004: ASCII kebab-case <= 80 chars unless mandated
    const base = path.basename(item.relPath);
    if (base.length > 80) {
      findings.push({
        ruleId: 'ORG-004',
        severity: 'error',
        file: item.relPath,
        message: `Filename exceeds 80 characters (${base.length})`
      });
    } else if (!MANDATED_NAMES.has(base) && !KEBAB_ASCII_RE.test(base)) {
      findings.push({
        ruleId: 'ORG-004',
        severity: 'error',
        file: item.relPath,
        message: `Filename "${base}" violates lowercase ASCII kebab-case convention`
      });
    }
  }

  // ORG-006 & ORG-008
  if (!(await exists(path.join(root, 'docs', 'initiation', 'initiation-plan.md')))) {
    findings.push({
      ruleId: 'ORG-006',
      severity: 'warn',
      file: 'docs/initiation/initiation-plan.md',
      message: 'Missing initiation plan for the complete track'
    });
  }
  if (!(await exists(path.join(root, 'references', 'reference-index.md')))) {
    findings.push({
      ruleId: 'ORG-008',
      severity: 'warn',
      file: 'references/reference-index.md',
      message: 'Missing reference metadata index'
    });
  }

  // ORG-010 & ORG-012 in workspace.json
  const wsPath = path.join(root, 'workspace.json');
  if (await exists(wsPath)) {
    const ws = await readJson(wsPath);
    if (ws?.auditing?.automaticRoutineAudits !== false) {
      findings.push({
        ruleId: 'ORG-010',
        severity: 'error',
        file: 'workspace.json',
        message: 'auditing.automaticRoutineAudits must be false (opt-in auditing only)'
      });
    }
    if (ws?.auditing?.perRepertoryRules !== false || ws?.auditing?.repertoryHashing !== false || ws?.auditing?.repertoryVisualVerification !== false) {
      findings.push({
        ruleId: 'ORG-010',
        severity: 'error',
        file: 'workspace.json',
        message: 'Zero Token-Waste flags (perRepertoryRules, repertoryHashing, repertoryVisualVerification) must be false'
      });
    }
    if (ws?.mcp?.defaultEnabled !== false) {
      findings.push({
        ruleId: 'ORG-012',
        severity: 'error',
        file: 'workspace.json',
        message: 'mcp.defaultEnabled must be false'
      });
    }
  }

  return {
    checkedFiles: walked.length,
    findings
  };
}
