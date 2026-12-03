#!/usr/bin/env node
import { parseMcpCliArgs, startMcpServer } from '../../core/lib/mcp-stdio.mjs';
import {
  inventoryTarget,
  scanSecretsInTarget,
  scanStaticRisksInTarget
} from '../../core/security/scanner.mjs';

const { projectRoot } = parseMcpCliArgs();

startMcpServer({
  name: 'sec-scanner',
  version: '1.0.0',
  projectRoot,
  tools: [
    {
      name: 'sec_inventory_files',
      description: 'List files and byte sizes inside a path-contained directory.',
      inputSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', default: '.', description: 'Relative subpath inside project root' }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => inventoryTarget(ctx.projectRoot, args.target || '.')
    },
    {
      name: 'sec_scan_secrets',
      description: 'Scan text files for secrets, private keys, and HTML comment prompt injection (SEC-001..003).',
      inputSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', default: '.', description: 'Relative subpath inside project root' }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => scanSecretsInTarget(ctx.projectRoot, args.target || '.')
    },
    {
      name: 'sec_scan_static_risks',
      description: 'Scan text files for eval, innerHTML, and plain HTTP external URLs (RISK-001..003).',
      inputSchema: {
        type: 'object',
        properties: {
          target: { type: 'string', default: '.', description: 'Relative subpath inside project root' }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => scanStaticRisksInTarget(ctx.projectRoot, args.target || '.')
    }
  ]
});
