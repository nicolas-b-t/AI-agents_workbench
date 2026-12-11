import { spawn } from 'node:child_process';

function killProcessTree(child, useProcessGroup) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return null;
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      });
      killer.on('error', () => {});
      return null;
    } catch {
      // Fall back to child.kill()
    }
  }
  const pid = child.pid;
  try {
    if (useProcessGroup && pid) process.kill(-pid, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch {
    // Ignore if already exited.
  }
  const forceTimer = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      if (useProcessGroup && pid) process.kill(-pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      // Ignore if already exited.
    }
  }, 1000);
  forceTimer.unref?.();
  child.once('exit', () => clearTimeout(forceTimer));
  return forceTimer;
}

/**
 * Run a child process asynchronously with output tailing, timeout, and AbortSignal tree-kill.
 */
export function runCommandAsync(file, args, {
  cwd,
  env,
  stdio = ['ignore', 'pipe', 'pipe'],
  timeoutMs = 120000,
  onLog,
  signal,
  tailLimit = 4000,
  windowsHide = true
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
        stdout: '',
        stderr: '',
        tail: '',
        error: null,
        errorCode: null
      });
      return;
    }

    const useProcessGroup = process.platform !== 'win32' && Boolean(signal);
    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env,
        stdio,
        detached: useProcessGroup,
        windowsHide
      });
    } catch (error) {
      resolve({
        ok: false,
        exitCode: null,
        aborted: false,
        timedOut: false,
        command: commandText,
        stdout: '',
        stderr: '',
        tail: '',
        error: error.message,
        errorCode: error.code ?? null
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    let tail = '';
    let settled = false;
    let timedOut = false;
    let killGraceTimer = null;
    let forceKillTimer = null;

    const recordOutput = (streamName) => (chunk) => {
      if (settled) return;
      const text = String(chunk);
      if (streamName === 'stdout') stdout = `${stdout}${text}`.slice(-tailLimit);
      else stderr = `${stderr}${text}`.slice(-tailLimit);
      tail = `${tail}${text}`.slice(-tailLimit);
      if (onLog) {
        for (const line of text.split(/\r?\n/)) {
          const value = line.trim();
          if (value) onLog(value.slice(0, 500));
        }
      }
    };
    const onStdout = recordOutput('stdout');
    const onStderr = recordOutput('stderr');

    const cleanup = () => {
      clearTimeout(timer);
      if (killGraceTimer) clearTimeout(killGraceTimer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      signal?.removeEventListener('abort', onAbort);
      child.stdout?.removeListener('data', onStdout);
      child.stderr?.removeListener('data', onStderr);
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
      if (killGraceTimer) return;
      forceKillTimer = killProcessTree(child, useProcessGroup);
      killGraceTimer = setTimeout(() => {
        finish({
          ok: false,
          exitCode: null,
          aborted: Boolean(signal?.aborted),
          timedOut,
          command: commandText,
          stdout,
          stderr,
          tail,
          error: timedOut ? 'Command timed out' : null,
          errorCode: null
        });
      }, 2000);
      killGraceTimer.unref?.();
    };

    const onAbort = () => terminate(false);
    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 120000;
    const timer = setTimeout(() => terminate(true), effectiveTimeout);
    timer.unref?.();

    child.stdout?.on('data', onStdout);
    child.stderr?.on('data', onStderr);
    signal?.addEventListener('abort', onAbort);

    child.on('error', (error) => {
      finish({
        ok: false,
        exitCode: null,
        aborted: Boolean(signal?.aborted),
        timedOut,
        command: commandText,
        stdout,
        stderr,
        tail,
        error: error.message,
        errorCode: error.code ?? null
      });
    });

    child.on('close', (code) => {
      finish({
        ok: code === 0 && !signal?.aborted && !timedOut,
        exitCode: code,
        aborted: Boolean(signal?.aborted),
        timedOut,
        command: commandText,
        stdout,
        stderr,
        tail,
        error: timedOut ? 'Command timed out' : null,
        errorCode: null
      });
    });
  });
}
