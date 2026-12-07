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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matchesJsonType(value, expectedType) {
  switch (expectedType) {
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isPlainObject(value);
    default:
      return true;
  }
}

/** Validate tool arguments against a JSON Schema subset before calling the handler. */
export function validateToolArgs(schema, args) {
  if (!schema) return null;
  if (!isPlainObject(args)) {
    return 'Tool arguments must be a JSON object';
  }
  const props = isPlainObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (!Object.hasOwn(args, key) || args[key] === undefined) {
      return `Missing required argument: ${key}`;
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!Object.hasOwn(props, key)) {
        return `Unknown argument: ${key}`;
      }
    }
  }
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    const prop = Object.hasOwn(props, key) ? props[key] : null;
    if (!prop) continue;
    if (prop.type && !matchesJsonType(value, prop.type)) {
      return `Invalid type for "${key}": expected ${prop.type}`;
    }
    if (Array.isArray(prop.enum) && !prop.enum.includes(value)) {
      return `Invalid value for "${key}": expected one of ${prop.enum.join(', ')}`;
    }
    if (typeof prop.minimum === 'number' && typeof value === 'number' && value < prop.minimum) {
      return `Value for "${key}" must be >= ${prop.minimum}`;
    }
    if (typeof prop.maximum === 'number' && typeof value === 'number' && value > prop.maximum) {
      return `Value for "${key}" must be <= ${prop.maximum}`;
    }
  }
  return null;
}

export function startMcpServer({
  name,
  version = '1.0.0',
  projectRoot,
  tools = []
}) {
  const toolMap = new Map(tools.map((t) => [t.name, t]));
  let closed = false;
  let eofRequested = false;
  let inFlight = 0;
  let parentTimer = null;
  let drainTimer = null;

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
    if (drainTimer) {
      clearTimeout(drainTimer);
      drainTimer = null;
    }
    try {
      rl.close();
    } catch {
      // ignore close errors
    }
    const exitNow = () => process.exit(exitCode);
    const safety = setTimeout(exitNow, 500);
    safety.unref?.();
    try {
      process.stdout.write('', () => {
        clearTimeout(safety);
        exitNow();
      });
    } catch {
      clearTimeout(safety);
      exitNow();
    }
  }

  function requestEofShutdown() {
    eofRequested = true;
    if (inFlight === 0) {
      shutdown(0);
      return;
    }
    if (!drainTimer) {
      drainTimer = setTimeout(() => shutdown(0), 5000);
      drainTimer.unref?.();
    }
  }

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    inFlight++;
    let requestId = null;
    try {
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

      if (!isPlainObject(msg)) {
        send({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request' }
        });
        return;
      }

      const hasId = Object.hasOwn(msg, 'id');
      const { id, method } = msg;
      if (!hasId || id === undefined) {
        // JSON-RPC notification (e.g. notifications/initialized) — no response
        return;
      }
      if (typeof id !== 'string' && typeof id !== 'number') {
        send({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: id must be string or number' }
        });
        return;
      }
      requestId = id;

      if (typeof method !== 'string' || method.length === 0) {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32600, message: 'Invalid Request: missing method' }
        });
        return;
      }

      const hasParams = Object.hasOwn(msg, 'params') && msg.params !== undefined;
      if (hasParams && !isPlainObject(msg.params)) {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: expected object' }
        });
        return;
      }
      const params = hasParams ? msg.params : {};

      if (method === 'initialize') {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05',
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
        const tool = typeof toolName === 'string' ? toolMap.get(toolName) : null;
        if (!tool) {
          send({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${toolName}` }
          });
          return;
        }
        const toolArgs = params.arguments === undefined ? {} : params.arguments;
        const validationError = validateToolArgs(tool.inputSchema, toolArgs);
        if (validationError) {
          send({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: validationError }
          });
          return;
        }
        try {
          const payload = await tool.handler(toolArgs, { projectRoot });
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
        id: requestId,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) }
      });
    } finally {
      inFlight--;
      if (eofRequested && inFlight === 0) {
        shutdown(0);
      }
    }
  });

  process.stdout.on('error', () => shutdown(0));
  process.stdin.on('end', requestEofShutdown);
  process.stdin.on('close', requestEofShutdown);
  rl.on('close', requestEofShutdown);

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
      } catch (err) {
        if (err?.code === 'ESRCH') shutdown(0);
      }
    }, 3000);
    parentTimer.unref();
  }

  return { shutdown };
}
