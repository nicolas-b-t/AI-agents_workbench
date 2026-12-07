import { spawnSync } from 'node:child_process';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HARNESS_DEFINITIONS, manualHarnessHint } from '../harnesses/registry.mjs';
import { runCommandAsync } from './command.mjs';

export { HARNESS_DEFINITIONS, manualHarnessHint };

function whichSync(command) {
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

async function whichAsync(command) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = await runCommandAsync(finder, [command], { timeoutMs: 5000 });
  if (!result.ok) return null;
  const first = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0];
  return first ?? null;
}

async function versionOfAsync(commandPath, args = ['--version']) {
  const isWindowsScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath);
  const result = isWindowsScript
    ? await runCommandAsync(
        process.env.ComSpec ?? 'cmd.exe',
        ['/d', '/s', '/c', [`"${commandPath}"`, ...args.map((arg) => `"${arg}"`)].join(' ')],
        { timeoutMs: 8000 }
      )
    : await runCommandAsync(commandPath, args, { timeoutMs: 8000 });
  const raw = `${result.stdout}${result.stderr}`.trim();
  if (result.error && !raw) return { ok: false, raw: result.error };
  return { ok: result.ok || raw.length > 0, raw };
}

function formatHarnessDetection(definition, command, homeDir) {
  const configDirs = definition.detectConfigDirs
    .map((relative) => path.join(homeDir, ...relative.split('/')))
    .filter((candidate) => fsSync.existsSync(candidate));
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
  return HARNESS_DEFINITIONS.map((definition) => {
    let command = null;
    for (const candidate of definition.commands) {
      const commandPath = whichSync(candidate);
      if (commandPath) {
        command = { name: candidate, path: commandPath };
        break;
      }
    }
    return formatHarnessDetection(definition, command, homeDir);
  });
}

async function detectHarnessAsync(definition, homeDir) {
  const candidates = await Promise.all(
    definition.commands.map(async (name) => ({ name, path: await whichAsync(name) }))
  );
  const command = candidates.find((entry) => entry.path) ?? null;
  return formatHarnessDetection(definition, command, homeDir);
}

async function detectGitAsync() {
  const commandPath = await whichAsync('git');
  if (!commandPath) return { installed: false, version: null, commandPath: null };
  const result = await versionOfAsync(commandPath, ['--version']);
  const match = result.raw.match(/(\d+\.\d+(?:\.\d+)?)/);
  return {
    installed: true,
    version: match ? match[1] : null,
    commandPath
  };
}

async function detectPackageManagerAsync() {
  if (process.platform === 'win32') {
    const winget = await whichAsync('winget');
    return winget ? { id: 'winget', command: 'winget', path: winget } : null;
  }
  if (process.platform === 'darwin') {
    const brew = await whichAsync('brew');
    return brew ? { id: 'brew', command: 'brew', path: brew } : null;
  }
  return null;
}

export async function detectAll({ homeDir = os.homedir() } = {}) {
  const nodeVersion = process.versions.node;
  const [git, packageManager, harnesses] = await Promise.all([
    detectGitAsync(),
    detectPackageManagerAsync(),
    Promise.all(HARNESS_DEFINITIONS.map((definition) => detectHarnessAsync(definition, homeDir)))
  ]);
  return {
    node: {
      version: nodeVersion,
      major: Number(nodeVersion.split('.')[0]),
      ok: Number(nodeVersion.split('.')[0]) >= 22
    },
    git,
    packageManager,
    harnesses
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

export async function installGit({ packageManager, dryRun = false, quiet = false, onLog, signal } = {}) {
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

  const interactiveCli = !onLog && !signal && !quiet;
  const res = await runCommandAsync(command.file, command.args, {
    timeoutMs: 600000,
    stdio: interactiveCli ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    windowsHide: !interactiveCli,
    onLog,
    signal
  });
  return {
    ok: res.ok,
    dryRun: false,
    exitCode: res.exitCode,
    aborted: res.aborted,
    command: res.command,
    tail: res.tail,
    error: res.timedOut ? 'Git installation timed out' : res.error
  };
}
