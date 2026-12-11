import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, exists, normalizeLF, readJson } from '../lib/fs-utils.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';

const DEFAULT_MAX_EXCERPT_BYTES = 4096;
const HARD_CAP_EXCERPT_BYTES = 16384;

function tokenize(query) {
  return String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 2);
}

function scoreEntry(entry, tokens) {
  if (tokens.length === 0) return 1;
  const hay = [
    entry.id,
    entry.title,
    entry.category,
    ...(entry.tags || []),
    entry.summary
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (String(entry.id || '').toLowerCase() === token) score += 10;
    if (String(entry.title || '').toLowerCase().includes(token)) score += 5;
    if ((entry.tags || []).some((tag) => String(tag).toLowerCase().includes(token))) score += 4;
    if (String(entry.category || '').toLowerCase().includes(token)) score += 3;
    if (String(entry.summary || '').toLowerCase().includes(token)) score += 2;
    else if (hay.includes(token)) score += 1;
  }
  return score;
}

async function* iterateCatalogSources(projectRoot, { source, ...options } = {}) {
  const { workspaceRoot: root, systemRoot, knowledgeDir } = resolveWorkspacePaths(projectRoot);
  const effective = await loadEffectiveConfig(root, options);
  const kbModule = effective.modules.kb;
  if (kbModule.enabled === false) return;

  const catalogs = [
    { sourceName: 'demo-kb', path: path.join(systemRoot, 'demo-kb', 'catalog.json'), enabled: kbModule.demoCatalog },
    { sourceName: 'my-knowledge', path: path.join(knowledgeDir, 'catalog.json'), enabled: kbModule.userCatalog },
    ...effective.extraCatalogs.map((catalogPath) => ({ path: catalogPath }))
  ];
  const seenPaths = new Set();
  for (const catalog of catalogs) {
    const catalogPath = path.resolve(root, catalog.path);
    if (catalog.enabled === false || seenPaths.has(catalogPath) || !(await exists(catalogPath))) continue;
    seenPaths.add(catalogPath);
    if (source && catalog.sourceName && source !== catalog.sourceName) continue;

    const data = await readJson(catalogPath);
    const catalogDir = path.dirname(catalogPath);
    const sourceName = catalog.sourceName ?? (data.name || path.basename(catalogDir));
    if (!source || sourceName === source) yield { sourceName, catalogDir, catalogPath, data };
  }
}

export async function loadCatalogSources(projectRoot, options = {}) {
  const sources = [];
  for await (const catalog of iterateCatalogSources(projectRoot, options)) sources.push(catalog);
  return sources;
}

export async function listKbEntries(projectRoot, { source, globalConfigPath, homeDir, ignoreGlobal } = {}) {
  const entries = [];
  for await (const src of iterateCatalogSources(projectRoot, { source, globalConfigPath, homeDir, ignoreGlobal })) {
    const list = Array.isArray(src.data?.entries) ? src.data.entries : [];
    for (const item of list) {
      entries.push({
        ...item,
        source: src.sourceName,
        catalogDir: src.catalogDir
      });
    }
  }
  return entries;
}

export async function listCategories(projectRoot, options = {}) {
  const entries = await listKbEntries(projectRoot, options);
  const counts = new Map();
  for (const entry of entries) {
    const key = entry.category || 'uncategorized';
    const current = counts.get(key) || { category: key, count: 0, sources: new Set() };
    current.count += 1;
    current.sources.add(entry.source);
    counts.set(key, current);
  }
  return [...counts.values()]
    .map((item) => ({
      category: item.category,
      count: item.count,
      sources: [...item.sources].sort()
    }))
    .sort((a, b) => a.category.localeCompare(b.category, 'en'));
}

export async function searchKb(projectRoot, {
  query = '',
  category,
  limit = 5,
  source,
  globalConfigPath,
  homeDir,
  ignoreGlobal
} = {}) {
  const cappedLimit = Math.max(1, Math.min(25, Number(limit) || 5));
  const tokens = tokenize(query);
  const entries = await listKbEntries(projectRoot, { source, globalConfigPath, homeDir, ignoreGlobal });

  const scored = [];
  for (const entry of entries) {
    if (category && entry.category !== category) continue;
    const score = scoreEntry(entry, tokens);
    if (tokens.length > 0 && score === 0) continue;
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || String(a.entry.id).localeCompare(String(b.entry.id), 'en'));

  return scored.slice(0, cappedLimit).map(({ entry, score }) => ({
    id: entry.id,
    title: entry.title,
    category: entry.category,
    source: entry.source,
    tags: entry.tags || [],
    bytes: entry.bytes ?? null,
    summary: entry.summary || '',
    path: entry.path,
    score
  }));
}

export async function readKbExcerpt(projectRoot, id, {
  maxBytes = DEFAULT_MAX_EXCERPT_BYTES,
  offset = 0,
  globalConfigPath,
  homeDir,
  ignoreGlobal
} = {}) {
  let entry;
  for await (const { data, catalogDir, sourceName } of iterateCatalogSources(projectRoot, { globalConfigPath, homeDir, ignoreGlobal })) {
    const match = Array.isArray(data?.entries) ? data.entries.find((item) => item.id === id) : undefined;
    if (match) {
      entry = { ...match, source: sourceName, catalogDir };
      break;
    }
  }
  if (!entry) {
    throw new Error(`Catalog entry not found: ${id}`);
  }
  if (!entry.path) {
    throw new Error(`Catalog entry ${id} has no file path`);
  }

  // Enforce containment within the catalog's own root directory
  const resolvedFile = ensureWithinRoot(entry.catalogDir, entry.path);
  const stat = await fs.stat(resolvedFile);
  const safeOffset = Math.max(0, Math.min(stat.size, Number(offset) || 0));
  const safeMax = Math.max(256, Math.min(HARD_CAP_EXCERPT_BYTES, Number(maxBytes) || DEFAULT_MAX_EXCERPT_BYTES));

  const fh = await fs.open(resolvedFile, 'r');
  try {
    const length = Math.min(safeMax, Math.max(0, stat.size - safeOffset));
    const buf = Buffer.alloc(length);
    await fh.read(buf, 0, length, safeOffset);
    return {
      id: entry.id,
      title: entry.title,
      category: entry.category,
      source: entry.source,
      totalBytes: stat.size,
      offset: safeOffset,
      returnedBytes: length,
      truncated: safeOffset + length < stat.size,
      excerpt: normalizeLF(buf.toString('utf8'))
    };
  } finally {
    await fh.close();
  }
}
