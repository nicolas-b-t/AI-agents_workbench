import fs from 'node:fs/promises';
import path from 'node:path';
import { runCommandAsync } from './command.mjs';

const windows = process.platform === 'win32';
const npmArgs = { prefix: ['prefix', '--global'], link: ['link'] };

export function runNpm(operation, options) {
  const args = npmArgs[operation];
  return windows
    ? runCommandAsync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', ['npm', ...args].join(' ')], options)
    : runCommandAsync('npm', args, options);
}

async function firstExisting(candidates) {
  for (const candidate of candidates) {
    try {
      await fs.lstat(candidate);
      return candidate;
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    }
  }
  return null;
}

export async function checkCliLink({ signal } = {}) {
  const extensionList = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';');
  const names = windows
    ? [...new Set(['aiw', 'aiw.ps1', 'aiw.cmd', ...extensionList.map((ext) => 'aiw' + ext.toLowerCase())])]
    : ['aiw'];
  try {
    if (!process.env.PATH) return { available: false, reason: 'PATH is unavailable.' };
    const directories = process.env.PATH.split(path.delimiter).map((entry) => entry.replace(/^"|"$/g, ''));
    if (windows) directories.unshift(process.cwd());
    const existing = await firstExisting(directories.flatMap((dir) => names.map((name) => path.resolve(dir, name))));
    if (existing) return { available: false, reason: 'An aiw entry already exists on PATH at ' + existing + '.' };

    const result = await runNpm('prefix', { signal, timeoutMs: 30000 });
    const prefix = result.stdout.trim();
    if (!result.ok || !path.isAbsolute(prefix) || /[\r\n]/.test(prefix)) {
      return { available: false, reason: 'Could not confirm the global npm location.' };
    }
    const bin = windows ? prefix : path.join(prefix, 'bin');
    const modules = windows ? 'node_modules' : path.join('lib', 'node_modules');
    const globalEntry = await firstExisting([
      ...names.map((name) => path.join(bin, name)),
      path.join(prefix, modules, 'ai-agents_workbench')
    ]);
    if (globalEntry) return { available: false, reason: 'An aiw entry already exists in global npm at ' + globalEntry + '.' };
    return { available: true, reason: '' };
  } catch {
    return { available: false, reason: 'Could not inspect PATH and the global npm location.' };
  }
}

export async function requireCliLinkAvailable(check = checkCliLink, options) {
  const status = await check(options);
  if (!status.available) {
    throw Object.assign(new Error(status.reason + ' Continue without --link-cli and use node .aiw/core/cli.mjs in the new workspace.'), {
      code: 'CLI_LINK_UNAVAILABLE',
      status: 409
    });
  }
}
