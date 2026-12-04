import path from 'node:path';
import { writeTextLF } from '../lib/fs-utils.mjs';

export function createInstallLogger({ sourceRoot, systemRoot }) {
  const lines = [];
  const startedAt = new Date().toISOString();
  const stamp = startedAt.replace(/[:.]/g, '-');
  const sourceLog = path.join(sourceRoot, 'tmp', 'install', `install-${stamp}.log`);
  const destLog = path.join(systemRoot, 'tmp', 'install.log');

  function push(level, message) {
    lines.push(`[${new Date().toISOString()}] ${level.padEnd(6)} ${message}`);
  }

  return {
    sourceLog,
    destLog,
    startedAt,
    lines,
    info: (message) => push('INFO', message),
    warn: (message) => push('WARN', message),
    error: (message) => push('ERROR', message),
    action: (message) => push('ACTION', message),
    async flush({ writeDestination = true } = {}) {
      const body = `${lines.join('\n')}\n`;
      const written = [];
      try {
        await writeTextLF(sourceLog, body);
        written.push(sourceLog);
      } catch {
        // A read-only source checkout must not fail the installation.
      }
      if (writeDestination) {
        try {
          await writeTextLF(destLog, body);
          written.push(destLog);
        } catch {
          // The install report already contains the full result.
        }
      }
      return { sourceLog, destLog, written };
    }
  };
}
