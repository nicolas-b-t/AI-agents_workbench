import { spawn } from 'node:child_process';
import { runCommandAsync } from '../command.mjs';

/** Build the platform-specific command to open a native folder picker dialog. */
export function pickFolderCommand(platform = process.platform) {
  if (platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$dialog.Description = 'Select the installation folder'",
      '$dialog.UseDescriptionForTitle = $true',
      'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
      '  [Console]::Out.Write($dialog.SelectedPath)',
      '}'
    ].join('; ');
    return { file: 'powershell.exe', args: ['-NoProfile', '-STA', '-Command', script] };
  }
  if (platform === 'darwin') {
    return {
      file: 'osascript',
      args: ['-e', 'POSIX path of (choose folder with prompt "Select the installation folder")']
    };
  }
  return { file: 'zenity', args: ['--file-selection', '--directory', '--title=Select the installation folder'] };
}

function spawnDetached({ file, args }) {
  try {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

/** Prompt the operator to select a folder using the OS native picker dialog. */
export async function pickFolder(timeoutMs = 10 * 60 * 1000, platform = process.platform, { signal } = {}) {
  const dialog = pickFolderCommand(platform);
  const res = await runCommandAsync(dialog.file, dialog.args, { timeoutMs, signal });
  if (res.timedOut) return { ok: false, reason: 'The folder dialog timed out' };
  if (res.aborted) return { ok: false, reason: 'The folder dialog was cancelled' };
  if (res.errorCode === 'ENOENT') return { ok: false, reason: `${dialog.file} is not available` };
  if (res.error) return { ok: false, reason: res.error };
  const value = res.stdout.trim();
  if (res.ok && value) return { ok: true, path: value };
  return { ok: false, reason: res.stderr.trim() || 'No folder selected' };
}

/** Open a URL in the operator's default desktop browser. */
export function openBrowser(url) {
  const command = process.platform === 'win32'
    ? { file: 'cmd.exe', args: ['/d', '/s', '/c', 'start', '""', url] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : { file: 'xdg-open', args: [url] };
  // If launching fails, the URL is printed in the terminal for manual open.
  spawnDetached(command);
}

/** Open a directory in the OS file manager. */
export function openFolder(folder) {
  const command = process.platform === 'win32'
    ? { file: 'explorer.exe', args: [folder] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [folder] }
      : { file: 'xdg-open', args: [folder] };
  return spawnDetached(command);
}
