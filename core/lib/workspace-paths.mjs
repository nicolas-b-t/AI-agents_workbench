import { existsSync } from 'node:fs';
import path from 'node:path';
import { ensureWithinRoot } from './fs-utils.mjs';

export const SYSTEM_DIR = '.aiw';
export const LAYOUT_MARKER = 'layout.json';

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
