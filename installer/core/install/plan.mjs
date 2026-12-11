import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson } from '../lib/fs-utils.mjs';
import { SYSTEM_DIR } from '../lib/workspace-paths.mjs';
import { TARGET_HARNESSES } from '../harnesses/registry.mjs';
import { buildDefaultLocalConfig } from '../config/index.mjs';
import { MODULE_DEFINITIONS } from '../modules/registry.mjs';
import { listPayloadFiles, resolveInstallSource } from './manifest.mjs';
import { requireCliLinkAvailable } from './cli-link.mjs';

export const WORKSPACE_NAME = 'ai-agents_workbench';
export const BASELINE_STANDARDS = Object.freeze(['STD-PMBOK', 'STD-ASD-STE100']);
export const VERIFY_MODES = Object.freeze(['full', 'basic', 'none']);

export function normalizeVerifyMode(value) {
  const mode = value === undefined || value === null ? 'full' : value;
  if (typeof mode !== 'string' || !VERIFY_MODES.includes(mode)) {
    const error = new Error(`Unknown verification mode "${mode}"; expected full, basic, or none`);
    error.code = 'INVALID_VERIFY_MODE';
    error.status = 400;
    throw error;
  }
  return mode;
}

export function normalizeInstallOptions(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const error = new Error('Install options must be a JSON object');
    error.code = 'INVALID_OPTIONS';
    error.status = 400;
    throw error;
  }
  if (body.dest !== undefined && body.dest !== null && typeof body.dest !== 'string') {
    const error = new Error('Destination path must be a string');
    error.code = 'INVALID_DESTINATION';
    error.status = 400;
    throw error;
  }
  const harnesses = body.harnesses === undefined || body.harnesses === null
    ? undefined
    : body.harnesses;
  return {
    dest: typeof body.dest === 'string' ? body.dest.trim() : '',
    harnesses,
    copyLinks: Boolean(body.copyLinks),
    merge: Boolean(body.merge),
    wire: Boolean(body.wire),
    wireCopy: Boolean(body.wireCopy),
    globalConfig: Boolean(body.globalConfig),
    linkCli: Boolean(body.linkCli),
    verify: normalizeVerifyMode(body.verify)
  };
}

export function summarizePlan(plan) {
  return {
    dest: plan.dest,
    name: plan.name,
    version: plan.version,
    harnesses: plan.harnesses,
    harnessesChanged: Boolean(plan.harnessesChanged),
    localConfig: Boolean(plan.localConfig),
    modules: plan.modules.map((module) => module.id),
    baselineStandards: plan.baselineStandards,
    payloadTotal: plan.payloadTotal,
    skippedCount: plan.skippedCount,
    wire: plan.wire,
    wireCopy: plan.wireCopy,
    globalConfig: plan.globalConfig,
    linkCli: plan.linkCli,
    warnings: plan.warnings
  };
}

export function buildInstallCommands(plan, verify) {
  const commands = [
    { label: 'Copy template', command: `${plan.payloadTotal} files to ${plan.dest}` },
    { label: 'Generate adapters and maps', command: 'node .aiw/core/cli.mjs sync' }
  ];
  if (verify !== 'none') commands.push({ label: 'Verify installation', command: `verification: ${verify}` });
  if (plan.globalConfig) commands.push({ label: 'Global config', command: 'node .aiw/core/cli.mjs config init --global' });
  if (plan.wire) commands.push({ label: 'Wire skills', command: `node .aiw/core/cli.mjs wire --apply${plan.wireCopy ? ' --copy' : ''}` });
  if (plan.linkCli) commands.push({ label: 'Global aiw link', command: 'npm link' });
  return commands;
}

export function expandHome(value) {
  if (!value) return value;
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

export function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

export function defaultDestination(sourceRoot) {
  const preferred = path.join(os.homedir(), 'ai-agents_workbench');
  const source = path.resolve(sourceRoot);
  const same = source.toLowerCase() === path.resolve(preferred).toLowerCase();
  if (same || isInside(source, preferred) || isInside(preferred, source)) {
    return path.join(os.homedir(), 'ai-agents_workbench-instance');
  }
  return preferred;
}

function normalizeHarnesses(selection) {
  const values = selection === undefined || selection === null ? [...TARGET_HARNESSES] : selection;
  if (!Array.isArray(values)) {
    throw new Error('Harness selection must be an array');
  }
  const requested = new Set(values);
  for (const value of requested) {
    if (!TARGET_HARNESSES.includes(value)) {
      throw new Error(`Unknown harness "${value}". Allowed: ${TARGET_HARNESSES.join(', ')}`);
    }
  }
  return TARGET_HARNESSES.filter((harness) => requested.has(harness));
}

export function sameSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const values = new Set(left);
  return right.every((value) => values.has(value));
}

async function canonicalPath(candidate) {
  try {
    return await fs.realpath(candidate);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = path.dirname(candidate);
    if (candidate === parent) throw error;
    return path.join(await canonicalPath(parent), path.basename(candidate));
  }
}

async function inspectDestination(destination) {
  try {
    const stat = await fs.lstat(destination);
    if (!stat.isDirectory()) {
      throw new Error(`Destination exists and is not a directory: ${destination}`);
    }
    const entries = await fs.readdir(destination);
    return { exists: true, empty: entries.length === 0 };
  } catch (err) {
    if (err?.code === 'ENOENT') return { exists: false, empty: true };
    throw err;
  }
}

export async function requireEmptyDestination(destination) {
  const inspected = await inspectDestination(destination);
  if (inspected.exists && !inspected.empty) {
    const error = new Error(
      `Destination is not empty: ${destination}. Choose an empty folder and copy your files after setup.`
    );
    error.code = 'DEST_NOT_EMPTY';
    throw error;
  }
}

export async function buildInstallPlan(sourceRoot, {
  dest,
  harnesses,
  copyLinks = false,
  merge = false,
  wire = false,
  wireCopy = false,
  globalConfig = false,
  linkCli = false,
  checkCliLink,
  globalConfigPath,
  homeDir
} = {}) {
  const { source, distributionRoot } = resolveInstallSource(sourceRoot);
  const workspaceRoot = await fs.realpath(distributionRoot);
  const destination = path.resolve(expandHome(dest || defaultDestination(workspaceRoot)));
  const canonicalDestination = await canonicalPath(destination);

  if (merge) {
    throw new Error('--merge has been retired. Choose an empty installation folder and copy your files after setup.');
  }
  if (!path.relative(workspaceRoot, canonicalDestination)) {
    throw new Error('The destination cannot be the installer source folder');
  }
  if (isInside(workspaceRoot, canonicalDestination)) {
    throw new Error('The destination cannot be inside the installer source folder');
  }
  if (isInside(canonicalDestination, workspaceRoot)) {
    throw new Error('The destination cannot contain the installer source folder');
  }

  if (linkCli) await requireCliLinkAvailable(checkCliLink);
  await requireEmptyDestination(destination);
  const systemRoot = path.join(destination, SYSTEM_DIR);
  const selectedHarnesses = normalizeHarnesses(harnesses);
  const payload = await listPayloadFiles(source);
  const sourcePackage = await readJson(path.join(source, 'package.json'));
  const workspace = await readJson(path.join(source, 'workspace.json'));
  const baselineStandards = Array.isArray(workspace?.baselineStandards?.alwaysEnabled)
    ? workspace.baselineStandards.alwaysEnabled
        .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
        .filter(Boolean)
    : [...BASELINE_STANDARDS];

  const harnessesChanged = !sameSet(selectedHarnesses, TARGET_HARNESSES);
  const localConfig = harnessesChanged ? buildDefaultLocalConfig({ enabledHarnesses: selectedHarnesses }) : null;

  const warnings = [];
  if (selectedHarnesses.length === 0) {
    warnings.push('No harness selected; the workspace will keep the full tracked adapter baseline.');
  }
  if (harnessesChanged) {
    warnings.push('Harness selection is stored in .aiw/workspace.local.json.');
  }

  return {
    source,
    dest: destination,
    systemRoot,
    name: workspace?.name || sourcePackage?.name || WORKSPACE_NAME,
    version: workspace?.version || sourcePackage?.version || null,
    copyLinks,
    harnesses: selectedHarnesses,
    harnessesChanged,
    localConfig,
    payload: payload.files,
    payloadTotal: payload.files.length,
    skippedCount: payload.skipped.length,
    modules: MODULE_DEFINITIONS.map((definition) => ({
      id: definition.id,
      required: Boolean(definition.required),
      enabled: true,
      paths: [...definition.paths]
    })),
    baselineStandards,
    wire: Boolean(wire),
    wireCopy: Boolean(wireCopy),
    globalConfig: Boolean(globalConfig),
    linkCli: Boolean(linkCli),
    globalConfigPath,
    homeDir,
    warnings
  };
}
