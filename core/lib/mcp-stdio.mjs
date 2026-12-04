import readline from 'node:readline';
import fsSync from 'node:fs';
import path from 'node:path';
import { resolveWorkspacePaths } from './workspace-paths.mjs';

export function parseMcpCliArgs(argv = process.argv.slice(2)) {
  let projectRoot = process.env.AIW_PROJECT_ROOT || '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--project-root' && argv[i + 1]) {
      projectRoot = argv[++i];
    } else if (arg.startsWith('--project-root=')) {
      projectRoot = arg.slice('--project-root='.length);
    }
  }
  if (!projectRoot) {
    throw new Error('Missing required --project-root <dir> argument (or AIW_PROJECT_ROOT)');
  }
  const resolved = path.resolve(projectRoot);
  if (!fsSync.existsSync(resolved) || !fsSync.statSync(resolved).isDirectory()) {
    throw new Error(`Invalid --project-root directory: ${resolved}`);
  }
  return { projectRoot: resolveWorkspacePaths(resolved).workspaceRoot };
}

export function startMcpServer({
  name,
  version = '1.0.0',
  projectRoot,
  tools = []
}) {
  const toolMap = new Map(tools.map((t) => [t.name, t]));
  let closed = false;
  let parentTimer = null;

  function send(obj) {
    if (closed) return;
    process.stdout.write(`${JSON.stringify(obj)}\n`);
  }

  function shutdown(exitCode = 0) {
    if (closed) return;
    closed = true;
    if (parentTimer) {
      clearInterval(parentTimer);
      parentTimer = null;
    }
    try {
      rl.close();
    } catch {
      // ignore close errors
    }
    process.exit(exitCode);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' }
      });
      return;
    }

    const { id, method, params = {} } = msg;
    if (id === undefined || id === null) {
      // JSON-RPC notification (e.g. notifications/initialized) — no response
      return;
    }

    try {
      if (method === 'initialize') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params.protocolVersion || '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name, version }
          }
        });
        return;
      }

      if (method === 'ping') {
        send({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (method === 'tools/list') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema
            }))
          }
        });
        return;
      }

      if (method === 'tools/call') {
        const toolName = params.name;
        const tool = toolMap.get(toolName);
        if (!tool) {
          send({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` }
          });
          return;
        }
        const payload = await tool.handler(params.arguments ?? {}, { projectRoot });
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)
              }
            ]
          }
        });
        return;
      }

      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` }
      });
    } catch (err) {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }]
        }
      });
    }
  });

  process.stdin.on('end', () => shutdown(0));
  process.stdin.on('close', () => shutdown(0));
  rl.on('close', () => shutdown(0));

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    try {
      process.on(sig, () => shutdown(0));
    } catch {
      // ignore unsupported signals on current platform
    }
  }

  // Parent PID watchdog prevents orphaned processes if stdio drops without EOF on Windows
  const initialPpid = process.ppid;
  if (initialPpid && initialPpid > 1) {
    parentTimer = setInterval(() => {
      try {
        process.kill(initialPpid, 0);
      } catch {
        shutdown(0);
      }
    }, 3000);
    parentTimer.unref();
  }

  return { shutdown };
}
