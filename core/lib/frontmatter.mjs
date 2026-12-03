import { normalizeLF } from './fs-utils.mjs';

function parseScalar(raw) {
  const val = raw.trim();
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null' || val === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  if (val.startsWith('[') && val.endsWith(']')) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  return val;
}

export function parseFrontmatter(markdown) {
  const text = normalizeLF(markdown);
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { data: {}, body: text.trim(), hasFrontmatter: false };
  }

  const rawYaml = match[1];
  const body = match[2].trim();
  const data = {};
  const lines = rawYaml.split('\n');
  let currentKey = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(parseScalar(listMatch[1]));
      continue;
    }

    const nestedMatch = line.match(/^\s{2,}([A-Za-z0-9_-]+):\s*(.*)$/);
    if (nestedMatch && currentKey) {
      if (typeof data[currentKey] !== 'object' || Array.isArray(data[currentKey]) || data[currentKey] === null) {
        data[currentKey] = {};
      }
      data[currentKey][nestedMatch[1]] = parseScalar(nestedMatch[2]);
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kvMatch) {
      currentKey = kvMatch[1];
      const rawVal = kvMatch[2].trim();
      if (rawVal === '') {
        data[currentKey] = [];
      } else {
        data[currentKey] = parseScalar(rawVal);
      }
    }
  }

  return { data, body, hasFrontmatter: true };
}

function formatYamlValue(val) {
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (val === null || val === undefined) return 'null';
  const s = String(val);
  if (/[:#[\]{}&*!|>'"%@`]/.test(s) || /^\s|\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

export function serializeFrontmatter(data, body) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${key}: []`);
      } else {
        lines.push(`${key}:`);
        for (const item of value) {
          lines.push(`  - ${formatYamlValue(item)}`);
        }
      }
    } else if (typeof value === 'object' && value !== null) {
      lines.push(`${key}:`);
      for (const [subKey, subVal] of Object.entries(value)) {
        lines.push(`  ${subKey}: ${formatYamlValue(subVal)}`);
      }
    } else {
      lines.push(`${key}: ${formatYamlValue(value)}`);
    }
  }
  lines.push('---', '', body.trim(), '');
  return lines.join('\n');
}

export function extractRuleBullets(markdown) {
  const { body } = parseFrontmatter(markdown);
  const rules = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (/^(?:-\s+|\d+\.\s+)/.test(trimmed)) {
      rules.push(trimmed);
    }
  }
  return rules;
}
