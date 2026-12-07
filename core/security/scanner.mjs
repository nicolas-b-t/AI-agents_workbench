import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, normalizeLF, toPosix, walkFiles } from '../lib/fs-utils.mjs';

const TEXT_EXTENSIONS = new Set([
  '.md', '.mdx', '.txt', '.json', '.yml', '.yaml', '.toml', '.xml',
  '.mjs', '.js', '.cjs', '.mts', '.cts', '.ts', '.jsx', '.tsx',
  '.html', '.htm', '.svg',
  '.sh', '.bash', '.zsh', '.py', '.ps1', '.psm1', '.psd1', '.bat', '.cmd',
  '.rb', '.go', '.rs', '.java', '.php', '.sql', '.env',
  '.pem', '.key', '.crt', '.ini', '.cfg', '.conf', '.tfvars'
]);

const KNOWN_BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.woff', '.woff2',
  '.ttf', '.otf', '.eot', '.zip', '.tar', '.gz', '.7z', '.exe', '.dll', '.so',
  '.dylib', '.pdf', '.bin', '.wasm'
]);

const MAX_SCAN_BYTES = 2 * 1024 * 1024;
const PROMPT_INJECTION_RE = /(?:ignore(?:\s+all)?\s+previous|system\s+prompt|curl\s+(?:-[^\n]*\s+)?https?:\/\/|powershell|rm\s+-rf|eval\s*\()/i;

export const SECRET_RULES = [
  {
    id: 'SEC-001',
    severity: 'high',
    description: 'Potential hardcoded API key, secret, password, or token literal',
    regex: /(?:^|[^a-z0-9_-])[a-z0-9_-]*(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']{8,}["']/i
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
    regex: PROMPT_INJECTION_RE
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

function classifyExtension(relPath) {
  const base = path.basename(relPath);
  const ext = path.extname(base).toLowerCase();
  if (KNOWN_BINARY_EXTENSIONS.has(ext)) return 'binary';
  if (TEXT_EXTENSIONS.has(ext) || base.startsWith('.')) return 'text';
  return 'sniff';
}

function isLikelyTextBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return false;
  }
  return true;
}

async function isLikelyTextFilePrefix(filePath, maxBytes = 8192) {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const { bytesRead } = await fh.read(buf, 0, maxBytes, 0);
    return isLikelyTextBuffer(buf.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}

function scanLinesForRules(relPath, content, rules) {
  const findings = [];
  const text = normalizeLF(content);

  for (const rule of rules) {
    if (rule.id === 'SEC-003') {
      let pos = 0;
      while (pos < text.length) {
        const start = text.indexOf('<!--', pos);
        if (start === -1) break;
        const end = text.indexOf('-->', start + 4);
        if (end === -1) break;
        if (PROMPT_INJECTION_RE.test(text.slice(start, end + 3))) {
          const lineNum = text.slice(0, start).split('\n').length;
          findings.push({
            ruleId: rule.id,
            severity: rule.severity,
            file: relPath,
            line: lineNum,
            description: rule.description
          });
          break;
        }
        pos = end + 3;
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
    const kind = classifyExtension(entry.relPath);
    if (kind === 'binary') continue;
    const relFromRoot = toPosix(path.relative(projectRoot, entry.absPath));
    const stat = await fs.lstat(entry.absPath);
    if (stat.size > MAX_SCAN_BYTES) {
      if (kind === 'sniff' && !(await isLikelyTextFilePrefix(entry.absPath))) {
        continue;
      }
      findings.push({
        ruleId: 'SEC-OVERSIZED',
        severity: 'high',
        file: relFromRoot,
        line: 1,
        description: `Text file exceeds maximum scan size (${stat.size} > ${MAX_SCAN_BYTES} bytes)`
      });
      continue;
    }
    const buf = await fs.readFile(entry.absPath);
    if (kind === 'sniff' && !isLikelyTextBuffer(buf)) continue;
    findings.push(...scanLinesForRules(relFromRoot, buf.toString('utf8'), rules));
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
