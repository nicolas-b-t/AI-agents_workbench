#!/usr/bin/env node
import { parseMcpCliArgs, startMcpServer } from '../../core/lib/mcp-stdio.mjs';
import { scaffoldProject } from '../../core/scaffold/project.mjs';
import { runAudit } from '../../core/audit/index.mjs';

const { projectRoot } = parseMcpCliArgs();

startMcpServer({
  name: 'workspace-ops',
  version: '1.0.0',
  projectRoot,
  tools: [
    {
      name: 'workspace_scaffold_project',
      description: 'Create a portable subproject scaffold with ORG-001..016 layout and baseline standards.',
      inputSchema: {
        type: 'object',
        required: ['slug', 'title'],
        properties: {
          slug: { type: 'string', description: 'ASCII kebab-case project directory name' },
          title: { type: 'string', description: 'Human-readable project title' },
          profile: { type: 'string', enum: ['light', 'standard', 'full'], default: 'standard' },
          briefPath: { type: 'string', description: 'Path to the approved Markdown briefing inside the workspace' },
          targetDir: { type: 'string', description: 'Relative destination parent directory inside workspace' }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => scaffoldProject(ctx.projectRoot, {
        slug: args.slug,
        title: args.title,
        profile: args.profile,
        briefPath: args.briefPath,
        targetDir: args.targetDir
      })
    },
    {
      name: 'workspace_run_audit',
      description: 'Run manual opt-in portability, ORG policy, context-budget, and drift audit.',
      inputSchema: {
        type: 'object',
        properties: {
          portability: { type: 'boolean', default: false },
          strict: { type: 'boolean', default: false }
        },
        additionalProperties: false
      },
      handler: async (args, ctx) => runAudit(ctx.projectRoot, {
        portabilityOnly: Boolean(args.portability),
        strict: Boolean(args.strict)
      })
    }
  ]
});
