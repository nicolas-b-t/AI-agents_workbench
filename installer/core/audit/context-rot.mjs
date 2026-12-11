import path from 'node:path';
import { exists, readJson, readTextLF } from '../lib/fs-utils.mjs';
import { extractRuleBullets } from '../lib/frontmatter.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { loadFirstPartyAssets } from '../sources/loader.mjs';

export async function runContextRotAudit(projectRoot) {
  const { systemRoot: root } = resolveWorkspacePaths(projectRoot);
  const findings = [];
  const budgets = await readJson(path.join(root, 'rules', 'org-policy', 'context-budgets.json'));

  const rootAgentsPath = path.join(root, 'AGENTS.md');
  const rootAgentsText = await readTextLF(rootAgentsPath);
  const rootAgentsBytes = Buffer.byteLength(rootAgentsText, 'utf8');

  if (rootAgentsBytes > budgets.rootAgentsMdMaxBytes) {
    findings.push({
      ruleId: 'ORG-014',
      severity: 'error',
      file: 'AGENTS.md',
      message: `AGENTS.md is ${rootAgentsBytes} bytes (max ${budgets.rootAgentsMdMaxBytes})`
    });
  }

  let totalAlwaysOnRules = extractRuleBullets(rootAgentsText).length;
  const userGlobalPath = path.join(root, 'rules', 'user-global.md');
  if (await exists(userGlobalPath)) {
    const userGlobalText = await readTextLF(userGlobalPath);
    totalAlwaysOnRules += extractRuleBullets(userGlobalText).length;
  }

  if (totalAlwaysOnRules > budgets.firstPartyAlwaysOnRuleCap) {
    findings.push({
      ruleId: 'ORG-014',
      severity: 'error',
      file: 'AGENTS.md + rules/user-global.md',
      message: `Found ${totalAlwaysOnRules} first-party always-on rules (cap ${budgets.firstPartyAlwaysOnRuleCap})`
    });
  }

  const assets = await loadFirstPartyAssets(root);
  for (const skill of assets.skills) {
    if (skill.description.length > budgets.skillDescriptionMaxChars) {
      findings.push({
        ruleId: 'ORG-014',
        severity: 'error',
        file: `skills/${skill.slug}/SKILL.md`,
        message: `Skill description is ${skill.description.length} chars (max ${budgets.skillDescriptionMaxChars})`
      });
    }
    if (skill.body.length > budgets.skillBodyMaxChars) {
      findings.push({
        ruleId: 'ORG-014',
        severity: 'error',
        file: `skills/${skill.slug}/SKILL.md`,
        message: `Skill body is ${skill.body.length} chars (max ${budgets.skillBodyMaxChars})`
      });
    }
  }

  return {
    metrics: {
      rootAgentsBytes,
      totalAlwaysOnRules,
      coreSkillCount: assets.skills.length,
      coreAgentCount: assets.agents.length
    },
    findings
  };
}
