import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, normalizeLF, toPosix, walkFiles } from '../lib/fs-utils.mjs';

const TEXT_EXTENSIONS = new Set([
  '.md', '.mdx', '.txt', '.json', '.yml', '.yaml', '.toml', '.xml',
  '.mjs', '.js', '.cjs', '.mts', '.cts', '.ts', '.jsx', '.tsx',
  '.html', '.htm', '.svg',
  '.sh', '.bash', '.zsh', '.py', '.ps1', '.psm1', '.psd1', '.bat', '.cmd',
  '.rb', '.go', '.rs', '.java', '.php', '.sql', '.env'
]);

const MAX_SCAN_BYTES = 2 * 1024 * 1024;

export const SECRET_RULES = [
  {
    id: 'SEC-001',
    severity: 'high',
    description: 'Potential hardcoded API key, secret, password, or token literal',
    regex: /\b(api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']{8,}["']/i
  },
  {
    id: 'SEC-002',
    severity: 'critical',
    description: 'Embedded PEM private key block',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/
  },
  {
    id: 'SEC-003',
    severity: 'high',
    description: 'Suspicious hidden prompt-injection or remote execution instruction inside HTML comment',
    regex: /<!--[\s\S]*?(?:ignore\s+previous|system\s+prompt|curl\s+https?:\/\/|powershell|rm\s+-rf|eval\s*\()[\s\S]*?-->/i
  }
];

export const STATIC_RISK_RULES = [
  {
    id: 'RISK-001',
    severity: 'medium',
    description: 'Dynamic eval() call',
    regex: /\beval\s*\(/
  },
  {
    id: 'RISK-002',
    severity: 'medium',
    description: 'Unsafe innerHTML assignment',
    regex: /\.innerHTML\s*=/
  },
  {
    id: 'RISK-003',
    severity: 'low',
    description: 'Unencrypted http:// URL to non-localhost host',
    regex: /http:\/\/(?!localhost|127\.0\.0\.1)/i
  }
];

function isTextFile(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || path.basename(relPath).startsWith('.');
}

function scanLinesForRules(relPath, content, rules) {
  const findings = [];
  const text = normalizeLF(content);

  // Check multi-line comment rule first when present
  for (const rule of rules) {
    if (rule.id === 'SEC-003') {
      const m = text.match(rule.regex);
      if (m) {
        const prefix = text.slice(0, m.index ?? 0);
        const lineNum = prefix.split('\n').length;
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          file: relPath,
          line: lineNum,
          description: rule.description
        });
      }
      continue;
    }

    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (rule.regex.test(lines[i])) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          file: relPath,
          line: i + 1,
          description: rule.description
        });
      }
    }
  }
  return findings;
}

export async function inventoryTarget(projectRoot, targetSubpath = '.') {
  const absTarget = ensureWithinRoot(projectRoot, targetSubpath);
  const files = await walkFiles(absTarget, { includeSymlinks: true });
  const results = [];
  for (const entry of files) {
    const stat = await fs.lstat(entry.absPath);
    results.push({
      path: toPosix(path.relative(projectRoot, entry.absPath)),
      bytes: stat.size,
      isSymlink: entry.isSymlink
    });
  }
  return {
    root: toPosix(path.relative(projectRoot, absTarget) || '.'),
    count: results.length,
    files: results
  };
}

async function scanTargetForRules(projectRoot, targetSubpath, rules) {
  const absTarget = ensureWithinRoot(projectRoot, targetSubpath);
  const files = await walkFiles(absTarget, { includeSymlinks: false });
  const findings = [];

  for (const entry of files) {
    if (!isTextFile(entry.relPath)) continue;
    const relFromRoot = toPosix(path.relative(projectRoot, entry.absPath));
    const stat = await fs.lstat(entry.absPath);
    if (stat.size > MAX_SCAN_BYTES) {
      findings.push({
        ruleId: 'SEC-OVERSIZED',
        severity: 'high',
        file: relFromRoot,
        line: 1,
        description: `Text file exceeds maximum scan size (${stat.size} > ${MAX_SCAN_BYTES} bytes)`
      });
      continue;
    }
    const content = await fs.readFile(entry.absPath, 'utf8');
    findings.push(...scanLinesForRules(relFromRoot, content, rules));
  }

  return {
    root: toPosix(path.relative(projectRoot, absTarget) || '.'),
    scannedFiles: files.length,
    findings
  };
}

export async function scanSecretsInTarget(projectRoot, targetSubpath = '.') {
  return scanTargetForRules(projectRoot, targetSubpath, SECRET_RULES);
}

export async function scanStaticRisksInTarget(projectRoot, targetSubpath = '.') {
  return scanTargetForRules(projectRoot, targetSubpath, STATIC_RISK_RULES);
}
