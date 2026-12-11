#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import packageInfo from '../package.json' with { type: 'json' };
import { exists } from './lib/fs-utils.mjs';
import { resolveInstallSource } from './install/manifest.mjs';
import { resolveWorkspacePaths } from './lib/workspace-paths.mjs';
import { MODULE_DEFINITIONS } from './modules/registry.mjs';
import {
  initConfigFile,
  loadEffectiveConfig,
  resolveConfigPath,
  setModuleEnabled
} from './config/index.mjs';
import { syncWorkspace } from './compiler/index.mjs';
import { applyGlobalWire, unwireGlobalWire } from './wire/index.mjs';
import { scanExternalSources } from './sources/loader.mjs';
import { listCategories, listKbEntries, readKbExcerpt, searchKb } from './kb/index.mjs';
import { runAudit } from './audit/index.mjs';
import { scaffoldProject } from './scaffold/project.mjs';
import { installWorkspace } from './install/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const GLOBAL_BOOLEAN_FLAGS = new Set(['json']);
const GLOBAL_VALUE_FLAGS = new Set(['project', 'config', 'home']);
const COMMAND_BOOLEAN_FLAGS = Object.freeze({
  sync: new Set(['check', 'copy-links']),
  modules: new Set(['global', 'local']),
  config: new Set(['global', 'local', 'force']),
  wire: new Set(['apply', 'unwire', 'dry-run', 'copy']),
  scan: new Set([]),
  kb: new Set([]),
  audit: new Set(['portability', 'strict']),
  scaffold: new Set([]),
  install: new Set([
    'copy-links',
    'yes',
    'dry-run',
    'merge',
    'install-deps',
    'wire',
    'wire-copy',
    'global-config',
    'link-cli',
    'gui',
    'no-open'
  ])
});

function detectCommand(argv) {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      if (token.includes('=')) continue;
      const key = token.slice(2);
      if (GLOBAL_VALUE_FLAGS.has(key) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
        i++;
      }
      continue;
    }
    if (token.startsWith('-')) continue;
    return token;
  }
  return undefined;
}

function parseFlags(argv) {
  const cmd = detectCommand(argv);
  const booleanFlags = new Set([
    ...GLOBAL_BOOLEAN_FLAGS,
    ...(COMMAND_BOOLEAN_FLAGS[cmd] ?? [])
  ]);
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (!booleanFlags.has(key) && next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function resolveScope(flags) {
  if (flags.global && flags.local) {
    throw new Error('Cannot combine --global and --local');
  }
  return flags.local ? 'local' : 'global';
}

function printDiagnostics(diagnostics, write = console.log) {
  const limit = 10;
  for (const item of diagnostics.slice(0, limit)) {
    write(`  - ${item.replace(/[\r\n]+/g, ' ')}`);
  }
  if (diagnostics.length > limit) write(`  ... ${diagnostics.length - limit} more`);
}

function parseList(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return undefined;
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function printInstallSummary(result) {
  if (result.cancelled) {
    console.log('install: cancelled');
    return;
  }
  if (!result.applied) {
    console.log(`install plan: ${result.plan?.dest ?? result.dest ?? '(no destination)'}`);
    console.log(`  payload: ${result.plan?.payloadTotal ?? 0} files`);
    console.log(`  harnesses: ${(result.plan?.harnesses ?? []).join(', ') || '(none)'}`);
    console.log(`  local config: ${result.plan?.localConfig ? '.aiw/workspace.local.json' : 'baseline (no override)'}`);
    console.log('Nothing was written. Re-run with --yes to apply.');
    return;
  }

  console.log(`install: ${result.ok ? 'OK' : 'FAILED'} (${result.dest})`);
  console.log(`  copied: ${result.payload.copied} files (${result.payload.skipped} skipped)`);
  console.log(`  harnesses: ${result.harnesses.join(', ') || '(none)'}`);
  console.log(`  local config: ${result.localConfig.written ? '.aiw/workspace.local.json' : 'baseline'}`);
  console.log(
    `  sync: ${result.sync.writtenFiles} tracked, ${result.sync.writtenLocalFiles} local, ${result.sync.changedMounts} mounts`
  );
  console.log(`  verification: ${result.verification.ok ? 'OK' : 'FAILED'}`);
  for (const check of result.verification.checks.filter((item) => !item.ok)) {
    console.log(`    [fail] ${check.name}${check.detail ? `: ${check.detail}` : ''}`);
  }
  if (result.globalConfig) {
    console.log(
      `  global config: ${result.globalConfig.created ? 'created' : 'skipped'} ${result.globalConfig.path ?? ''}`.trim()
    );
  }
  if (result.wire) {
    console.log(`  wire: ${result.wire.ok ? 'OK' : 'FAILED'}`);
  }
  if (result.linkCli) {
    console.log(`  aiw link: ${result.linkCli.ok ? 'OK' : 'FAILED'} (${result.linkCli.command})`);
  }
  console.log('  local CLI: run node .aiw/core/cli.mjs from the new workspace');
  if (result.logs) {
    console.log(`  logs: ${result.logs.sourceLog} | ${result.logs.destLog}`);
  }
  for (const warning of result.warnings ?? []) console.log(`  warning: ${warning}`);
}

function printHelp() {
  const installed = resolveWorkspacePaths(DEFAULT_ROOT).installed;
  const { source, distributionRoot } = resolveInstallSource(DEFAULT_ROOT);
  const prefix = installed ? '.aiw/' : source === distributionRoot ? '' : 'installer/';
  console.log(`AI-agents_workbench CLI (v${packageInfo.version})

First local setup (Node.js 22+):
  node core/cli.mjs sync
  See docs/onboarding-operator.md for the setup guide.

Create a fresh workspace:
  node install.mjs --dest <path>
  node install.mjs --gui
  See docs/guides/installer.md for flags and safety rules.

Usage:
  node core/cli.mjs --version
  node core/cli.mjs install [--dest <path>] [--harnesses h1,h2] [--copy-links] [--wire] [--wire-copy] [--global-config] [--link-cli] [--config <path>] [--home <dir>] [--yes] [--dry-run] [--json] [--install-deps]
  node core/cli.mjs sync [--check] [--copy-links] [--config <path>]
  node core/cli.mjs modules list | enable <id> | disable <id> [--global | --local] [--config <path>] [--json]
  node core/cli.mjs config show | init [--global | --local] [--force] | path [--global | --local] [--config <path>] [--json]
  node core/cli.mjs wire [--apply | --unwire] [--dry-run] [--copy] [--harnesses h1,h2] [--home <dir>] [--config <path>]
  node core/cli.mjs scan [--config <path>] [--json]
  node core/cli.mjs kb list | categories | search <query> [--limit 5] | read <id> [--max-bytes 4096] [--config <path>]
  node core/cli.mjs audit [--project .] [--portability] [--strict] [--config <path>] [--json]
  node core/cli.mjs scaffold --slug <kebab> --title "<title>" [--profile light|standard|full] [--brief <path>] [--target-dir <dir>] [--config <path>]
`.replaceAll('node core/cli.mjs', `node ${prefix}core/cli.mjs`)
    .replaceAll('node install.mjs', installed ? 'node .aiw/install.mjs' : 'node install.mjs')
    .replaceAll('See docs/', installed ? 'See .aiw/docs/' : 'See docs/'));
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }

  if (argv.includes('--version') || argv.includes('-v')) {
    console.log(packageInfo.version);
    return;
  }

  const { flags, positionals } = parseFlags(argv);
  const cmd = positionals[0];
  const layout = resolveWorkspacePaths(flags.project || DEFAULT_ROOT);
  const root = layout.workspaceRoot;
  const globalConfigPath = typeof flags.config === 'string' ? flags.config : undefined;
  const homeDir = typeof flags.home === 'string' ? flags.home : undefined;

  if (cmd === 'sync') {
    const res = await syncWorkspace(root, {
      check: Boolean(flags.check),
      copyLinks: Boolean(flags['copy-links']),
      globalConfigPath,
      homeDir
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else if (flags.check) {
      console.log(`sync --check: ${res.ok ? 'OK' : 'DRIFT'} (${res.checkedFiles} files checked)`);
      printDiagnostics(res.diffs.map((d) => `${d.status}: ${d.path}`));
    } else {
      console.log(`sync: wrote ${res.writtenFiles} tracked files and ${res.writtenLocalFiles} local files, updated ${res.changedMounts} skill mounts.`);
    }
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'modules') {
    const sub = positionals[1] || 'list';
    if (sub === 'list') {
      const effective = await loadEffectiveConfig(root, { globalConfigPath, homeDir });
      const modules = MODULE_DEFINITIONS.map((def) => effective.modules[def.id]);
      if (flags.json) {
        console.log(JSON.stringify({
          globalConfigPath: effective.globalConfigPath,
          hasUserOverrides: effective.hasUserOverrides,
          modules
        }, null, 2));
      } else {
        console.log(`Modules (globalConfig=${effective.globalConfigPath}):`);
        for (const mod of modules) {
          const status = mod.enabled ? 'ON ' : 'OFF';
          const req = mod.required ? 'required' : 'optional';
          console.log(`  [${status}] ${mod.id} (${req}, source=${mod.source})`);
        }
      }
      return;
    }

    if (sub === 'enable' || sub === 'disable') {
      const moduleId = positionals[2];
      if (!moduleId) {
        throw new Error(`Usage: modules ${sub} <id> [--global | --local] [--config <path>]`);
      }
      const scope = resolveScope(flags);
      const res = await setModuleEnabled(root, moduleId, sub === 'enable', {
        scope,
        globalConfigPath,
        homeDir
      });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`Module "${res.moduleId}" ${res.enabled ? 'enabled' : 'disabled'} (${res.scope}: ${res.configPath}).`);
      }
      return;
    }

    throw new Error(`Unknown modules subcommand: ${sub}`);
  }

  if (cmd === 'config') {
    const sub = positionals[1] || 'show';
    if (sub === 'path') {
      const scope = resolveScope(flags);
      const targetPath = resolveConfigPath(root, { scope, globalConfigPath, homeDir });
      const fileExists = await exists(targetPath);
      if (flags.json) {
        console.log(JSON.stringify({ scope, path: targetPath, exists: fileExists }, null, 2));
      } else {
        console.log(targetPath);
      }
      return;
    }

    if (sub === 'init') {
      const scope = resolveScope(flags);
      const res = await initConfigFile(root, {
        scope,
        globalConfigPath,
        homeDir,
        force: Boolean(flags.force)
      });
      if (flags.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`Initialized ${res.scope} config at ${res.path}`);
      }
      return;
    }

    if (sub === 'show') {
      const effective = await loadEffectiveConfig(root, { globalConfigPath, homeDir });
      if (flags.json) {
        console.log(JSON.stringify(effective, null, 2));
      } else {
        console.log(`Effective config (globalConfig=${effective.globalConfigPath}, hasUserOverrides=${effective.hasUserOverrides}):`);
        console.log(`  harnesses: ${effective.effectiveHarnesses.join(', ') || '(none)'}`);
        console.log(`  extraCatalogs: ${effective.extraCatalogs.length}`);
        console.log(`  localMcpServers: ${effective.localMcpServers.length}`);
        for (const def of MODULE_DEFINITIONS) {
          const mod = effective.modules[def.id];
          console.log(`  module ${mod.id}: enabled=${mod.enabled} (source=${mod.source})`);
        }
      }
      return;
    }

    throw new Error(`Unknown config subcommand: ${sub}`);
  }

  if (cmd === 'wire') {
    if (flags.apply && flags.unwire) {
      throw new Error('Cannot combine --apply and --unwire');
    }
    const harnesses = typeof flags.harnesses === 'string'
      ? flags.harnesses.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined;
    const res = flags.unwire
      ? await unwireGlobalWire(root, {
        homeDir,
        harnesses,
        dryRun: Boolean(flags['dry-run']),
        globalConfigPath
      })
      : await applyGlobalWire(root, {
        homeDir,
        harnesses,
        dryRun: !flags.apply || Boolean(flags['dry-run']),
        copy: Boolean(flags.copy),
        globalConfigPath
      });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'scan') {
    const res = await scanExternalSources(root, {
      respectModules: true,
      globalConfigPath,
      homeDir
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.skipped) {
      console.log(`scan: skipped (${res.reason})`);
    } else {
      console.log(`scan: ok=${res.ok}, repos=${res.repos.length}, collisions=${res.collisions.length}, securityFindings=${res.securityFindings.length}, overrideIssues=${res.overrideIssues.length}`);
      printDiagnostics(res.repos.map((repo) => `${repo.path}: ${repo.quarantined ? 'quarantined' : `${repo.skills.length} skills found`}`));
      if (!res.ok) {
        printDiagnostics([
          ...res.collisions.map((c) => `collision: ${c.path} (${c.reason})`),
          ...res.securityFindings.map((f) => `${f.ruleId}: ${f.file}${f.line ? `:${f.line}` : ''}`),
          ...res.overrideIssues.map((i) => `ORG-016: ${i.path} (${i.reason})`)
        ]);
      }
    }
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'kb') {
    const sub = positionals[1];
    const kbOpts = { globalConfigPath, homeDir };
    if (sub === 'list') {
      const entries = await listKbEntries(root, {
        source: typeof flags.source === 'string' ? flags.source : undefined,
        ...kbOpts
      });
      console.log(JSON.stringify(entries.map(({ id, title, category, source, bytes }) => ({ id, title, category, source, bytes })), null, 2));
      return;
    }
    if (sub === 'categories') {
      console.log(JSON.stringify(await listCategories(root, kbOpts), null, 2));
      return;
    }
    if (sub === 'search') {
      const query = positionals.slice(2).join(' ');
      const results = await searchKb(root, {
        query,
        category: typeof flags.category === 'string' ? flags.category : undefined,
        limit: flags.limit ? Number(flags.limit) : 5,
        source: typeof flags.source === 'string' ? flags.source : undefined,
        ...kbOpts
      });
      console.log(JSON.stringify(results, null, 2));
      return;
    }
    if (sub === 'read') {
      const id = positionals[2];
      if (!id) throw new Error('Usage: kb read <id>');
      const res = await readKbExcerpt(root, id, {
        maxBytes: flags['max-bytes'] ? Number(flags['max-bytes']) : 4096,
        offset: flags.offset ? Number(flags.offset) : 0,
        ...kbOpts
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    throw new Error(`Unknown kb subcommand: ${sub}`);
  }

  if (cmd === 'audit') {
    const res = await runAudit(root, {
      portabilityOnly: Boolean(flags.portability),
      strict: Boolean(flags.strict),
      globalConfigPath
    });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`audit (${res.mode}): ok=${res.ok}, errors=${res.errorCount}, warnings=${res.warningCount}`);
      for (const f of res.findings) {
        console.log(`  [${f.severity}] ${f.ruleId} ${f.file}: ${f.message}`);
      }
    }
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'scaffold') {
    const res = await scaffoldProject(root, {
      slug: String(flags.slug || ''),
      title: String(flags.title || ''),
      profile: typeof flags.profile === 'string' ? flags.profile : 'standard',
      briefPath: flags.brief,
      targetDir: typeof flags['target-dir'] === 'string' ? flags['target-dir'] : 'projects',
      globalConfigPath,
      homeDir
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'install') {
    const sourceRoot = flags.project || DEFAULT_ROOT;
    if (flags.merge) {
      throw new Error('--merge has been retired. Choose an empty installation folder and copy your files after setup.');
    }
    if (flags.gui) {
      const { startGuiServer } = await import('./install/gui/server.mjs');
      const parsedPort = Number(flags.port);
      const server = await startGuiServer({
        sourceRoot,
        homeDir,
        port: Number.isInteger(parsedPort) && parsedPort >= 0 ? parsedPort : 0,
        open: !flags['no-open']
      });
      console.log(`Visual installer: ${server.url}`);
      console.log('The server listens on 127.0.0.1 only. Press Ctrl+C to stop.');
      const stop = () => {
        server.close().finally(() => process.exit(0));
      };
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
      await server.waitUntilClosed();
      return;
    }
    const res = await installWorkspace(sourceRoot, {
      dest: typeof flags.dest === 'string' ? flags.dest : undefined,
      harnesses: parseList(flags.harnesses),
      copyLinks: Boolean(flags['copy-links']),
      wire: Boolean(flags.wire),
      wireCopy: Boolean(flags['wire-copy']),
      globalConfig: Boolean(flags['global-config']),
      linkCli: flags['link-cli'] === true ? true : undefined,
      globalConfigPath,
      homeDir,
      yes: Boolean(flags.yes),
      dryRun: Boolean(flags['dry-run']),
      json: Boolean(flags.json),
      installDeps: Boolean(flags['install-deps'])
    });
    if (flags.json) console.log(JSON.stringify(res, null, 2));
    else printInstallSummary(res);
    if (!res.ok) process.exitCode = 1;
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  const { flags } = parseFlags(process.argv.slice(2));
  if (!flags.json && Array.isArray(err?.diagnostics)) {
    console.error(`Error: ${err.summary}`);
    printDiagnostics(err.diagnostics, console.error);
  } else {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exitCode = 1;
});
