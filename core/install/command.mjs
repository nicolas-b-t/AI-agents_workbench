import { spawn } from 'node:child_process';

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      });
      killer.on('error', () => {});
      return;
    } catch {
      // Fall back to child.kill()
    }
  }
  const pid = child.pid;
  try {
    if (process.platform !== 'win32' && pid) process.kill(-pid, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch {
    // Ignore if already exited.
  }
  const forceTimer = setTimeout(() => {
    try {
      if (process.platform !== 'win32' && pid) process.kill(-pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      // Ignore if already exited.
    }
  }, 1000);
  forceTimer.unref?.();
}

/**
 * Run a child process asynchronously with output tailing, timeout, and AbortSignal tree-kill.
 */
export function runCommandAsync(file, args, {
  cwd,
  env,
  timeoutMs = 120000,
  onLog,
  signal,
  tailLimit = 4000
} = {}) {
  const commandText = `${file} ${args.join(' ')}`;
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({
        ok: false,
        exitCode: null,
        aborted: true,
        timedOut: false,
        command: commandText,
        tail: '',
        error: null
      });
      return;
    }

    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env,
        detached: process.platform !== 'win32',
        windowsHide: true
      });
    } catch (error) {
      resolve({
        ok: false,
        exitCode: null,
        aborted: false,
        timedOut: false,
        command: commandText,
        tail: '',
        error: error.message
      });
      return;
    }

    let tail = '';
    let settled = false;
    let timedOut = false;
    let killGraceTimer = null;

    const onData = (chunk) => {
      if (settled) return;
      const text = String(chunk);
      tail = `${tail}${text}`.slice(-tailLimit);
      if (onLog) {
        for (const line of text.split(/\r?\n/)) {
          const value = line.trim();
          if (value) onLog(value.slice(0, 500));
        }
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      if (killGraceTimer) clearTimeout(killGraceTimer);
      signal?.removeEventListener('abort', onAbort);
      child.stdout?.removeListener('data', onData);
      child.stderr?.removeListener('data', onData);
    };

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const terminate = (reasonIsTimeout) => {
      if (settled) return;
      if (reasonIsTimeout && !signal?.aborted) timedOut = true;
      killProcessTree(child);
      if (!killGraceTimer) {
        killGraceTimer = setTimeout(() => {
          finish({
            ok: false,
            exitCode: null,
            aborted: Boolean(signal?.aborted),
            timedOut,
            command: commandText,
            tail,
            error: timedOut ? 'Command timed out' : null
          });
        }, 2000);
        killGraceTimer.unref?.();
      }
    };

    const onAbort = () => terminate(false);
    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 120000;
    const timer = setTimeout(() => terminate(true), effectiveTimeout);
    timer.unref?.();

    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    signal?.addEventListener('abort', onAbort);

    child.on('error', (error) => {
      finish({
        ok: false,
        exitCode: null,
        aborted: Boolean(signal?.aborted),
        timedOut,
        command: commandText,
        tail,
        error: error.message
      });
    });

    child.on('close', (code) => {
      finish({
        ok: code === 0 && !signal?.aborted && !timedOut,
        exitCode: code,
        aborted: Boolean(signal?.aborted),
        timedOut,
        command: commandText,
        tail,
        error: timedOut ? 'Command timed out' : null
      });
    });
  });
}
