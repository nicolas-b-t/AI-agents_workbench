import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureWithinRoot, exists, readJson, readTextLF, toPosix, walkFiles } from '../lib/fs-utils.mjs';
import { lstatIfPresent } from '../lib/link-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { parseFrontmatter } from '../lib/frontmatter.mjs';
import { scanSecretsInTarget } from '../security/scanner.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';
import { filterByIncludeExclude, resolveModulesState } from '../modules/registry.mjs';

async function isRealDirectory(dirPath) {
  const stat = await lstatIfPresent(dirPath);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

async function isRealFile(filePath) {
  const stat = await lstatIfPresent(filePath);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isFile());
}

async function loadSkillsFromDir(skillsDir, origin = 'core') {
  if (!(await isRealDirectory(skillsDir))) return [];
  const entries = await fs.readdir(skillsDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const skills = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const skillDir = path.join(skillsDir, entry.name);
    const skillMd = path.join(skillDir, 'SKILL.md');
    if (!(await isRealFile(skillMd))) continue;
    const raw = await readTextLF(skillMd);
    const parsed = parseFrontmatter(raw);
    skills.push({
      slug: entry.name,
      name: String(parsed.data.name || entry.name),
      description: String(parsed.data.description || ''),
      frontmatter: parsed.data,
      body: parsed.body,
      raw,
      dirPath: skillDir,
      filePath: skillMd,
      origin
    });
  }
  return skills;
}

async function loadAgentsFromDir(agentsDir, origin = 'core') {
  if (!(await isRealDirectory(agentsDir))) return [];
  const entries = await fs.readdir(agentsDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const agents = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const agentDir = path.join(agentsDir, entry.name);
    const agentMd = path.join(agentDir, 'AGENT.md');
    if (!(await isRealFile(agentMd))) continue;
    const raw = await readTextLF(agentMd);
    const parsed = parseFrontmatter(raw);
    agents.push({
      slug: entry.name,
      name: String(parsed.data.name || entry.name),
      description: String(parsed.data.description || ''),
      modelTier: String(parsed.data.modelTier || parsed.data.model || 'balanced'),
      readOnly: Boolean(parsed.data.readOnly ?? false),
      executionPolicy: String(parsed.data.executionPolicy || (parsed.data.readOnly ? 'sandbox' : 'auto')),
      tools: Array.isArray(parsed.data.tools) ? parsed.data.tools : [],
      frontmatter: parsed.data,
      body: parsed.body,
      raw,
      dirPath: agentDir,
      filePath: agentMd,
      origin
    });
  }
  return agents;
}

export async function loadFirstPartyAssets(projectRoot) {
  const { systemRoot: root } = resolveWorkspacePaths(projectRoot);
  const workspaceConfig = await readJson(path.join(root, 'workspace.json'));
  const wsModules = resolveModulesState({ workspaceConfig });

  const rawSkills = wsModules.skills.enabled === false
    ? []
    : await loadSkillsFromDir(path.join(root, 'skills'), 'core');
  const coreSkills = filterByIncludeExclude(rawSkills, (s) => s.slug, wsModules.skills);

  const rawAgents = wsModules.agents.enabled === false
    ? []
    : await loadAgentsFromDir(path.join(root, 'agents'), 'core');
  const coreAgents = filterByIncludeExclude(rawAgents, (a) => a.slug, wsModules.agents);

  const mcpDir = path.join(root, 'mcp');
  const mcpServers = [];
  if (wsModules.mcp.enabled !== false && await exists(mcpDir)) {
    const entries = await fs.readdir(mcpDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const specPath = path.join(mcpDir, entry.name, 'mcp.json');
      if (await exists(specPath)) {
        const spec = await readJson(specPath);
        const srvName = spec?.name || entry.name;
        if (wsModules.mcp.servers?.[srvName] === false) continue;
        mcpServers.push({
          ...spec,
          origin: 'core',
          specRelPath: `mcp/${entry.name}/mcp.json`
        });
      }
    }
  }

  return {
    workspaceConfig,
    skills: coreSkills,
    agents: coreAgents,
    mcpServers
  };
}

export async function loadPersonalSkills(projectRoot) {
  const { installed, workspaceRoot } = resolveWorkspacePaths(projectRoot);
  return installed ? loadSkillsFromDir(ensureWithinRoot(workspaceRoot, 'skills'), 'user-local') : [];
}

function readGitHeadShort(repoDir) {
  try {
    return execFileSync('git', ['-C', repoDir, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return null;
  }
}

export async function scanExternalSources(projectRoot, {
  respectModules = false,
  globalConfigPath,
  homeDir,
  ignoreGlobal = false
} = {}) {
  const { workspaceRoot: root, systemRoot, installed, reposDir, overridesDir } = resolveWorkspacePaths(projectRoot);
  let repoCfg = null;
  if (respectModules) {
    const effective = await loadEffectiveConfig(root, { globalConfigPath, homeDir, ignoreGlobal });
    repoCfg = effective.modules.repositories;
    if (repoCfg.enabled === false) {
      return {
        ok: true,
        skipped: true,
        reason: 'module "repositories" is disabled',
        repos: [],
        overrides: [],
        approvedExternalSkills: [],
        collisions: [],
        securityFindings: [],
        overrideIssues: []
      };
    }
  }

  const { skills: coreSkills, agents: coreAgents } = await loadFirstPartyAssets(root);
  const coreSkillNames = new Set(coreSkills.flatMap((s) => [s.slug, s.name]));
  const coreAgentNames = new Set(coreAgents.flatMap((a) => [a.slug, a.name]));

  const sourcesDir = ensureWithinRoot(root, reposDir);
  const overrideRoots = installed ? [path.join(systemRoot, 'overrides'), overridesDir] : [overridesDir];
  const repos = [];
  const collisions = [];
  const securityFindings = [];
  const overrideIssues = [];

  if (await exists(sourcesDir)) {
    const entries = await fs.readdir(sourcesDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    const dirEntries = entries.filter((e) => e.isDirectory());
    const selectedEntries = repoCfg
      ? filterByIncludeExclude(dirEntries, (e) => e.name, repoCfg)
      : dirEntries;

    for (const entry of selectedEntries) {
      const repoName = entry.name;
      const repoPath = path.join(sourcesDir, repoName);

      // Post-pull security scan (SEC-001..003) + symlink check
      const relativeRepo = `${reposDir}/${repoName}`;
      const sec = await scanSecretsInTarget(root, relativeRepo);
      securityFindings.push(...sec.findings);

      const walked = await walkFiles(repoPath, { includeSymlinks: true });
      const symlinks = walked.filter((f) => f.isSymlink);
      for (const sym of symlinks) {
        securityFindings.push({
          ruleId: 'SEC-SYMLINK',
          severity: 'high',
          file: `${relativeRepo}/${sym.relPath}`,
          line: 1,
          description: 'Symlink found inside untrusted external source directory'
        });
      }

      if (symlinks.length > 0) {
        repos.push({
          name: repoName,
          path: relativeRepo,
          gitHead: (await isRealDirectory(path.join(repoPath, '.git'))) ? readGitHeadShort(repoPath) : null,
          skills: [],
          agents: [],
          quarantined: true
        });
        continue;
      }

      const extSkills = [
        ...(await loadSkillsFromDir(path.join(repoPath, 'skills'), `source:${repoName}`)),
        ...(await loadSkillsFromDir(repoPath, `source:${repoName}`))
      ];
      // Deduplicate by dirPath
      const uniqueSkills = [...new Map(extSkills.map((s) => [s.dirPath, s])).values()];
      const extAgents = await loadAgentsFromDir(path.join(repoPath, 'agents'), `source:${repoName}`);

      for (const sk of uniqueSkills) {
        if (coreSkillNames.has(sk.slug) || coreSkillNames.has(sk.name)) {
          collisions.push({
            type: 'skill',
            repo: repoName,
            name: sk.name,
            slug: sk.slug,
            path: toPosix(path.relative(root, sk.dirPath)),
            reason: 'Fail-closed collision with first-party core skill'
          });
        }
      }
      for (const ag of extAgents) {
        if (coreAgentNames.has(ag.slug) || coreAgentNames.has(ag.name)) {
          collisions.push({
            type: 'agent',
            repo: repoName,
            name: ag.name,
            slug: ag.slug,
            path: toPosix(path.relative(root, ag.dirPath)),
            reason: 'Fail-closed collision with first-party core agent'
          });
        }
      }

      repos.push({
        name: repoName,
        path: relativeRepo,
        gitHead: (await isRealDirectory(path.join(repoPath, '.git'))) ? readGitHeadShort(repoPath) : null,
        skills: uniqueSkills,
        agents: extAgents,
        quarantined: sec.findings.length > 0 || collisions.some((c) => c.repo === repoName)
      });
    }
  }

  // Validate overrides/ follow Copy-Before-Modify (UPSTREAM.md required per overridden item)
  const validOverrides = [];
  for (const overrideRoot of overrideRoots) {
    const absoluteOverrides = ensureWithinRoot(root, overrideRoot);
    if (!(await exists(absoluteOverrides))) continue;
    const relativeOverrides = toPosix(path.relative(root, absoluteOverrides));
    const repoEntries = await fs.readdir(absoluteOverrides, { withFileTypes: true });
    repoEntries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    const overrideRepoDirs = repoEntries.filter((e) => e.isDirectory());
    const selectedOverrideRepos = repoCfg
      ? filterByIncludeExclude(overrideRepoDirs, (e) => e.name, repoCfg)
      : overrideRepoDirs;
    for (const repoEntry of selectedOverrideRepos) {
      const repoOverrideDir = path.join(absoluteOverrides, repoEntry.name);
      const itemEntries = await fs.readdir(repoOverrideDir, { withFileTypes: true });
      itemEntries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
      for (const itemEntry of itemEntries) {
        if (!itemEntry.isDirectory()) continue;
        const itemDir = path.join(repoOverrideDir, itemEntry.name);
        const relativeItem = `${relativeOverrides}/${repoEntry.name}/${itemEntry.name}`;
        const upstreamMd = path.join(itemDir, 'UPSTREAM.md');
        if (!(await exists(upstreamMd))) {
          overrideIssues.push({
            repo: repoEntry.name,
            item: itemEntry.name,
            path: relativeItem,
            reason: 'Missing required UPSTREAM.md provenance file (ORG-016)'
          });
          continue;
        }

        const ovSec = await scanSecretsInTarget(root, relativeItem);
        securityFindings.push(...ovSec.findings);
        const ovWalked = await walkFiles(itemDir, { includeSymlinks: true });
        const ovSymlinks = ovWalked.filter((f) => f.isSymlink);
        for (const sym of ovSymlinks) {
          securityFindings.push({
            ruleId: 'SEC-SYMLINK',
            severity: 'high',
            file: `${relativeItem}/${sym.relPath}`,
            line: 1,
            description: 'Symlink found inside untrusted external override directory'
          });
        }
        if (ovSec.findings.length > 0 || ovSymlinks.length > 0) continue;

        const skillMd = path.join(itemDir, 'SKILL.md');
        if (await exists(skillMd)) {
          const raw = await readTextLF(skillMd);
          const parsed = parseFrontmatter(raw);
          const slug = itemEntry.name;
          const name = String(parsed.data.name || slug);
          if (coreSkillNames.has(slug) || coreSkillNames.has(name)) {
            collisions.push({
              type: 'skill',
              repo: `${relativeOverrides}/${repoEntry.name}`,
              name,
              slug,
              path: toPosix(path.relative(root, itemDir)),
              reason: 'Fail-closed collision with first-party core skill'
            });
            continue;
          }
          validOverrides.push({
            slug,
            name,
            description: String(parsed.data.description || ''),
            frontmatter: parsed.data,
            body: parsed.body,
            raw,
            dirPath: itemDir,
            filePath: skillMd,
            repo: repoEntry.name,
            origin: `override:${repoEntry.name}`
          });
        }
      }
    }
  }

  // Merge non-quarantined external skills with valid overrides and reject cross-repo slug collisions
  const candidateMap = new Map();
  for (const repo of repos) {
    if (repo.quarantined) continue;
    for (const sk of repo.skills) {
      const existing = candidateMap.get(sk.slug);
      if (existing) {
        collisions.push({
          type: 'skill',
          repo: repo.name,
          name: sk.name,
          slug: sk.slug,
          path: toPosix(path.relative(root, sk.dirPath)),
          reason: `Fail-closed slug collision with external skill from "${existing.repo}"`
        });
        continue;
      }
      candidateMap.set(sk.slug, { ...sk, repo: repo.name });
    }
  }

  for (const ov of validOverrides) {
    const existing = candidateMap.get(ov.slug);
    if (existing && existing.repo !== ov.repo) {
      collisions.push({
        type: 'skill',
        repo: `overrides/${ov.repo}`,
        name: ov.name,
        slug: ov.slug,
        path: toPosix(path.relative(root, ov.dirPath)),
        reason: `Fail-closed override slug collision with external skill from "${existing.repo}"`
      });
      continue;
    }
    candidateMap.set(ov.slug, ov);
  }

  const ok = collisions.length === 0 && securityFindings.length === 0 && overrideIssues.length === 0;
  const approvedExternalSkills = ok ? [...candidateMap.values()] : [];

  return {
    ok,
    repos,
    overrides: validOverrides,
    approvedExternalSkills,
    collisions,
    securityFindings,
    overrideIssues
  };
}
