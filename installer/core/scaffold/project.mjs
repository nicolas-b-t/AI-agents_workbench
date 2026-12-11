import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, exists, normalizeLF, writeJsonLF, writeTextLF } from '../lib/fs-utils.mjs';
import { normalizeComparePath } from '../lib/link-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BRIEF_BYTES = 64 * 1024;

export async function scaffoldProject(projectRoot, {
  slug,
  title,
  profile = 'standard',
  briefPath,
  targetDir = 'projects',
  globalConfigPath,
  homeDir,
  ignoreGlobal = false
}) {
  const { workspaceRoot: root, systemRoot, installed } = resolveWorkspacePaths(projectRoot);
  const effective = await loadEffectiveConfig(root, { globalConfigPath, homeDir, ignoreGlobal });
  if (effective.modules.scaffolding.enabled === false) {
    throw new Error('Module "scaffolding" is disabled in effective configuration');
  }

  if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 64) {
    throw new Error(`Invalid project slug "${slug}": must be lowercase ASCII kebab-case <= 64 chars`);
  }
  if (typeof title !== 'string' || title.trim().length === 0 || /[\r\n]/.test(title)) {
    throw new Error('Missing or invalid project title');
  }
  if (!['light', 'standard', 'full'].includes(profile)) {
    throw new Error(`Invalid profile "${profile}": expected light | standard | full`);
  }
  if (typeof targetDir !== 'string' || !targetDir.trim()) {
    throw new Error('Target directory must be a non-empty relative path');
  }

  const parentAbs = ensureWithinRoot(root, targetDir);
  if (normalizeComparePath(parentAbs) === normalizeComparePath(root)) {
    throw new Error('Choose a target directory inside a workspace subfolder (e.g. projects)');
  }
  const projectAbs = ensureWithinRoot(root, path.join(parentAbs, slug));
  if (installed) {
    const relativeToSystem = path.relative(systemRoot, projectAbs);
    if (!relativeToSystem || (relativeToSystem !== '..' && !relativeToSystem.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeToSystem))) {
      throw new Error('Choose a project destination outside the .aiw system folder');
    }
  }

  if (await exists(projectAbs)) {
    throw new Error(`Target project directory already exists: ${path.relative(root, projectAbs)}`);
  }

  let interview = `## Interview Checklist
- [ ] Primary objective and success criteria
- [ ] Deliverables and target audience
- [ ] Technical stack & environment constraints
- [ ] Operator confirmation for \`mcp/repertory\` domain lookup`;
  if (briefPath !== undefined) {
    if (typeof briefPath !== 'string' || !briefPath.trim()) {
      throw new Error('Expected a path to the Markdown briefing');
    }
    const briefFile = ensureWithinRoot(root, briefPath);
    const briefStat = await fs.stat(briefFile);
    if (!briefStat.isFile()) {
      throw new Error('The briefing path must refer to a file');
    }
    if (briefStat.size > MAX_BRIEF_BYTES) {
      throw new Error(`The briefing file exceeds maximum size (${MAX_BRIEF_BYTES} bytes)`);
    }
    const brief = normalizeLF(new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(briefFile))).trim();
    if (!brief) throw new Error('The briefing file is empty');
    interview = `## Confirmed Interview\n\n${brief}`;
  }

  await fs.mkdir(parentAbs, { recursive: true });
  try {
    await fs.mkdir(projectAbs);
  } catch (err) {
    if (err?.code === 'EEXIST') {
      throw new Error(`Target project directory already exists: ${path.relative(root, projectAbs)}`);
    }
    throw err;
  }

  const agentsMd = `# ${title} (${slug})

## Initiation & Baseline Standards (Prompt 0)
- Read the initiation plan before work. Complete the operator interview if the plan does not record it.
- Ask the operator before querying \`mcp/repertory\` or \`kb search\` for additional domain standards.
- Apply PMBOK initiation governance and ASD-STE100 clear technical English across all project docs.

## Zero Token-Waste Rule
- Run audits only when explicitly requested by the operator or at project initiation.
- Never read raw catalog files > 30 KB with \`read_file\`; query via \`mcp/repertory\`.
`;

  await writeTextLF(path.join(projectAbs, 'AGENTS.md'), agentsMd);
  await writeTextLF(path.join(projectAbs, 'CLAUDE.md'), '@AGENTS.md\n');
  await writeTextLF(path.join(projectAbs, 'README.md'), `# ${title}\n\nScaffolded with \`ai-agents_workbench\` (\`${profile}\` profile).\n`);

  await writeJsonLF(path.join(projectAbs, 'workspace.json'), {
    schemaVersion: 'workspace/5',
    name: slug,
    profile,
    baselineStandards: ['STD-PMBOK', 'STD-ASD-STE100'],
    auditing: {
      automaticRoutineAudits: false,
      perRepertoryRules: false,
      repertoryHashing: false,
      repertoryVisualVerification: false
    }
  });

  await writeTextLF(path.join(projectAbs, 'docs', 'initiation', 'initiation-plan.md'), `# Initiation Plan — ${title}

- **Profile:** ${profile}
- **Non-variable baselines:** PMBOK Initiation Structure, ASD-STE100 Technical Clarity

${interview}
`);

  await writeTextLF(path.join(projectAbs, 'references', 'reference-index.md'), `# Reference Index — ${title}

| ID | Standard | Scope |
|---|---|---|
| \`STD-PMBOK\` | PMBOK Project Initiation | All projects (Prompt 0) |
| \`STD-ASD-STE100\` | ASD-STE100 Clarity | All projects (Prompt 0) |
`);

  return {
    created: true,
    slug,
    profile,
    path: path.relative(root, projectAbs).replace(/\\/g, '/'),
    files: [
      'AGENTS.md',
      'CLAUDE.md',
      'README.md',
      'workspace.json',
      'docs/initiation/initiation-plan.md',
      'references/reference-index.md'
    ]
  };
}
