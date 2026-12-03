#!/usr/bin/env node
import { parseMcpCliArgs, startMcpServer } from '../../core/lib/mcp-stdio.mjs';
import { listCategories, readKbExcerpt, searchKb } from '../../core/kb/index.mjs';

const { projectRoot } = parseMcpCliArgs();

startMcpServer({
  name: 'repertory',
  version: '1.0.0',
  projectRoot,
  tools: [
    {
      name: 'repertory_list_categories',
      description: 'List knowledge categories and document counts across demo-kb and my-knowledge.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      handler: async (_args, ctx) => ({
        categories: await listCategories(ctx.projectRoot)
      })
    },
    {
      name: 'repertory_search',
      description: 'Search indexed catalogs by keyword/category without loading large raw JSON files.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keywords or document ID' },
          category: { type: 'string', description: 'Optional category filter' },
          limit: { type: 'integer', minimum: 1, maximum: 25, default: 5 },
          source: { type: 'string', description: 'Optional source filter (demo-kb or my-knowledge)' }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => ({
        results: await searchKb(ctx.projectRoot, {
          query: args.query ?? '',
          category: args.category,
          limit: args.limit ?? 5,
          source: args.source
        })
      })
    },
    {
      name: 'repertory_read_excerpt',
      description: 'Read a bounded byte excerpt from an indexed knowledge entry by ID.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Entry ID (e.g. DEMO-005)' },
          offset: { type: 'integer', minimum: 0, default: 0 },
          maxBytes: { type: 'integer', minimum: 256, maximum: 16384, default: 4096 }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => readKbExcerpt(ctx.projectRoot, args.id, {
        offset: args.offset ?? 0,
        maxBytes: args.maxBytes ?? 4096
      })
    }
  ]
});
