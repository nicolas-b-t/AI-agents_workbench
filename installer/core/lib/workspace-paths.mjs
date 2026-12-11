import { existsSync } from 'node:fs';
import path from 'node:path';
import { ensureWithinRoot } from './fs-utils.mjs';

export const SYSTEM_DIR = '.aiw';
export const LAYOUT_MARKER = 'layout.json';

export const OPERATOR_LAYOUT = Object.freeze({
  emptyDirs: Object.freeze([
    'projects',
    'skills',
    'resources/repos',
    'resources/overrides',
    'resources/knowledge/files'
  ]),
  allDirs: Object.freeze([
    'projects',
    'skills',
    'mcp',
    'resources/repos',
    'resources/overrides',
    'resources/knowledge/files'
  ]),
  seededFiles: Object.freeze([
    Object.freeze({ source: 'core/install/operator/README.md', target: 'README.md', checkAtRoot: true }),
    Object.freeze({ source: 'core/install/operator/AGENTS.md', target: 'AGENTS.md', checkAtRoot: false }),
    Object.freeze({ source: 'core/install/operator/workbench.gitignore', target: '.gitignore', checkAtRoot: false }),
    Object.freeze({ source: 'CLAUDE.md', target: 'CLAUDE.md', checkAtRoot: false }),
    Object.freeze({ source: 'core/install/operator/servers.example.json', target: 'mcp/servers.example.json', checkAtRoot: true }),
    Object.freeze({ source: 'my-knowledge/catalog.example.json', target: 'resources/knowledge/catalog.example.json', checkAtRoot: true })
  ]),
  expectedTopLevel: Object.freeze([
    '.agents',
    '.aiw',
    '.gitignore',
    'AGENTS.md',
    'CLAUDE.md',
    'README.md',
    'mcp',
    'projects',
    'resources',
    'skills'
  ])
});

export function resolveWorkspacePaths(directory) {
  const input = path.resolve(directory);
  const fromSystem = path.basename(input) === SYSTEM_DIR && existsSync(path.join(input, LAYOUT_MARKER));
  const workspaceRoot = fromSystem ? path.dirname(input) : input;
  const installed = fromSystem || existsSync(path.join(workspaceRoot, SYSTEM_DIR, LAYOUT_MARKER));
  const systemRoot = installed ? ensureWithinRoot(workspaceRoot, SYSTEM_DIR) : workspaceRoot;

  return {
    installed,
    workspaceRoot,
    systemRoot,
    localConfig: path.join(systemRoot, 'workspace.local.json'),
    reposDir: installed ? 'resources/repos' : 'sources',
    overridesDir: installed ? 'resources/overrides' : 'overrides',
    knowledgeDir: installed ? 'resources/knowledge' : 'my-knowledge',
    runtimeDir: installed ? `${SYSTEM_DIR}/runtime` : '.agents'
  };
}
