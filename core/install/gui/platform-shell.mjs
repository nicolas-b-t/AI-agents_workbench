import { spawn } from 'node:child_process';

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

function runChild(file, args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(file, args, { windowsHide: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      resolve({ ok: false, reason: 'The folder dialog timed out' });
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, reason: error.code === 'ENOENT' ? `${file} is not available` : error.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const value = stdout.trim();
      if (code === 0 && value) resolve({ ok: true, path: value });
      else resolve({ ok: false, reason: stderr.trim() || 'No folder selected' });
    });
  });
}

/** Prompt the operator to select a folder using the OS native picker dialog. */
export function pickFolder(timeoutMs = 10 * 60 * 1000, platform = process.platform) {
  const dialog = pickFolderCommand(platform);
  return runChild(dialog.file, dialog.args, timeoutMs);
}

/** Open a URL in the operator's default desktop browser. */
export function openBrowser(url) {
  const command = process.platform === 'win32'
    ? { file: 'cmd.exe', args: ['/d', '/s', '/c', 'start', '""', url] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : { file: 'xdg-open', args: [url] };
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The URL is printed, so the operator can open it manually.
  }
}

/** Open a directory in the OS file manager. */
export function openFolder(folder) {
  const command = process.platform === 'win32'
    ? { file: 'explorer.exe', args: [folder] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [folder] }
      : { file: 'xdg-open', args: [folder] };
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
