import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson } from '../lib/fs-utils.mjs';
import { TARGET_HARNESSES } from '../compiler/capabilities.mjs';
import { MODULE_DEFINITIONS } from '../modules/registry.mjs';
import { listPayloadFiles } from './manifest.mjs';

export const WORKSPACE_NAME = 'ai-agents_workbench';
export const BASELINE_STANDARDS = Object.freeze(['STD-PMBOK', 'STD-ASD-STE100']);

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
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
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

function sameSet(left, right) {
  if (left.length !== right.length) return false;
  const values = new Set(left);
  return right.every((value) => values.has(value));
}

async function inspectDestination(destination) {
  try {
    const stat = await fs.stat(destination);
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

export async function buildInstallPlan(sourceRoot, {
  dest,
  harnesses,
  copyLinks = false,
  merge = false,
  wire = false,
  wireCopy = false,
  globalConfig = false,
  linkCli = false,
  globalConfigPath,
  homeDir
} = {}) {
  const source = path.resolve(sourceRoot);
  const destination = path.resolve(expandHome(dest || defaultDestination(source)));

  if (destination.toLowerCase() === source.toLowerCase()) {
    throw new Error('The destination cannot be the installer source folder');
  }
  if (isInside(source, destination)) {
    throw new Error('The destination cannot be inside the installer source folder');
  }
  if (isInside(destination, source)) {
    throw new Error('The destination cannot contain the installer source folder');
  }

  const inspected = await inspectDestination(destination);
  if (inspected.exists && !inspected.empty && !merge) {
    const error = new Error(
      `Destination is not empty: ${destination}. Choose another folder or pass --merge to add files without overwriting.`
    );
    error.code = 'DEST_NOT_EMPTY';
    throw error;
  }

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
  const localConfig = harnessesChanged
    ? {
        $schema: './rules/org-policy/global-config.schema.json',
        schemaVersion: 'global-config/1',
        modules: {
          harnesses: { enabled: selectedHarnesses }
        },
        harnesses: {},
        kb: { extraCatalogs: [] },
        mcp: { servers: [] }
      }
    : null;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const sourceLog = path.join(source, 'tmp', 'install', `install-${stamp}.log`);
  const destLog = path.join(destination, 'tmp', 'install.log');
  const warnings = [];
  if (inspected.exists && !inspected.empty && merge) {
    warnings.push('Destination is not empty; merge mode keeps existing files.');
  }
  if (selectedHarnesses.length === 0) {
    warnings.push('No harness selected; the workspace will keep the full tracked adapter baseline.');
  }
  if (harnessesChanged) {
    warnings.push('Harness selection is stored in gitignored workspace.local.json; workspace.json stays the full baseline.');
  }

  return {
    source,
    dest: destination,
    name: workspace?.name || sourcePackage?.name || WORKSPACE_NAME,
    version: workspace?.version || sourcePackage?.version || null,
    merge,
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
    sourceLog,
    destLog,
    warnings
  };
}
