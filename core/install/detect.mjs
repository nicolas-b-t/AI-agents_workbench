import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { exists } from '../lib/fs-utils.mjs';

export const HARNESS_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'antigravity',
    name: 'Antigravity',
    commands: Object.freeze(['agy', 'antigravity']),
    configDirs: Object.freeze(['.gemini/antigravity'])
  }),
  Object.freeze({
    id: 'claude-code',
    name: 'Claude Code',
    commands: Object.freeze(['claude']),
    configDirs: Object.freeze(['.claude'])
  }),
  Object.freeze({
    id: 'codex',
    name: 'Codex',
    commands: Object.freeze(['codex']),
    configDirs: Object.freeze(['.codex'])
  }),
  Object.freeze({
    id: 'opencode',
    name: 'OpenCode',
    commands: Object.freeze(['opencode']),
    configDirs: Object.freeze(['.config/opencode'])
  }),
  Object.freeze({
    id: 'dsh',
    name: 'DeepSeek Harness',
    commands: Object.freeze(['dsh']),
    configDirs: Object.freeze(['.dsh'])
  }),
  Object.freeze({
    id: 'chatgpt',
    name: 'ChatGPT',
    commands: Object.freeze([]),
    configDirs: Object.freeze(['.agents'])
  })
]);

const MANUAL_HARNESS_HINTS = Object.freeze({
  antigravity: 'Install Antigravity and add its command to PATH.',
  'claude-code': 'Install Claude Code and add its command to PATH.',
  codex: 'Install the Codex CLI and add it to PATH.',
  opencode: 'Install OpenCode and add it to PATH.',
  dsh: 'Install DeepSeek Harness and add it to PATH.',
  chatgpt: 'ChatGPT Desktop has no CLI; configure it with the adapter files after install.'
});

export function manualHarnessHint(id) {
  return MANUAL_HARNESS_HINTS[id] ?? `Install ${id} and add it to PATH.`;
}

function which(command) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(finder, [command], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true
  });
  if (result.error || result.status !== 0) return null;
  const first = String(result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0];
  return first ?? null;
}

function versionOf(commandPath, args = ['--version']) {
  const isWindowsScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath);
  const result = isWindowsScript
    ? spawnSync(
        process.env.ComSpec ?? 'cmd.exe',
        ['/d', '/s', '/c', [`"${commandPath}"`, ...args.map((arg) => `"${arg}"`)].join(' ')],
        { encoding: 'utf8', timeout: 8000, windowsHide: true }
      )
    : spawnSync(commandPath, args, { encoding: 'utf8', timeout: 8000, windowsHide: true });
  const raw = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.error && !raw) return { ok: false, raw: result.error.message };
  return { ok: result.status === 0 || raw.length > 0, raw };
}

function detectHarness(definition, homeDir) {
  let command = null;
  for (const candidate of definition.commands) {
    const commandPath = which(candidate);
    if (commandPath) {
      command = { name: candidate, path: commandPath };
      break;
    }
  }
  const configDirs = definition.configDirs
    .map((relative) => path.join(homeDir, relative))
    .filter((candidate) => exists(candidate));
  return {
    id: definition.id,
    name: definition.name,
    detected: Boolean(command) || configDirs.length > 0,
    command: command?.name ?? null,
    commandPath: command?.path ?? null,
    configDirs
  };
}

export function detectHarnesses(homeDir = os.homedir()) {
  return HARNESS_DEFINITIONS.map((definition) => detectHarness(definition, homeDir));
}

export function detectGit() {
  const commandPath = which('git');
  if (!commandPath) return { installed: false, version: null, commandPath: null };
  const result = versionOf(commandPath, ['--version']);
  const match = result.raw.match(/(\d+\.\d+(?:\.\d+)?)/);
  return {
    installed: true,
    version: match ? match[1] : null,
    commandPath
  };
}

export function detectPackageManager() {
  if (process.platform === 'win32') {
    const winget = which('winget');
    if (winget) return { id: 'winget', command: 'winget', path: winget };
    return null;
  }
  if (process.platform === 'darwin') {
    const brew = which('brew');
    if (brew) return { id: 'brew', command: 'brew', path: brew };
  }
  return null;
}

export function detectAll({ homeDir = os.homedir() } = {}) {
  const nodeVersion = process.versions.node;
  return {
    node: {
      version: nodeVersion,
      major: Number(nodeVersion.split('.')[0]),
      ok: Number(nodeVersion.split('.')[0]) >= 22
    },
    git: detectGit(),
    packageManager: detectPackageManager(),
    harnesses: detectHarnesses(homeDir)
  };
}

export function gitInstallCommand(packageManager) {
  if (!packageManager) return null;
  if (packageManager.id === 'winget') {
    return {
      file: 'winget',
      args: [
        'install',
        '--id',
        'Git.Git',
        '-e',
        '--accept-source-agreements',
        '--accept-package-agreements'
      ]
    };
  }
  return { file: 'brew', args: ['install', 'git'] };
}

export async function installGit({ packageManager, dryRun = false, quiet = false } = {}) {
  if (!packageManager) {
    return {
      ok: false,
      dryRun,
      manual: 'Install Git manually and add it to PATH. The workspace does not require Git to run.'
    };
  }

  const command = gitInstallCommand(packageManager);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      command: `${command.file} ${command.args.join(' ')}`
    };
  }

  const result = spawnSync(command.file, command.args, {
    stdio: quiet ? 'pipe' : 'inherit',
    timeout: 600000,
    windowsHide: false
  });
  return {
    ok: result.status === 0,
    dryRun: false,
    exitCode: result.status,
    command: `${command.file} ${command.args.join(' ')}`
  };
}
